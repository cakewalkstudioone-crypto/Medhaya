import {
  doc,
  getDoc,
  runTransaction,
  setDoc,
  updateDoc,
  type DocumentData,
} from 'firebase/firestore';
import {
  DEFAULT_ICON_ID,
  isCustomAvatarUrl,
  MAX_CUSTOM_ICON_DATA_URL_LENGTH,
  PRESET_ICONS,
} from '../components/icons/PresetIcons';
import type { PublicUserProfile, UserProfile } from '../types/quiz';
import { requireDb } from './firebase';
import { ELO_INITIAL_RATING, ELO_K_FACTOR } from './gameConfig';
import { calculateNextLoginStreak, getJstDateString } from './jstDate';

export const NICKNAME_MIN_LENGTH = 2;
export const NICKNAME_MAX_LENGTH = 12;
export const BIO_MAX_LENGTH = 100;

const MAX_UPLOAD_FILE_BYTES = 10 * 1024 * 1024; // 10MB

// 禁止制御文字（ASCII制御文字・DEL・C1制御文字・ゼロ幅文字・BOM）
const FORBIDDEN_CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F-\u009F\u200B-\u200D\uFEFF]/g;
// 自己紹介用（改行 \n は許可し、それ以外の制御文字を除去）
const FORBIDDEN_BIO_CONTROL_CHARS_REGEX = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u200B-\u200D\uFEFF]/g;

/**
 * 制御文字を除去し、前後の半角・全角空白をトリムする
 */
export function sanitizeNickname(raw: string): string {
  return raw
    .replace(FORBIDDEN_CONTROL_CHARS_REGEX, '')
    .replace(/^[\s\u3000]+|[\s\u3000]+$/g, '');
}

export function sanitizeBio(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(FORBIDDEN_BIO_CONTROL_CHARS_REGEX, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export type NicknameValidationResult =
  | { ok: true; value: string }
  | { ok: false; error: string };

export function validateNickname(raw: string): NicknameValidationResult {
  const sanitized = sanitizeNickname(raw);
  const length = Array.from(sanitized).length;

  if (length === 0) {
    return { ok: false, error: 'ニックネームを入力してください。' };
  }
  if (length < NICKNAME_MIN_LENGTH) {
    return {
      ok: false,
      error: `ニックネームは${NICKNAME_MIN_LENGTH}文字以上で入力してください。`,
    };
  }
  if (length > NICKNAME_MAX_LENGTH) {
    return {
      ok: false,
      error: `ニックネームは${NICKNAME_MAX_LENGTH}文字以内で入力してください。`,
    };
  }
  return { ok: true, value: sanitized };
}

export type BioValidationResult =
  | { ok: true; value: string }
  | { ok: false; error: string };

export function validateBio(raw: string): BioValidationResult {
  const sanitized = sanitizeBio(raw);
  if (sanitized.length > BIO_MAX_LENGTH) {
    return {
      ok: false,
      error: `自己紹介は${BIO_MAX_LENGTH}文字以内で入力してください。`,
    };
  }
  return { ok: true, value: sanitized };
}

export function normalizeIconId(iconId: string): string {
  if (isCustomAvatarUrl(iconId)) {
    return iconId;
  }
  const exists = PRESET_ICONS.some((icon) => icon.id === iconId);
  return exists ? iconId : DEFAULT_ICON_ID;
}

/**
 * アップロードされた画像ファイルを正方形に中央トリミングし、
 * Firestore/RTDBにそのまま軽量保存できる Data URL（最大128px・JPEG）へ変換する。
 */
export async function createAvatarDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('画像ファイル（JPG / PNG / WebP など）を選択してください。');
  }
  if (file.size > MAX_UPLOAD_FILE_BYTES) {
    throw new Error('画像サイズが大きすぎます（10MB以下の画像を選択してください）。');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('画像を読み込めませんでした。別の画像をお試しください。'));
      el.src = objectUrl;
    });

    const srcWidth = img.naturalWidth || img.width;
    const srcHeight = img.naturalHeight || img.height;
    if (srcWidth <= 0 || srcHeight <= 0) {
      throw new Error('画像サイズが不正です。');
    }

    const cropSize = Math.min(srcWidth, srcHeight);
    const sx = Math.floor((srcWidth - cropSize) / 2);
    const sy = Math.floor((srcHeight - cropSize) / 2);

    const presets: readonly { size: number; quality: number }[] = [
      { size: 128, quality: 0.8 },
      { size: 128, quality: 0.62 },
      { size: 96, quality: 0.6 },
      { size: 80, quality: 0.55 },
    ];

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('画像処理の初期化に失敗しました。');
    }

    for (const preset of presets) {
      canvas.width = preset.size;
      canvas.height = preset.size;
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, preset.size, preset.size);
      ctx.drawImage(img, sx, sy, cropSize, cropSize, 0, 0, preset.size, preset.size);

      const dataUrl = canvas.toDataURL('image/jpeg', preset.quality);
      if (isCustomAvatarUrl(dataUrl) && dataUrl.length <= MAX_CUSTOM_ICON_DATA_URL_LENGTH) {
        return dataUrl;
      }
    }

    throw new Error('画像の圧縮に失敗しました。別の画像でお試しください。');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function parseUserProfileDoc(data: DocumentData | undefined): UserProfile | null {
  if (!data || typeof data.nickname !== 'string') return null;
  const now = Date.now();
  return {
    nickname: data.nickname,
    iconId: typeof data.iconId === 'string' ? normalizeIconId(data.iconId) : DEFAULT_ICON_ID,
    bio: typeof data.bio === 'string' ? data.bio : '',
    rating: typeof data.rating === 'number' ? data.rating : ELO_INITIAL_RATING,
    wins: typeof data.wins === 'number' ? data.wins : 0,
    losses: typeof data.losses === 'number' ? data.losses : 0,
    draws: typeof data.draws === 'number' ? data.draws : 0,
    currentStreak: typeof data.currentStreak === 'number' ? data.currentStreak : 0,
    maxStreak: typeof data.maxStreak === 'number' ? data.maxStreak : 0,
    lastLoginAt: typeof data.lastLoginAt === 'number' ? data.lastLoginAt : now,
    lastLoginDateJst:
      typeof data.lastLoginDateJst === 'string' ? data.lastLoginDateJst : getJstDateString(now),
    loginStreak: typeof data.loginStreak === 'number' && data.loginStreak >= 1 ? data.loginStreak : 1,
    createdAt: typeof data.createdAt === 'number' ? data.createdAt : now,
    updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : now,
  };
}

