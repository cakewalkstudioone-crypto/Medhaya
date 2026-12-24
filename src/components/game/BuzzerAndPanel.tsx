import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CHAR_TIME_LIMIT_MS,
  PANEL_COUNT,
  TIMER_WARNING_THRESHOLD_MS,
} from '../../lib/gameConfig';
import { generatePanelsForIndex, getRequiredAnswerLength } from '../../lib/panelGenerator';
import { soundManager } from '../../lib/soundManager';
import type { Question } from '../../types/quiz';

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

const DOUBLE_TAP_GUARD_MS = 110;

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
  const lastTapAtRef = useRef<number>(0);
  const timeoutFiredForDeadlineRef = useRef<number | null>(null);
  const lastTickSecondRef = useRef<number | null>(null);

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

  // 1文字入力するたびに次の文字のパネル構成へ切り替え
  const panels = useMemo(() => {
    if (mode !== 'my_answering') return [];
    if (currentCharIndex >= answerChars.length) return [];
    void panelSeed;
    return generatePanelsForIndex(question, currentCharIndex, PANEL_COUNT);
  }, [mode, question, currentCharIndex, answerChars.length, panelSeed]);

  const handlePanelClick = (ch: string) => {
    if (mode !== 'my_answering') return;
    const now = performance.now();
    if (now - lastTapAtRef.current < DOUBLE_TAP_GUARD_MS) {
      return;
    }
    lastTapAtRef.current = now;
    onTapChar(ch, currentCharIndex);
  };

  const progressRatio = Math.max(0, Math.min(1, remainingMs / CHAR_TIME_LIMIT_MS));
  const isWarning = remainingMs <= TIMER_WARNING_THRESHOLD_MS;

  // 日本語が入っていく解答スロット（特大サイズ＆太枠で見やすく表示）
  const renderInputSlots = (filledAll: boolean) => {
    const slotCount = answerChars.length;
    const sizeClass =
      slotCount >= 12
        ? 'h-12 w-11 text-2xl rounded-xl'
        : slotCount >= 8
          ? 'h-14 w-12 text-3xl rounded-xl'
          : 'h-16 w-14 text-4xl rounded-2xl';

    return (
      <div className="rounded-xl border border-slate-200/80 bg-slate-50/90 px-2 py-2.5">
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {answerChars.map((ch, idx) => {
            const isFilled = filledAll || idx < typedChars.length;
            const isCurrent = !filledAll && idx === currentCharIndex && mode === 'my_answering';
            const isConfirmEdge =
              question.confirmPrefixLength !== null && idx === requiredLength - 1;

            return (
              <span
                key={`${question.id}-slot-${idx}`}
                className={`flex items-center justify-center border-[3px] font-black leading-none transition-all ${sizeClass} ${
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

  // 1. 自分が解答中：特大入力スロット ＋ 1文字カウントダウン ＋ 特大4択パネル（2列×2段）
  if (mode === 'my_answering') {
    const isFourChoice = panels.length <= 4;

    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-card">
        {renderInputSlots(revealFullReading)}

        {/* 1文字ごとのカウントダウンゲージ */}
        <div className="mt-3 flex items-center gap-2.5">
          <div className="h-3 flex-1 overflow-hidden rounded-full bg-slate-200">
            <div
              className={`h-full rounded-full transition-colors ${
                isWarning ? 'animate-pulse bg-rose-500' : 'bg-brand-500'
              }`}
              style={{ width: `${progressRatio * 100}%` }}
            />
          </div>
          <span
            className={`w-11 text-right text-sm font-black tabular-nums ${
              isWarning ? 'animate-pulse text-rose-600' : 'text-slate-600'
            }`}
          >
            {(remainingMs / 1000).toFixed(1)}s
          </span>
        </div>

        {/* 文字パネル（4択時は2列×2段の特大ボタン） */}
        <div
          className={`mt-3 grid ${
            isFourChoice ? 'grid-cols-2 gap-2.5' : 'grid-cols-4 gap-2'
          }`}
        >
          {panels.map((ch, idx) => (
            <button
              key={`${currentCharIndex}-${idx}-${ch}`}
              type="button"
              onClick={() => handlePanelClick(ch)}
              className={`quiz-tap flex items-center justify-center rounded-2xl border-2 border-slate-200 bg-slate-50 font-black text-slate-900 shadow-sm transition active:scale-95 active:border-brand-500 active:bg-brand-50 active:text-brand-700 ${
                isFourChoice
                  ? 'h-[74px] min-h-[74px] text-4xl sm:h-20'
                  : 'h-14 min-h-[56px] text-2xl'
              }`}
            >
              {ch}
            </button>
          ))}
        </div>
      </div>
    );
  }

  // 2. 他プレイヤー（またはCPU）が解答中
  if (mode === 'other_answering') {
    return (
      <div className="rounded-2xl border-2 border-amber-300 bg-amber-50/85 p-4 shadow-card">
        <div className="flex items-center justify-between text-sm font-black text-amber-900">
          <span>{activeAnswererName ?? '相手'} が解答中...</span>
          <span className="tabular-nums">{(remainingMs / 1000).toFixed(1)}s</span>
        </div>
        <div className="mt-3">{renderInputSlots(revealFullReading)}</div>
        <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-amber-200/70">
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
      <div className="flex flex-col gap-2.5">
        {revealFullReading && (
          <div className="rounded-2xl border border-emerald-200 bg-white px-2.5 py-2.5 shadow-card">
            {renderInputSlots(true)}
          </div>
        )}
        {onSkipToNext ? (
          <button
            type="button"
            onClick={onSkipToNext}
            className="quiz-tap flex h-16 w-full items-center justify-center rounded-2xl bg-brand-600 text-lg font-black text-white shadow-sm transition active:translate-y-0.5 active:bg-brand-700"
          >
            {nextButtonLabel}
          </button>
        ) : (
          <div className="flex h-14 items-center justify-center rounded-2xl bg-slate-200/80 text-xs font-bold text-slate-500">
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
      <div
        className={`flex h-36 flex-col items-center justify-center rounded-2xl border-2 px-4 text-center ${toneClass}`}
      >
        <span className="text-lg font-black">{lockedTitle ?? '解答権ロック中'}</span>
        <span className="mt-1 text-xs font-bold opacity-85">
          {lockedSubtitle ?? 'この問題は押せません'}
        </span>
      </div>
    );
  }

  // 5. 待機時：特大の早押しボタン
  return (
    <button
      type="button"
      onClick={onBuzz}
      className="quiz-tap flex h-40 w-full flex-col items-center justify-center rounded-2xl border-2 border-amber-300 bg-gradient-to-b from-amber-400 to-amber-500 text-amber-950 shadow-buzzer transition active:translate-y-1 active:shadow-none"
    >
      <span className="text-4xl font-black tracking-wider drop-shadow-sm">早押し！</span>
      <span className="mt-1.5 text-sm font-bold text-amber-950/80">
        わかった瞬間にタップ
      </span>
    </button>
  );
};
