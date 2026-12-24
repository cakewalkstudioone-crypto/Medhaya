import React from 'react';
import { splitQuestionWithTrigger } from '../../lib/panelGenerator';
import type { Question } from '../../types/quiz';

export type QuestionFeedbackOverlay = {
  type: 'correct' | 'wrong' | 'timeout' | 'through';
  label: string;
} | null;

interface QuestionCardProps {
  question: Question;
  questionNumber: number;
  totalQuestions: number;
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
  isSuddenDeath = false,
  visibleCharCount,
  isPausedByBuzz,
  showAnswer,
  roundOutcomeText,
  overlay,
  throughRemainingSec,
}) => {
  const allChars = Array.from(question.question);
  const clampedCount = Math.min(allChars.length, Math.max(0, visibleCharCount));
  const displayedText = showAnswer ? question.question : allChars.slice(0, clampedCount).join('');
  const isFullTextVisible = clampedCount >= allChars.length;

  const triggerSeg = showAnswer
    ? splitQuestionWithTrigger(question.question, question.triggerWord)
    : null;

  return (
    <section className="relative flex flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-card">
      {/* 上部バッジ行 */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`rounded-md px-2 py-0.5 text-xs font-black tabular-nums ${
              isSuddenDeath
                ? 'bg-rose-600 text-white'
                : 'bg-brand-600 text-white'
            }`}
          >
            {isSuddenDeath ? 'サドンデス' : `Q.${questionNumber} / ${totalQuestions}`}
          </span>
          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
            {question.category}
          </span>
          <span className="rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-700">
            {question.examType}
          </span>
        </div>

        {!showAnswer && isFullTextVisible && throughRemainingSec != null && (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-black text-slate-600 tabular-nums">
            残り {throughRemainingSec.toFixed(1)}s
          </span>
        )}
        {!showAnswer && isPausedByBuzz && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-black text-amber-800">
            STOP ({clampedCount}文字)
          </span>
        )}
      </div>

      {/* 問題文エリア */}
      <div className="mt-3 flex-1 overflow-y-auto">
        <p className="text-[17px] font-bold leading-[1.7] tracking-[0.01em] text-slate-800">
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
                <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse rounded-sm bg-brand-500 align-middle" />
              )}
            </>
          )}
        </p>
      </div>

      {/* ラウンド終了後：正解・解説コンパクト表示 */}
      {showAnswer && (
        <div className="mt-3 rounded-xl border border-brand-100 bg-brand-50/70 p-3">
          {roundOutcomeText && (
            <p className="mb-1 text-[11px] font-black text-brand-700">{roundOutcomeText}</p>
          )}
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-[11px] font-bold text-slate-500">正解</span>
            <span className="text-base font-black text-slate-900">{question.displayAnswer}</span>
            <span className="text-xs font-bold text-slate-500">({question.answerReading})</span>
          </div>
          {question.aliases.length > 0 && (
            <p className="mt-0.5 text-[11px] font-medium text-slate-500">
              別解・略称：{question.aliases.join(' / ')}
            </p>
          )}
          <p className="mt-1.5 text-xs leading-relaxed text-slate-700">{question.explanation}</p>
        </div>
      )}

      {/* 中央 瞬間○×エフェクト */}
      {overlay && (
        <div
          aria-live="assertive"
          className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center bg-white/65 backdrop-blur-[1px]"
        >
          {overlay.type === 'correct' ? (
            <div className="flex h-28 w-28 items-center justify-center rounded-full border-[10px] border-emerald-500 bg-emerald-50/80 shadow-lg">
              <span className="sr-only">正解</span>
            </div>
          ) : overlay.type === 'through' ? (
            <div className="rounded-2xl bg-slate-800/90 px-5 py-3 text-lg font-black text-white shadow-lg">
              {overlay.label}
            </div>
          ) : (
            <div className="relative flex h-28 w-28 items-center justify-center">
              <span className="absolute h-3 w-28 rotate-45 rounded-full bg-rose-500 shadow" />
              <span className="absolute h-3 w-28 -rotate-45 rounded-full bg-rose-500 shadow" />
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
