import React, { useState } from 'react';
import { splitQuestionWithTrigger } from '../../lib/panelGenerator';
import type { Question, RoundLog } from '../../types/quiz';
import { PresetAvatar } from '../icons/PresetIcons';

export interface ResultPlayerEntry {
  uid: string;
  nickname: string;
  iconId: string;
  score: number;
  isMe?: boolean;
  isCpu?: boolean;
  ratingBefore?: number;
  ratingDelta?: number;
}

interface ResultSummaryProps {
  modeLabel: string;
  headline: string;
  subHeadline?: string;
  outcomeType: 'win' | 'lose' | 'draw' | 'multi';
  players: readonly ResultPlayerEntry[];
  roundLogs: readonly RoundLog[];
  questionsMap: ReadonlyMap<string, Question>;
  myUid: string;
  currentStreak?: number;
  rematchLabel?: string;
  rematchDisabled?: boolean;
  onRematch: () => void;
  onGoHome: () => void;
}

export const ResultSummary: React.FC<ResultSummaryProps> = ({
  modeLabel,
  headline,
  subHeadline,
  outcomeType,
  players,
  roundLogs,
  questionsMap,
  myUid,
  currentStreak,
  rematchLabel = 'もう一度対戦',
  rematchDisabled = false,
  onRematch,
  onGoHome,
}) => {
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);

  const playerLookup = new Map<string, ResultPlayerEntry>();
  for (const p of players) {
    playerLookup.set(p.uid, p);
  }

  const sortedPlayers = [...players].sort((a, b) => b.score - a.score);
  const myEntry = players.find((p) => p.uid === myUid);

  const bannerClass =
    outcomeType === 'win'
      ? 'bg-emerald-600 text-white'
      : outcomeType === 'lose'
        ? 'bg-slate-700 text-white'
        : outcomeType === 'draw'
          ? 'bg-amber-500 text-amber-950'
          : 'bg-brand-600 text-white';

  return (
    <div className="flex flex-1 flex-col gap-3.5 p-4 pb-6">
      {/* 勝敗ヘッダーカード */}
      <section className={`rounded-2xl px-5 py-5 text-center shadow-card ${bannerClass}`}>
        <p className="text-xs font-bold opacity-85">{modeLabel}</p>
        <h2 className="mt-1 text-3xl font-black tracking-tight">{headline}</h2>
        {subHeadline && <p className="mt-1 text-xs font-bold opacity-90">{subHeadline}</p>}

        {myEntry && myEntry.ratingBefore !== undefined && myEntry.ratingDelta !== undefined && (
          <div className="mt-3 inline-flex items-center gap-2 rounded-full bg-black/15 px-4 py-1.5 text-sm font-black tabular-nums">
            <span>レート {myEntry.ratingBefore + myEntry.ratingDelta}</span>
            <span
              className={
                myEntry.ratingDelta > 0
                  ? 'text-amber-200'
                  : myEntry.ratingDelta < 0
                    ? 'text-rose-200'
                    : ''
              }
            >
              ({myEntry.ratingDelta >= 0 ? `+${myEntry.ratingDelta}` : myEntry.ratingDelta})
            </span>
            {currentStreak !== undefined && currentStreak >= 2 && (
              <span className="rounded bg-amber-400 px-1.5 py-0.5 text-[11px] text-amber-950">
                {currentStreak}連勝
              </span>
            )}
          </div>
        )}
      </section>

      {/* スコア・順位一覧 */}
      <section className="rounded-2xl bg-white p-3.5 shadow-card">
        <p className="text-xs font-bold text-slate-400">最終スコア</p>
        <ul className="mt-2 space-y-2">
          {sortedPlayers.map((p, idx) => (
            <li
              key={p.uid}
              className={`flex items-center justify-between rounded-xl px-3 py-2 ${
                p.isMe ? 'bg-brand-50 ring-1 ring-brand-200' : 'bg-slate-50'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-black tabular-nums ${
                    idx === 0
                      ? 'bg-amber-400 text-amber-950'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {idx + 1}
                </span>
                <PresetAvatar iconId={p.iconId} size={34} />
                <span className="truncate text-sm font-black text-slate-800">{p.nickname}</span>
              </div>
              <span className="text-lg font-black text-slate-800 tabular-nums">{p.score} pt</span>
            </li>
          ))}
        </ul>
      </section>

      {/* アクションボタン */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          disabled={rematchDisabled}
          onClick={onRematch}
          className="quiz-tap rounded-xl bg-brand-600 py-3.5 text-sm font-black text-white shadow-sm transition active:translate-y-0.5 active:bg-brand-700 disabled:opacity-50"
        >
          {rematchLabel}
        </button>
        <button
          type="button"
          onClick={onGoHome}
          className="quiz-tap rounded-xl border border-slate-300 bg-white py-3.5 text-sm font-black text-slate-700 shadow-sm transition active:bg-slate-50"
        >
          ホームへ戻る
        </button>
      </div>

      {/* 1問ごとの振り返り一覧 */}
      <section className="rounded-2xl bg-white p-3.5 shadow-card">
        <div className="flex items-center justify-between">
          <p className="text-xs font-bold text-slate-400">問題ごとの振り返り（タップで解説）</p>
          <span className="text-[11px] font-bold text-slate-400 tabular-nums">
            全 {roundLogs.length} 問
          </span>
        </div>

        <ul className="mt-2.5 space-y-2">
          {roundLogs.map((log, idx) => {
            const q = questionsMap.get(log.questionId);
            if (!q) return null;

            const isExpanded = expandedIndex === idx;
            const seg = splitQuestionWithTrigger(q.question, q.triggerWord);
            const myBuzz = log.buzzHistory.find((b) => b.uid === myUid);
            const winner = log.winnerUid ? playerLookup.get(log.winnerUid) : null;

            const statusBadge =
              log.winnerUid === myUid
                ? { text: '正解', cls: 'bg-emerald-100 text-emerald-700' }
                : myBuzz && myBuzz.result === 'wrong'
                  ? { text: '誤答', cls: 'bg-rose-100 text-rose-700' }
                  : myBuzz && myBuzz.result === 'timeout'
                    ? { text: '時間切れ', cls: 'bg-rose-100 text-rose-700' }
                    : log.winnerUid
                      ? { text: '押し負け', cls: 'bg-amber-100 text-amber-800' }
                      : { text: 'スルー', cls: 'bg-slate-100 text-slate-600' };

            return (
              <li
                key={`${log.questionId}-${idx}`}
                className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50/70"
              >
                <button
                  type="button"
                  onClick={() => setExpandedIndex(isExpanded ? null : idx)}
                  className="quiz-tap w-full p-3 text-left"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-black text-slate-500 tabular-nums">
                        Q.{idx + 1}
                      </span>
                      <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                        {q.category}
                      </span>
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-black ${statusBadge.cls}`}>
                        {statusBadge.text}
                      </span>
                    </div>
                    <span className="text-[11px] font-bold text-slate-400">
                      {isExpanded ? '▲' : '▼'}
                    </span>
                  </div>

                  <p className="mt-1.5 text-sm font-black text-slate-900">
                    {q.displayAnswer}
                    <span className="ml-1.5 text-xs font-bold text-slate-500">
                      ({q.answerReading})
                    </span>
                  </p>

                  {/* 誰が何文字目で押したか */}
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {log.buzzHistory.length === 0 ? (
                      <span className="text-[11px] font-medium text-slate-400">
                        押下なし（スルー）
                      </span>
                    ) : (
                      log.buzzHistory.map((b, bIdx) => {
                        const actor = playerLookup.get(b.uid);
                        const name = actor?.nickname ?? 'プレイヤー';
                        const resultMark =
                          b.result === 'correct' ? '○' : b.result === 'timeout' ? '時間切' : '×';
                        const pillClass =
                          b.result === 'correct'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200';
                        return (
                          <span
                            key={`${b.uid}-${bIdx}`}
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-bold tabular-nums ${pillClass}`}
                          >
                            {name}：{b.charIndex}文字目で押下（{resultMark}
                            {b.wrongAnswer ? `「${b.wrongAnswer}」` : ''}）
                          </span>
                        );
                      })
                    )}
                  </div>
                </button>

                {isExpanded && (
                  <div className="border-t border-slate-200 bg-white px-3 py-2.5 text-xs leading-relaxed text-slate-700">
                    <p className="font-medium text-slate-800">
                      {seg.found ? (
                        <>
                          {seg.before}
                          <mark className="rounded bg-amber-200 px-0.5 font-black text-slate-900">
                            {seg.trigger}
                          </mark>
                          {seg.after}
                        </>
                      ) : (
                        q.question
                      )}
                    </p>
                    {q.aliases.length > 0 && (
                      <p className="mt-1 text-[11px] text-slate-500">
                        別解・略称：{q.aliases.join(' / ')}
                      </p>
                    )}
                    <p className="mt-1.5 rounded-lg bg-slate-50 p-2 text-slate-700">
                      {q.explanation}
                    </p>
                    {winner && (
                      <p className="mt-1 text-[11px] font-bold text-slate-400">
                        正解者：{winner.nickname}
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
};
