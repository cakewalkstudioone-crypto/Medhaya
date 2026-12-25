import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { PresetAvatar } from '../components/icons/PresetIcons';
import { AppFrame, MuteToggleButton } from '../components/layout/AppFrame';
import { APP_CONFIG } from '../config/appConfig';
import { useAuth } from '../hooks/useAuth';
import {
  getRankByRating,
  MAX_MULTI_PLAYERS,
  ONE_V_ONE_WIN_SCORE,
  RANK_TIERS,
} from '../lib/gameConfig';
import { refreshQuestionsInBackground } from '../lib/questionLoader';
import { createAvatarDataUrl, updateUserIcon } from '../lib/userProfile';

export const HomePage: React.FC = () => {
  const { user, profile, touchLoginHistory } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [optimisticIconId, setOptimisticIconId] = useState<string | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState<boolean>(false);
  const [avatarNotice, setAvatarNotice] = useState<{
    type: 'ok' | 'error';
    text: string;
  } | null>(null);

  // ホーム画面表示時にJSTログイン履歴の確認・更新＆CSVバックグラウンド更新を行う
  useEffect(() => {
    void touchLoginHistory(false);
    refreshQuestionsInBackground();
  }, [touchLoginHistory]);

  // Firestoreから最新iconIdが届いたら一時表示を解除
  useEffect(() => {
    if (profile?.iconId && optimisticIconId && profile.iconId === optimisticIconId) {
      setOptimisticIconId(null);
    }
  }, [optimisticIconId, profile?.iconId]);

  // 通知バナーを数秒で自動非表示
  useEffect(() => {
    if (!avatarNotice) return;
    const timer = window.setTimeout(() => setAvatarNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [avatarNotice]);

  if (!profile) return null;

  const displayIconId = optimisticIconId ?? profile.iconId;

  const handleOpenAvatarPicker = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (uploadingAvatar) return;
    fileInputRef.current?.click();
  };

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user) return;

    setUploadingAvatar(true);
    setAvatarNotice(null);
    try {
      const dataUrl = await createAvatarDataUrl(file);
      const saved = await updateUserIcon(user.uid, dataUrl);
      setOptimisticIconId(saved);
      setAvatarNotice({ type: 'ok', text: 'アイコン画像を更新しました' });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'アイコン画像の更新に失敗しました。';
      setAvatarNotice({ type: 'error', text: msg });
    } finally {
      setUploadingAvatar(false);
    }
  };

  const rank = getRankByRating(profile.rating);
  const rankIndex = RANK_TIERS.findIndex((tier) => tier.label === rank.label);
  const nextRank =
    rankIndex >= 0 && rankIndex + 1 < RANK_TIERS.length
      ? RANK_TIERS[rankIndex + 1]
      : null;

  const rankProgressPercent = nextRank
    ? Math.max(
        4,
        Math.min(
          100,
          Math.round(
            ((profile.rating - rank.minRating) /
              Math.max(1, nextRank.minRating - rank.minRating)) *
              100,
          ),
        ),
      )
    : 100;
  const ratingToNextRank = nextRank
    ? Math.max(0, nextRank.minRating - profile.rating)
    : 0;

  const totalMatches = profile.wins + profile.losses + profile.draws;
  const winRate =
    totalMatches > 0 ? Math.round((profile.wins / totalMatches) * 100) : null;

  const header = (
    <header className="sticky top-0 z-20 border-b border-cyan-400/15 bg-[#060e20]/85 px-4 py-3 backdrop-blur-md">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 via-sky-500 to-blue-600 text-white shadow-[0_0_16px_rgba(34,211,238,0.45)] ring-1 ring-cyan-200/40">
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 12h4l2.5-6 4 12 2.5-6H21" />
            </svg>
          </span>
          <div>
            <h1 className="text-base font-black leading-none tracking-tight text-white">
              {APP_CONFIG.APP_NAME}
            </h1>
            <p className="mt-0.5 text-[10px] font-bold tracking-wider text-cyan-300/75">
              {APP_CONFIG.APP_SUBTITLE}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-black text-amber-300 ring-1 ring-amber-400/35 tabular-nums shadow-[0_0_12px_rgba(251,191,36,0.18)]">
            <span aria-hidden="true">🔥</span>
            {profile.loginStreak}日
          </span>
          <MuteToggleButton className="bg-white/10 text-cyan-100 ring-1 ring-white/15 active:bg-white/20" />
        </div>
      </div>
    </header>
  );

  return (
    <AppFrame
      header={header}
      showBottomNav
      frameClassName="bg-[#050b18] text-slate-100"
      bodyClassName="relative overflow-hidden gap-4 px-4 py-4"
    >
      {/* 背景アンビエント・グロー */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 h-64 w-80 -translate-x-1/2 rounded-full bg-cyan-500/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-16 -right-20 h-60 w-60 rounded-full bg-blue-600/15 blur-3xl"
      />

      {/* 非表示ファイル入力（アイコン画像アップロード用） */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/*"
        className="hidden"
        onChange={handleAvatarFileChange}
      />

      {avatarNotice && (
        <div
          className={`relative z-10 rounded-xl px-3.5 py-2 text-xs font-bold backdrop-blur-md ${
            avatarNotice.type === 'ok'
              ? 'bg-emerald-500/15 text-emerald-200 ring-1 ring-emerald-400/40'
              : 'bg-rose-500/15 text-rose-200 ring-1 ring-rose-400/40'
          }`}
        >
          {avatarNotice.text}
        </div>
      )}

      {/* プレイヤー・ライセンスカード */}
      <Link
        to="/profile"
        className="quiz-tap relative z-10 overflow-hidden rounded-2xl bg-gradient-to-br from-[#0e1d3b]/95 via-[#0a152e]/95 to-[#081024]/95 p-4 text-white shadow-[0_12px_36px_rgba(0,0,0,0.45),0_0_24px_rgba(34,211,238,0.12)] ring-1 ring-cyan-400/30 transition active:scale-[0.99]"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-300/70 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-cyan-400/20 blur-2xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-12 -left-8 h-32 w-32 rounded-full bg-blue-500/20 blur-2xl"
        />

        <div className="relative flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="relative shrink-0">
              <PresetAvatar
                iconId={displayIconId}
                size={54}
                className="ring-2 ring-cyan-400/70 shadow-[0_0_16px_rgba(34,211,238,0.35)]"
              />
              {/* ランクバッジ */}
              <span
                className={`absolute -left-1 -top-1 rounded-md px-1.5 py-0.5 text-[10px] font-black leading-none shadow-md ring-1 ring-white/30 ${rank.badgeColor} ${rank.textColor}`}
              >
                {rank.label}
              </span>
              {/* 画像アップロード用カメラボタン */}
              <button
                type="button"
                onClick={handleOpenAvatarPicker}
                disabled={uploadingAvatar}
                aria-label="アイコン画像をアップロード"
                title="アイコン画像を変更"
                className="quiz-tap absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-cyan-400 text-slate-950 shadow-[0_0_10px_rgba(34,211,238,0.75)] ring-2 ring-[#0a152e] transition active:scale-90 disabled:opacity-60"
              >
                {uploadingAvatar ? (
                  <span className="h-3 w-3 animate-spin rounded-full border-2 border-slate-950 border-t-transparent" />
                ) : (
                  <svg
                    viewBox="0 0 24 24"
                    className="h-3.5 w-3.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                    <circle cx="12" cy="13" r="4" />
                  </svg>
                )}
              </button>
            </div>

            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-300/85">
                Medical Quizzer
              </p>
              <p className="mt-0.5 truncate text-base font-black leading-tight text-white">
                {profile.nickname}
              </p>
              <p className="mt-0.5 text-[10px] font-medium text-slate-400">
                📷 アイコン変更 / タップで詳細
              </p>
            </div>
          </div>

          <div className="shrink-0 text-right">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-300/70">
              Rating
            </p>
            <p className="mt-0.5 bg-gradient-to-b from-white to-cyan-200 bg-clip-text text-3xl font-black leading-none tracking-tight text-transparent tabular-nums">
              {profile.rating}
            </p>
          </div>
        </div>

        {/* 次のランクまでのネオン進捗バー */}
        <div className="relative mt-4">
          <div className="flex items-center justify-between text-[10px] font-bold text-slate-300">
            <span className="tracking-wider">RANK {rank.label}</span>
            <span className="tabular-nums text-cyan-300">
              {nextRank
                ? `NEXT ${nextRank.label} まであと ${ratingToNextRank}`
                : '最高ランク到達！'}
            </span>
          </div>
          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-900/90 ring-1 ring-white/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-blue-500 via-cyan-400 to-teal-300 shadow-[0_0_12px_rgba(34,211,238,0.8)] transition-all duration-500"
              style={{ width: `${rankProgressPercent}%` }}
            />
          </div>
        </div>

        {/* 戦績サマリー */}
        <div className="relative mt-3.5 grid grid-cols-3 gap-2 rounded-xl bg-white/[0.04] px-2 py-2.5 text-center ring-1 ring-white/10 backdrop-blur-sm">
          <div>
            <p className="text-[10px] font-bold text-slate-400">戦績</p>
            <p className="mt-0.5 text-xs font-black tabular-nums text-white">
              {profile.wins}勝 {profile.losses}敗
            </p>
          </div>
          <div className="border-x border-white/10">
            <p className="text-[10px] font-bold text-slate-400">勝率</p>
            <p className="mt-0.5 text-xs font-black tabular-nums text-white">
              {winRate !== null ? `${winRate}%` : '—'}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-bold text-slate-400">連勝</p>
            <p className="mt-0.5 text-xs font-black tabular-nums text-cyan-300">
              {profile.currentStreak}連勝
            </p>
          </div>
        </div>
      </Link>

      {/* メイン対戦ランチャー */}
      <section className="relative z-10 flex flex-col gap-3">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-xs font-black tracking-wider text-cyan-200/80">
            BATTLE MODE
          </h2>
          <span className="text-[11px] font-bold text-slate-400">
            4択パネル早押し
          </span>
        </div>

        {/* ヒーローカード：ランダムマッチ 1v1 */}
        <Link
          to="/matchmaking"
          className="quiz-tap group relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0d47a1] via-[#0284c7] to-[#06b6d4] p-5 text-white shadow-[0_10px_30px_rgba(6,182,212,0.32)] ring-1 ring-cyan-300/60 transition active:scale-[0.99]"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/80 to-transparent"
          />
          <svg
            aria-hidden="true"
            viewBox="0 0 320 80"
            className="pointer-events-none absolute -bottom-1 right-0 h-20 w-64 text-cyan-100/20"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M0 48h72l14-26 18 46 16-34 12 14h62l14-30 16 50 14-20h82" />
          </svg>

          <div className="relative flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-950/35 px-2.5 py-0.5 text-[10px] font-black tracking-wider text-cyan-100 ring-1 ring-white/25 backdrop-blur-sm">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-300 shadow-[0_0_8px_#6ee7b7]" />
                ONLINE · 1v1 RATE
              </span>
              <p className="mt-2.5 text-xl font-black tracking-tight text-white drop-shadow-sm">
                ランダムマッチ
              </p>
              <p className="mt-1 text-xs font-medium text-cyan-50/90">
                {ONE_V_ONE_WIN_SCORE}pt先取のレート戦・過疎時も全帯域で即マッチ
              </p>
            </div>

            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-white shadow-[0_0_20px_rgba(255,255,255,0.25)] ring-1 ring-white/35 backdrop-blur-sm">
              <svg
                viewBox="0 0 24 24"
                className="h-6 w-6"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M13 2L3 14h8l-1 8 10-12h-8l1-8z" />
              </svg>
            </span>
          </div>
        </Link>

        {/* 2カラム・グラスタイル：フレンド対戦 & ひとりで練習（PvE） */}
        <div className="grid grid-cols-2 gap-3">
          <Link
            to="/room/new"
            className="quiz-tap relative flex flex-col justify-between overflow-hidden rounded-2xl border border-emerald-400/25 bg-white/[0.04] p-4 shadow-[0_8px_24px_rgba(0,0,0,0.35)] backdrop-blur-md transition active:scale-[0.98] active:bg-white/[0.08]"
          >
            <div
              aria-hidden="true"
              className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-emerald-400 via-teal-300 to-cyan-400"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-6 -top-6 h-20 w-20 rounded-full bg-emerald-400/15 blur-xl"
            />

            <div className="relative flex items-center justify-between pt-0.5">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-400/15 text-emerald-300 ring-1 ring-emerald-400/35">
                <svg
                  viewBox="0 0 24 24"
                  className="h-5 w-5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                  <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
              </span>
              <span className="rounded-full bg-emerald-400/15 px-2 py-0.5 text-[10px] font-black text-emerald-300 ring-1 ring-emerald-400/30">
                2〜{MAX_MULTI_PLAYERS}人
              </span>
            </div>

            <div className="relative mt-4">
              <p className="text-sm font-black tracking-tight text-white">
                フレンド対戦
              </p>
              <p className="mt-0.5 text-[11px] font-medium leading-snug text-slate-400">
                招待URLで合流・最大{MAX_MULTI_PLAYERS}人＆問題数自由
              </p>
            </div>
          </Link>

          <Link
            to="/pve"
            className="quiz-tap relative flex flex-col justify-between overflow-hidden rounded-2xl border border-amber-400/25 bg-white/[0.04] p-4 shadow-[0_8px_24px_rgba(0,0,0,0.35)] backdrop-blur-md transition active:scale-[0.98] active:bg-white/[0.08]"
          >
            <div
              aria-hidden="true"
              className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-amber-400 via-orange-400 to-yellow-300"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-6 -top-6 h-20 w-20 rounded-full bg-amber-400/15 blur-xl"
            />

            <div className="relative flex items-center justify-between pt-0.5">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400/15 text-amber-300 ring-1 ring-amber-400/35">
                <svg
                  viewBox="0 0 24 24"
                  className="h-5 w-5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
                  <path d="M6 12v5c3 3 9 3 12 0v-5" />
                </svg>
              </span>
              <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-[10px] font-black text-amber-300 ring-1 ring-amber-400/30">
                レート対応
              </span>
            </div>

            <div className="relative mt-4">
              <p className="text-sm font-black tracking-tight text-white">
                ひとりで練習
              </p>
              <p className="mt-0.5 text-[11px] font-medium leading-snug text-slate-400">
                研修医・教授はランク集計対象
              </p>
            </div>
          </Link>
        </div>
      </section>

      {/* クイック復習バナー */}
      <Link
        to="/mistakes"
        className="quiz-tap relative z-10 flex items-center justify-between rounded-2xl border border-rose-400/20 bg-white/[0.04] px-4 py-3.5 shadow-[0_6px_20px_rgba(0,0,0,0.3)] backdrop-blur-md transition active:bg-white/[0.08]"
      >
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-300 ring-1 ring-rose-400/35">
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
              <path d="M3 3v5h5" />
            </svg>
          </span>
          <div>
            <p className="text-xs font-black text-white">
              間違えた問題をリベンジ復習
            </p>
            <p className="text-[11px] font-medium text-slate-400">
              誤答・押し負けを4択パネルで即チェック
            </p>
          </div>
        </div>
        <span className="text-base font-black text-cyan-300/70">›</span>
      </Link>
    </AppFrame>
  );
};
