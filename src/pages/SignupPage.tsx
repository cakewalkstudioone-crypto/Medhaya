import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { PresetAvatar } from '../components/icons/PresetIcons';
import { AppFrame } from '../components/layout/AppFrame';
import { APP_CONFIG } from '../config/appConfig';
import { peekPendingRedirect } from '../hooks/useAuth';
import { getJapaneseAuthErrorMessage, isValidEmailFormat } from '../lib/authErrors';
import { requireAuth } from '../lib/firebase';

export const SignupPage: React.FC = () => {
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const pendingRedirect = peekPendingRedirect();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const trimmedEmail = email.trim();
    if (!isValidEmailFormat(trimmedEmail)) {
      setErrorMessage('メールアドレスの形式が正しくありません。');
      return;
    }
    if (password.length < 6) {
      setErrorMessage('パスワードは6文字以上で設定してください。');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage('確認用パスワードが一致しません。');
      return;
    }

    setSubmitting(true);
    try {
      const auth = requireAuth();
      await createUserWithEmailAndPassword(auth, trimmedEmail, password);
    } catch (error) {
      setErrorMessage(getJapaneseAuthErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppFrame bodyClassName="justify-center px-5 py-8">
      <div className="mb-6 flex flex-col items-center text-center">
        <PresetAvatar iconId="stethoscope" size={64} className="shadow-md ring-4 ring-white" />
        <h1 className="mt-3 text-2xl font-black tracking-tight text-slate-800">
          {APP_CONFIG.APP_NAME}
        </h1>
        <p className="mt-0.5 text-xs font-bold text-slate-500">
          戦績・間違い履歴を端末間で引き継ぎ
        </p>
      </div>

      {pendingRedirect && pendingRedirect.startsWith('/room/') && (
        <div className="mb-4 rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-2.5 text-xs font-bold text-brand-700">
          登録とニックネーム設定が完了すると、招待ルームへ自動で移動します。
        </div>
      )}

      <section className="rounded-2xl bg-white p-5 shadow-card">
        <h2 className="text-base font-black text-slate-800">新規登録</h2>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5" noValidate>
          <div>
            <label htmlFor="signup-email" className="block text-xs font-bold text-slate-600">
              メールアドレス
            </label>
            <input
              id="signup-email"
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

          <div>
            <label htmlFor="signup-password" className="block text-xs font-bold text-slate-600">
              パスワード（6文字以上）
            </label>
            <input
              id="signup-password"
              type="password"
              autoComplete="new-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="6文字以上で入力"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-3 text-sm text-slate-800 outline-none transition focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-100"
            />
          </div>

          <div>
            <label htmlFor="signup-password-confirm" className="block text-xs font-bold text-slate-600">
              パスワード（確認）
            </label>
            <input
              id="signup-password-confirm"
              type="password"
              autoComplete="new-password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="もう一度入力"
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

          <button
            type="submit"
            disabled={submitting}
            className="quiz-tap w-full rounded-xl bg-brand-600 py-3.5 text-sm font-black text-white shadow-sm transition active:translate-y-0.5 active:bg-brand-700 disabled:opacity-60"
          >
            {submitting ? '登録中...' : 'アカウントを作成してはじめる'}
          </button>
        </form>

        <div className="mt-4 border-t border-slate-100 pt-4 text-center text-xs text-slate-500">
          すでにアカウントをお持ちの方は{' '}
          <Link to="/login" className="font-black text-brand-600 hover:underline">
            ログイン
          </Link>
        </div>
      </section>
    </AppFrame>
  );
};
