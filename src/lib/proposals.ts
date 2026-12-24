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
import type {
  CharType,
  ExamType,
  ProposalFields,
  ProposalRecord,
  ProposalStatus,
} from '../types/quiz';
import { requireDb } from './firebase';

const PROPOSAL_COOLDOWN_KEY = 'medhaya_last_proposal_at_v1';
/** 連投防止の簡易クールダウン時間（30秒） */
export const PROPOSAL_COOLDOWN_MS = 30_000;

export function getProposalCooldownRemainingMs(nowMs: number = Date.now()): number {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 0;
    const raw = window.localStorage.getItem(PROPOSAL_COOLDOWN_KEY);
    if (!raw) return 0;
    const lastAt = Number(raw);
    if (!Number.isFinite(lastAt)) return 0;
    return Math.max(0, PROPOSAL_COOLDOWN_MS - (nowMs - lastAt));
  } catch {
    return 0;
  }
}

export function markProposalSubmitted(nowMs: number = Date.now()): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(PROPOSAL_COOLDOWN_KEY, String(nowMs));
  } catch {
    // noop
  }
}

export interface SubmitProposalInput {
  csvRow: string;
  fields: ProposalFields;
  submitterUid: string;
  submitterNickname: string;
}

/**
 * 問題提案を Firestore proposals コレクションへ保存する
 */
export async function submitProposal(input: SubmitProposalInput): Promise<string> {
  const remaining = getProposalCooldownRemainingMs();
  if (remaining > 0) {
    throw new Error(
      `連続投稿防止のため、あと ${Math.ceil(remaining / 1000)} 秒お待ちください。`,
    );
  }

  const db = requireDb();
  const now = Date.now();
  const docRef = await addDoc(collection(db, 'proposals'), {
    csvRow: input.csvRow,
    fields: input.fields,
    submitterUid: input.submitterUid,
    submitterNickname: input.submitterNickname,
    status: 'pending' satisfies ProposalStatus,
    createdAt: now,
  });

  markProposalSubmitted(now);
  return docRef.id;
}

function parseProposalFields(raw: unknown): ProposalFields {
  const obj = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const examType: ExamType =
    obj.examType === 'CBT' || obj.examType === '総合試験' || obj.examType === '国試'
      ? obj.examType
      : 'CBT';
  const charType: CharType =
    obj.charType === 'hiragana' || obj.charType === 'katakana' || obj.charType === 'alphanumeric'
      ? obj.charType
      : 'hiragana';

  return {
    category: typeof obj.category === 'string' ? obj.category : '',
    examType,
    question: typeof obj.question === 'string' ? obj.question : '',
    triggerWord: typeof obj.triggerWord === 'string' ? obj.triggerWord : '',
    displayAnswer: typeof obj.displayAnswer === 'string' ? obj.displayAnswer : '',
    answerReading: typeof obj.answerReading === 'string' ? obj.answerReading : '',
    charType,
    trapAnswers: Array.isArray(obj.trapAnswers)
      ? obj.trapAnswers.filter((x): x is string => typeof x === 'string')
      : [],
    aliases: Array.isArray(obj.aliases)
      ? obj.aliases.filter((x): x is string => typeof x === 'string')
      : [],
    confirmPrefixLength:
      typeof obj.confirmPrefixLength === 'number' && Number.isInteger(obj.confirmPrefixLength)
        ? obj.confirmPrefixLength
        : null,
    explanation: typeof obj.explanation === 'string' ? obj.explanation : '',
    author: typeof obj.author === 'string' ? obj.author : '',
  };
}

function parseProposalDoc(id: string, data: DocumentData): ProposalRecord | null {
  const csvRow = typeof data.csvRow === 'string' ? data.csvRow : '';
  const status: ProposalStatus =
    data.status === 'pending' || data.status === 'approved' || data.status === 'rejected'
      ? data.status
      : 'pending';

  return {
    id,
    csvRow,
    fields: parseProposalFields(data.fields),
    submitterUid: typeof data.submitterUid === 'string' ? data.submitterUid : '',
    submitterNickname:
      typeof data.submitterNickname === 'string' ? data.submitterNickname : '不明',
    status,
    createdAt: typeof data.createdAt === 'number' ? data.createdAt : 0,
  };
}

/**
 * 管理者向け：提案一覧を新しい順でリアルタイム購読する
 */
export function subscribeProposals(
  onData: (records: ProposalRecord[]) => void,
  onError?: (error: Error) => void,
): () => void {
  const db = requireDb();
  const q = query(collection(db, 'proposals'), orderBy('createdAt', 'desc'));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: ProposalRecord[] = [];
      snapshot.forEach((docSnap) => {
        const parsed = parseProposalDoc(docSnap.id, docSnap.data());
        if (parsed) list.push(parsed);
      });
      onData(list);
    },
    (err) => {
      console.error('[MedHaya] 提案一覧の購読エラー:', err);
      onError?.(err);
    },
  );
}

/**
 * 管理者向け：提案ステータス（approved / rejected / pending）を更新する
 */
export async function updateProposalStatus(
  proposalId: string,
  status: ProposalStatus,
): Promise<void> {
  const db = requireDb();
  await updateDoc(doc(db, 'proposals', proposalId), { status });
}
