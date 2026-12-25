import React, { useEffect, useRef, useState } from 'react';
import { evaluateQuestionBadge, useQuestionStats } from '../../lib/answerLogs';
import { splitQuestionWithTrigger } from '../../lib/panelGenerator';
import type { Question } from '../../types/quiz';

export type QuestionFeedbackOverlay = {
  type: 'correct' | 'wrong' | 'timeout' | 'through';
  label: string;
} | null;

export const BUZZ_FLASH_EVENT = 'medhaya:buzz-flash';

interface QuestionCardProps {
  question: Question;
  questionNumber: number;
  /** 問題数上限があるモードでは表示（先取制などでは省略可） */
  totalQuestions?: number;
  /** 右上に表示するルール補足ラベル（例：「60pt先取・5ミス失格」） */
  ruleLabel?: string;
  isSuddenDeath?: boolean;
  /** 現在表示中の文字数（全文表示・解答表示時は全文字） */
  visibleCharCount: number;
  /** 読み上げが一時停止中（早押し発生時）か */
  isPausedByBuzz: boolean;
  /** ラウンド終了後の正解・解説表示フェーズか */
  showAnswer: boolean;
  /** ラウンド結果の補足ラベル（例：「Dr.タロウが正解！」「全員スルー」） */
  roundOutcomeText?: string | null;
  /** 中央に瞬間表示する○×エフェクト */
  overlay: QuestionFeedbackOverlay;
  /** 全文表示後のスルー残り秒数（表示が必要なときのみ数値） */
  throughRemainingSec?: number | null;
}