export function toPublicUserProfile(
  uid: string,
  data: DocumentData | undefined,
): PublicUserProfile | null {
  const parsed = parseUserProfileDoc(data);
  if (!parsed) return null;
  return {
    uid,
    nickname: parsed.nickname,
    iconId: parsed.iconId,
    bio: parsed.bio,
    rating: parsed.rating,
    wins: parsed.wins,
    losses: parsed.losses,
    draws: parsed.draws,
    currentStreak: parsed.currentStreak,
    maxStreak: parsed.maxStreak,
  };
}

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  const db = requireDb();
  const snap = await getDoc(doc(db, 'users', uid));
  if (!snap.exists()) return null;
  return parseUserProfileDoc(snap.data());
}

export async function fetchPublicUserProfile(uid: string): Promise<PublicUserProfile | null> {
  const db = requireDb();
  const snap = await getDoc(doc(db, 'users', uid));
  if (!snap.exists()) return null;
  return toPublicUserProfile(snap.id, snap.data());
}

/**
 * 初回オンボーディングで users/{uid} を新規作成する（emailは保存しない）
 */
export async function createUserProfile(
  uid: string,
  rawNickname: string,
  rawIconId: string,
): Promise<UserProfile> {
  const validation = validateNickname(rawNickname);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  const db = requireDb();
  const now = Date.now();
  const profile: UserProfile = {
    nickname: validation.value,
    iconId: normalizeIconId(rawIconId),
    bio: '',
    rating: ELO_INITIAL_RATING,
    wins: 0,
    losses: 0,
    draws: 0,
    currentStreak: 0,
    maxStreak: 0,
    lastLoginAt: now,
    lastLoginDateJst: getJstDateString(now),
    loginStreak: 1,
    createdAt: now,
    updatedAt: now,
  };

  await setDoc(doc(db, 'users', uid), profile);
  return profile;
}

/**
 * ログイン時・ホーム表示時にログイン履歴とJST連続ログイン日数を更新する
 */
