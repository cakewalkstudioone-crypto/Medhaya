import React, { useCallback, useEffect, useState } from 'react';
import { BuzzerAndPanel } from '../game/BuzzerAndPanel';
import { CHAR_TIME_LIMIT_MS } from '../../lib/gameConfig';
import { evaluatePanelInput, splitQuestionWithTrigger } from '../../lib/panelGenerator';
import { soundManager } from '../../lib/soundManager';
import type { Question } from '../../types/quiz';

interface RevengeModalProps {
  question: Question;
  onMastered: (questionId: string) => Promise<void>;
  onClose: () => void;
}

type RevengePhase = 'answering' | 'correct' | 'wrong' | 'timeout';

export const RevengeModal: React.FC<RevengeModalProps> = ({
  question,
  onMastered,
  onClose,
}) => {
  const [phase, setPhase] = useState<RevengePhase>('answering');
  const [typedPrefix, setTypedPrefix] = useState<string>('');
  const [charDeadlineAt, setCharDeadlineAt] = useState<number | null>(
    () => Date.now() + CHAR_TIME_LIMIT_MS,
  );
  const [wrongAnswerText, setWrongAnswerText] = useState<string>('');
  const [attemptSeed, setAttemptSeed] = useState<string>(() => `${question.id}-${Date.now()}`);
  const [masterSaving, setMasterSaving] = useState<boolean>(false);
  const [masterSaved, setMasterSaved] = useState<boolean>(false);

  useEffect(() => {
    soundManager.unlock();
    soundManager.play('buzz');
  }, []);

  const handleRestart = useCallback(() => {
    soundManager.unlock();
    soundManager.play('buzz');
    setPhase('answering');
    setTypedPrefix('');
    setWrongAnswerText('');
    setMasterSaved(false);
    setAttemptSeed(`${question.id}-${Date.now()}`);
    setCharDeadlineAt(Date.now() + CHAR_TIME_LIMIT_MS);
  }, [question.id]);

  const handleTapChar = useCallback(
    (char: string, expectedCharIndex: number) => {
      if (phase !== 'answering') return;
      if (Array.from(typedPrefix).length !== expectedCharIndex) return;

      const evalRes = evaluatePanelInput(question, typedPrefix, char);
      if (evalRes.status === 'continue') {
        soundManager.play('tap');
        setTypedPrefix(evalRes.nextPrefix);
        setCharDeadlineAt(Date.now() + CHAR_TIME_LIMIT_MS);
        return;
      }

      if (evalRes.status === 'correct') {
        soundManager.play('correct');
        setTypedPrefix(question.answerReading);
        setCharDeadlineAt(null);
        setPhase('correct');

        setMasterSaving(true);
        void onMastered(question.id)
          .then(() => {
            setMasterSaved(true);
          })
          .catch((err) => {
            console.warn('[MedHaya] 克服済み更新に失敗しました:', err);
          })
          .finally(() => {
            setMasterSaving(false);
          });
        return;
      }

      // 復習モードでも1文字目のミスから即座に不正解
      soundManager.play('wrong');
      setCharDeadlineAt(null);
      setWrongAnswerText(evalRes.wrongAnswer);
      setPhase('wrong');
    },
    [onMastered, phase, question, typedPrefix],
  );

  const handleTimeout = useCallback(() => {
    if (phase !== 'answering') return;
    soundManager.play('wrong');
    setCharDeadlineAt(null);
    setPhase('timeout');
  }, [phase]);

  const seg = splitQuestionWithTrigger(question.question, question.triggerWord);
  const isFinished = phase !== 'answering';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="単問リベンジ復習"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-[2px]"
    >
      <div className="flex max-h-[92dvh] w-full max-w-[448px] flex-col overflow-hidden rounded-2xl bg-slate-100 shadow-2xl">
        {/* モーダルヘッダー */}
        <div className="flex items-center justify-between bg-brand-600 px-4 py-3 text-white">
          <div className="flex items-center gap-2">
            <span className="rounded bg-amber-400 px-2 py-0.5 text-[11px] font-black text-amber-950">
              リベンジ
            </span>
            <span className="text-sm font-black">{question.category}</span>
            <span className="text-xs font-bold text-blue-100">{question.examType}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="quiz-tap rounded-lg bg-white/15 px-2.5 py-1 text-xs font-bold text-white active:bg-white/25"
          >
            閉じる
          </button>
        </div>

        {/* コンテンツ */}
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3.5">
          {/* 問題文カード */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-card">
            <p className="text-[15px] font-bold leading-relaxed text-slate-800">
              {isFinished && seg.found ? (
                <>
                  {seg.before}
                  <mark className="rounded bg-amber-200 px-0.5 font-black text-slate-900">
                    {seg.trigger}
                  </mark>
                  {seg.after}
                </>
              ) : (
                question.question
              )}
            </p>

            {isFinished && (
              <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                {phase === 'correct' && (
                  <p className="mb-1.5 text-xs font-black text-emerald-700">
                    ○ 正解！{' '}
                    {masterSaving
                      ? '克服済みへ更新中...'
                      : masterSaved
                        ? '自動で「克服済み」にしました'
                        : ''}
                  </p>
                )}
                {phase === 'wrong' && (
                  <p className="mb-1.5 text-xs font-black text-rose-600">
                    × 不正解（入力：「{wrongAnswerText}」）
                  </p>
                )}
                {phase === 'timeout' && (
                  <p className="mb-1.5 text-xs font-black text-rose-600">
                    × 時間切れ（1文字5秒オーバー）
                  </p>
                )}

                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-[11px] font-bold text-slate-500">正解</span>
                  <span className="text-base font-black text-slate-900">
                    {question.displayAnswer}
                  </span>
                  <span className="text-xs font-bold text-slate-500">
                    ({question.answerReading})
                  </span>
                </div>
                {question.aliases.length > 0 && (
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    別解・略称：{question.aliases.join(' / ')}
                  </p>
                )}
                <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                  {question.explanation}
                </p>
              </div>
            )}
          </div>

          {/* パネル入力または終了アクション */}
          {phase === 'answering' ? (
            <BuzzerAndPanel
              mode="my_answering"
              question={question}
              typedPrefix={typedPrefix}
              charDeadlineAt={charDeadlineAt}
              panelSeed={attemptSeed}
              onBuzz={() => undefined}
              onTapChar={handleTapChar}
              onCharTimeout={handleTimeout}
            />
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleRestart}
                className="quiz-tap rounded-xl bg-amber-400 py-3 text-sm font-black text-amber-950 shadow-sm transition active:translate-y-0.5"
              >
                もう一度挑戦
              </button>
              <button
                type="button"
                onClick={onClose}
                className="quiz-tap rounded-xl bg-brand-600 py-3 text-sm font-black text-white shadow-sm transition active:bg-brand-700"
              >
                一覧へ戻る
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
