import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { PresetAvatar } from '../components/icons/PresetIcons';
import { AppFrame, MuteToggleButton } from '../components/layout/AppFrame';
import { useAuth } from '../hooks/useAuth';
import { useQuestions } from '../hooks/useQuestions';
import { useServerTimeOffset } from '../hooks/useServerTimeOffset';
import {
  CPU_SPEED_PROFILES,
  MATCHMAKING_ANY_RATING_AFTER_MS,
  MATCHMAKING_TIMEOUT_MS,
  ONE_V_ONE_MAX_MISTAKES,
  ONE_V_ONE_MAX_QUESTIONS,
  ONE_V_ONE_WIN_SCORE,
} from '../lib/gameConfig';
import {
  enterMatchmakingQueue,
  getEffectiveMatchmakingRatingRange,
  leaveMatchmakingQueue,
  subscribeOwnMatchmakingEntry,
  tryPairInMatchmaking,
} from '../lib/matchmakingService';
import { soundManager } from '../lib/soundManager';

type MatchStatus = 'searching' | 'matched' | 'fallback_pve' | 'error';

export const MatchmakingPage: React.FC = () => {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { questions, loading: questionsLoading } = useQuestions(true);
  const { getServerNow } = useServerTimeOffset();

  const [status, setStatus] = useState<MatchStatus>('searching');
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [attemptCount, setAttemptCount] = useState<number>(0);

  const matchedRef = useRef<boolean>(false);
  const fallbackTriggeredRef = useRef<boolean>(false);
  const pairingBusyRef = useRef<boolean>(false);
  const selfClaimingRoomIdRef = useRef<string | null>(null);
  const searchStartedAtRef = useRef<number>(Date.now());
  const navTimerRef = useRef<number | null>(null);
  const questionsRef = useRef(questions);
  questionsRef.current = questions;

  const clearNavTimer = useCallback(() => {
    if (navTimerRef.current !== null) {
      window.clearTimeout(navTimerRef.current);
      navTimerRef.current = null;
    }
  }, []);

  const finalizeMatchAndNavigate = useCallback(
    (roomId: string) => {
      if (matchedRef.current || fallbackTriggeredRef.current) return;
      matchedRef.current = true;
      selfClaimingRoomIdRef.current = null;
      setStatus('matched');
      soundManager.unlock();
      soundManager.play('matchFound');

      if (user) {
        void leaveMatchmakingQueue(user.uid).catch(() => undefined);
      }

      clearNavTimer();
      navTimerRef.current = window.setTimeout(() => {
        navTimerRef.current = null;
        navigate(`/game/${roomId}`, { replace: true });
      }, 550);
    },
    [clearNavTimer, navigate, user],
  );

  const triggerPveFallback = useCallback(() => {
    if (matchedRef.current || fallbackTriggeredRef.current) return;
    fallbackTriggeredRef.current = true;
    selfClaimingRoomIdRef.current = null;
    setStatus('fallback_pve');
    soundManager.play('matchFound');

    if (user) {
      void leaveMatchmakingQueue(user.uid).catch(() => undefined);
    }

    clearNavTimer();
    navTimerRef.current = window.setTimeout(() => {
      navTimerRef.current = null;
      navigate('/pve', {
        replace: true,
        state: {
          autoStartFromMatchmaking: true,
          matchmakingPath: location.pathname,
          cpuSpeed: 'normal',
          winScore: ONE_V_ONE_WIN_SCORE,
          maxMistakes: ONE_V_ONE_MAX_MISTAKES,
          category: 'ALL',
        },
      });
    }, 900);
  }, [clearNavTimer, location.pathname, navigate, user]);

  useEffect(() => {
    if (!user || !profile || questionsLoading) return;
    if (questionsRef.current.length === 0) return;

    let cancelled = false;
    matchedRef.current = false;
    fallbackTriggeredRef.current = false;
    pairingBusyRef.current = false;
    selfClaimingRoomIdRef.current = null;
    clearNavTimer();
    searchStartedAtRef.current = Date.now();
    setStatus('searching');
    setElapsedMs(0);
    setErrorMessage(null);

    const identity = {
      uid: user.uid,
      nickname: profile.nickname,
      iconId: profile.iconId,
      rating: profile.rating,
    };

    let unsubscribeOwn: (() => void) | null = null;
    let pollTimer: number | null = null;
    let tickTimer: number | null = null;

    const cleanup = () => {
      if (unsubscribeOwn) {
        unsubscribeOwn();
        unsubscribeOwn = null;
      }
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
      if (tickTimer !== null) {
        window.clearInterval(tickTimer);
        tickTimer = null;
      }
    };

    const runSearchStep = async () => {
      if (
        cancelled ||
        matchedRef.current ||
        fallbackTriggeredRef.current ||
        pairingBusyRef.current
      ) {
        return;
      }
      const elapsed = Date.now() - searchStartedAtRef.current;
      if (elapsed >= MATCHMAKING_TIMEOUT_MS) {
        cleanup();
        triggerPveFallback();
        return;
      }

      pairingBusyRef.current = true;
      const effectiveRange = getEffectiveMatchmakingRatingRange(elapsed);
      try {
        const roomId = await tryPairInMatchmaking(
          identity,
          effectiveRange,
          questionsRef.current,
          getServerNow(),
          (claimingId) => {
            selfClaimingRoomIdRef.current = claimingId;
          },
        );
        if (roomId && !cancelled) {
          cleanup();
          finalizeMatchAndNavigate(roomId);
        }
      } catch (err) {
        console.warn('[MedHaya] マッチング試行エラー:', err);
      } finally {
        pairingBusyRef.current = false;
        if (!matchedRef.current) {
          selfClaimingRoomIdRef.current = null;
        }
        if (
          !cancelled &&
          !matchedRef.current &&
          !fallbackTriggeredRef.current &&
          Date.now() - searchStartedAtRef.current >= MATCHMAKING_TIMEOUT_MS
        ) {
          cleanup();
          triggerPveFallback();
        }
      }
    };

    void enterMatchmakingQueue(identity)
      .then(() => {
        if (cancelled) {
          void leaveMatchmakingQueue(user.uid).catch(() => undefined);
          return;
        }

        unsubscribeOwn = subscribeOwnMatchmakingEntry(user.uid, (entry) => {
          if (cancelled || matchedRef.current || fallbackTriggeredRef.current) return;
          if (entry?.status === 'matched' && entry.roomId) {
            // 自分がペアリング処理中に一時ロックした roomId では早飛びしない
            if (entry.roomId === selfClaimingRoomIdRef.current) return;
            cleanup();
            finalizeMatchAndNavigate(entry.roomId);
          }
        });

        tickTimer = window.setInterval(() => {
          if (cancelled || matchedRef.current || fallbackTriggeredRef.current) return;
          const elapsed = Date.now() - searchStartedAtRef.current;
          setElapsedMs(elapsed);
          if (elapsed >= MATCHMAKING_TIMEOUT_MS && !pairingBusyRef.current) {
            cleanup();
            triggerPveFallback();
          }
        }, 250);

        void runSearchStep();
        pollTimer = window.setInterval(() => {
          void runSearchStep();
        }, 1200);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('[MedHaya] マッチング参加エラー:', err);
        setStatus('error');
        setErrorMessage('マッチング待機を開始できませんでした。通信環境とRTDBルールをご確認ください。');
      });

    return () => {
      cancelled = true;
      cleanup();
      clearNavTimer();
      selfClaimingRoomIdRef.current = null;
      if (!matchedRef.current && !fallbackTriggeredRef.current) {
        void leaveMatchmakingQueue(user.uid).catch(() => undefined);
      }
    };
  }, [
    attemptCount,
    clearNavTimer,
    finalizeMatchAndNavigate,
    getServerNow,
    profile,
    questionsLoading,
    triggerPveFallback,
    user,
  ]);

  const handleCancel = () => {
    clearNavTimer();
    if (user && !matchedRef.current && !fallbackTriggeredRef.current) {
      void leaveMatchmakingQueue(user.uid).catch(() => undefined);
    }
    navigate('/');
  };

  const handleRetry = () => {
    soundManager.unlock();
    setAttemptCount((prev) => prev + 1);
  };

  if (!user || !profile) return null;

  const effectiveRange = getEffectiveMatchmakingRatingRange(elapsedMs);
  const isAnyRating = !Number.isFinite(effectiveRange);
  const elapsedSec = Math.min(
    Math.floor(MATCHMAKING_TIMEOUT_MS / 1000),
    Math.floor(elapsedMs / 1000),
  );
  const maxWaitSec = Math.floor(MATCHMAKING_TIMEOUT_MS / 1000);
  const remainingToAnySec = Math.max(
    0,
    Math.ceil((MATCHMAKING_ANY_RATING_AFTER_MS - elapsedMs) / 1000),
  );
  const remainingToPveSec = Math.max(
    0,
    Math.ceil((MATCHMAKING_TIMEOUT_MS - elapsedMs) / 1000),
  );
  const residentCpu = CPU_SPEED_PROFILES.normal;

  const header = (
    <header className="sticky top-0 z-10 flex items-center justify-between bg-brand-600 px-4 py-3 text-white shadow-sm">
      <h1 className="text-base font-black">ランダムマッチ（1v1）</h1>
      <MuteToggleButton className="bg-white/15 text-white active:bg-white/25" />
    </header>
  );

  return (
    <AppFrame header={header} bodyClassName="justify-center gap-5 p-5 text-center">
      {status === 'searching' && (
        <section className="rounded-2xl bg-white px-5 py-8 shadow-card">
          <div className="relative mx-auto flex h-36 w-36 items-center justify-center">
            <span
              className={`absolute h-36 w-36 animate-ping rounded-full ${
                isAnyRating ? 'bg-emerald-200/60' : 'bg-brand-200/60'
              }`}
            />
            <span
              className={`absolute h-24 w-24 animate-pulse rounded-full ${
                isAnyRating ? 'bg-emerald-100' : 'bg-brand-100'
              }`}
            />
            <div className="relative z-10 rounded-full ring-4 ring-white shadow-md">
              <PresetAvatar iconId={profile.iconId} size={68} />
            </div>
          </div>

          <h2 className="mt-5 text-lg font-black text-slate-800">対戦相手を探しています...</h2>

          {isAnyRating ? (
            <div className="mt-2.5 flex flex-col items-center gap-1">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-black text-emerald-700 ring-1 ring-emerald-200">
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                全レート帯から検索中（レート無視）
              </span>
              <p className="text-[11px] font-medium text-slate-400 tabular-nums">
                あと {remainingToPveSec} 秒で CPU（{residentCpu.label}・レート戦）と自動対戦
              </p>
            </div>
          ) : (
            <div className="mt-1.5">
              <p className="text-xs font-bold text-slate-600 tabular-nums">
                レート {profile.rating}（近いレート優先：±{effectiveRange}）
              </p>
              <p className="mt-1 text-[11px] font-medium text-slate-400 tabular-nums">
                あと {remainingToAnySec} 秒でレート制限を解除して全帯域検索へ
              </p>
            </div>
          )}

          <p className="mt-3 text-2xl font-black text-brand-600 tabular-nums">
            {elapsedSec}s <span className="text-xs font-bold text-slate-400">/ {maxWaitSec}s</span>
          </p>

          <p className="mt-2 text-[11px] text-slate-400">
            {ONE_V_ONE_WIN_SCORE}pt先取・最大{ONE_V_ONE_MAX_QUESTIONS}問・Eloレート戦
          </p>

          <button
            type="button"
            onClick={handleCancel}
            className="quiz-tap mt-6 w-full rounded-xl border border-slate-300 bg-slate-50 py-3 text-sm font-bold text-slate-700 transition active:bg-slate-100"
          >
            キャンセル
          </button>
        </section>
      )}

      {status === 'matched' && (
        <section className="rounded-2xl bg-emerald-600 px-5 py-10 text-white shadow-card">
          <p className="text-xs font-bold text-emerald-100">MATCH FOUND!</p>
          <h2 className="mt-2 text-2xl font-black">対戦相手が見つかりました</h2>
          <p className="mt-2 text-xs font-bold text-emerald-100">まもなく試合を開始します...</p>
        </section>
      )}

      {status === 'fallback_pve' && (
        <section className="rounded-2xl bg-amber-500 px-5 py-10 text-amber-950 shadow-card">
          <p className="text-xs font-black tracking-wider text-amber-900">CPU MATCH</p>
          <h2 className="mt-2 text-xl font-black">
            CPU（{residentCpu.label}）と対戦を開始します
          </h2>
          <p className="mt-2 text-xs font-bold text-amber-900">
            想定 R{residentCpu.virtualRating}・レート変動あり（まもなく開始...）
          </p>
        </section>
      )}

      {status === 'error' && (
        <section className="rounded-2xl bg-white px-5 py-8 shadow-card">
          <h2 className="text-base font-black text-rose-600">接続エラー</h2>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">{errorMessage}</p>
          <div className="mt-5 flex flex-col gap-2">
            <button
              type="button"
              onClick={handleRetry}
              className="quiz-tap w-full rounded-xl bg-brand-600 py-3 text-sm font-black text-white"
            >
              再試行
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="quiz-tap py-2 text-xs font-bold text-slate-500"
            >
              ホームへ戻る
            </button>
          </div>
        </section>
      )}
    </AppFrame>
  );
};
