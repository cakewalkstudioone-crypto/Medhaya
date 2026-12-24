import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  DEFAULT_ICON_ID,
  PRESET_ICONS,
  PresetAvatar,
} from '../components/icons/PresetIcons';
import { AppFrame } from '../components/layout/AppFrame';
import { APP_CONFIG } from '../config/appConfig';
import { consumePendingRedirect, useAuth } from '../hooks/useAuth';
import {
  createUserProfile,
  NICKNAME_MAX_LENGTH,
  NICKNAME_MIN_LENGTH,
  validateNickname,
} from '../lib/userProfile';

export const OnboardingPage: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [nickname, setNickname] = useState<string>('');
  const [selectedIconId, setSelectedIconId] = useState<string>(DEFAULT_ICON_ID);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!user) {
      setErrorMessage('ログイン情報が見つかりません。再度ログインしてください。');
      return;
    }

    const validation = validateNickname(nickname);
    if (!validation.ok) {
      setErrorMessage(validation.error);
      return;
    }

    setSubmitting(true);
    try {
      await createUserProfile(user.uid, validation.value, selectedIconId);
      const nextTarget = consumePendingRedirect() ?? '/';
      navigate(nextTarget, { replace: true });
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : 'プロフィールの保存に失敗しました。通信状況を確認してください。';
      setErrorMessage(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppFrame bodyClassName="justify-center px-5 py-6">
      <div className="mb-5 text-center">
        <p className="text-xs font-bold text-brand-600">{APP_CONFIG.APP_NAME} へようこそ</p>
        <h1 className="mt-1 text-xl font-black text-slate-800">プロフィール設定</h1>
        <p className="mt-1 text-xs text-slate-500">
          対戦画面で表示する名前とアイコンを選んでください（あとから変更できます）
        </p>
      </div>

      <section className="rounded-2xl bg-white p-5 shadow-card">
        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
          {/* 選択中プレビュー */}
          <div className="flex items-center gap-3.5 rounded-xl bg-slate-50 p-3">
            <PresetAvatar iconId={selectedIconId} size={52} className="ring-2 ring-white shadow-sm" />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold text-slate-400">対戦時の表示</p>
              <p className="truncate text-base font-black text-slate-800">
                {nickname.trim() || 'ニックネーム未入力'}
              </p>
            </div>
          </div>

          {/* 1. ニックネーム */}
          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="onboarding-nickname" className="text-xs font-bold text-slate-700">
                ニックネーム
              </label>
              <span className="text-[11px] font-medium text-slate-400 tabular-nums">
                {NICKNAME_MIN_LENGTH}〜{NICKNAME_MAX_LENGTH}文字
              </span>
            </div>
            <input
              id="onboarding-nickname"
              type="text"
              maxLength={24}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="例：Dr.タロウ"
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-3 text-sm font-bold text-slate-800 outline-none transition focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-100"
            />
          </div>

          {/* 2. プリセットアイコン */}
          <div>
            <p className="text-xs font-bold text-slate-700">アイコンを選択</p>
            <div className="mt-2 grid grid-cols-5 gap-2.5">
              {PRESET_ICONS.map((icon) => {
                const isSelected = icon.id === selectedIconId;
                return (
                  <button
                    key={icon.id}
                    type="button"
                    onClick={() => setSelectedIconId(icon.id)}
                    aria-pressed={isSelected}
                    className={`quiz-tap flex flex-col items-center gap-1 rounded-xl p-1.5 transition ${
                      isSelected
                        ? 'bg-brand-50 ring-2 ring-brand-600'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <PresetAvatar iconId={icon.id} size={42} />
                    <span
                      className={`text-[10px] font-bold ${
                        isSelected ? 'text-brand-700' : 'text-slate-500'
                      }`}
                    >
                      {icon.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
            >
              {errorMessage}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="quiz-tap w-full rounded-xl bg-brand-600 py-3.5 text-sm font-black text-white shadow-sm transition active:translate-y-0.5 active:bg-brand-700 disabled:opacity-60"
          >
            {submitting ? '保存中...' : 'はじめる'}
          </button>
        </form>

        <div className="mt-4 border-t border-slate-100 pt-3 text-center">
          <button
            type="button"
            onClick={() => void logout()}
            className="text-xs font-bold text-slate-400 hover:text-slate-600"
          >
            別のアカウントでログインする
          </button>
        </div>
      </section>
    </AppFrame>
  );
};
