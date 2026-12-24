const JST_TIMEZONE = 'Asia/Tokyo';
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * 端末のローカルタイムゾーンに依存せず、Asia/Tokyo 基準の YYYY-MM-DD を返す
 */
export function getJstDateString(timestampMs: number = Date.now()): string {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: JST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(new Date(timestampMs));
  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

function parseIsoDateToUtcDayMs(isoDate: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const utc = Date.UTC(year, month - 1, day);
  const verify = new Date(utc);
  if (
    verify.getUTCFullYear() !== year ||
    verify.getUTCMonth() !== month - 1 ||
    verify.getUTCDate() !== day
  ) {
    return null;
  }
  return utc;
}

export interface LoginStreakUpdateResult {
  nextDateJst: string;
  nextStreak: number;
  dateChanged: boolean;
}

/**
 * Asia/Tokyo 基準で連続ログイン日数を計算する。
 * - 前回がJST今日 → 据え置き（最小1）
 * - 前回がJST昨日 → +1
 * - 一昨日以前または不正値 → 1 にリセット
 */
export function calculateNextLoginStreak(
  lastLoginDateJst: string | null | undefined,
  currentStreak: number,
  nowMs: number = Date.now(),
): LoginStreakUpdateResult {
  const todayJst = getJstDateString(nowMs);
  const safeCurrentStreak = Number.isFinite(currentStreak) && currentStreak >= 1
    ? Math.floor(currentStreak)
    : 1;

  if (!lastLoginDateJst) {
    return {
      nextDateJst: todayJst,
      nextStreak: 1,
      dateChanged: true,
    };
  }

  if (lastLoginDateJst === todayJst) {
    return {
      nextDateJst: todayJst,
      nextStreak: safeCurrentStreak,
      dateChanged: false,
    };
  }

  const prevUtc = parseIsoDateToUtcDayMs(lastLoginDateJst);
  const todayUtc = parseIsoDateToUtcDayMs(todayJst);
  if (prevUtc === null || todayUtc === null) {
    return {
      nextDateJst: todayJst,
      nextStreak: 1,
      dateChanged: true,
    };
  }

  const diffDays = Math.round((todayUtc - prevUtc) / MS_PER_DAY);
  if (diffDays === 1) {
    return {
      nextDateJst: todayJst,
      nextStreak: safeCurrentStreak + 1,
      dateChanged: true,
    };
  }

  if (diffDays < 0) {
    // 端末時計が一時的に過去を指していた場合でもストリークを破壊しない
    return {
      nextDateJst: lastLoginDateJst,
      nextStreak: safeCurrentStreak,
      dateChanged: false,
    };
  }

  return {
    nextDateJst: todayJst,
    nextStreak: 1,
    dateChanged: true,
  };
}

/**
 * ミリ秒タイムスタンプを日本時間（YYYY/MM/DD HH:mm）へフォーマットする
 */
export function formatJstDateTime(timestampMs: number | null | undefined): string {
  if (!timestampMs || !Number.isFinite(timestampMs)) return '-';
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: JST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(new Date(timestampMs));
  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${year}/${month}/${day} ${hour}:${minute}`;
}
