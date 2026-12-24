import React, { useMemo, useState } from 'react';
import { PresetAvatar } from '../icons/PresetIcons';

export interface DisplayPlayer {
  uid: string;
  nickname: string;
  iconId: string;
  score: number;
  rating?: number;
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
      if (b.score !== a.score) return b.score - a.score;
      if (a.isMe && !b.isMe) return -1;
      if (!a.isMe && b.isMe) return 1;
      return a.nickname.localeCompare(b.nickname);
    });
    return byScore.map((p, idx) => ({ ...p, rank: idx + 1 }));
  }, [players]);

  if (mode === '1v1' && players.length === 2) {
    const [left, right] = players;
    return (
      <div className="grid grid-cols-2 gap-2 px-3 pt-2.5">
        {[left, right].map((player, idx) => {
          const isRight = idx === 1;
          const borderClass = player.isBuzzed
            ? 'border-amber-400 bg-amber-50 ring-2 ring-amber-300 scale-[1.02]'
            : player.isLocked
              ? 'border-slate-200 bg-slate-100 opacity-70'
              : 'border-slate-200 bg-white';

          return (
            <div
              key={player.uid}
              className={`relative flex items-center gap-2 rounded-2xl border-2 px-2.5 py-2 shadow-card transition-all duration-150 ${borderClass} ${
                isRight ? 'flex-row-reverse text-right' : ''
              }`}
            >
              <div className="relative shrink-0">
                <PresetAvatar
                  iconId={player.iconId}
                  size={40}
                  className={player.isBuzzed ? 'ring-2 ring-amber-400' : 'ring-1 ring-slate-200'}
                />
                {player.isLocked && (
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
                {player.rating !== undefined && (
                  <p className="text-[10px] font-bold text-slate-400 tabular-nums">
                    R {player.rating}
                  </p>
                )}
                {player.isBuzzed && (
                  <span className="mt-0.5 inline-block rounded bg-amber-400 px-1.5 py-0.5 text-[9px] font-black text-amber-950">
                    解答中
                  </span>
                )}
              </div>

              <div
                className={`flex h-10 min-w-[38px] shrink-0 items-center justify-center rounded-xl px-2 text-xl font-black tabular-nums ${
                  player.isBuzzed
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
      <div className={`grid ${colsClass} gap-1.5 px-3 pt-2`}>
        {players.map((player) => {
          const cardClass = player.isBuzzed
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
                <PresetAvatar iconId={player.iconId} size={30} />
                {player.isLocked && (
                  <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-rose-500 text-[9px] font-black text-white">
                    ×
                  </span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[11px] font-black leading-tight text-slate-800">
                  {player.nickname}
                </p>
                <p className="text-[10px] font-bold text-slate-400">
                  {player.isBuzzed ? (
                    <span className="text-amber-700">解答中</span>
                  ) : player.isOffline ? (
                    <span className="text-rose-500">切断</span>
                  ) : (
                    <span className="tabular-nums">pts</span>
                  )}
                </p>
              </div>
              <span
                className={`flex h-7 min-w-[26px] shrink-0 items-center justify-center rounded-lg px-1 text-sm font-black tabular-nums ${
                  player.isBuzzed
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
    <div className="px-3 pt-2">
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
              あなた：{myRanked.rank}位（{myRanked.score}pt）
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
          const chipClass = player.isBuzzed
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
              <span
                className={`rounded-md px-1.5 py-0.5 text-[11px] font-black tabular-nums ${
                  player.isBuzzed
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
                    p.isBuzzed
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
                    {p.isBuzzed && (
                      <span className="rounded bg-amber-400 px-1.5 py-0.5 text-[9px] font-black text-amber-950">
                        解答中
                      </span>
                    )}
                    {p.isLocked && (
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
