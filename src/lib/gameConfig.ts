import type { CpuSpeedId, ExamType, RankTier } from '../types/quiz';

export const CORRECT_SCORE = 10;
export const PENALTY_SCORE = -10;
export const FIRST_BUZZ_MULTI_PENALTY_SCORE = -20;

/** 先取点・失格ミス数のデフォルトおよびカスタマイズ範囲 */
export const DEFAULT_WIN_SCORE = 60;
export const DEFAULT_MAX_MISTAKES = 5;
export const ONE_V_ONE_WIN_SCORE = DEFAULT_WIN_SCORE;
export const ONE_V_ONE_MAX_MISTAKES = DEFAULT_MAX_MISTAKES;

export const WIN_SCORE_PRESETS = [30, 60, 100] as const;
export const MIN_WIN_SCORE = 10;
export const MAX_WIN_SCORE = 300;

/** 0 は「失格なし」を表す */
export const MAX_MISTAKES_PRESETS = [3, 5, 0] as const;
export const MIN_MAX_MISTAKES = 0;
export const MAX_MAX_MISTAKES = 20;

export const MATCH_START_COUNTDOWN_MS = 5000;

/** 文字パネル枚数（4〜12で調整可能。デフォルトは2列×2段=4枚） */
export const PANEL_COUNT = 4;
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
export const ANSWER_DISPLAY_MS = 5000;

export const ONE_V_ONE_MAX_QUESTIONS = 60;

/** 複数人ルームルール */
export const MULTI_QUESTION_COUNTS = [5, 10] as const;
export const MIN_MULTI_PLAYERS = 2;
export const MAX_MULTI_PLAYERS = 50;

/** PvE・任意出題数ルール（既存互換用定数） */
export const PVE_QUESTION_COUNTS = [5, 10] as const;
export const PVE_DEFAULT_QUESTIONS = 5;
export const MIN_CUSTOM_QUESTIONS = 1;
export const MAX_CUSTOM_QUESTIONS = 100;

/** マッチングルール（8秒経過でレート差を無視して全プレイヤーとマッチ） */
export const MATCHMAKING_INITIAL_RANGE = 300;
export const MATCHMAKING_EXPAND_INTERVAL_MS = 5000;
export const MATCHMAKING_EXPAND_STEP = 150;
export const MATCHMAKING_ANY_RATING_AFTER_MS = 8000;
export const MATCHMAKING_TIMEOUT_MS = 30000;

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

/** CPUのパネル1文字あたりの入力間隔（全レベル研修医基準で固定） */
export const CPU_FIXED_TAP_INTERVAL_MS = 680;

export interface CpuSpeedProfile {
  id: CpuSpeedId;
  label: string;
  /** セットアップ画面で表示する強さの目安 */
  subtitle: string;
  /** レート・ランク集計の対象とするか（研修医以上が対象） */
  rated: boolean;
  /** Elo計算に用いるCPUの想定レート */
  virtualRating: number;
  /** trueの場合、必ず問題文の全文表示後まで待ってから押下する */
  forceFullText: boolean;
  /** trigger_word末尾からの反応オフセット文字数（最小） */
  triggerOffsetMin: number;
  /** trigger_word末尾からの反応オフセット文字数（最大） */
  triggerOffsetMax: number;
  /** trigger_word末尾より最大何文字手前まで先読み押下を許可するか */
  maxLeadBeforeTrigger: number;
  /** 全文表示後に押す場合の追加シンキング時間（最小・ミリ秒） */
  postFullTextDelayMinMs: number;
  /** 全文表示後に押す場合の追加シンキング時間（最大・ミリ秒） */
  postFullTextDelayMaxMs: number;
  /** プレイヤー誤答後の問題再開時にCPUが押し直すまでの間（ミリ秒） */
  resumeDelayMs: number;
  /** パネルを1文字押す間隔（ミリ秒） */
  tapIntervalMs: number;
  /** ひっかけ誤答を起こす確率（0〜1） */
  mistakeProbability: number;
}

export const CPU_SPEED_PROFILES: Record<CpuSpeedId, CpuSpeedProfile> = {
  slow: {
    id: 'slow',
    label: '医学生',
    subtitle: '全文読んでから・ゆっくり',
    rated: false,
    virtualRating: 1000,
    forceFullText: true,
    triggerOffsetMin: 30,
    triggerOffsetMax: 50,
    maxLeadBeforeTrigger: 0,
    postFullTextDelayMinMs: 2200,
    postFullTextDelayMaxMs: 3800,
    resumeDelayMs: 1600,
    tapIntervalMs: CPU_FIXED_TAP_INTERVAL_MS,
    mistakeProbability: 0.38,
  },
  normal: {
    id: 'normal',
    label: '研修医',
    subtitle: '確定語の後・標準',
    rated: true,
    virtualRating: 1250,
    forceFullText: false,
    triggerOffsetMin: 4,
    triggerOffsetMax: 12,
    maxLeadBeforeTrigger: 0,
    postFullTextDelayMinMs: 350,
    postFullTextDelayMaxMs: 850,
    resumeDelayMs: 550,
    tapIntervalMs: CPU_FIXED_TAP_INTERVAL_MS,
    mistakeProbability: 0.15,
  },
  fast: {
    id: 'fast',
    label: '教授',
    subtitle: '先読み即押し・最速',
    rated: true,
    virtualRating: 1500,
    forceFullText: false,
    triggerOffsetMin: -12,
    triggerOffsetMax: -4,
    maxLeadBeforeTrigger: 12,
    postFullTextDelayMinMs: 0,
    postFullTextDelayMaxMs: 0,
    resumeDelayMs: 120,
    tapIntervalMs: CPU_FIXED_TAP_INTERVAL_MS,
    mistakeProbability: 0.03,
  },
};

export const CPU_SPEED_LIST: readonly CpuSpeedProfile[] = [
  CPU_SPEED_PROFILES.slow,
  CPU_SPEED_PROFILES.normal,
  CPU_SPEED_PROFILES.fast,
];