export const QuestionCard: React.FC<QuestionCardProps> = ({
  question,
  questionNumber,
  totalQuestions,
  ruleLabel,
  isSuddenDeath = false,
  visibleCharCount,
  isPausedByBuzz,
  showAnswer,
  roundOutcomeText,
  overlay,
  throughRemainingSec,
}) => {
  const questionStats = useQuestionStats();
  const stat = questionStats.get(question.id);
  const difficultyBadge = evaluateQuestionBadge(stat);

  const [buzzFlashSeq, setBuzzFlashSeq] = useState<number>(0);
  const lastFlashAtRef = useRef<number>(0);
  const prevPausedRef = useRef<boolean>(isPausedByBuzz);

  const triggerBuzzFlash = () => {
    const now = performance.now();
    if (now - lastFlashAtRef.current < 220) return;
    lastFlashAtRef.current = now;
    setBuzzFlashSeq((prev) => prev + 1);
  };

  // 早押しボタンの onPointerDown から即座に届くローカル衝撃イベントを受信
  useEffect(() => {
    const handleFlashEvent = () => triggerBuzzFlash();
    window.addEventListener(BUZZ_FLASH_EVENT, handleFlashEvent);
    return () => window.removeEventListener(BUZZ_FLASH_EVENT, handleFlashEvent);
  }, []);

  // 他プレイヤーやCPUが押して停止した瞬間も軽く枠を発光
  useEffect(() => {
    if (!prevPausedRef.current && isPausedByBuzz) {
      triggerBuzzFlash();
    }
    prevPausedRef.current = isPausedByBuzz;
  }, [isPausedByBuzz]);

  // 問題切替時にフラッシュ状態をリセット
  useEffect(() => {
    setBuzzFlashSeq(0);
  }, [question.id, questionNumber]);

  const allChars = Array.from(question.question);
  const clampedCount = Math.min(allChars.length, Math.max(0, visibleCharCount));
  const displayedText = showAnswer ? question.question : allChars.slice(0, clampedCount).join('');
  const isFullTextVisible = clampedCount >= allChars.length;

  const triggerSeg = showAnswer
    ? splitQuestionWithTrigger(question.question, question.triggerWord)
    : null;

  const questionCounterLabel = isSuddenDeath
    ? 'サドンデス'
    : totalQuestions && totalQuestions > 0
      ? `Q.${questionNumber} / ${totalQuestions}`
      : `Q.${questionNumber}`;

  return (
    <section
      key={`card-shock-${buzzFlashSeq > 0 ? 'on' : 'off'}`}
      className={`relative flex min-h-[112px] flex-1 flex-col overflow-hidden rounded-2xl border bg-white p-3 shadow-card transition-colors sm:p-4 ${
        isPausedByBuzz && !showAnswer ? 'border-amber-400' : 'border-slate-200'
      } ${buzzFlashSeq > 0 ? 'animate-quiz-card-shock' : ''}`}
    >
      {/* 早押し瞬間の極短フラッシュ（110ms以内） */}
      {buzzFlashSeq > 0 && (
        <div
          key={`flash-${buzzFlashSeq}`}
          aria-hidden="true"
          className="animate-quiz-buzz-flash pointer-events-none absolute inset-0 z-10 bg-gradient-to-br from-amber-200/75 via-white/55 to-sky-200/60"
        />
      )}

      {/* 上部バッジ行 */}
      <div className="relative z-[1] flex shrink-0 items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`rounded-md px-2 py-0.5 text-xs font-black tabular-nums ${
              isSuddenDeath ? 'bg-rose-600 text-white' : 'bg-brand-600 text-white'
            }`}
          >
            {questionCounterLabel}
          </span>
          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
            {question.category}
          </span>
          <span className="rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-700">
            {question.examType}
          </span>
          {difficultyBadge && (
            <span
              className={`rounded-md px-2 py-0.5 text-[10px] font-black ${difficultyBadge.badgeClass}`}
            >
              {difficultyBadge.type === 'tricky' ? '⚠ ' : '🔥 '}
              {difficultyBadge.label}
            </span>
          )}
        </div>

        {!showAnswer && isFullTextVisible && throughRemainingSec != null ? (
          <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-black text-slate-600 tabular-nums">
            残り {throughRemainingSec.toFixed(1)}s
          </span>
        ) : !showAnswer && isPausedByBuzz ? (
          <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-black text-amber-800">
            STOP ({clampedCount}文字)
          </span>
        ) : ruleLabel ? (
          <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 tabular-nums">
            {ruleLabel}
          </span>
        ) : null}
      </div>

      {/* 問題文エリア（画面高さに応じて自動伸縮＋内部スクロールで下部パネルを絶対に押し出さない） */}
      <div className="relative z-[1] mt-2 min-h-0 flex-1 overflow-y-auto pr-0.5 sm:mt-3">
        <p className="text-[18px] font-black leading-[1.55] tracking-[0.01em] text-slate-900 sm:text-[20px] sm:leading-[1.62]">
          {showAnswer && triggerSeg?.found ? (
            <>
              {triggerSeg.before}
              <mark className="rounded bg-amber-200 px-1 py-0.5 font-black text-slate-900">
                {triggerSeg.trigger}
              </mark>
              {triggerSeg.after}
            </>
          ) : (
            <>
              {displayedText}
              {!showAnswer && !isPausedByBuzz && !isFullTextVisible && (
                <span className="ml-1 inline-block h-5 w-2 animate-pulse rounded-sm bg-brand-500 align-middle" />
              )}
            </>
          )}
        </p>
      </div>

      {/* ラウンド終了後：正解・解説表示 */}
      {showAnswer && (
        <div className="relative z-[1] mt-2.5 max-h-[58%] shrink-0 overflow-y-auto rounded-xl border border-brand-100 bg-brand-50/75 p-3 sm:mt-3 sm:p-3.5">
          {roundOutcomeText && (
            <p className="mb-1 text-xs font-black text-brand-700">{roundOutcomeText}</p>
          )}
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-xs font-bold text-slate-500">正解</span>
            <span className="text-base font-black text-slate-900 sm:text-lg">
              {question.displayAnswer}
            </span>
            <span className="text-xs font-bold text-slate-600 sm:text-sm">
              ({question.answerReading})
            </span>
          </div>
          {question.aliases.length > 0 && (
            <p className="mt-0.5 text-[11px] font-medium text-slate-500">
              別解・略称：{question.aliases.join(' / ')}
            </p>
          )}
          <p className="mt-1.5 text-xs leading-relaxed text-slate-700">{question.explanation}</p>
          {stat && stat.attempts >= 2 && (
            <p className="mt-1.5 text-[10px] font-bold text-slate-500 tabular-nums">
              全体実績：正答率 {Math.round((stat.correctCount / stat.attempts) * 100)}% ・ 誤答率{' '}
              {Math.round((stat.wrongCount / stat.attempts) * 100)}%
              {stat.correctCount > 0
                ? ` ・ 平均正解 ${(stat.totalCorrectBuzzChar / stat.correctCount).toFixed(1)}文字`
                : ''}
              （{stat.attempts}回）
            </p>
          )}
        </div>
      )}

      {/* 中央 瞬間○×エフェクト */}
      {overlay && (
        <div
          aria-live="assertive"
          className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center bg-white/65 backdrop-blur-[1px]"
        >
          {overlay.type === 'correct' ? (
            <div className="flex h-24 w-24 items-center justify-center rounded-full border-[9px] border-emerald-500 bg-emerald-50/80 shadow-lg sm:h-28 sm:w-28 sm:border-[10px]">
              <span className="sr-only">正解</span>
            </div>
          ) : overlay.type === 'through' ? (
            <div className="rounded-2xl bg-slate-800/90 px-5 py-3 text-lg font-black text-white shadow-lg">
              {overlay.label}
            </div>
          ) : (
            <div className="relative flex h-24 w-24 items-center justify-center sm:h-28 sm:w-28">
              <span className="absolute h-3 w-24 rotate-45 rounded-full bg-rose-500 shadow sm:w-28" />
              <span className="absolute h-3 w-24 -rotate-45 rounded-full bg-rose-500 shadow sm:w-28" />
              <span className="sr-only">不正解</span>
            </div>
          )}
          {overlay.type !== 'through' && (
            <span
              className={`mt-2 rounded-full px-3.5 py-1 text-xs font-black text-white shadow ${
                overlay.type === 'correct' ? 'bg-emerald-600' : 'bg-rose-600'
              }`}
            >
              {overlay.label}
            </span>
          )}
        </div>
      )}
    </section>
  );
};
