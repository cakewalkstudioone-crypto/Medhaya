import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { PresetAvatar } from '../components/icons/PresetIcons';
import { AppFrame, MuteToggleButton } from '../components/layout/AppFrame';
import { APP_CONFIG } from '../config/appConfig';
import { useAuth } from '../hooks/useAuth';
import { getRankByRating } from '../lib/gameConfig';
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

  const header = (
    <header className="sticky top-0 z-10 bg-brand-600 px-3.5 py-3 text-white shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <Link
          to="/profile"
          className="quiz-tap flex min-w-0 flex-1 items-center gap-2.5 rounded-xl bg-white/10 px-2.5 py-1.5 transition active:bg-white/20"
        >
          <PresetAvatar iconId={profile.iconId} size={38} className="ring-2 ring-white/50" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-black leading-tight">{profile.nickname}</p>
            <div className="mt-0.5 flex items-center gap-2 text-[11px] font-bold text-blue-100 tabular-nums">
              <span className="rounded bg-white/20 px-1.5 py-0.2 text-[10px] font-black text-white">
                {rank.label}
              </span>
              <span>R {profile.rating}</span>
              <span>🔥 {profile.loginStreak}日</span>
            </div>
          </div>
        </Link>

        <div className="flex items-center gap-1.5">
          <MuteToggleButton className="bg-white/15 text-white active:bg-white/25" />
          <Link
            to="/profile"
            aria-label="プロフィールへ移動"
            className="quiz-tap flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-white transition active:bg-white/25"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2">
              <circle cx="12" cy="8" r="4" />
              <path d="M5 20c1.4-3.4 4-5 7-5s5.6 1.6 7 5" strokeLinecap="round" />
            </svg>
          </Link>
        </div>
      </div>
    </header>
  );

  return (
    <AppFrame header={header} showBottomNav bodyClassName="justify-center gap-4 px-4 py-6">
      <div className="text-center">
        <h1 className="text-2xl font-black tracking-tight text-slate-800">
          {APP_CONFIG.APP_NAME}
        </h1>
        <p className="mt-0.5 text-xs font-bold text-slate-500">{APP_CONFIG.APP_SUBTITLE}</p>
      </div>

      {/* 縦並び大型3ボタン */}
      <div className="flex flex-col gap-3.5">
        <Link
          to="/matchmaking"
          className="quiz-tap group flex items-center justify-between rounded-2xl bg-brand-600 px-5 py-5 text-white shadow-card transition active:translate-y-0.5 active:bg-brand-700"
        >
          <div>
            <p className="text-lg font-black tracking-tight">ランダムマッチ（1v1）</p>
            <p className="mt-0.5 text-xs font-medium text-blue-100">
              5点先取・レート戦ですぐに対戦
            </p>
          </div>
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-lg font-black">
            VS
          </span>
        </Link>

        <Link
          to="/room/new"
          className="quiz-tap group flex items-center justify-between rounded-2xl bg-emerald-600 px-5 py-5 text-white shadow-card transition active:translate-y-0.5 active:bg-emerald-700"
        >
          <div>
            <p className="text-lg font-black tracking-tight">フレンド対戦（複数人）</p>
            <p className="mt-0.5 text-xs font-medium text-emerald-100">
              最大6人・招待URLですぐ合流
            </p>
          </div>
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-sm font-black">
            2〜6
          </span>
        </Link>

        <Link
          to="/pve"
          className="quiz-tap group flex items-center justify-between rounded-2xl border-2 border-amber-300 bg-amber-50 px-5 py-5 text-amber-950 shadow-card transition active:translate-y-0.5 active:bg-amber-100"
        >
          <div>
            <p className="text-lg font-black tracking-tight">ひとりで練習（PvE）</p>
            <p className="mt-0.5 text-xs font-medium text-amber-800">
              待機ゼロ・対CPUで早押し反復
            </p>
          </div>
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-amber-400/30 text-sm font-black text-amber-900">
            CPU
          </span>
        </Link>
      </div>
    </AppFrame>
  );
};
