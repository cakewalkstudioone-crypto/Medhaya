import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  type DocumentData,
} from 'firebase/firestore';
import type { MistakeReason, MistakeRecord, Question } from '../types/quiz';
import { requireDb } from './firebase';

export const DEFAULT_MISTAKE_ANSWER_LABELS: Record<MistakeReason, string> = {
  wrong: '誤答',
  timeout: '時間切れ',
  outbuzzed: '押し負け',
};

export const MISTAKE_REASON_LABELS: Record<MistakeReason, string> = {
  wrong: '誤答',
  timeout: '時間切れ',
  outbuzzed: '押し負け',
};

const VALID_REASONS = new Set<MistakeReason>(['wrong', 'timeout', 'outbuzzed']);

function parseMistakeDoc(id: string, data: DocumentData): MistakeRecord | null {
  const questionId = typeof data.questionId === 'string' ? data.questionId : id;
  const category = typeof data.category === 'string' ? data.category : '';
  const rawReason = typeof data.lastReason === 'string' ? data.lastReason : 'wrong';
  const lastReason: MistakeReason = VALID_REASONS.has(rawReason as MistakeReason)
    ? (rawReason as MistakeReason)
    : 'wrong';
  const lastWrongAnswer =
    typeof data.lastWrongAnswer === 'string'
      ? data.lastWrongAnswer
      : DEFAULT_MISTAKE_ANSWER_LABELS[lastReason];
  const wrongCount =
    typeof data.wrongCount === 'number' && data.wrongCount >= 1
      ? Math.floor(data.wrongCount)
      : 1;
  const lastMistakenAt =
    typeof data.lastMistakenAt === 'number' ? data.lastMistakenAt : Date.now();
  const isMastered = Boolean(data.isMastered);

  if (!questionId) return null;
  return {
    questionId,
    category,
    lastReason,
    lastWrongAnswer,
    wrongCount,
    lastMistakenAt,
    isMastered,
  };
}

export interface RecordMistakeInput {
  uid: string;
  question: Pick<Question, 'id' | 'category'>;
  reason: MistakeReason;
  wrongAnswer?: string;
  occurredAt?: number;
}

/**
 * 誤答・時間切れ・押し負けを users/{uid}/mistakes/{questionId} へ自動保存（upsert）する。
 * 既存レコードがある場合は wrongCount を +1 し、isMastered を false に戻す。
 */
export async function recordMistake({
  uid,
  question,
  reason,
  wrongAnswer,
  occurredAt = Date.now(),
}: RecordMistakeInput): Promise<MistakeRecord> {
  const db = requireDb();
  const ref = doc(db, 'users', uid, 'mistakes', question.id);

  let prevWrongCount = 0;
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      const data = existing.data();
      if (typeof data.wrongCount === 'number' && data.wrongCount >= 0) {
        prevWrongCount = data.wrongCount;
      }
    }
  } catch (err) {
    console.warn('[MedHaya] 既存の間違い履歴確認に失敗しました（新規として保存を試行します）:', err);
  }

  const normalizedWrongAnswer =
    wrongAnswer && wrongAnswer.trim().length > 0
      ? wrongAnswer.trim()
      : DEFAULT_MISTAKE_ANSWER_LABELS[reason];

  const payload: MistakeRecord = {
    questionId: question.id,
    category: question.category,
    lastReason: reason,
    lastWrongAnswer: normalizedWrongAnswer,
    wrongCount: prevWrongCount + 1,
    lastMistakenAt: occurredAt,
    isMastered: false,
  };

  await setDoc(ref, payload);
  return payload;
}

/**
 * 自分の間違い履歴を新しい順でリアルタイム購読する
 */
export function subscribeMistakes(
  uid: string,
  onData: (records: MistakeRecord[]) => void,
  onError?: (error: Error) => void,
): () => void {
  const db = requireDb();
  const q = query(
    collection(db, 'users', uid, 'mistakes'),
    orderBy('lastMistakenAt', 'desc'),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const records: MistakeRecord[] = [];
      snapshot.forEach((docSnap) => {
        const parsed = parseMistakeDoc(docSnap.id, docSnap.data());
        if (parsed) {
          records.push(parsed);
        }
      });
      onData(records);
    },
    (err) => {
      console.error('[MedHaya] 間違い履歴の購読エラー:', err);
      onError?.(err);
    },
  );
}

/**
 * 克服済みフラグ（isMastered）を更新する
 */
export async function setMistakeMastered(
  uid: string,
  questionId: string,
  isMastered: boolean,
): Promise<void> {
  const db = requireDb();
  await updateDoc(doc(db, 'users', uid, 'mistakes', questionId), {
    isMastered,
  });
}

/**
 * 間違い履歴から1件削除する
 */
export async function deleteMistake(uid: string, questionId: string): Promise<void> {
  const db = requireDb();
  await deleteDoc(doc(db, 'users', uid, 'mistakes', questionId));
}
