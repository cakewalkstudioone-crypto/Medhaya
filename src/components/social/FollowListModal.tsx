import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  fetchPublicProfilesByUids,
  fetchTopRatedUsers,
  searchUsers,
} from '../../lib/followService';
import { getRankByRating } from '../../lib/gameConfig';
import {
  subscribePresencesByUids,
  type PresenceRecord,
} from '../../lib/presenceService';
import type { PublicUserProfile } from '../../types/quiz';
import { PresetAvatar } from '../icons/PresetIcons';

export type SocialModalMode = 'following' | 'followers' | 'search';

interface FollowListModalProps {
  open: boolean;
  initialMode: SocialModalMode;
  allowSearch?: boolean;
  myUid: string;
  followingUids: string[];
  followerUids: string[];
  onClose: () => void;
}

export const FollowListModal: React.FC<FollowListModalProps> = ({
  open,
  initialMode,
  allowSearch = false,
  myUid,
  followingUids,
  followerUids,
  onClose,
}) => {
  const navigate = useNavigate();
  const [mode, setMode] = useState<SocialModalMode>(initialMode);
  const [loading, setLoading] = useState<boolean>(false);
  const [users, setUsers] = useState<PublicUserProfile[]>([]);
  const [searchInput, setSearchInput] = useState<string>('');
  const [searchExecuted, setSearchExecuted] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [presenceMap, setPresenceMap] = useState<Record<string, PresenceRecord>>({});

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setSearchInput('');
      setSearchExecuted(false);
      setErrorMsg(null);
    }
  }, [initialMode, open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    const load = async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        if (mode === 'following') {
          const list = await fetchPublicProfilesByUids(followingUids);
          if (!cancelled) setUsers(list);
        } else if (mode === 'followers') {
          const list = await fetchPublicProfilesByUids(followerUids);
          if (!cancelled) setUsers(list);
        } else {
          const list = await fetchTopRatedUsers(myUid, 15);
          if (!cancelled) setUsers(list);
        }
      } catch {
        if (!cancelled) {
          setUsers([]);
          setErrorMsg('ユーザー一覧の読み込みに失敗しました。');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [followerUids, followingUids, mode, myUid, open]);

  useEffect(() => {
    if (!open || users.length === 0) {
      setPresenceMap({});
      return;
    }
    return subscribePresencesByUids(
      users.map((u) => u.uid),
      setPresenceMap,
    );
  }, [open, users]);

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchInput.trim();
    setLoading(true);
    setErrorMsg(null);
    try {
      if (!trimmed) {
        setSearchExecuted(false);
        const top = await fetchTopRatedUsers(myUid, 15);
        setUsers(top);
      } else {
        setSearchExecuted(true);
        const found = await searchUsers(trimmed, myUid, 20);
        setUsers(found);
      }
    } catch {
      setUsers([]);
      setErrorMsg('検索に失敗しました。時間をおいてお試しください。');
    } finally {
      setLoading(false);
    }
  };

  if (!open) return null;

  const handleSelectUser = (uid: string) => {
    onClose();
    if (uid === myUid) {
      navigate('/profile');
    } else {
      navigate(`/user/${uid}`);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 sm:items-center"
      onClick={onClose}
    >
      <div
        className="flex max-h-[82dvh] w-full max-w-[460px] flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ヘッダー */}
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-black text-slate-800">
            {mode === 'following'
              ? `フォロー中（${followingUids.length}）`
              : mode === 'followers'
                ? `フォロワー（${followerUids.length}）`
                : 'プレイヤーを探す'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="quiz-tap rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600 active:bg-slate-200"
          >
            閉じる
          </button>
        </div>

        {/* タブ */}
        <div className="flex gap-1.5 border-b border-slate-100 px-4 py-2.5">
          <button
            type="button"
            onClick={() => setMode('following')}
            className={`quiz-tap flex-1 rounded-lg py-1.5 text-xs font-bold transition ${
              mode === 'following'
                ? 'bg-brand-600 text-white'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            フォロー中 ({followingUids.length})
          </button>
          <button
            type="button"
            onClick={() => setMode('followers')}
            className={`quiz-tap flex-1 rounded-lg py-1.5 text-xs font-bold transition ${
              mode === 'followers'
                ? 'bg-brand-600 text-white'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            フォロワー ({followerUids.length})
          </button>
          {allowSearch && (
            <button
              type="button"
              onClick={() => setMode('search')}
              className={`quiz-tap flex-1 rounded-lg py-1.5 text-xs font-bold transition ${
                mode === 'search'
                  ? 'bg-brand-600 text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              探す
            </button>
          )}
        </div>

        {/* 検索フォーム */}
        {mode === 'search' && (
          <form
            onSubmit={handleSearchSubmit}
            className="border-b border-slate-100 px-4 py-2.5"
          >
            <div className="flex gap-2">
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="ニックネーム（前方一致）またはユーザーID"
                className="flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-brand-500 focus:bg-white"
              />
              <button
                type="submit"
                disabled={loading}
                className="quiz-tap rounded-xl bg-brand-600 px-3.5 py-2 text-xs font-black text-white disabled:opacity-60"
              >
                検索
              </button>
            </div>
            {!searchExecuted && (
              <p className="mt-1.5 text-[10px] font-bold text-slate-400">
                レート上位プレイヤーを表示中
              </p>
            )}
          </form>
        )}

        {/* ユーザーリスト */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {errorMsg && (
            <p className="rounded-xl bg-rose-50 p-3 text-center text-xs font-bold text-rose-700">
              {errorMsg}
            </p>
          )}

          {loading ? (
            <div className="flex flex-col items-center justify-center py-10">
              <div className="h-7 w-7 animate-spin rounded-full border-4 border-brand-200 border-t-brand-600" />
              <p className="mt-2 text-xs font-bold text-slate-400">読み込み中...</p>
            </div>
          ) : users.length === 0 ? (
            <p className="py-10 text-center text-xs font-bold text-slate-400">
              {mode === 'following'
                ? 'まだフォロー中のプレイヤーはいません'
                : mode === 'followers'
                  ? 'まだフォロワーはいません'
                  : '該当するプレイヤーが見つかりませんでした'}
            </p>
          ) : (
            <ul className="space-y-2">
              {users.map((u) => {
                const rank = getRankByRating(u.rating);
                const presence = presenceMap[u.uid];
                return (
                  <li key={u.uid}>
                    <button
                      type="button"
                      onClick={() => handleSelectUser(u.uid)}
                      className="quiz-tap flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-left transition active:bg-slate-100"
                    >
                      <PresetAvatar iconId={u.iconId} size={40} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-sm font-black text-slate-800">
                            {u.nickname}
                          </p>
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-black ${rank.badgeColor} ${rank.textColor}`}
                          >
                            {rank.label}
                          </span>
                          <span className="shrink-0 text-[11px] font-bold text-slate-500 tabular-nums">
                            {u.rating}
                          </span>
                          {presence?.state === 'online' ? (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-black text-emerald-700">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                              オンライン
                            </span>
                          ) : presence?.state === 'in_game' ? (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-black text-amber-700">
                              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                              対戦中
                            </span>
                          ) : null}
                        </div>
                        {u.bio ? (
                          <p className="mt-0.5 truncate text-[11px] text-slate-500">{u.bio}</p>
                        ) : (
                          <p className="mt-0.5 text-[11px] text-slate-400">
                            最高 {u.maxStreak}連勝・{u.wins}勝{u.losses}敗
                          </p>
                        )}
                      </div>
                      <span className="text-sm font-bold text-slate-400">›</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
