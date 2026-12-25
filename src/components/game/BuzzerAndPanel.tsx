import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CHAR_TIME_LIMIT_MS,
  PANEL_COUNT,
  TIMER_WARNING_THRESHOLD_MS,
} from '../../lib/gameConfig';
import { generatePanelsForIndex, getRequiredAnswerLength } from '../../lib/panelGenerator';
import { soundManager } from '../../lib/soundManager';
import type { Question } from '../../types/quiz';
import { BUZZ_FLASH_EVENT } from './QuestionCard';

export type BuzzerPanelMode =
  | 'ready'          // 早押し可能
  | 'my_answering'   // 自分が解答権を取得して文字パネル入力中
  | 'other_answering'// 他プレイヤー（またはCPU）が解答中
  | 'locked'         // 自分がこの問題で誤答・時間切れロック中／同時解答の締切待ち
  | 'answer_shown';  // ラウンド終了・解説表示中

interface BuzzerAndPanelProps {
  mode: BuzzerPanelMode;
  question: Question;
  /** 現在の解答者ニックネーム（other_answering時に表示） */
  activeAnswererName?: string;
  /** 解答者が現在入力済みの文字列 */
  typedPrefix: string;
  /** 1文字ごとの締切タイムスタンプ（Date.now()基準ms。オンラインではserverTimeOffset補正済み） */
  charDeadlineAt: number | null;
  /** 正解確定後に全文字を一気に埋める演出フラグ */
  revealFullReading?: boolean;
  /** ラウンド内ユニークキー（問題切替・再押下でパネル再生成） */
  panelSeed: string;
  /** locked時のカスタム見出し（未指定なら「解答権ロック中」） */
  lockedTitle?: string;
  /** locked時のカスタム補足（未指定なら「この問題は押せません」） */
  lockedSubtitle?: string;
  /** locked時の配色（未指定なら neutral） */
  lockedTone?: 'neutral' | 'success' | 'danger';
  /** 早押しボタン押下時 */
  onBuzz: () => void;
  /** 文字パネルタップ時 */
  onTapChar: (char: string, expectedCharIndex: number) => void;
  /** 1文字制限時間切れ時（my_answering中のみ発火） */
  onCharTimeout: () => void;
  /** PvE用の「次の問題へ」即遷移ボタン（未指定なら非表示） */
  onSkipToNext?: () => void;
  /** 「次の問題へ」ボタンのラベル */
  nextButtonLabel?: string;
}

const DOUBLE_TAP_GUARD_MS = 95;
/** 早押し → 文字パネル切替直後の誤爆（即お手つき）を防ぐガード時間 */
const PANEL_ACTIVATION_GUARD_MS = 160;
/** 正解パネルが一瞬光って凹む演出の保持時間 */
const CORRECT_HIT_FLASH_MS = 55;

function vibrateLight(ms: number): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch {
    // 非対応環境（iOS Safari等）では無視
  }
}

