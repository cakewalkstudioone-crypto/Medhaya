import { useEffect, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  runTransaction,
  type DocumentData,
} from 'firebase/firestore';
import type { Question } from '../types/quiz';
import { requireDb } from './firebase';
import { evaluateGodBuzz } from './panelGenerator';

export type AnswerLogMode = 'online_1v1' | 'online_multi' | 'pve' | 'revenge';
export type AnswerLogOutcome = 'correct' | 'wrong' | 'timeout' | 'outbuzzed' | 'through';

export interface UserAnswerLog {
  questionId: string;
  category: string;
  mode: AnswerLogMode;
  outcome: AnswerLogOutcome;
  /** 早押しした文字位置（1始まり）。押していない場合は null */
  buzzCharIndex: number | null;
  questionLength: number;
  isGodBuzz: boolean;
  wrongAnswer: string;
  createdAt: number;
}

export interface QuestionStatRecord {
  questionId: string;
  attempts: number;
  correctCount: number;
  wrongCount: number;
  timeoutCount: number;
  throughCount: number;
  totalCorrectBuzzChar: number;
  updatedAt: number;
}

export interface QuestionDifficultyBadge {
  type: 'tricky' | 'hard' | 'personal_tricky';
  label: string;
  shortNote: string;
  badgeClass: string;
}

export type QuestionStatsMap = Map<string, QuestionStatRecord>;
type StatsListener = () => void;

const STATS_CACHE_TTL_MS = 5 * 60 * 1000;
const MIN_ATTEMPTS_FOR_GLOBAL_BADGE = 2;
const TRICKY_WRONG_RATE_THRESHOLD = 0.35;
const HARD_CORRECT_RATE_THRESHOLD = 0.4;

let statsMemoryMap: QuestionStatsMap = new Map();
let statsLoadedAt = 0;
let statsInflight: Promise<QuestionStatsMap> | null = null;
const listeners: Set<StatsListener> = new Set();

function notifyStatsListeners(): void {
  listeners.forEach((fn) => fn());
}

function parseStatDoc(id: string, data: DocumentData): QuestionStatRecord | null {
  const questionId = typeof data.questionId === 'string' ? data.questionId : id;
  const attempts = typeof data.attempts === 'number' && data.attempts > 0 ? data.attempts : 0;
  if (!questionId || attempts <= 0) return null;

  return {
    questionId,
    attempts,
    correctCount:
      typeof data.correctCount === 'number' && data.correctCount >= 0 ? data.correctCount : 0,
    wrongCount:
      typeof data.wrongCount === 'number' && data.wrongCount >= 0 ? data.wrongCount : 0,
    timeoutCount:
      typeof data.timeoutCount === 'number' && data.timeoutCount >= 0 ? data.timeoutCount : 0,
    throughCount:
      typeof data.throughCount === 'number' && data.throughCount >= 0 ? data.throughCount : 0,
    totalCorrectBuzzChar:
      typeof data.totalCorrectBuzzChar === 'number' && data.totalCorrectBuzzChar >= 0
        ? data.totalCorrectBuzzChar
        : 0,
    updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : Date.now(),
  };
}

export async function refreshQuestionStatsCache(
  force: boolean = false,
): Promise<QuestionStatsMap> {
  const now = Date.now();
  if (!force && statsLoadedAt > 0 && now - statsLoadedAt < STATS_CACHE_TTL_MS) {
    return statsMemoryMap;
  }

  if (statsInflight !== null) {
    return statsInflight;
  }

  statsInflight = (async () => {
    try {
      const db = requireDb();
      const snapshot = await getDocs(collection(db, 'questionStats'));
      const next: QuestionStatsMap = new Map();
      snapshot.forEach((docSnap) => {
        const parsed = parseStatDoc(docSnap.id, docSnap.data());
        if (parsed) {
          next.set(parsed.questionId, parsed);
        }
      });
      statsMemoryMap = next;
      statsLoadedAt = Date.now();
      notifyStatsListeners();
      return statsMemoryMap;
    } catch (err) {
      console.warn('[MedHaya] 問題統計の読み込みに失敗しました:', err);
      return statsMemoryMap;
    } finally {
      statsInflight = null;
    }
  })();

  return statsInflight;
}

/**
 * 問題統計マップを購読する軽量フック（セッション内キャッシュを共有）
 */
