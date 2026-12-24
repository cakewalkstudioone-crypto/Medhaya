import React from 'react';
import { APP_CONFIG } from '../config/appConfig';
import { firebaseStatus } from '../lib/firebase';
import { PresetAvatar } from './icons/PresetIcons';

interface FirebaseUnconfiguredScreenProps {
  onContinueToLocalCheck?: () => void;
}

export const FirebaseUnconfiguredScreen: React.FC<FirebaseUnconfiguredScreenProps> = ({
  onContinueToLocalCheck,
}) => {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-[480px] flex-col bg-slate-50 shadow-frame">
      <header className="flex items-center gap-3 bg-brand-600 px-5 py-4 text-white">
        <PresetAvatar iconId="stethoscope" size={38} className="ring-2 ring-white/40" />
        <div>
          <h1 className="text-lg font-black tracking-tight">{APP_CONFIG.APP_NAME}</h1>
          <p className="text-xs font-medium text-blue-100">{APP_CONFIG.APP_SUBTITLE}</p>
        </div>
      </header>

      <main className="flex flex-1 flex-col gap-4 p-5">
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-slate-800 shadow-card">
          <h2 className="text-base font-bold text-amber-900">
            Firebase設定（src/config/firebaseConfig.ts）が未入力です
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-amber-800">
            アカウント認証・戦績保存・オンライン対戦を有効にするには、FirebaseコンソールでWebアプリを登録し、設定値を入力してビルドしてください。
          </p>

          {firebaseStatus.missingFields.length > 0 && (
            <div className="mt-3 rounded-xl bg-white/80 p-3">
              <p className="text-xs font-bold text-slate-600">未設定または不正な項目：</p>
              <ul className="mt-1.5 flex flex-wrap gap-1.5">
                {firebaseStatus.missingFields.map((field) => (
                  <li
                    key={field}
                    className="rounded-md bg-amber-100 px-2 py-0.5 font-mono text-xs font-semibold text-amber-900"
                  >
                    {field}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {firebaseStatus.warnings.length > 0 && (
            <div className="mt-3 space-y-1 text-xs leading-relaxed text-amber-900">
              {firebaseStatus.warnings.map((warning, idx) => (
                <p key={idx}>・{warning}</p>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-card">
          <h3 className="text-sm font-bold text-slate-800">設定チェックリスト</h3>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-slate-600">
            <li>Firebaseで Authentication（メール/パスワード）・Firestore・Realtime Database を有効化</li>
            <li>
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">
                src/config/firebaseConfig.ts
              </code>{' '}
              に各値（<code className="rounded bg-slate-100 px-1 py-0.5 font-mono">databaseURL</code>含む）を記入
            </li>
            <li>
              Authentication → 設定 → 承認済みドメイン に{' '}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">
                {'<username>.github.io'}
              </code>{' '}
              を追加
            </li>
          </ol>
        </section>

        {onContinueToLocalCheck && (
          <button
            type="button"
            onClick={onContinueToLocalCheck}
            className="quiz-tap mt-auto rounded-xl bg-brand-600 px-4 py-3.5 text-sm font-bold text-white shadow-sm transition active:translate-y-0.5 active:bg-brand-700"
          >
            基盤動作確認（CSV・パネル生成・SE）を開く
          </button>
        )}
      </main>
    </div>
  );
};
