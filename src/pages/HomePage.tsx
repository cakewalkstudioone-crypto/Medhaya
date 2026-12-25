import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PresetAvatar } from '../components/icons/PresetIcons';
import { AppFrame, MuteToggleButton } from '../components/layout/AppFrame';
import { APP_CONFIG } from '../config/appConfig';
import { useAuth } from '../hooks/useAuth';
import {
  getRankByRating,
  MAX_MULTI_PLAYERS,
  ONE_V_ONE_WIN_SCORE,
} from '../lib/gameConfig';
import { subscribeMistakes } from '../lib/mistakes';
import { refreshQuestionsInBackground } from '../lib/questionLoader';
import { soundManager } from '../lib/soundManager';

export const HomePage: React.FC = () => {
  const { user, profile, touchLoginHistory } = useAuth();
  const [unmasteredMistakeCount, setUnmasteredMistakeCount] = useState<number>(0);

  // ホーム画面表示時にJSTログイン履歴の確認・更新＆CSVバックグラウンド更新を行う
  useEffect(() => {
    void touchLoginHistory(false);
    refreshQuestionsInBackground();
  }, [touchLoginHistory]);

  // 未克服の間違い問題数を購読して4枚目カードに表示
  useEffect(() => {
    if (!user) return;
    return subscribeMistakes(
      user.uid,
      (records) => {
        setUnmasteredMistakeCount(records.filter((r) => !r.isMastered).length);
      },
      () => {
        // 取得失敗時は0のまま静かにフォールバック
      },
    );
  }, [user]);

  if (!profile) return null;

  const rank = getRankByRating(profile.rating);

  const header = (
    <header className="sticky top-0 z-20 bg-[#f8fafd]/85 px-4 pb-2 pt-3 backdrop-blur-md">
      <div className="flex items-center justify-between gap-2.5">
        {/* 左：角丸白カードのプロフィール表示 */}
        <Link
          to="/profile"
          className="quiz-tap flex min-w-0 items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-white py-1.5 pl-2 pr-3 shadow-[0_4px_14px_-6px_rgba(15,23,42,0.12)] transition active:scale-[0.98] active:bg-slate-50"
        >
          <div className="relative shrink-0">
            <PresetAvatar
              iconId={profile.iconId}
              size={36}
              className="ring-2 ring-slate-100"
            />
            <span
              className={`absolute -bottom-0.5 -right-0.5 rounded px-1 py-0.5 text-[9px] font-black leading-none ring-2 ring-white ${rank.badgeColor} ${rank.textColor}`}
            >
              {rank.label}
            </span>
          </div>

          <div className="min-w-0">
            <p className="max-w-[140px] truncate text-xs font-black leading-tight text-slate-800">
              {profile.nickname}
            </p>
            <div className="mt-0.5 flex items-center gap-1.5 text-[10px] font-bold tabular-nums text-slate-500">
              <span>R {profile.rating}</span>
              <span className="text-slate-300">·</span>
              <span className="text-orange-500">🔥{profile.loginStreak}日</span>
            </div>
          </div>
        </Link>

        {/* 右：音量・設定の細線アイコン */}
        <div className="flex shrink-0 items-center gap-2">
          <MuteToggleButton className="border border-slate-200/80 bg-white text-slate-600 shadow-[0_4px_12px_-6px_rgba(15,23,42,0.12)] active:bg-slate-100" />
          <Link
            to="/profile"
            aria-label="プロフィール・設定"
            title="プロフィール・設定"
            className="quiz-tap flex h-9 w-9 items-center justify-center rounded-full border border-slate-200/80 bg-white text-slate-600 shadow-[0_4px_12px_-6px_rgba(15,23,42,0.12)] transition active:bg-slate-100"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-[18px] w-[18px]"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </Link>
        </div>
      </div>
    </header>
  );

  return (
    <AppFrame
      header={header}
      showBottomNav
      frameClassName="bg-[#f8fafd]"
      bodyClassName="gap-4 bg-gradient-to-b from-[#f8fafd] via-[#f4f8fc] to-[#edf3fa] px-4 pb-6 pt-2"
    >
      {/* 中央ロゴエリア */}
      <section className="flex flex-col items-center pt-1 text-center">
        {/* 聴診器＋早押しボタンのラインロゴ */}
        <div className="flex h-15 w-15 items-center justify-center rounded-2xl border border-slate-200/80 bg-white p-2 shadow-[0_8px_24px_-10px_rgba(37,99,235,0.22)]">
          <svg
            viewBox="0 0 56 56"
            className="h-11 w-11"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {/* 聴診器パーツ */}
            <path
              d="M11 12v10a9 9 0 0 0 18 0V12"
              stroke="#1e3a8a"
              strokeWidth="2.1"
            />
            <line x1="9" y1="12" x2="13" y2="12" stroke="#1e3a8a" strokeWidth="2.1" />
            <line x1="27" y1="12" x2="31" y2="12" stroke="#1e3a8a" strokeWidth="2.1" />
            <path
              d="M20 31v7a9.5 9.5 0 0 0 19 0v-2"
              stroke="#1e3a8a"
              strokeWidth="2.1"
            />
            {/* 早押しボタンパーツ */}
            <path
              d="M32.5 34.5h13a1.5 1.5 0 0 1 1.5 1.5v1a2 2 0 0 1-2 2H33a2 2 0 0 1-2-2v-1a1.5 1.5 0 0 1 1.5-1.5z"
              stroke="#0284c7"
              strokeWidth="2"
            />
            <path
              d="M34 34.5a5 5 0 0 1 10 0"
              stroke="#0284c7"
              strokeWidth="2"
            />
            {/* 早押し発光ライン */}
            <line x1="39" y1="21.5" x2="39" y2="25" stroke="#38bdf8" strokeWidth="2" />
            <line x1="32.5" y1="24" x2="34.8" y2="26.3" stroke="#38bdf8" strokeWidth="2" />
            <line x1="45.5" y1="24" x2="43.2" y2="26.3" stroke="#38bdf8" strokeWidth="2" />
          </svg>
        </div>

        <h1 className="mt-2.5 text-[28px] font-black leading-none tracking-tight text-slate-900">
          {APP_CONFIG.APP_NAME}
        </h1>
        <p className="mt-1.5 text-xs font-bold tracking-[0.14em] text-slate-500">
          {APP_CONFIG.APP_SUBTITLE}
        </p>
        <span className="mt-2 inline-flex items-center rounded-full border border-sky-200/90 bg-white/90 px-3.5 py-1 text-[11px] font-bold tracking-wider text-sky-700 shadow-[0_2px_8px_-4px_rgba(2,132,199,0.2)]">
          CBT・国試対策
        </span>
      </section>

      {/* メインボタン：厚みのある縦4枚の角丸グラデーションカード */}
      <section className="flex flex-col gap-3.5">
        {/* 1. コーラルオレンジ：ランダムマッチ (1v1) */}
        <Link
          to="/matchmaking"
          onPointerDown={() => soundManager.unlock()}
          className="quiz-tap group relative flex min-h-[104px] items-center justify-between overflow-hidden rounded-[22px] bg-gradient-to-br from-[#ff6b57] via-[#ff7e54] to-[#ff9f5a] px-5 py-5 text-white shadow-[0_14px_28px_-12px_rgba(255,107,87,0.62)] transition active:scale-[0.985]"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-6 -top-8 h-32 w-32 rounded-full bg-white/15 blur-2xl"
          />

          <div className="relative min-w-0 pr-3">
            <span className="inline-flex items-center rounded-md bg-white/20 px-2.5 py-0.5 text-[10px] font-extrabold tracking-[0.16em] text-white backdrop-blur-sm">
              RANKED
            </span>
            <p className="mt-2 text-[20px] font-black leading-tight tracking-tight">
              ランダムマッチ (1v1)
            </p>
            <p className="mt-1.5 text-xs font-semibold leading-snug text-white/95">
              {ONE_V_ONE_WIN_SCORE}pt先取のレート戦・全帯域で即マッチ
            </p>
          </div>

          {/* 白線アイコン：早押しブザー＋雷 */}
          <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur-sm">
            <svg
              viewBox="0 0 40 40"
              className="h-9 w-9 text-white"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {/* 雷 */}
              <path d="M21 5l-5 8h4.5l-1.5 6.5 5.5-8.5H20L21 5z" />
              {/* ブザーボタン */}
              <path d="M11 27a9 9 0 0 1 18 0" />
              <rect x="7" y="27" width="26" height="5.5" rx="2.5" />
            </svg>
          </div>
        </Link>

        {/* 2. ブルー〜シアン：フレンド対戦 (複数人) */}
        <Link
          to="/room/new"
          onPointerDown={() => soundManager.unlock()}
          className="quiz-tap group relative flex min-h-[104px] items-center justify-between overflow-hidden rounded-[22px] bg-gradient-to-br from-[#2563eb] via-[#0ea5e9] to-[#22d3ee] px-5 py-5 text-white shadow-[0_14px_28px_-12px_rgba(14,165,233,0.58)] transition active:scale-[0.985]"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-6 -top-8 h-32 w-32 rounded-full bg-white/15 blur-2xl"
          />

          <div className="relative min-w-0 pr-3">
            <span className="inline-flex items-center rounded-md bg-white/20 px-2.5 py-0.5 text-[10px] font-extrabold tracking-[0.16em] text-white backdrop-blur-sm">
              MULTIPLAYER
            </span>
            <p className="mt-2 text-[20px] font-black leading-tight tracking-tight">
              フレンド対戦 (複数人)
            </p>
            <p className="mt-1.5 text-xs font-semibold leading-snug text-white/95">
              招待URLで合流・最大{MAX_MULTI_PLAYERS}人でリアルタイム対戦
            </p>
          </div>

          {/* 白線アイコン：繋がる複数人 */}
          <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur-sm">
            <svg
              viewBox="0 0 40 40"
              className="h-9 w-9 text-white"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {/* 中央の人 */}
              <circle cx="20" cy="14" r="4" />
              <path d="M13 29v-2a7 7 0 0 1 14 0v2" />
              {/* 左の人 */}
              <circle cx="9.5" cy="17.5" r="2.8" />
              <path d="M5.5 29v-1.5a4.8 4.8 0 0 1 5-4.7" />
              {/* 右の人 */}
              <circle cx="30.5" cy="17.5" r="2.8" />
              <path d="M34.5 29v-1.5a4.8 4.8 0 0 0-5-4.7" />
              {/* 繋がりライン */}
              <path d="M13 10.5a10.5 10.5 0 0 1 14 0" strokeOpacity="0.75" />
            </svg>
          </div>
        </Link>

        {/* 3. エメラルドグリーン：ひとりで練習 (PvE) */}
        <Link
          to="/pve"
          onPointerDown={() => soundManager.unlock()}
          className="quiz-tap group relative flex min-h-[104px] items-center justify-between overflow-hidden rounded-[22px] bg-gradient-to-br from-[#059669] via-[#10b981] to-[#34d399] px-5 py-5 text-white shadow-[0_14px_28px_-12px_rgba(16,185,129,0.55)] transition active:scale-[0.985]"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-6 -top-8 h-32 w-32 rounded-full bg-white/15 blur-2xl"
          />

          <div className="relative min-w-0 pr-3">
            <span className="inline-flex items-center rounded-md bg-white/20 px-2.5 py-0.5 text-[10px] font-extrabold tracking-[0.16em] text-white backdrop-blur-sm">
              SOLO
            </span>
            <p className="mt-2 text-[20px] font-black leading-tight tracking-tight">
              ひとりで練習 (PvE)
            </p>
            <p className="mt-1.5 text-xs font-semibold leading-snug text-white/95">
              CPUと早押し練習・研修医と教授はレート対象
            </p>
          </div>

          {/* 白線アイコン：ロボット顔 */}
          <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur-sm">
            <svg
              viewBox="0 0 40 40"
              className="h-9 w-9 text-white"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {/* アンテナ */}
              <line x1="20" y1="7" x2="20" y2="12" />
              <circle cx="20" cy="6" r="1.5" />
              {/* 顔本体 */}
              <rect x="9" y="12" width="22" height="19" rx="5.5" />
              {/* 左右の耳 */}
              <line x1="6" y1="19" x2="9" y2="19" />
              <line x1="31" y1="19" x2="34" y2="19" />
              {/* 目 */}
              <circle cx="15.5" cy="20" r="1.7" fill="currentColor" stroke="none" />
              <circle cx="24.5" cy="20" r="1.7" fill="currentColor" stroke="none" />
              {/* 口 */}
              <path d="M16 26h8" />
            </svg>
          </div>
        </Link>

        {/* 4. バイオレット〜フューシャ：弱点リベンジ (5問早押し) */}
        <Link
          to="/revenge"
          onPointerDown={() => soundManager.unlock()}
          className="quiz-tap group relative flex min-h-[104px] items-center justify-between overflow-hidden rounded-[22px] bg-gradient-to-br from-[#7c3aed] via-[#9333ea] to-[#c026d3] px-5 py-5 text-white shadow-[0_14px_28px_-12px_rgba(147,51,234,0.52)] transition active:scale-[0.985]"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-6 -top-8 h-32 w-32 rounded-full bg-white/15 blur-2xl"
          />

          <div className="relative min-w-0 pr-3">
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center rounded-md bg-white/20 px-2.5 py-0.5 text-[10px] font-extrabold tracking-[0.16em] text-white backdrop-blur-sm">
                REVENGE
              </span>
              {unmasteredMistakeCount > 0 && (
                <span className="inline-flex items-center rounded-md bg-amber-300 px-2 py-0.5 text-[10px] font-black text-amber-950 tabular-nums">
                  未克服 {unmasteredMistakeCount}問
                </span>
              )}
            </div>
            <p className="mt-2 text-[20px] font-black leading-tight tracking-tight">
              弱点リベンジ (5問早押し)
            </p>
            <p className="mt-1.5 text-xs font-semibold leading-snug text-white/95">
              間違い履歴からランダム5問を連戦・正解で自動克服
            </p>
          </div>

          {/* 白線アイコン：ターゲット＋リトライ矢印 */}
          <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur-sm">
            <svg
              viewBox="0 0 40 40"
              className="h-9 w-9 text-white"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M29.5 15.5A10.5 10.5 0 1 0 30 23" />
              <polyline points="30 9.5 30 16 23.5 16" />
              <circle cx="20" cy="20" r="3.5" />
            </svg>
          </div>
        </Link>
      </section>
    </AppFrame>
  );
};
