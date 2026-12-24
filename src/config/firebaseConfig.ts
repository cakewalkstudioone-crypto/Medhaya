import type { FirebaseOptions } from 'firebase/app';

/**
 * Firebase Web SDK設定値
 * Firebaseコンソール「プロジェクトの設定 → マイアプリ（ウェブ）」から値を貼り付けてください。
 * 公開リポジトリに置いて問題ない設計ですが、必ず以下を併用してください：
 * 1. Firestore / Realtime Database のセキュリティルール適用（テストモード禁止）
 * 2. Google Cloud Console で APIキーのHTTPリファラー制限（https://<username>.github.io/*）
 */
export const firebaseConfig: FirebaseOptions = {
  apiKey: 'AIzaSyAdmqUXiaCQJ4cVlIAx50jwlT7oH1n7MLU',
  authDomain: 'medheya-3698d.firebaseapp.com',
  databaseURL: 'https://medheya-3698d-default-rtdb.asia-southeast1.firebasedatabase.app/',
  projectId: 'medheya-3698d',
  storageBucket: 'medheya-3698d.firebasestorage.app',
  messagingSenderId: '438307411533',
  appId: '1:438307411533:web:d5239d110eb2307cdcae04',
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
