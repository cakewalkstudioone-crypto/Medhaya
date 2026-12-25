import React, { useMemo, useState } from 'react';
import { PresetAvatar } from '../icons/PresetIcons';

export interface DisplayPlayer {
  uid: string;
  nickname: string;
  iconId: string;
  score: number;
  rating?: number;
  /** 現在の累積ミス回数（誤答・時間切れ） */
  mistakes?: number;
  /** 失格となるミス上限（0または未指定なら非表示） */
  maxMistakes?: number;
  /** 失格済みフラグ */
  isDisqualified?: boolean;
  isMe?: boolean;
  isCpu?: boolean;
  isBuzzed: boolean;
  isLocked: boolean;
  isOffline?: boolean;
  lastBadge?: 'correct' | 'wrong' | 'timeout' | null;
}

interface PlayerBarProps {
  players: readonly DisplayPlayer[];
  mode: '1v1' | 'multi';
}

export const PlayerBar: React.FC<PlayerBarProps> = ({ players, mode }) => {
  const [showAllModal, setShowAllModal] = useState<boolean>(false);

  // 大人数（7人〜50人）向け：順位順・解答者優先のリスト
  const rankedPlayers = useMemo(() => {
    const byScore = [...players].sort((a, b) => {
      if (Boolean(a.isDisqualified) !== Boolean(b.isDisqualified)) {
        return a.isDisqualified ? 1 : -1;
      }
      if (b.score !== a.score) return b.score - a.score;
      if (a.isMe && !b.isMe) return -1;
      if (!a.isMe && b.isMe) return 1;
      return a.nickname.localeCompare(b.nickname);
    });
    return byScore.map((p, idx) => ({ ...p, rank: idx + 1 }));
  }, [players]);

  const renderMistakeBadge = (player: DisplayPlayer, compact = false) => {
    if (player.isDisqualified) {
      return (
        <span className="inline-flex items-center rounded bg-rose-600 px-1.5 py-0.5 text-[9px] font-black text-white">
          失格
        </span>
      );
    }
    if (!player.maxMistakes || player.maxMistakes <= 0) return null;
    const count = player.mistakes ?? 0;
    const isDanger = count >= player.maxMistakes - 1;
    return (
      <span
        className={`inline-flex items-center rounded px-1 py-0.5 font-black tabular-nums ${
          compact ? 'text-[9px]' : 'text-[10px]'
        } ${
          isDanger
            ? 'bg-rose-100 text-rose-700'
            : count > 0
              ? 'bg-amber-100 text-amber-800'
              : 'bg-slate-100 text-slate-500'
        }`}
      >
        ×{count}/{player.maxMistakes}
      </span>
    );
  };

  if (mode === '1v1' && players.length === 2) {
    const [left, right] = players;
    return (
      <div className="grid shrink-0 grid-cols-2 gap-2 px-3 pt-2">
        {[left, right].map((player, idx) => {
          const isRight = idx === 1;
          const borderClass = player.isDisqualified
            ? 'border-rose-300 bg-rose-50/70 opacity-75'
            : player.isBuzzed
              ? 'border-amber-400 bg-amber-50 ring-2 ring-amber-300 scale-[1.02]'
              : player.isLocked
                ? 'border-slate-200 bg-slate-100 opacity-70'
                : 'border-slate-200 bg-white';

          return (
            <div
              key={player.uid}
              className={`relative flex items-center gap-2 rounded-2xl border-2 px-2.5 py-1.5 shadow-card transition-all duration-150 sm:py-2 ${borderClass} ${
                isRight ? 'flex-row-reverse text-right' : ''
              }`}
            >
              <div className="relative shrink-0">
                <PresetAvatar
                  iconId={player.iconId}
                  size={38}
                  className={player.isBuzzed ? 'ring-2 ring-amber-400' : 'ring-1 ring-slate-200'}
                />
                {(player.isLocked || player.isDisqualified) && (
                  <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-rose-500 text-[10px] font-black text-white shadow">
                    ×
                  </span>
                )}
                {player.isOffline && (
                  <span className="absolute -top-1 -right-1 rounded-full bg-slate-700 px-1 text-[9px] font-bold text-white">
                    切断
                  </span>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className={`flex items-center gap-1 ${isRight ? 'justify-end' : ''}`}>
                  <p className="truncate text-xs font-black text-slate-800">{player.nickname}</p>
                </div>
                <div
                  className={`mt-0.5 flex flex-wrap items-center gap-1 ${
                    isRight ? 'justify-end' : ''
                  }`}
                >
                  {player.rating !== undefined && (
                    <span className="text-[10px] font-bold text-slate-400 tabular-nums">
                      R {player.rating}
                    </span>
                  )}
                  {renderMistakeBadge(player)}
                  {player.isBuzzed && (
                    <span className="inline-block rounded bg-amber-400 px-1.5 py-0.5 text-[9px] font-black text-amber-950">
                      解答中
                    </span>
                  )}
                </div>
              </div>

              <div
                className={`flex h-9 min-w-[36px] shrink-0 items-center justify-center rounded-xl px-2 text-lg font-black tabular-nums sm:h-10 sm:min-w-[38px] sm:text-xl ${
                  player.isDisqualified
                    ? 'bg-rose-500 text-white'
                    : player.isBuzzed
                      ? 'bg-amber-400 text-amber-950'
                      : player.isMe
                        ? 'bg-brand-600 text-white'
                        : 'bg-slate-800 text-white'
                }`}
              >
                {player.score}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  // 複数人（6人以下：2〜3列グリッド）
  if (players.length <= 6) {
    const colsClass = players.length <= 2 ? 'grid-cols-2' : 'grid-cols-3';

    return (
      <div className={`grid shrink-0 ${colsClass} gap-1.5 px-3 pt-2`}>
        {players.map((player) => {
          const cardClass = player.isDisqualified
            ? 'border-rose-300 bg-rose-50/70 opacity-70'
            : player.isBuzzed
              ? 'border-amber-400 bg-amber-50 ring-2 ring-amber-300 scale-[1.03] z-10'
              : player.isLocked
                ? 'border-slate-200 bg-slate-100 opacity-65'
                : player.isMe
                  ? 'border-brand-300 bg-white'
                  : 'border-slate-200 bg-white';

          return (
            <div
              key={player.uid}
              className={`relative flex items-center gap-1.5 rounded-xl border-2 px-2 py-1.5 shadow-sm transition-all duration-150 ${cardClass}`}
            >
              <div className="relative shrink-0">
                <PresetAvatar iconId={player.iconId} size={28} />
                {(player.isLocked || player.isDisqualified) && (
                  <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-rose-500 text-[9px] font-black text-white">
                    ×
                  </span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[11px] font-black leading-tight text-slate-800">
                  {player.nickname}
                </p>
                <div className="mt-0.5 flex items-center gap-1 text-[10px] font-bold text-slate-400">
                  {player.isDisqualified ? (
                    <span className="text-rose-600">失格</span>
                  ) : player.isBuzzed ? (
                    <span className="text-amber-700">解答中</span>
                  ) : player.isOffline ? (
                    <span className="text-rose-500">切断</span>
                  ) : player.maxMistakes && player.maxMistakes > 0 ? (
                    renderMistakeBadge(player, true)
                  ) : (
                    <span className="tabular-nums">pts</span>
                  )}
                </div>
              </div>
              <span
                className={`flex h-7 min-w-[26px] shrink-0 items-center justify-center rounded-lg px-1 text-sm font-black tabular-nums ${
                  player.isDisqualified
                    ? 'bg-rose-500 text-white'
                    : player.isBuzzed
                      ? 'bg-amber-400 text-amber-950'
                      : player.isMe
                        ? 'bg-brand-600 text-white'
                        : 'bg-slate-700 text-white'
                }`}
              >
                {player.score}
              </span>
            </div>
          );
        })}
      </div>
    );
  }

  // 大人数（7人〜50人）：問題文を圧迫しない省スペースバー＋横スクロール順位ストリップ
  const activeBuzzer = rankedPlayers.find((p) => p.isBuzzed);
  const myRanked = rankedPlayers.find((p) => p.isMe);

  // 横スクロールの先頭に「解答中」「自分」を優先しつつ順位順に表示
  const stripPlayers = [...rankedPlayers].sort((a, b) => {
    if (a.isBuzzed && !b.isBuzzed) return -1;
    if (!a.isBuzzed && b.isBuzzed) return 1;
    return a.rank - b.rank;
  });

  return (
    <div className="shrink-0 px-3 pt-2">
      {/* 上段：人数・自分順位・解答中通知・全員一覧ボタン */}
      <div className="flex items-center justify-between gap-2 rounded-xl bg-white px-2.5 py-1.5 shadow-sm ring-1 ring-slate-200">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="shrink-0 rounded-md bg-slate-800 px-1.5 py-0.5 text-[10px] font-black text-white tabular-nums">
            {players.length}人対戦
          </span>
          {activeBuzzer ? (
            <span className="truncate rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-black text-amber-900">
              解答中：{activeBuzzer.nickname}
            </span>
          ) : myRanked ? (
            <span className="truncate text-[11px] font-black text-slate-700 tabular-nums">
              あなた：{myRanked.rank}位（{myRanked.score}pt
              {myRanked.maxMistakes && myRanked.maxMistakes > 0
                ? `・×${myRanked.mistakes ?? 0}/${myRanked.maxMistakes}`
                : ''}
              ）
            </span>
          ) : null}
        </div>

        <button
          type="button"
          onClick={() => setShowAllModal(true)}
          className="quiz-tap shrink-0 rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-black text-slate-700 active:bg-slate-200"
        >
          全員を見る
        </button>
      </div>

      {/* 下段：横スクロールの順位チップ */}
      <div className="mt-1.5 flex gap-1.5 overflow-x-auto pb-0.5">
        {stripPlayers.map((player) => {
          const chipClass = player.isDisqualified
            ? 'border-rose-300 bg-rose-50/70 opacity-70'
            : player.isBuzzed
              ? 'border-amber-400 bg-amber-50 ring-1 ring-amber-300'
              : player.isLocked
                ? 'border-slate-200 bg-slate-100 opacity-65'
                : player.isMe
                  ? 'border-brand-400 bg-brand-50/60'
                  : 'border-slate-200 bg-white';

          return (
            <div
              key={player.uid}
              className={`flex shrink-0 items-center gap-1.5 rounded-xl border px-2 py-1 shadow-sm ${chipClass}`}
            >
              <span className="text-[10px] font-black text-slate-400 tabular-nums">
                {player.rank}
              </span>
              <PresetAvatar iconId={player.iconId} size={22} />
              <span className="max-w-[72px] truncate text-[11px] font-black text-slate-800">
                {player.nickname}
              </span>
              {renderMistakeBadge(player, true)}
              <span
                className={`rounded-md px-1.5 py-0.5 text-[11px] font-black tabular-nums ${
                  player.isDisqualified
                    ? 'bg-rose-500 text-white'
                    : player.isBuzzed
                      ? 'bg-amber-400 text-amber-950'
                      : player.isMe
                        ? 'bg-brand-600 text-white'
                        : 'bg-slate-700 text-white'
                }`}
              >
                {player.score}
              </span>
            </div>
          );
        })}
      </div>

      {/* 全員スコア一覧モーダル（50人対応） */}
      {showAllModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-3 backdrop-blur-[1px]"
          onClick={() => setShowAllModal(false)}
        >
          <div
            className="flex max-h-[75dvh] w-full max-w-[448px] flex-col rounded-2xl bg-white p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h2 className="text-sm font-black text-slate-800">
                参加者スコア一覧（{players.length}人）
              </h2>
              <button
                type="button"
                onClick={() => setShowAllModal(false)}
                className="quiz-tap rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600"
              >
                閉じる
              </button>
            </div>

            <ul className="mt-2.5 space-y-1.5 overflow-y-auto pr-1">
              {rankedPlayers.map((p) => (
                <li
                  key={p.uid}
                  className={`flex items-center justify-between rounded-xl px-2.5 py-2 ${
                    p.isDisqualified
                      ? 'bg-rose-50/70 opacity-75'
                      : p.isBuzzed
                        ? 'bg-amber-50 ring-1 ring-amber-300'
                        : p.isMe
                          ? 'bg-brand-50 ring-1 ring-brand-200'
                          : 'bg-slate-50'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="w-6 text-center text-xs font-black text-slate-400 tabular-nums">
                      {p.rank}
                    </span>
                    <PresetAvatar iconId={p.iconId} size={28} />
                    <span className="truncate text-xs font-black text-slate-800">
                      {p.nickname}
                    </span>
                    {renderMistakeBadge(p, true)}
                    {p.isBuzzed && (
                      <span className="rounded bg-amber-400 px-1.5 py-0.5 text-[9px] font-black text-amber-950">
                        解答中
                      </span>
                    )}
                    {p.isLocked && !p.isDisqualified && (
                      <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[9px] font-black text-rose-700">
                        ロック
                      </span>
                    )}
                    {p.isOffline && (
                      <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[9px] font-bold text-slate-600">
                        切断
                      </span>
                    )}
                  </div>
                  <span className="text-sm font-black text-slate-800 tabular-nums">
                    {p.score} pt
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};
