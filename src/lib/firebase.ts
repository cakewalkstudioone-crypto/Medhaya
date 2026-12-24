import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import { getDatabase, type Database } from 'firebase/database';
import { getFirestore, type Firestore } from 'firebase/firestore';
import {
  FIREBASE_CONFIG_REQUIRED_KEYS,
  firebaseConfig,
  isPlaceholderValue,
} from '../config/firebaseConfig';

export interface FirebaseInitStatus {
  configured: boolean;
  missingFields: string[];
  warnings: string[];
}

const missingFields: string[] = [];
const warnings: string[] = [];

for (const key of FIREBASE_CONFIG_REQUIRED_KEYS) {
  const value = firebaseConfig[key];
  if (isPlaceholderValue(typeof value === 'string' ? value : undefined)) {
    missingFields.push(key);
  }
}

const rawDatabaseUrl = typeof firebaseConfig.databaseURL === 'string'
  ? firebaseConfig.databaseURL.trim()
  : '';

if (rawDatabaseUrl.length === 0) {
  warnings.push(
    'databaseURL が空です。FirebaseコンソールでRealtime Databaseを作成し、src/config/firebaseConfig.ts に databaseURL を設定してください。',
  );
  console.warn(
    '[MedHaya] firebaseConfig.databaseURL が未設定です。Realtime Database機能（オンライン対戦）を使用するには src/config/firebaseConfig.ts の databaseURL を設定してください。',
  );
} else if (
  !isPlaceholderValue(rawDatabaseUrl) &&
  !rawDatabaseUrl.startsWith('https://') &&
  !rawDatabaseUrl.startsWith('http://')
) {
  warnings.push('databaseURL は https:// で始まる正しいRealtime Database URLを指定してください。');
  if (!missingFields.includes('databaseURL')) {
    missingFields.push('databaseURL');
  }
}

let firebaseApp: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;
let rtdb: Database | null = null;

if (missingFields.length === 0) {
  try {
    firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    auth = getAuth(firebaseApp);
    db = getFirestore(firebaseApp);
    rtdb = getDatabase(firebaseApp, rawDatabaseUrl);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    warnings.push(`Firebaseの初期化に失敗しました: ${message}`);
    console.error('[MedHaya] Firebase初期化エラー:', error);
    firebaseApp = null;
    auth = null;
    db = null;
    rtdb = null;
  }
}

export const firebaseStatus: FirebaseInitStatus = {
  configured: firebaseApp !== null && auth !== null && db !== null && rtdb !== null,
  missingFields,
  warnings,
};

export { firebaseApp, auth, db, rtdb };

export function isFirebaseReady(): boolean {
  return firebaseStatus.configured;
}

export function requireAuth(): Auth {
  if (!auth) {
    throw new Error('Firebase設定（src/config/firebaseConfig.ts）が未入力のため認証を開始できません。');
  }
  return auth;
}

export function requireDb(): Firestore {
  if (!db) {
    throw new Error('Firebase設定（src/config/firebaseConfig.ts）が未入力のためFirestoreに接続できません。');
  }
  return db;
}

export function requireRtdb(): Database {
  if (!rtdb) {
    throw new Error('Firebase設定（src/config/firebaseConfig.ts）が未入力のためRealtime Databaseに接続できません。');
  }
  return rtdb;
}
