import React, { useCallback, useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { PresetAvatar } from '../components/icons/PresetIcons';
import { AppFrame, MuteToggleButton } from '../components/layout/AppFrame';
import {
  FollowListModal,
  type SocialModalMode,
} from '../components/social/FollowListModal';
import { useAuth } from '../hooks/useAuth';
import {
  fetchFollowRelation,
  fetchFollowSummary,
  followUser,
  unfollowUser,
} from '../lib/followService';
import { getRankByRating } from '../lib/gameConfig';
import {
  INVITE_TTL_MS,
  sendGameInvite,
  subscribeSentInviteStatus,
  subscribeUserPresence,
  type PresenceRecord,
} from '../lib/presenceService';
import {
  calculateWinRatePercent,
  fetchPublicUserProfile,
} from '../lib/userProfile';
import type { PublicUserProfile } from '../types/quiz';

export const UserProfilePage: React.FC = () => {
  const { uid: targetUid } = useParams<{ uid: string }>();
  const navigate = useNavigate();
  const { user, profile: myProfile } = useAuth();

  const [targetProfile, setTargetProfile] = useState<PublicUserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [isFollowing, setIsFollowing] = useState<boolean>(false);
  const [isFollowedBy, setIsFollowedBy] = useState<boolean>(false);
  const [followingUids, setFollowingUids] = useState<string[]>([]);
  const [followerUids, setFollowerUids] = useState<string[]>([]);
  const [togglingFollow, setTogglingFollow] = useState<boolean>(false);

  const [presence, setPresence] = useState<PresenceRecord | null>(null);
  const [sendingInvite, setSendingInvite] = useState<boolean>(false);
  const [sentInviteId, setSentInviteId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [modalMode, setModalMode] = useState<SocialModalMode>('following');

  const loadAll = useCallback(async () => {
    if (!user || !targetUid || targetUid === user.uid) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [pub, relation, summary] = await Promise.all([
        fetchPublicUserProfile(targetUid),
        fetchFollowRelation(user.uid, targetUid),
        fetchFollowSummary(targetUid),
      ]);
      setTargetProfile(pub);
      setIsFollowing(relation.isFollowing);
      setIsFollowedBy(relation.isFollowedBy);
      setFollowingUids(summary.followingUids);
      setFollowerUids(summary.followerUids);
    } catch {
      setErrorMsg('プロフィールの読み込みに失敗しました。');
    } finally {
      setLoading(false);
    }
  }, [targetUid, user]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    setSentInviteId(null);
    setPresence(null);
    if (!user || !targetUid || targetUid === user.uid) {
      return;
    }
    return subscribeUserPresence(targetUid, setPresence);
  }, [targetUid, user]);

  useEffect(() => {
    if (!sentInviteId || !targetUid) return;
    return subscribeSentInviteStatus(targetUid, sentInviteId, (rec) => {
      if (rec?.status === 'accepted' && rec.roomId) {
        setSentInviteId(null);
        navigate(`/game/${rec.roomId}`);
      } else if (rec?.status === 'declined') {
        setSentInviteId(null);
        setErrorMsg('対戦の招待が辞退されました。');
      } else if (rec?.status === 'expired' || rec === null) {
        setSentInviteId(null);
      }
    });
  }, [navigate, sentInviteId, targetUid]);

  useEffect(() => {
    if (!sentInviteId) return;
    const timer = window.setTimeout(() => {
      setSentInviteId(null);
      setErrorMsg('招待の有効期限が切れました。もう一度お試しください。');
    }, INVITE_TTL_MS);
    return () => window.clearTimeout(timer);
  }, [sentInviteId]);

  if (!user) return null;

  // 自分のUIDを開いた場合はマイプロフィールへ
  if (!targetUid || targetUid === user.uid) {
    return <Navigate to="/profile" replace />;
  }

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/');
    }
  };

  const handleToggleFollow = async () => {
    if (togglingFollow) return;
    setTogglingFollow(true);
    setErrorMsg(null);
    try {
      if (isFollowing) {
        await unfollowUser(user.uid, targetUid);
        setIsFollowing(false);
        setFollowerUids((prev) => prev.filter((id) => id !== user.uid));
      } else {
        await followUser(user.uid, targetUid);
        setIsFollowing(true);
        setFollowerUids((prev) =>
          prev.includes(user.uid) ? prev : [user.uid, ...prev],
        );
      }
    } catch {
      setErrorMsg('フォロー状態の更新に失敗しました。');
    } finally {
      setTogglingFollow(false);
    }
  };

  const handleInviteRanked1v1 = async () => {
    if (!myProfile || !targetUid || sendingInvite || Boolean(sentInviteId)) return;
    setSendingInvite(true);
    setErrorMsg(null);
    try {
      const id = await sendGameInvite({
        targetUid,
        sender: {
          uid: user.uid,
          nickname: myProfile.nickname,
          iconId: myProfile.iconId,
          rating: myProfile.rating,
        },
        kind: 'ranked_1v1',
      });
      if (!id) throw new Error('招待の作成に失敗しました。');
      setSentInviteId(id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '招待の送信に失敗しました。');
    } finally {
      setSendingInvite(false);
    }
  };

  const openSocialModal = (mode: SocialModalMode) => {
    setModalMode(mode);
    setModalOpen(true);
  };

  const header = (
    <header className="sticky top-0 z-10 flex items-center justify-between bg-brand-600 px-3.5 py-3 text-white shadow-sm">
      <button
        type="button"
        onClick={handleBack}
        className="quiz-tap rounded-lg bg-white/15 px-2.5 py-1.5 text-xs font-bold text-white active:bg-white/25"
      >
        ← 戻る
      </button>
      <h1 className="text-base font-black tracking-tight">プロフィール</h1>
      <MuteToggleButton className="bg-white/15 text-white active:bg-white/25" />
    </header>
  );

  if (loading) {
    return (
      <AppFrame header={header} bodyClassName="items-center justify-center p-6 text-center">
        <div className="h-9 w-9 animate-spin rounded-full border-4 border-brand-200 border-t-brand-600" />
        <p className="mt-3 text-xs font-bold text-slate-500">プロフィールを読み込み中...</p>
      </AppFrame>
    );
  }

  if (!targetProfile) {
    return (
      <AppFrame header={header} bodyClassName="justify-center p-5">
        <section className="rounded-2xl bg-white p-6 text-center shadow-card">
          <p className="text-base font-black text-slate-800">ユーザーが見つかりません</p>
          <p className="mt-1.5 text-xs text-slate-500">
            IDが間違っているか、アカウントが存在しない可能性があります。
          </p>
          <button
            type="button"
            onClick={handleBack}
            className="quiz-tap mt-5 w-full rounded-xl bg-brand-600 py-3 text-sm font-black text-white"
          >
            戻る
          </button>
        </section>
      </AppFrame>
    );
  }

  const rank = getRankByRating(targetProfile.rating);
  const winRate = calculateWinRatePercent(targetProfile.wins, targetProfile.losses);
  const isMutual = isFollowing && isFollowedBy;

  return (
    <AppFrame header={header} showBottomNav bodyClassName="gap-3.5 p-4">
      {/* ブロック1：アカウント情報・自己紹介・フォロー・1v1招待 */}
      <section className="rounded-2xl bg-white p-4 shadow-card">
        <div className="flex items-center gap-3.5">
          <PresetAvatar
            iconId={targetProfile.iconId}
            size={56}
            className="shadow-sm ring-2 ring-slate-100"
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="truncate text-lg font-black text-slate-800">
                {targetProfile.nickname}
              </p>
              {presence?.state === 'online' ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-black text-emerald-700">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  オンライン
                </span>
              ) : presence?.state === 'in_game' ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-black text-amber-700">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                  対戦中
                </span>
              ) : (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">
                  オフライン
                </span>
              )}
              {isMutual ? (
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-black text-emerald-700">
                  相互フォロー
                </span>
              ) : isFollowedBy ? (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                  フォローされています
                </span>
              ) : null}
            </div>
            <div className="mt-1.5 flex items-center gap-3">
              <button
                type="button"
                onClick={() => openSocialModal('following')}
                className="quiz-tap text-xs font-bold text-slate-600 active:opacity-70"
              >
                <span className="font-black text-slate-900 tabular-nums">
                  {followingUids.length}
                </span>{' '}
                フォロー中
              </button>
              <button
                type="button"
                onClick={() => openSocialModal('followers')}
                className="quiz-tap text-xs font-bold text-slate-600 active:opacity-70"
              >
                <span className="font-black text-slate-900 tabular-nums">
                  {followerUids.length}
                </span>{' '}
                フォロワー
              </button>
            </div>
          </div>
        </div>

        {/* 自己紹介 */}
        <div className="mt-3.5 rounded-xl bg-slate-50 px-3 py-2.5">
          <p className="text-[10px] font-bold text-slate-400">自己紹介</p>
          {targetProfile.bio ? (
            <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-700">
              {targetProfile.bio}
            </p>
          ) : (
            <p className="mt-1 text-xs text-slate-400">自己紹介はまだ設定されていません</p>
          )}
        </div>

        {/* フォロー＆1v1招待ボタン */}
        <div className="mt-3.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={togglingFollow}
            onClick={() => void handleToggleFollow()}
            className={`quiz-tap rounded-xl py-2.5 text-xs font-black transition disabled:opacity-60 ${
              isFollowing
                ? 'border border-slate-300 bg-white text-slate-700 active:bg-slate-50'
                : 'bg-brand-600 text-white active:bg-brand-700'
            }`}
          >
            {togglingFollow
              ? '更新中...'
              : isFollowing
                ? 'フォロー中'
                : isFollowedBy
                  ? 'フォローバックする'
                  : 'フォローする'}
          </button>

          <button
            type="button"
            disabled={presence?.state !== 'online' || sendingInvite || Boolean(sentInviteId)}
            onClick={() => void handleInviteRanked1v1()}
            className="quiz-tap rounded-xl bg-amber-400 py-2.5 text-xs font-black text-amber-950 transition active:bg-amber-500 disabled:bg-slate-100 disabled:text-slate-400"
          >
            {sentInviteId
              ? '招待中（応答待ち）...'
              : sendingInvite
                ? '送信中...'
                : presence?.state === 'online'
                  ? '1v1に誘う（レート戦）'
                  : presence?.state === 'in_game'
                    ? '対戦中'
                    : 'オフライン'}
          </button>
        </div>

        {errorMsg && (
          <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
            {errorMsg}
          </p>
        )}
      </section>

      {/* ブロック2：レート・勝率・連勝記録 */}
      <section className="rounded-2xl bg-white p-4 shadow-card">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold text-slate-400">1v1 レート</p>
            <p className="mt-0.5 text-3xl font-black tracking-tight text-slate-800 tabular-nums">
              {targetProfile.rating}
            </p>
          </div>
          <div className="flex flex-col items-end">
            <span className="text-[11px] font-bold text-slate-400">ランク</span>
            <span
              className={`mt-1 inline-flex min-w-[48px] items-center justify-center rounded-xl px-3 py-1 text-lg font-black ${rank.badgeColor} ${rank.textColor}`}
            >
              {rank.label}
            </span>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3.5 text-center">
          <div className="rounded-xl bg-slate-50 px-2 py-2.5">
            <p className="text-[11px] font-bold text-slate-400">1v1戦績</p>
            <p className="mt-1 text-sm font-black text-slate-800 tabular-nums">
              {targetProfile.wins}勝{targetProfile.losses}敗
            </p>
            {targetProfile.draws > 0 && (
              <p className="text-[10px] font-medium text-slate-400 tabular-nums">
                ({targetProfile.draws}分)
              </p>
            )}
          </div>
          <div className="rounded-xl bg-slate-50 px-2 py-2.5">
            <p className="text-[11px] font-bold text-slate-400">勝率</p>
            <p className="mt-1 text-sm font-black text-slate-800 tabular-nums">{winRate}%</p>
          </div>
          <div className="rounded-xl bg-slate-50 px-2 py-2.5">
            <p className="text-[11px] font-bold text-slate-400">最高連勝</p>
            <p className="mt-1 text-sm font-black text-slate-800 tabular-nums">
              {targetProfile.maxStreak}連勝
            </p>
            <p className="text-[10px] font-medium text-slate-500 tabular-nums">
              現在 {targetProfile.currentStreak}連勝
            </p>
          </div>
        </div>
      </section>

      <FollowListModal
        open={modalOpen}
        initialMode={modalMode}
        myUid={user.uid}
        followingUids={followingUids}
        followerUids={followerUids}
        onClose={() => setModalOpen(false)}
      />
    </AppFrame>
  );
};
