import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  type DocumentData,
} from 'firebase/firestore';
import type { Question } from '../types/quiz';
import { requireDb } from './firebase';

export type QuestionReportStatus = 'open' | 'resolved' | 'dismissed';
export type QuestionReportReason =
  | 'typo_or_alias'
  | 'typo'
  | 'alias'
  | 'explanation'
  | 'other';

export interface QuestionReportRecord {
  id: string;
  questionId: string;
  category: string;
  questionText: string;
  displayAnswer: string;
  answerReading: string;
  reporterUid: string;
  reporterNickname: string;
  reason: QuestionReportReason;
  note: string;
  status: QuestionReportStatus;
  createdAt: number;
}

const VALID_STATUSES = new Set<QuestionReportStatus>(['open', 'resolved', 'dismissed']);
const VALID_REASONS = new Set<QuestionReportReason>([
  'typo_or_alias',
  'typo',
  'alias',
  'explanation',
  'other',
]);

export interface SubmitQuestionReportInput {
  question: Pick<
    Question,
    'id' | 'category' | 'question' | 'displayAnswer' | 'answerReading'
  >;
  reporterUid: string;
  reporterNickname: string;
  reason?: QuestionReportReason;
  note?: string;
}

/**
 * リザルト画面から1タップで「誤植・別解かも」報告を questionReports へ送信する
 */
export async function submitQuestionReport({
  question,
  reporterUid,
  reporterNickname,
  reason = 'typo_or_alias',
  note = '',
}: SubmitQuestionReportInput): Promise<string> {
  const db = requireDb();
  const payload = {
    questionId: question.id,
    category: question.category,
    questionText: question.question,
    displayAnswer: question.displayAnswer,
    answerReading: question.answerReading,
    reporterUid,
    reporterNickname: reporterNickname.trim() || 'プレイヤー',
    reason,
    note: note.trim(),
    status: 'open' as const,
    createdAt: Date.now(),
  };

  const docRef = await addDoc(collection(db, 'questionReports'), payload);
  return docRef.id;
}

function parseReportDoc(id: string, data: DocumentData): QuestionReportRecord | null {
  const questionId = typeof data.questionId === 'string' ? data.questionId : '';
  if (!questionId) return null;

  const rawStatus = typeof data.status === 'string' ? data.status : 'open';
  const status: QuestionReportStatus = VALID_STATUSES.has(rawStatus as QuestionReportStatus)
    ? (rawStatus as QuestionReportStatus)
    : 'open';

  const rawReason = typeof data.reason === 'string' ? data.reason : 'typo_or_alias';
  const reason: QuestionReportReason = VALID_REASONS.has(rawReason as QuestionReportReason)
    ? (rawReason as QuestionReportReason)
    : 'typo_or_alias';

  return {
    id,
    questionId,
    category: typeof data.category === 'string' ? data.category : '',
    questionText: typeof data.questionText === 'string' ? data.questionText : '',
    displayAnswer: typeof data.displayAnswer === 'string' ? data.displayAnswer : '',
    answerReading: typeof data.answerReading === 'string' ? data.answerReading : '',
    reporterUid: typeof data.reporterUid === 'string' ? data.reporterUid : '',
    reporterNickname:
      typeof data.reporterNickname === 'string' ? data.reporterNickname : 'プレイヤー',
    reason,
    note: typeof data.note === 'string' ? data.note : '',
    status,
    createdAt: typeof data.createdAt === 'number' ? data.createdAt : Date.now(),
  };
}

/**
 * 管理者用：誤植・別解報告一覧を新しい順でリアルタイム購読する
 */
export function subscribeQuestionReports(
  onData: (reports: QuestionReportRecord[]) => void,
  onError?: (error: Error) => void,
): () => void {
  const db = requireDb();
  const q = query(collection(db, 'questionReports'), orderBy('createdAt', 'desc'));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: QuestionReportRecord[] = [];
      snapshot.forEach((docSnap) => {
        const parsed = parseReportDoc(docSnap.id, docSnap.data());
        if (parsed) list.push(parsed);
      });
      onData(list);
    },
    (err) => {
      console.error('[MedHaya] 誤植・別解報告の購読エラー:', err);
      onError?.(err);
    },
  );
}

/**
 * 管理者用：報告ステータスを更新する
 */
export async function updateQuestionReportStatus(
  reportId: string,
  status: QuestionReportStatus,
): Promise<void> {
  const db = requireDb();
  await updateDoc(doc(db, 'questionReports', reportId), { status });
}
