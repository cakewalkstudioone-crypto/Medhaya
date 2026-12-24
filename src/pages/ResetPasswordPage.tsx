import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { sendPasswordResetEmail } from 'firebase/auth';
import { PresetAvatar } from '../components/icons/PresetIcons';
import { AppFrame } from '../components/layout/AppFrame';
import { APP_CONFIG } from '../config/appConfig';
import { getJapaneseAuthErrorMessage, isValidEmailFormat } from '../lib/authErrors';
import { requireAuth } from '../lib/firebase';

export const ResetPasswordPage: React.FC = () => {
  const [email, setEmail] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [sentEmail, setSentEmail] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSentEmail(null);

    const trimmedEmail = email.trim();
    if (!isValidEmailFormat(trimmedEmail)) {
      setErrorMessage('メールアドレスの形式が正しくありません。');
      return;
    }

    setSubmitting(true);
    try {
      const auth = requireAuth();
      await sendPasswordResetEmail(auth, trimmedEmail);
      setSentEmail(trimmedEmail);
    } catch (error) {
      setErrorMessage(getJapaneseAuthErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppFrame bodyClassName="justify-center px-5 py-8">
      <div className="mb-6 flex flex-col items-center text-center">
        <PresetAvatar iconId="stethoscope" size={56} className="shadow-md ring-4 ring-white" />
        <h1 className="mt-2.5 text-xl font-black tracking-tight text-slate-800">
          {APP_CONFIG.APP_NAME}
        </h1>
      </div>

      <section className="rounded-2xl bg-white p-5 shadow-card">
        <h2 className="text-base font-black text-slate-800">パスワード再設定</h2>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">
          登録済みのメールアドレスを入力すると、パスワード再設定用のリンクを送信します。
        </p>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5" noValidate>
          <div>
            <label htmlFor="reset-email" className="block text-xs font-bold text-slate-600">
              メールアドレス
            </label>
            <input
              id="reset-email"
              type="email"
              autoComplete="email"
              inputMode="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="student@example.com"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-3 text-sm text-slate-800 outline-none transition focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-100"
            />
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium leading-relaxed text-rose-700"
            >
              {errorMessage}
            </div>
          )}

          {sentEmail && (
            <div
              role="status"
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium leading-relaxed text-emerald-800"
            >
              <span className="font-bold">{sentEmail}</span> 宛にパスワード再設定メールを送信しました。迷惑メールフォルダもあわせてご確認ください。
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="quiz-tap w-full rounded-xl bg-brand-600 py-3.5 text-sm font-black text-white shadow-sm transition active:translate-y-0.5 active:bg-brand-700 disabled:opacity-60"
          >
            {submitting ? '送信中...' : 'リセットメールを送信'}
          </button>
        </form>

        <div className="mt-4 border-t border-slate-100 pt-4 text-center text-xs">
          <Link to="/login" className="font-bold text-brand-600 hover:underline">
            ログイン画面へ戻る
          </Link>
        </div>
      </section>
    </AppFrame>
  );
};