export function useQuestionStats(): ReadonlyMap<string, QuestionStatRecord> {
  const [, setVersion] = useState<number>(0);

  useEffect(() => {
    const listener: StatsListener = () => setVersion((v) => v + 1);
    listeners.add(listener);
    void refreshQuestionStatsCache(false);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  return statsMemoryMap;
}

/**
 * 統計データ（および個人の間違い回数）から「引っ掛かり注意」「難問」マークを判定する
 */
export function evaluateQuestionBadge(
  stat: QuestionStatRecord | undefined,
  personalWrongCount?: number,
): QuestionDifficultyBadge | null {
  if (stat && stat.attempts >= MIN_ATTEMPTS_FOR_GLOBAL_BADGE) {
    const wrongRate = stat.wrongCount / stat.attempts;
    const correctRate = stat.correctCount / stat.attempts;

    if (stat.wrongCount >= 1 && wrongRate >= TRICKY_WRONG_RATE_THRESHOLD) {
      return {
        type: 'tricky',
        label: '引っ掛かり注意',
        shortNote: `誤答率 ${Math.round(wrongRate * 100)}%`,
        badgeClass: 'bg-amber-100 text-amber-800 ring-1 ring-amber-300/80',
      };
    }

    if (correctRate <= HARD_CORRECT_RATE_THRESHOLD) {
      return {
        type: 'hard',
        label: '難問',
        shortNote: `正答率 ${Math.round(correctRate * 100)}%`,
        badgeClass: 'bg-rose-100 text-rose-700 ring-1 ring-rose-300/80',
      };
    }
  }

  if (personalWrongCount !== undefined && personalWrongCount >= 2) {
    return {
      type: 'personal_tricky',
      label: '要注意',
      shortNote: '複数回ミス',
      badgeClass: 'bg-orange-100 text-orange-800 ring-1 ring-orange-300/80',
    };
  }

  return null;
}

export interface RecordUserAnswerInput {
  uid: string;
  question: Question;
  mode: AnswerLogMode;
  outcome: AnswerLogOutcome;
  buzzCharIndex: number | null;
  wrongAnswer?: string;
  occurredAt?: number;
}

/**
 * 1. users/{uid}/answerLogs へ正誤・押下文字位置ログを保存
 * 2. 押し負け以外の結果を questionStats/{questionId} へ集計反映し、ローカルキャッシュも即更新
 */
export async function recordUserAnswerAndStats({
  uid,
  question,
  mode,
  outcome,
  buzzCharIndex,
  wrongAnswer,
  occurredAt = Date.now(),
}: RecordUserAnswerInput): Promise<void> {
  const db = requireDb();
  const questionLength = Array.from(question.question).length;
  const isGodBuzz =
    outcome === 'correct' && buzzCharIndex !== null
      ? evaluateGodBuzz(question, buzzCharIndex).isGodBuzz
      : false;

  const logPayload: UserAnswerLog = {
    questionId: question.id,
    category: question.category,
    mode,
    outcome,
    buzzCharIndex,
    questionLength,
    isGodBuzz,
    wrongAnswer: wrongAnswer?.trim() ?? '',
    createdAt: occurredAt,
  };

  // 1) ユーザー個人ログ保存
  const logPromise = addDoc(collection(db, 'users', uid, 'answerLogs'), logPayload).catch(
    (err) => {
      console.warn('[MedHaya] ユーザー解答ログの保存に失敗しました:', err);
    },
  );

  // 2) 問題全体統計の更新（押し負けは他者が正解しただけのため全体難易度には混ぜない）
  const statPromise =
    outcome === 'outbuzzed'
      ? Promise.resolve()
      : (async () => {
          try {
            const statRef = doc(db, 'questionStats', question.id);
            const updatedRecord = await runTransaction(db, async (tx) => {
              const snap = await tx.get(statRef);
              const existing = snap.exists() ? parseStatDoc(question.id, snap.data()) : null;

              const next: QuestionStatRecord = {
                questionId: question.id,
                attempts: (existing?.attempts ?? 0) + 1,
                correctCount: (existing?.correctCount ?? 0) + (outcome === 'correct' ? 1 : 0),
                wrongCount: (existing?.wrongCount ?? 0) + (outcome === 'wrong' ? 1 : 0),
                timeoutCount: (existing?.timeoutCount ?? 0) + (outcome === 'timeout' ? 1 : 0),
                throughCount: (existing?.throughCount ?? 0) + (outcome === 'through' ? 1 : 0),
                totalCorrectBuzzChar:
                  (existing?.totalCorrectBuzzChar ?? 0) +
                  (outcome === 'correct' && buzzCharIndex !== null ? buzzCharIndex : 0),
                updatedAt: occurredAt,
              };

              tx.set(statRef, next);
              return next;
            });

            const cloned: QuestionStatsMap = new Map(statsMemoryMap);
            cloned.set(question.id, updatedRecord);
            statsMemoryMap = cloned;
            notifyStatsListeners();
          } catch (err) {
            console.warn('[MedHaya] 問題統計の更新に失敗しました:', err);
          }
        })();

  await Promise.all([logPromise, statPromise]);
}
