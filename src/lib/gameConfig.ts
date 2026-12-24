import type { CpuSpeedId, ExamType, RankTier } from '../types/quiz';

/** 文字パネル枚数（4〜12で調整可能。デフォルトは4列×2段=8枚） */
export const PANEL_COUNT = 8;
export const MIN_PANEL_COUNT = 4;
export const MAX_PANEL_COUNT = 12;

/** 1文字あたりの制限時間（ミリ秒） */
export const CHAR_TIME_LIMIT_MS = 5000;
/** 残り時間警告（赤色・脈動）に切り替える閾値（ミリ秒） */
export const TIMER_WARNING_THRESHOLD_MS = 2000;
/** 問題文を1文字ずつ表示する間隔（ミリ秒） */
export const QUESTION_CHAR_INTERVAL_MS = 120;
/** 全文表示後、誰も押さなかった場合にスルー終了する猶予（ミリ秒） */
export const WAIT_AFTER_FULL_TEXT_MS = 5000;
/** 正解・解説を表示してから次の問題へ自動遷移する時間（ミリ秒） */
export const ANSWER_DISPLAY_MS = 2500;

/** 得点設定 */
export const CORRECT_SCORE = 1;
export const PENALTY_SCORE = -1;

/** 1v1対戦ルール */
export const ONE_V_ONE_WIN_SCORE = 5;
export const ONE_V_ONE_MAX_QUESTIONS = 10;

/** 複数人ルームルール */
export const MULTI_QUESTION_COUNTS = [5, 7, 10] as const;
export const MIN_MULTI_PLAYERS = 2;
export const MAX_MULTI_PLAYERS = 6;

/** PvEルール */
export const PVE_QUESTION_COUNTS = [5, 7, 10] as const;
export const PVE_DEFAULT_QUESTIONS = 5;

/** マッチングルール */
export const MATCHMAKING_INITIAL_RANGE = 300;
export const MATCHMAKING_EXPAND_INTERVAL_MS = 5000;
export const MATCHMAKING_EXPAND_STEP = 150;
export const MATCHMAKING_TIMEOUT_MS = 20000;

/** 切断不戦勝判定時間（ミリ秒） */
export const DISCONNECT_FORFEIT_MS = 10000;

/** Eloレーティング */
export const ELO_INITIAL_RATING = 1200;
export const ELO_K_FACTOR = 32;

/** 試験区分選択肢 */
export const EXAM_TYPES: readonly ExamType[] = ['CBT', '総合試験', '国試'];

/** ランク帯定義 */
export const RANK_TIERS: readonly RankTier[] = [
  {
    label: 'C',
    minRating: 0,
    maxRating: 1099,
    badgeColor: 'bg-slate-200',
    textColor: 'text-slate-700',
  },
  {
    label: 'B',
    minRating: 1100,
    maxRating: 1249,
    badgeColor: 'bg-sky-100',
    textColor: 'text-sky-700',
  },
  {
    label: 'A',
    minRating: 1250,
    maxRating: 1399,
    badgeColor: 'bg-emerald-100',
    textColor: 'text-emerald-700',
  },
  {
    label: 'S',
    minRating: 1400,
    maxRating: 1599,
    badgeColor: 'bg-amber-100',
    textColor: 'text-amber-700',
  },
  {
    label: 'SS',
    minRating: 1600,
    maxRating: null,
    badgeColor: 'bg-rose-100',
    textColor: 'text-rose-700',
  },
];

export function getRankByRating(rating: number): RankTier {
  const found = RANK_TIERS.find(
    (tier) => rating >= tier.minRating && (tier.maxRating === null || rating <= tier.maxRating),
  );
  return found ?? RANK_TIERS[0];
}

export interface CpuSpeedProfile {
  id: CpuSpeedId;
  label: string;
  /** trigger_word末尾からの反応オフセット文字数（最小） */
  triggerOffsetMin: number;
  /** trigger_word末尾からの反応オフセット文字数（最大） */
  triggerOffsetMax: number;
  /** パネルを1文字押す間隔（ミリ秒） */
  tapIntervalMs: number;
  /** ひっかけ誤答を起こす確率（0〜1） */
  mistakeProbability: number;
}

export const CPU_SPEED_PROFILES: Record<CpuSpeedId, CpuSpeedProfile> = {
  slow: {
    id: 'slow',
    label: 'ゆっくり',
    triggerOffsetMin: 10,
    triggerOffsetMax: 24,
    tapIntervalMs: 1100,
    mistakeProbability: 0.25,
  },
  normal: {
    id: 'normal',
    label: 'ふつう',
    triggerOffsetMin: 4,
    triggerOffsetMax: 14,
    tapIntervalMs: 750,
    mistakeProbability: 0.16,
  },
  fast: {
    id: 'fast',
    label: 'はやい',
    triggerOffsetMin: -1,
    triggerOffsetMax: 6,
    tapIntervalMs: 520,
    mistakeProbability: 0.1,
  },
};

export const CPU_SPEED_LIST: readonly CpuSpeedProfile[] = [
  CPU_SPEED_PROFILES.slow,
  CPU_SPEED_PROFILES.normal,
  CPU_SPEED_PROFILES.fast,
];
