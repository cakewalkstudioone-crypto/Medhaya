import type { FirebaseOptions } from 'firebase/app';

const env = import.meta.env;

function readEnv(value: string | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Firebase Web SDK 設定値
 * 公開リポジトリへ直書きせず、環境変数（.env.local / GitHub Actions Secrets）から読み込む。
 */
export const firebaseConfig: FirebaseOptions = {
  apiKey: readEnv(env.VITE_FIREBASE_API_KEY),
  authDomain: readEnv(env.VITE_FIREBASE_AUTH_DOMAIN),
  databaseURL: readEnv(env.VITE_FIREBASE_DATABASE_URL),
  projectId: readEnv(env.VITE_FIREBASE_PROJECT_ID),
  storageBucket: readEnv(env.VITE_FIREBASE_STORAGE_BUCKET),
  messagingSenderId: readEnv(env.VITE_FIREBASE_MESSAGING_SENDER_ID),
  appId: readEnv(env.VITE_FIREBASE_APP_ID),
};

export const FIREBASE_CONFIG_REQUIRED_KEYS: readonly (keyof FirebaseOptions)[] = [
  'apiKey',
  'authDomain',
  'databaseURL',
  'projectId',
  'appId',
];

export function isPlaceholderValue(value: string | undefined): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  if (trimmed.length === 0) return true;
  return trimmed.includes('YOUR_') || trimmed.includes('REPLACE_ME');
}
