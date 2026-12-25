export type ExamType = 'CBT' | '総合試験' | '国試';

export type CharType = 'hiragana' | 'katakana' | 'alphanumeric';

export interface Question {
  id: string;
  category: string;
  examType: ExamType;
  question: string;
  triggerWord: string;
  displayAnswer: string;
  answerReading: string;
  charType: CharType;
  trapAnswers: string[];
  aliases: string[];
  confirmPrefixLength: number | null;
  explanation: string;
  author: string;
}

export type QuestionLoadSource = 'network' | 'cache' | 'fallback';

export interface QuestionLoadResult {
  questions: Question[];
  source: QuestionLoadSource;
  skippedCount: number;
  warnings: string[];
  loadedAt: number;
}

export interface CsvParseResult {
  questions: Question[];
  skippedCount: number;
  warnings: string[];
}

export type MistakeReason = 'wrong' | 'timeout' | 'outbuzzed';

export type BuzzResult = 'correct' | 'wrong' | 'timeout';

export interface BuzzLogEntry {
  uid: string;
  charIndex: number;
  result: BuzzResult;
  wrongAnswer?: string;
}

export interface RoundLog {
  questionId: string;
  buzzHistory: BuzzLogEntry[];
  winnerUid: string | null;
}

export interface UserProfile {
  nickname: string;
  iconId: string;
  bio: string;
  rating: number;
  wins: number;
  losses: number;
  draws: number;
  currentStreak: number;
  maxStreak: number;
  lastLoginAt: number;
  lastLoginDateJst: string;
  loginStreak: number;
  createdAt: number;
  updatedAt: number;
}

export interface PublicUserProfile {
  uid: string;
  nickname: string;
  iconId: string;
  bio: string;
  rating: number;
  wins: number;
  losses: number;
  draws: number;
  currentStreak: number;
  maxStreak: number;
}

export interface MistakeRecord {
  questionId: string;
  category: string;
  lastReason: MistakeReason;
  lastWrongAnswer: string;
  wrongCount: number;
  lastMistakenAt: number;
  isMastered: boolean;
}

export type ProposalStatus = 'pending' | 'approved' | 'rejected';

export interface ProposalFields {
  category: string;
  examType: ExamType;
  question: string;
  triggerWord: string;
  displayAnswer: string;
  answerReading: string;
  charType: CharType;
  trapAnswers: string[];
  aliases: string[];
  confirmPrefixLength: number | null;
  explanation: string;
  author: string;
}

export interface ProposalRecord {
  id: string;
  csvRow: string;
  fields: ProposalFields;
  submitterUid: string;
  submitterNickname: string;
  status: ProposalStatus;
  createdAt: number;
}

export type RoomMode = '1v1' | 'multi';

export type RoomStatus = 'waiting' | 'playing' | 'question_end' | 'finished';

export interface RoomSettings {
  categories: string[];
  totalQuestions: number;
  maxPlayers: number;
  /** 勝利となる先取点（未指定時はデフォルト60点） */
  winScore?: number;
  /** 失格となる累積ミス数（未指定時はデフォルト5回、0で失格なし） */
  maxMistakes?: number;
}

export interface RoomPlayerState {
  nickname: string;
  iconId: string;
  rating: number;
  score: number;
  mistakes: number;
  disqualified: boolean;
  online: boolean;
  lastSeen: number;
  lockedOutInCurrentQ: boolean;
  ready: boolean;
}

export interface CurrentBuzzState {
  uid: string;
  buzzedAt: number;
  charIndex: number;
  typedPrefix: string;
  charDeadlineAt: number;
}

export type CpuSpeedId = 'slow' | 'normal' | 'fast';

export interface RankTier {
  label: string;
  minRating: number;
  maxRating: number | null;
  badgeColor: string;
  textColor: string;
}
