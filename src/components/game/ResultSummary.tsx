import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { evaluateQuestionBadge, useQuestionStats } from '../../lib/answerLogs';
import {
  fetchFollowSummary,
  followUser,
  unfollowUser,
} from '../../lib/followService';
import {
  evaluateGodBuzz,
  splitQuestionWithTrigger,
  type GodBuzzEvaluation,
} from '../../lib/panelGenerator';
import { submitQuestionReport } from '../../lib/questionReports';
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

interface GodBuzzHighlight {
  roundIndex: number;
  question: Question;
  charIndex: number;
  evaluation: GodBuzzEvaluation;
}

function isViewableOtherPlayer(p: ResultPlayerEntry, myUid: string): boolean {
  return !p.isMe && !p.isCpu && p.uid !== myUid && p.uid !== 'cpu';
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
  const navigate = useNavigate();
  const questionStats = useQuestionStats();
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);
  const [reportedQuestionIds, setReportedQuestionIds] = useState<Set<string>>(() => new Set());
  const [reportingQuestionId, setReportingQuestionId] = useState<string | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);

  // 対戦相手のフォロー状態
  const [followingSet, setFollowingSet] = useState<Set<string>>(() => new Set());
  const [followLoaded, setFollowLoaded] = useState<boolean>(false);
  const [togglingUid, setTogglingUid] = useState<string | null>(null);

  const hasOtherHumanPlayers = useMemo(
    () => players.some((p) => isViewableOtherPlayer(p, myUid)),
    [myUid, players],
  );

  useEffect(() => {
    if (!hasOtherHumanPlayers || !myUid) return;
    let cancelled = false;
    void fetchFollowSummary(myUid)
      .then((summary) => {
        if (cancelled) return;
        setFollowingSet(new Set(summary.followingUids));
        setFollowLoaded(true);
      })
      .catch((err) => {
        console.warn('[MedHaya] フォロー状態の取得に失敗しました:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [hasOtherHumanPlayers, myUid]);

  const handleToggleFollow = async (targetUid: string) => {
    if (!myUid || togglingUid === targetUid) return;
    setTogglingUid(targetUid);
    const currentlyFollowing = followingSet.has(targetUid);
    try {
      if (currentlyFollowing) {
        await unfollowUser(myUid, targetUid);
        setFollowingSet((prev) => {
          const next = new Set(prev);
          next.delete(targetUid);
          return next;
        });
      } else {
        await followUser(myUid, targetUid);
        setFollowingSet((prev) => {
          const next = new Set(prev);
          next.add(targetUid);
          return next;
        });
      }
    } catch (err) {
      console.warn('[MedHaya] リザルトからのフォロー更新エラー:', err);
    } finally {
      setTogglingUid(null);
    }
  };

  const playerLookup = useMemo(() => {
    const map = new Map<string, ResultPlayerEntry>();
    for (const p of players) {
      map.set(p.uid, p);
    }
    return map;
  }, [players]);

  const sortedPlayers = useMemo(
    () => [...players].sort((a, b) => b.score - a.score),
    [players],
  );
  const myEntry = players.find((p) => p.uid === myUid);

  // この試合で自分が達成した「神押し」一覧を抽出
  const myGodBuzzes = useMemo<GodBuzzHighlight[]>(() => {
    const highlights: GodBuzzHighlight[] = [];
    roundLogs.forEach((log, roundIndex) => {
      const q = questionsMap.get(log.questionId);
      if (!q) return;
      const myCorrect = log.buzzHistory.find(
        (b) => b.uid === myUid && b.result === 'correct',
      );
      if (!myCorrect) return;
      const evaluation = evaluateGodBuzz(q, myCorrect.charIndex);
      if (evaluation.isGodBuzz) {
        highlights.push({
          roundIndex,
          question: q,
          charIndex: myCorrect.charIndex,
          evaluation,
        });
      }
    });
    return highlights;
  }, [myUid, questionsMap, roundLogs]);

  const handleOneTapReport = async (question: Question) => {
    if (reportedQuestionIds.has(question.id) || reportingQuestionId === question.id) return;
    setReportingQuestionId(question.id);
    setReportError(null);
    try {
      await submitQuestionReport({
        question,
        reporterUid: myUid,
        reporterNickname: myEntry?.nickname ?? 'プレイヤー',
        reason: 'typo_or_alias',
      });
      setReportedQuestionIds((prev) => {
        const next = new Set(prev);
        next.add(question.id);
        return next;
      });
    } catch (err) {
      console.warn('[MedHaya] 誤植・別解報告の送信に失敗しました:', err);
      setReportError('報告の送信に失敗しました。通信環境またはFirestoreルールをご確認ください。');
    } finally {
      setReportingQuestionId(null);
    }
  };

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

        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          {myEntry && myEntry.ratingBefore !== undefined && myEntry.ratingDelta !== undefined && (
            <div className="inline-flex items-center gap-2 rounded-full bg-black/15 px-4 py-1.5 text-sm font-black tabular-nums">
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

          {myGodBuzzes.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-amber-300 via-yellow-200 to-amber-300 px-3.5 py-1.5 text-xs font-black text-amber-950 shadow-sm ring-2 ring-white/40">
              <span>⚡</span>
              <span>
                {myGodBuzzes.length === 1
                  ? '神押し達成！'
                  : `神押し ×${myGodBuzzes.length}`}
              </span>
            </span>
          )}
        </div>
      </section>

      {/* スコア・順位一覧 */}
      <section className="rounded-2xl bg-white p-3.5 shadow-card">
        <div className="flex items-center justify-between">
          <p className="text-xs font-bold text-slate-400">最終スコア</p>
          {hasOtherHumanPlayers && (
            <span className="text-[10px] font-bold text-slate-400">
              相手をタップでプロフィール
            </span>
          )}
        </div>
        <ul className="mt-2 space-y-2">
          {sortedPlayers.map((p, idx) => {
            const canViewProfile = isViewableOtherPlayer(p, myUid);
            const isFollowing = followingSet.has(p.uid);
            const isToggling = togglingUid === p.uid;

            return (
              <li
                key={p.uid}
                className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 ${
                  p.isMe ? 'bg-brand-50 ring-1 ring-brand-200' : 'bg-slate-50'
                }`}
              >
                {canViewProfile ? (
                  <button
                    type="button"
                    onClick={() => navigate(`/user/${p.uid}`)}
                    className="quiz-tap flex min-w-0 flex-1 items-center gap-2.5 text-left active:opacity-75"
                  >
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
                    <div className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-black text-slate-800">
                        {p.nickname}
                      </span>
                      <span className="text-[10px] font-bold text-brand-600">
                        プロフィール ›
                      </span>
                    </div>
                  </button>
                ) : (
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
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
                    <span className="truncate text-sm font-black text-slate-800">
                      {p.nickname}
                    </span>
                  </div>
                )}

                <div className="flex shrink-0 items-center gap-2">
                  {canViewProfile && followLoaded && (
                    <button
                      type="button"
                      disabled={isToggling}
                      onClick={() => void handleToggleFollow(p.uid)}
                      className={`quiz-tap rounded-lg px-2.5 py-1 text-[11px] font-black transition disabled:opacity-60 ${
                        isFollowing
                          ? 'border border-slate-300 bg-white text-slate-600 active:bg-slate-100'
                          : 'bg-brand-600 text-white active:bg-brand-700'
                      }`}
                    >
                      {isToggling ? '...' : isFollowing ? 'フォロー中' : 'フォロー'}
                    </button>
                  )}
                  <span className="text-lg font-black text-slate-800 tabular-nums">
                    {p.score} pt
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {/* 神押しハイライト（1回以上達成した場合のみ表示） */}
      {myGodBuzzes.length > 0 && (
        <section className="rounded-2xl border border-amber-300/90 bg-gradient-to-br from-amber-50 via-yellow-50/70 to-orange-50/60 p-3.5 shadow-card">
          <div className="flex items-center justify-between">
            <p className="flex items-center gap-1 text-xs font-black text-amber-900">
              <span>⚡</span>
              <span>今試合の神押しハイライト</span>
            </p>
            <span className="rounded-full bg-amber-200/80 px-2 py-0.5 text-[10px] font-black text-amber-950 tabular-nums">
              {myGodBuzzes.length} 問
            </span>
          </div>
          <ul className="mt-2 space-y-1.5">
            {myGodBuzzes.map((item) => (
              <li key={`${item.question.id}-${item.roundIndex}`}>
                <button
                  type="button"
                  onClick={() => setExpandedIndex(item.roundIndex)}
                  className="quiz-tap flex w-full items-center justify-between gap-2 rounded-xl border border-amber-200/90 bg-white/90 px-3 py-2 text-left transition active:bg-amber-100/60"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-black text-amber-700 tabular-nums">
                        Q.{item.roundIndex + 1}
                      </span>
                      <span className="rounded bg-amber-400/90 px-1.5 py-0.5 text-[10px] font-black text-amber-950">
                        {item.evaluation.label}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs font-black text-slate-900">
                      {item.question.displayAnswer}
                    </p>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <p className="text-xs font-black text-amber-800">{item.charIndex}文字目</p>
                    {item.evaluation.triggerEndChar !== null && (
                      <p className="text-[10px] font-bold text-slate-500">
                        確定 {item.evaluation.triggerEndChar}文字目
                      </p>
                    )}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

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

        {reportError && (
          <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700">
            {reportError}
          </p>
        )}

        <ul className="mt-2.5 space-y-2">
          {roundLogs.map((log, idx) => {
            const q = questionsMap.get(log.questionId);
            if (!q) return null;

            const isExpanded = expandedIndex === idx;
            const seg = splitQuestionWithTrigger(q.question, q.triggerWord);
            const myBuzz = log.buzzHistory.find((b) => b.uid === myUid);
            const myGodEval =
              myBuzz && myBuzz.result === 'correct'
                ? evaluateGodBuzz(q, myBuzz.charIndex)
                : null;
            const isMyGodBuzz = Boolean(myGodEval?.isGodBuzz);
            const winner = log.winnerUid ? playerLookup.get(log.winnerUid) : null;
            const stat = questionStats.get(q.id);
            const difficultyBadge = evaluateQuestionBadge(stat);
            const isReported = reportedQuestionIds.has(q.id);
            const isReporting = reportingQuestionId === q.id;

            const godBuzzEntries = log.buzzHistory
              .filter((b) => b.result === 'correct')
              .map((b) => ({
                entry: b,
                evaluation: evaluateGodBuzz(q, b.charIndex),
              }))
              .filter((item) => item.evaluation.isGodBuzz);

            const statusBadge =
              log.winnerUid === myUid || myBuzz?.result === 'correct'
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
                className={`overflow-hidden rounded-xl border ${
                  isMyGodBuzz
                    ? 'border-amber-300 bg-amber-50/45'
                    : 'border-slate-200 bg-slate-50/70'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setExpandedIndex(isExpanded ? null : idx)}
                  className="quiz-tap w-full p-3 pb-2 text-left"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-black text-slate-500 tabular-nums">
                        Q.{idx + 1}
                      </span>
                      <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                        {q.category}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-black ${statusBadge.cls}`}
                      >
                        {statusBadge.text}
                      </span>
                      {difficultyBadge && (
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-black ${difficultyBadge.badgeClass}`}
                        >
                          {difficultyBadge.type === 'tricky' ? '⚠ ' : '🔥 '}
                          {difficultyBadge.label}
                        </span>
                      )}
                      {isMyGodBuzz && myGodEval?.label && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-gradient-to-r from-amber-400 to-yellow-300 px-1.5 py-0.5 text-[10px] font-black text-amber-950 shadow-xs">
                          <span>⚡</span>
                          <span>{myGodEval.label}</span>
                        </span>
                      )}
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
                        const godEval =
                          b.result === 'correct' ? evaluateGodBuzz(q, b.charIndex) : null;
                        const isGod = Boolean(godEval?.isGodBuzz);
                        const resultMark =
                          b.result === 'correct' ? '○' : b.result === 'timeout' ? '時間切' : '×';
                        const pillClass = isGod
                          ? 'border-amber-300 bg-gradient-to-r from-amber-50 to-yellow-50 text-amber-900'
                          : b.result === 'correct'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200';
                        return (
                          <span
                            key={`${b.uid}-${bIdx}`}
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-bold tabular-nums ${pillClass}`}
                          >
                            {isGod ? '⚡' : ''}
                            {name}：{b.charIndex}文字目で{isGod ? '神押し' : '押下'}（{resultMark}
                            {b.wrongAnswer ? `「${b.wrongAnswer}」` : ''}）
                          </span>
                        );
                      })
                    )}
                  </div>
                </button>

                {/* 1タップ「誤植・別解かも」報告バー */}
                <div className="flex items-center justify-between gap-2 px-3 pb-2.5">
                  <span className="text-[10px] font-medium text-slate-400 tabular-nums">
                    {stat && stat.attempts >= 2
                      ? `全体正答率 ${Math.round((stat.correctCount / stat.attempts) * 100)}%（${stat.attempts}回）`
                      : `ID: ${q.id}`}
                  </span>
                  <button
                    type="button"
                    disabled={isReported || isReporting}
                    onClick={() => void handleOneTapReport(q)}
                    className={`quiz-tap rounded-lg border px-2.5 py-1 text-[10px] font-bold transition ${
                      isReported
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-slate-200 bg-white text-slate-500 active:bg-slate-100'
                    }`}
                  >
                    {isReported
                      ? '✓ 報告済み'
                      : isReporting
                        ? '送信中...'
                        : '⚑ 誤植・別解かも'}
                  </button>
                </div>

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

                    {godBuzzEntries.length > 0 && (
                      <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-bold text-amber-900">
                        {godBuzzEntries.map(({ entry, evaluation }, gIdx) => {
                          const actorName =
                            playerLookup.get(entry.uid)?.nickname ?? 'プレイヤー';
                          const triggerDetail =
                            evaluation.triggerFound &&
                            evaluation.triggerStartChar !== null &&
                            evaluation.triggerEndChar !== null
                              ? `確定ワード「${q.triggerWord}」（${evaluation.triggerStartChar}〜${evaluation.triggerEndChar}文字目）に対し、`
                              : '';
                          return (
                            <p key={`${entry.uid}-${gIdx}`}>
                              ⚡ {actorName}：{triggerDetail}
                              {entry.charIndex}文字目で{evaluation.label}！
                            </p>
                          );
                        })}
                      </div>
                    )}

                    {q.aliases.length > 0 && (
                      <p className="mt-1.5 text-[11px] text-slate-500">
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