export const BuzzerAndPanel: React.FC<BuzzerAndPanelProps> = ({
  mode,
  question,
  activeAnswererName,
  typedPrefix,
  charDeadlineAt,
  revealFullReading = false,
  panelSeed,
  lockedTitle,
  lockedSubtitle,
  lockedTone = 'neutral',
  onBuzz,
  onTapChar,
  onCharTimeout,
  onSkipToNext,
  nextButtonLabel = '次の問題へ',
}) => {
  const answerChars = useMemo(() => Array.from(question.answerReading), [question.answerReading]);
  const typedChars = useMemo(() => Array.from(typedPrefix), [typedPrefix]);
  const currentCharIndex = typedChars.length;
  const requiredLength = getRequiredAnswerLength(question);

  const [remainingMs, setRemainingMs] = useState<number>(CHAR_TIME_LIMIT_MS);
  const [buzzPressed, setBuzzPressed] = useState<boolean>(false);
  const [hitPanelIdx, setHitPanelIdx] = useState<number | null>(null);

  const lastTapAtRef = useRef<number>(0);
  const lastBuzzAtRef = useRef<number>(0);
  const panelGuardUntilRef = useRef<number>(0);
  const hitTimerRef = useRef<number | null>(null);
  const timeoutFiredForDeadlineRef = useRef<number | null>(null);
  const lastTickSecondRef = useRef<number | null>(null);

  // タイマーのクリーンアップ
  useEffect(() => {
    return () => {
      if (hitTimerRef.current !== null) {
        window.clearTimeout(hitTimerRef.current);
      }
    };
  }, []);

  // 早押し → 文字パネル切替直後の160ms誤爆ガード設定＆状態リセット
  useEffect(() => {
    if (mode === 'my_answering') {
      panelGuardUntilRef.current = performance.now() + PANEL_ACTIVATION_GUARD_MS;
    } else {
      panelGuardUntilRef.current = 0;
      setHitPanelIdx(null);
      if (hitTimerRef.current !== null) {
        window.clearTimeout(hitTimerRef.current);
        hitTimerRef.current = null;
      }
    }
    if (mode !== 'ready') {
      setBuzzPressed(false);
    }
  }, [mode, panelSeed]);

  // 文字が進んだらヒット強調を解除
  useEffect(() => {
    setHitPanelIdx(null);
  }, [currentCharIndex, question.id]);

  // 1文字ごとのカウントダウンゲージと残り2秒未満のtick音管理
  useEffect(() => {
    if ((mode !== 'my_answering' && mode !== 'other_answering') || charDeadlineAt === null) {
      setRemainingMs(CHAR_TIME_LIMIT_MS);
      timeoutFiredForDeadlineRef.current = null;
      lastTickSecondRef.current = null;
      return;
    }

    lastTickSecondRef.current = null;

    let rafId = 0;
    const update = () => {
      const left = Math.max(0, charDeadlineAt - Date.now());
      setRemainingMs(left);

      if (mode === 'my_answering') {
        if (left > 0 && left <= TIMER_WARNING_THRESHOLD_MS) {
          const secBucket = Math.ceil(left / 1000);
          if (lastTickSecondRef.current !== secBucket) {
            lastTickSecondRef.current = secBucket;
            soundManager.play('tick');
          }
        }

        if (left <= 0 && timeoutFiredForDeadlineRef.current !== charDeadlineAt) {
          timeoutFiredForDeadlineRef.current = charDeadlineAt;
          onCharTimeout();
          return;
        }
      }

      if (left > 0) {
        rafId = window.requestAnimationFrame(update);
      }
    };

    rafId = window.requestAnimationFrame(update);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [mode, charDeadlineAt, onCharTimeout]);

  // 楽観的UI：触れた瞬間に沈み込み・音・問題カードフラッシュ・onBuzzを同時発火
  const fireBuzzImmediate = useCallback(() => {
    if (mode !== 'ready') return;
    const now = performance.now();
    if (now - lastBuzzAtRef.current < 160) return;
    lastBuzzAtRef.current = now;

    setBuzzPressed(true);
    soundManager.unlock();
    soundManager.playBuzzOptimistic();
    vibrateLight(15);
    window.dispatchEvent(new CustomEvent(BUZZ_FLASH_EVENT));
    onBuzz();
  }, [mode, onBuzz]);

  // PC操作対応：Space / Enter キーで早押し（長押し連打 e.repeat を無視）
  useEffect(() => {
    if (mode !== 'ready') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code !== 'Space' && e.key !== 'Enter') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      fireBuzzImmediate();
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.key === 'Enter') {
        setBuzzPressed(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [mode, fireBuzzImmediate]);

  // 1文字入力するたびに次の文字のパネル構成へ切り替え
  const panels = useMemo(() => {
    if (mode !== 'my_answering') return [];
    if (currentCharIndex >= answerChars.length) return [];
    void panelSeed;
    return generatePanelsForIndex(question, currentCharIndex, PANEL_COUNT);
  }, [mode, question, currentCharIndex, answerChars.length, panelSeed]);

  const handleBuzzPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    fireBuzzImmediate();
  };

  const handlePanelPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    ch: string,
    panelIdx: number,
  ) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    if (mode !== 'my_answering') return;

    const now = performance.now();
    // 早押し直後の誤爆ガード＆高速二重入力ガード
    if (now < panelGuardUntilRef.current) return;
    if (now - lastTapAtRef.current < DOUBLE_TAP_GUARD_MS) return;
    if (hitPanelIdx !== null) return;
    lastTapAtRef.current = now;

    const expectedChar = answerChars[currentCharIndex];
    const isCorrectChar = ch === expectedChar;
    const isFinalChar = currentCharIndex + 1 >= requiredLength;

    if (isCorrectChar && !isFinalChar) {
      // 正解文字（途中）：音程上昇タップ音＋1枚だけ一瞬光って凹む演出を挟む
      soundManager.playTapOptimistic(currentCharIndex);
      vibrateLight(10);
      setHitPanelIdx(panelIdx);
      const targetIndex = currentCharIndex;
      hitTimerRef.current = window.setTimeout(() => {
        hitTimerRef.current = null;
        onTapChar(ch, targetIndex);
      }, CORRECT_HIT_FLASH_MS);
      return;
    }

    // 最終文字（即ピンポン）または誤答文字（即判定）は待機なしで発火
    if (isCorrectChar) {
      vibrateLight(14);
    }
    onTapChar(ch, currentCharIndex);
  };

  const progressRatio = Math.max(0, Math.min(1, remainingMs / CHAR_TIME_LIMIT_MS));
  const isWarning = remainingMs <= TIMER_WARNING_THRESHOLD_MS;

  // 日本語が入っていく解答スロット（スマホでも見切れないよう自動サイズ調整）
  const renderInputSlots = (filledAll: boolean) => {
    const slotCount = answerChars.length;
    const sizeClass =
      slotCount >= 12
        ? 'h-9 w-8 text-lg rounded-lg sm:h-11 sm:w-10 sm:text-xl'
        : slotCount >= 8
          ? 'h-10 w-9 text-xl rounded-xl sm:h-12 sm:w-11 sm:text-2xl'
          : 'h-12 w-11 text-2xl rounded-xl sm:h-14 sm:w-12 sm:text-3xl';

    return (
      <div className="rounded-xl border border-slate-200/80 bg-slate-50/90 px-2 py-1.5 sm:py-2">
        <div className="flex flex-wrap items-center justify-center gap-1 sm:gap-1.5">
          {answerChars.map((ch, idx) => {
            const isFilled = filledAll || idx < typedChars.length;
            const isCurrent = !filledAll && idx === currentCharIndex && mode === 'my_answering';
            const isConfirmEdge =
              question.confirmPrefixLength !== null && idx === requiredLength - 1;

            return (
              <span
                key={`${question.id}-slot-${idx}`}
                className={`flex items-center justify-center border-2 font-black leading-none transition-all sm:border-[3px] ${sizeClass} ${
                  filledAll
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                    : isFilled
                      ? 'border-brand-500 bg-brand-50 text-brand-700 shadow-sm'
                      : isCurrent
                        ? 'scale-105 border-amber-400 bg-amber-50 text-amber-600 shadow'
                        : 'border-slate-300 bg-white text-slate-300'
                } ${isConfirmEdge && !filledAll ? 'ring-2 ring-amber-300/90' : ''}`}
              >
                {filledAll ? ch : isFilled ? typedChars[idx] : ''}
              </span>
            );
          })}
        </div>
      </div>
    );
  };

  // 1. 自分が解答中：入力スロット ＋ 1文字カウントダウン ＋ 立体文字パネル
  if (mode === 'my_answering') {
    const isFourChoice = panels.length <= 4;

    return (
      <div className="shrink-0 rounded-2xl border border-slate-200 bg-white p-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] shadow-card sm:p-3.5">
        {renderInputSlots(revealFullReading)}

        {/* 1文字ごとのカウントダウンゲージ */}
        <div className="mt-2 flex items-center gap-2 sm:mt-2.5">
          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-200">
            <div
              className={`h-full rounded-full transition-colors ${
                isWarning ? 'animate-pulse bg-rose-500' : 'bg-brand-500'
              }`}
              style={{ width: `${progressRatio * 100}%` }}
            />
          </div>
          <span
            className={`w-10 text-right text-xs font-black tabular-nums sm:text-sm ${
              isWarning ? 'animate-pulse text-rose-600' : 'text-slate-600'
            }`}
          >
            {(remainingMs / 1000).toFixed(1)}s
          </span>
        </div>

        {/* 文字パネル（次文字切替時に65msポップイン・正解タップ時は1枚だけ一瞬光って凹む） */}
        <div
          key={`panel-group-${panelSeed}-${currentCharIndex}`}
          className={`animate-quiz-panel-pop mt-2 grid pb-0.5 sm:mt-2.5 ${
            isFourChoice ? 'grid-cols-2 gap-2 sm:gap-2.5' : 'grid-cols-4 gap-1.5 sm:gap-2'
          }`}
        >
          {panels.map((ch, idx) => {
            const isHit = hitPanelIdx === idx;
            return (
              <button
                key={`${currentCharIndex}-${idx}-${ch}`}
                type="button"
                onPointerDown={(e) => handlePanelPointerDown(e, ch, idx)}
                className={`quiz-tap quiz-key-3d flex items-center justify-center rounded-2xl border-2 border-slate-200 bg-slate-50 font-black text-slate-900 ${
                  isHit ? 'is-hit' : ''
                } ${
                  isFourChoice
                    ? 'h-[60px] min-h-[60px] text-3xl sm:h-[72px] sm:text-4xl'
                    : 'h-12 min-h-[48px] text-2xl sm:h-14'
                }`}
              >
                {ch}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // 2. 他プレイヤー（またはCPU）が解答中
  if (mode === 'other_answering') {
    return (
      <div className="shrink-0 rounded-2xl border-2 border-amber-300 bg-amber-50/85 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-card sm:p-4">
        <div className="flex items-center justify-between text-sm font-black text-amber-900">
          <span>{activeAnswererName ?? '相手'} が解答中...</span>
          <span className="tabular-nums">{(remainingMs / 1000).toFixed(1)}s</span>
        </div>
        <div className="mt-2.5">{renderInputSlots(revealFullReading)}</div>
        <div className="mt-2.5 h-2.5 overflow-hidden rounded-full bg-amber-200/70">
          <div
            className="h-full rounded-full bg-amber-500"
            style={{ width: `${progressRatio * 100}%` }}
          />
        </div>
      </div>
    );
  }

  // 3. 解説表示中
  if (mode === 'answer_shown') {
    return (
      <div className="flex shrink-0 flex-col gap-2 pb-[env(safe-area-inset-bottom)]">
        {revealFullReading && (
          <div className="rounded-2xl border border-emerald-200 bg-white px-2.5 py-2 shadow-card">
            {renderInputSlots(true)}
          </div>
        )}
        {onSkipToNext ? (
          <button
            type="button"
            onPointerDown={(e) => {
              if (e.pointerType === 'mouse' && e.button !== 0) return;
              e.preventDefault();
              soundManager.unlock();
              onSkipToNext();
            }}
            className="quiz-tap flex h-14 w-full items-center justify-center rounded-2xl bg-brand-600 text-base font-black text-white shadow-sm transition active:translate-y-0.5 active:bg-brand-700 sm:h-16 sm:text-lg"
          >
            {nextButtonLabel}
          </button>
        ) : (
          <div className="flex h-12 items-center justify-center rounded-2xl bg-slate-200/80 text-xs font-bold text-slate-500 sm:h-14">
            次の問題へ進みます...
          </div>
        )}
      </div>
    );
  }

  // 4. 自分が誤答・時間切れロック中／同時解答の締切待ち
  if (mode === 'locked') {
    const toneClass =
      lockedTone === 'success'
        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
        : lockedTone === 'danger'
          ? 'border-rose-300 bg-rose-50 text-rose-800'
          : 'border-slate-300 bg-slate-200 text-slate-500';

    return (
      <div className="shrink-0 pb-[env(safe-area-inset-bottom)]">
        <div
          className={`flex h-32 flex-col items-center justify-center rounded-2xl border-2 px-4 text-center sm:h-40 ${toneClass}`}
        >
          <span className="text-lg font-black">{lockedTitle ?? '解答権ロック中'}</span>
          <span className="mt-1 text-xs font-bold opacity-85">
            {lockedSubtitle ?? 'この問題は押せません'}
          </span>
        </div>
      </div>
    );
  }

  // 5. 待機時：特大の立体早押しボタン（onPointerDown即時発火＋PC Space/Enter対応）
  return (
    <div className="shrink-0 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
      <button
        type="button"
        onPointerDown={handleBuzzPointerDown}
        onPointerUp={() => setBuzzPressed(false)}
        onPointerCancel={() => setBuzzPressed(false)}
        onPointerLeave={() => setBuzzPressed(false)}
        className={`quiz-tap quiz-buzzer-3d flex h-32 w-full flex-col items-center justify-center rounded-2xl border-2 border-amber-300 bg-gradient-to-b from-amber-300 via-amber-400 to-amber-500 text-amber-950 sm:h-40 ${
          buzzPressed ? 'is-pressed' : ''
        }`}
      >
        <span className="text-3xl font-black tracking-wider drop-shadow-sm sm:text-4xl">
          早押し！
        </span>
        <span className="mt-1 text-xs font-bold text-amber-950/80 sm:mt-1.5 sm:text-sm">
          わかった瞬間にタップ（PC: Space / Enter）
        </span>
      </button>
    </div>
  );
};
