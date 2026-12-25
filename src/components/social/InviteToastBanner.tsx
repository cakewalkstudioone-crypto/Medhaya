import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useQuestions } from '../../hooks/useQuestions';
import {
  acceptGameInvite,
  declineGameInvite,
  subscribeIncomingInvites,
  type GameInviteRecord,
} from '../../lib/presenceService';
import { soundManager } from '../../lib/soundManager';
import { PresetAvatar } from '../icons/PresetIcons';

export const InviteToastBanner: React.FC = () => {
  const { user, profile } = useAuth();
  const { questions } = useQuestions(true);
  const navigate = useNavigate();

  const [invites, setInvites] = useState<GameInviteRecord[]>([]);
  const [busyInviteId, setBusyInviteId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      setInvites([]);
      return;
    }
    let prevCount = 0;
    const unsubscribe = subscribeIncomingInvites(user.uid, (nextList) => {
      if (nextList.length > prevCount) {
        soundManager.play('buzz');
      }
      prevCount = nextList.length;
      setInvites(nextList);
    });
    return unsubscribe;
  }, [user]);

  if (!user || !profile || invites.length === 0) return null;

  const topInvite = invites[0];
  const isBusy = busyInviteId === topInvite.inviteId;

  const handleAccept = async () => {
    if (isBusy) return;
    setBusyInviteId(topInvite.inviteId);
    setErrorMsg(null);
    try {
      soundManager.unlock();
      const res = await acceptGameInvite({
        myIdentity: {
          uid: user.uid,
          nickname: profile.nickname,
          iconId: profile.iconId,
          rating: profile.rating,
        },
        invite: topInvite,
        allQuestions: questions,
      });

      if (res.kind === 'friend_room') {
        navigate(`/room/${res.roomId}`);
      } else {
        navigate(`/game/${res.roomId}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '招待の受諾に失敗しました。';
      setErrorMsg(msg);
    } finally {
      setBusyInviteId(null);
    }
  };

  const handleDecline = async () => {
    if (isBusy) return;
    setBusyInviteId(topInvite.inviteId);
    setErrorMsg(null);
    try {
      await declineGameInvite(user.uid, topInvite.inviteId);
    } catch {
      setErrorMsg('辞退処理に失敗しました。');
    } finally {
      setBusyInviteId(null);
    }
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 top-2 z-50 flex justify-center px-3">
      <div className="pointer-events-auto w-full max-w-[448px] rounded-2xl border border-brand-200 bg-white p-3 shadow-xl">
        <div className="flex items-center gap-3">
          <PresetAvatar iconId={topInvite.fromIconId} size={42} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-black ${
                  topInvite.kind === 'ranked_1v1'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-emerald-100 text-emerald-700'
                }`}
              >
                {topInvite.kind === 'ranked_1v1' ? 'レート戦 1v1' : 'フレンド対戦'}
              </span>
              {invites.length > 1 && (
                <span className="text-[10px] font-bold text-slate-400">
                  他 {invites.length - 1} 件
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-xs font-black text-slate-800">
              {topInvite.fromNickname} さんから対戦の招待
            </p>
            <p className="text-[10px] text-slate-500 tabular-nums">
              レート {topInvite.fromRating}
              {topInvite.roomId ? ` ・ ルーム ${topInvite.roomId}` : ''}
            </p>
          </div>
        </div>

        {errorMsg && (
          <p className="mt-2 rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700">
            {errorMsg}
          </p>
        )}

        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleAccept()}
            className="quiz-tap rounded-xl bg-brand-600 py-2 text-xs font-black text-white active:bg-brand-700 disabled:opacity-60"
          >
            {isBusy ? '接続中...' : topInvite.kind === 'ranked_1v1' ? '1v1を受ける' : 'ルームに参加'}
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleDecline()}
            className="quiz-tap rounded-xl border border-slate-200 bg-slate-50 py-2 text-xs font-bold text-slate-600 active:bg-slate-100 disabled:opacity-60"
          >
            辞退する
          </button>
        </div>
      </div>
    </div>
  );
};