export async function touchUserLogin(
  uid: string,
  currentProfile: UserProfile,
  options: { force?: boolean } = {},
): Promise<void> {
  const now = Date.now();
  const streakResult = calculateNextLoginStreak(
    currentProfile.lastLoginDateJst,
    currentProfile.loginStreak,
    now,
  );

  // 同日かつ直近60秒以内に更新済みなら不要な書き込みをスキップ
  if (
    !options.force &&
    !streakResult.dateChanged &&
    now - currentProfile.lastLoginAt < 60_000
  ) {
    return;
  }

  const db = requireDb();
  await updateDoc(doc(db, 'users', uid), {
    lastLoginAt: now,
    lastLoginDateJst: streakResult.nextDateJst,
    loginStreak: streakResult.nextStreak,
    updatedAt: now,
  });
}

export async function updateUserNickname(uid: string, rawNickname: string): Promise<string> {
  const validation = validateNickname(rawNickname);
  if (!validation.ok) {
    throw new Error(validation.error);
  }
  const db = requireDb();
  await updateDoc(doc(db, 'users', uid), {
    nickname: validation.value,
    updatedAt: Date.now(),
  });
  return validation.value;
}

export async function updateUserIcon(uid: string, rawIconId: string): Promise<string> {
  const iconId = normalizeIconId(rawIconId);
  const db = requireDb();
  await updateDoc(doc(db, 'users', uid), {
    iconId,
    updatedAt: Date.now(),
  });
  return iconId;
}

export async function updateUserBio(uid: string, rawBio: string): Promise<string> {
  const validation = validateBio(rawBio);
  if (!validation.ok) {
    throw new Error(validation.error);
  }
  const db = requireDb();
  await updateDoc(doc(db, 'users', uid), {
    bio: validation.value,
    updatedAt: Date.now(),
  });
  return validation.value;
}

export interface PveRatingUpdateResult {
  ratingBefore: number;
  ratingDelta: number;
  ratingAfter: number;
  currentStreak: number;
}

/**
 * PvE（研修医・教授）での対戦結果をEloレーティング・戦績としてFirestoreへ反映する
 */
export async function applyPveRatedMatchResult(
  uid: string,
  cpuVirtualRating: number,
  outcome: 'win' | 'lose' | 'draw',
): Promise<PveRatingUpdateResult> {
  const db = requireDb();
  const userRef = doc(db, 'users', uid);

  return runTransaction(db, async (tx) => {
    const snap = await tx.get(userRef);
    const data = snap.exists() ? snap.data() : undefined;

    const ratingBefore =
      typeof data?.rating === 'number' ? data.rating : ELO_INITIAL_RATING;
    const prevWins = typeof data?.wins === 'number' ? data.wins : 0;
    const prevLosses = typeof data?.losses === 'number' ? data.losses : 0;
    const prevDraws = typeof data?.draws === 'number' ? data.draws : 0;
    const prevStreak = typeof data?.currentStreak === 'number' ? data.currentStreak : 0;
    const prevMaxStreak = typeof data?.maxStreak === 'number' ? data.maxStreak : 0;

    const expected = 1 / (1 + 10 ** ((cpuVirtualRating - ratingBefore) / 400));
    const actualScore = outcome === 'win' ? 1 : outcome === 'draw' ? 0.5 : 0;
    const rawDelta = Math.round(ELO_K_FACTOR * (actualScore - expected));
    const ratingAfter = Math.max(100, ratingBefore + rawDelta);
    const ratingDelta = ratingAfter - ratingBefore;

    const nextWins = outcome === 'win' ? prevWins + 1 : prevWins;
    const nextLosses = outcome === 'lose' ? prevLosses + 1 : prevLosses;
    const nextDraws = outcome === 'draw' ? prevDraws + 1 : prevDraws;
    const nextStreak =
      outcome === 'win' ? prevStreak + 1 : outcome === 'lose' ? 0 : prevStreak;
    const nextMaxStreak = Math.max(prevMaxStreak, nextStreak);

    tx.update(userRef, {
      rating: ratingAfter,
      wins: nextWins,
      losses: nextLosses,
      draws: nextDraws,
      currentStreak: nextStreak,
      maxStreak: nextMaxStreak,
      updatedAt: Date.now(),
    });

    return {
      ratingBefore,
      ratingDelta,
      ratingAfter,
      currentStreak: nextStreak,
    };
  });
}

export function calculateWinRatePercent(wins: number, losses: number): number {
  const decided = wins + losses;
  if (decided <= 0) return 0;
  return Math.round((wins / decided) * 1000) / 10;
}
