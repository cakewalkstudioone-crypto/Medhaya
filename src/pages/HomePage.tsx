import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { PresetAvatar } from '../components/icons/PresetIcons';
import { AppFrame, MuteToggleButton } from '../components/layout/AppFrame';
import { APP_CONFIG } from '../config/appConfig';
import { useAuth } from '../hooks/useAuth';
import { getRankByRating, RANK_TIERS } from '../lib/gameConfig';
import { refreshQuestionsInBackground } from '../lib/questionLoader';

export const HomePage: React.FC = () => {
  const { profile, touchLoginHistory } = useAuth();

  // ホーム画面表示時にJSTログイン履歴の確認・更新＆CSVバックグラウンド更新を行う
  useEffect(() => {
    void touchLoginHistory(false);
    refreshQuestionsInBackground();
  }, [touchLoginHistory]);

  if (!profile) return null;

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
    <header className="sticky top-0 z-10 border-b border-slate-200/80 bg-white/90 px-4 py-3 backdrop-blur">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-600 to-cyan-500 text-white shadow-sm">
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 12h4l2.5-6 4 12 2.5-6H21" />
            </svg>
          </span>
          <div>
            <h1 className="text-base font-black leading-none tracking-tight text-slate-900">
              {APP_CONFIG.APP_NAME}
            </h1>
            <p className="mt-0.5 text-[10px] font-bold tracking-wide text-slate-400">
              {APP_CONFIG.APP_SUBTITLE}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2.5 py-1 text-[11px] font-black text-orange-600 ring-1 ring-orange-200/80 tabular-nums">
            <span aria-hidden="true">🔥</span>
            {profile.loginStreak}日
          </span>
          <MuteToggleButton className="bg-slate-100 text-slate-700 active:bg-slate-200" />
        </div>
      </div>
    </header>
  );

  return (
    <AppFrame header={header} showBottomNav bodyClassName="gap-4 px-4 py-4">
      {/* プレイヤー・ライセンスカード */}
      <Link
        to="/profile"
        className="quiz-tap relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 p-4 text-white shadow-card ring-1 ring-white/10 transition active:scale-[0.99]"
      >
        {/* 背景の微光＆心電図アクセント */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-cyan-400/20 blur-2xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-12 -left-8 h-32 w-32 rounded-full bg-brand-500/20 blur-2xl"
        />

        <div className="relative flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="relative shrink-0">
              <PresetAvatar
                iconId={profile.iconId}
                size={50}
                className="ring-2 ring-cyan-300/40"
              />
              <span
                className={`absolute -bottom-1 -right-1 rounded-md px-1.5 py-0.5 text-[10px] font-black leading-none shadow-sm ${rank.badgeColor} ${rank.textColor}`}
              >
                {rank.label}
              </span>
            </div>

            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-widest text-cyan-300/80">
                Medical Quizzer
              </p>
              <p className="mt-0.5 truncate text-base font-black leading-tight text-white">
                {profile.nickname}
              </p>
            </div>
          </div>

          <div className="shrink-0 text-right">
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
              Rating
            </p>
            <p className="mt-0.5 text-2xl font-black leading-none tracking-tight text-white tabular-nums">
              {profile.rating}
            </p>
          </div>
        </div>

        {/* 次のランクまでの進捗バー */}
        <div className="relative mt-3.5">
          <div className="flex items-center justify-between text-[10px] font-bold text-slate-300">
            <span>RANK {rank.label}</span>
            <span className="tabular-nums text-cyan-200">
              {nextRank
                ? `RANK ${nextRank.label} まであと ${ratingToNextRank}`
                : '最高ランク到達！'}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-sky-300 transition-all duration-500"
              style={{ width: `${rankProgressPercent}%` }}
            />
          </div>
        </div>

        {/* 戦績サマリー */}
        <div className="relative mt-3.5 grid grid-cols-3 gap-2 rounded-xl bg-white/5 px-2 py-2.5 text-center ring-1 ring-white/10">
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
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-xs font-black tracking-wide text-slate-500">
            対戦モードを選ぶ
          </h2>
          <span className="text-[11px] font-bold text-slate-400">
            1文字パネル早押し
          </span>
        </div>

        {/* ヒーローカード：ランダムマッチ 1v1 */}
        <Link
          to="/matchmaking"
          className="quiz-tap group relative overflow-hidden rounded-2xl bg-gradient-to-br from-brand-600 via-blue-600 to-cyan-500 p-5 text-white shadow-card transition active:scale-[0.99]"
        >
          {/* 背景の心電図ライン演出 */}
          <svg
            aria-hidden="true"
            viewBox="0 0 320 80"
            className="pointer-events-none absolute -bottom-1 right-0 h-20 w-60 text-white/15"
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
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-2.5 py-0.5 text-[10px] font-black tracking-wider text-white backdrop-blur-sm">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-300" />
                ONLINE · 1v1 RATE
              </span>
              <p className="mt-2 text-xl font-black tracking-tight">
                ランダムマッチ
              </p>
              <p className="mt-1 text-xs font-medium text-sky-100">
                5点先取のレート戦・過疎時も全帯域で即マッチ
              </p>
            </div>

            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/20 text-white shadow-sm ring-1 ring-white/25 backdrop-blur-sm">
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

        {/* 2カラムタイル：フレンド対戦 & ひとりで練習（PvE） */}
        <div className="grid grid-cols-2 gap-3">
          <Link
            to="/room/new"
            className="quiz-tap relative flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-4 shadow-card transition active:scale-[0.98] active:bg-slate-50"
          >
            <div
              aria-hidden="true"
              className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-emerald-500 to-teal-400"
            />

            <div className="flex items-center justify-between pt-0.5">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200/70">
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
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-black text-emerald-700">
                2〜6人
              </span>
            </div>

            <div className="mt-4">
              <p className="text-sm font-black tracking-tight text-slate-900">
                フレンド対戦
              </p>
              <p className="mt-0.5 text-[11px] font-medium leading-snug text-slate-500">
                招待URLで合流・問題数も自由に設定
              </p>
            </div>
          </Link>

          <Link
            to="/pve"
            className="quiz-tap relative flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-4 shadow-card transition active:scale-[0.98] active:bg-slate-50"
          >
            <div
              aria-hidden="true"
              className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-amber-400 to-orange-500"
            />

            <div className="flex items-center justify-between pt-0.5">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600 ring-1 ring-amber-200/70">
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
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-black text-amber-700">
                CPU戦
              </span>
            </div>

            <div className="mt-4">
              <p className="text-sm font-black tracking-tight text-slate-900">
                ひとりで練習
              </p>
              <p className="mt-0.5 text-[11px] font-medium leading-snug text-slate-500">
                医学生・研修医・教授の3段階と対戦
              </p>
            </div>
          </Link>
        </div>
      </section>

      {/* クイック復習バナー */}
      <Link
        to="/mistakes"
        className="quiz-tap flex items-center justify-between rounded-2xl border border-slate-200/90 bg-white px-4 py-3.5 shadow-sm transition active:bg-slate-50"
      >
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-500 ring-1 ring-rose-200/70">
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
            <p className="text-xs font-black text-slate-800">
              間違えた問題をリベンジ復習
            </p>
            <p className="text-[11px] font-medium text-slate-500">
              誤答・押し負けをパネル形式で即チェック
            </p>
          </div>
        </div>
        <span className="text-base font-black text-slate-400">›</span>
      </Link>
    </AppFrame>
  );
};
