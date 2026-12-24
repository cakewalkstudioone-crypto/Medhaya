import React from 'react';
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

  // 複数人（最大6人：3列グリッド）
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
};
