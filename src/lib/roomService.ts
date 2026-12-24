import {
  get,
  increment,
  ref,
  runTransaction,
  serverTimestamp,
  set,
  update,
} from 'firebase/database';
import type {
  BuzzLogEntry,
  CurrentBuzzState,
  Question,
  RoomMode,
  RoomPlayerState,
  RoomSettings,
  RoomStatus,
  RoundLog,
} from '../types/quiz';
import { requireRtdb } from './firebase';
import {
  CHAR_TIME_LIMIT_MS,
  CORRECT_SCORE,
  FIRST_BUZZ_MULTI_PENALTY_SCORE,
  MATCH_START_COUNTDOWN_MS,
  MAX_MULTI_PLAYERS,
  ONE_V_ONE_MAX_QUESTIONS,
  ONE_V_ONE_WIN_SCORE,
  PENALTY_SCORE,
} from './gameConfig';
import { calculateAverageCorrectBuzzChar, selectQuestionsForMatch } from './pveEngine';

const ROOM_ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_ID_LENGTH = 6;

/** 3人以上のフレンド対戦で、誰かが最初に押してから締め切るまでの時間（ミリ秒） */
export const MULTI_SIMULTANEOUS_WINDOW_MS = 10000;

export type MultiBuzzStatus = 'answering' | 'correct' | 'wrong' | 'timeout';

export interface MultiBuzzEntry {
  uid: string;
  buzzedAt: number;
  charIndex: number;
  typedPrefix: string;
  charDeadlineAt: number;
  status: MultiBuzzStatus;
  wrongAnswer?: string;
}

export interface RoomData {
  roomId: string;
  mode: RoomMode;
  hostUid: string;
  status: RoomStatus;
  settings: RoomSettings;
  questionIds: string[];
  currentIndex: number;
  isSuddenDeath: boolean;
  questionStartedAt: number;
  questionElapsedOffset: number;
  questionEndAt: number | null;
  roundOutcomeText: string | null;
  finishReason: 'normal' | 'forfeit' | null;
  forfeitWinnerUid: string | null;
  rematchRoomId: string | null;
  players: Record<string, RoomPlayerState>;
  currentBuzz: CurrentBuzzState | null;
  /** 3人以上のフレンド対戦における同時解答締切タイムスタンプ（サーバー時刻ms） */
  multiBuzzEndAt: number | null;
  /** 3人以上のフレンド対戦における各自の解答状態（締切まで他人の内容はUI非公開） */
  multiBuzzes: Record<string, MultiBuzzEntry>;
  roundLogs: Record<number, RoundLog>;
  ratingApplied: Record<string, boolean>;
  rematchVotes: Record<string, boolean>;
}

export interface RoomPlayerIdentity {
  uid: string;
  nickname: string;
  iconId: string;
  rating: number;
}

/** 3人以上のフレンド対戦かどうか（2人以下は従来の先着1人独占） */
export function isSimultaneousRoom(room: Pick<RoomData, 'mode' | 'players'>): boolean {
  return room.mode === 'multi' && Object.keys(room.players).length >= 3;
}

/**
- 試合開始直後（第1問の初回スタート）に挟むカウントダウン時間（ms）を返す。
- 1問目の誤答後再開や2問目以降は 0 を返す。
 */
export function getQuestionStartDelayMs(room: RoomData): number {
  const hasFirstRoundLog = (room.roundLogs[0]?.buzzHistory.length ?? 0) > 0;
  if (room.currentIndex === 0 && room.questionElapsedOffset === 0 && !hasFirstRoundLog) {
    return MATCH_START_COUNTDOWN_MS;
  }
  return 0;
}

/** カウントダウンを加味した、問題文が実際に流れ始めるサーバー時刻（ms） */
export function getEffectiveQuestionStartedAt(room: RoomData): number {
  if (room.questionStartedAt <= 0) return 0;
  return room.questionStartedAt + getQuestionStartDelayMs(room);
}

/** 再戦成立に必要な投票対象UID一覧を返す（UI表示と成立判定で共通利用） */
export function getRematchTargetUids(
  room: Pick<RoomData, 'mode' | 'players' | 'rematchVotes'>,
): string[] {
  const allUids = Object.keys(room.players);
  if (room.mode === '1v1') {
    return allUids;
  }
  const activeUids = allUids.filter(
    (uid) => Boolean(room.players[uid]?.online) || Boolean(room.rematchVotes[uid]),
  );
  return activeUids.length >= 2 ? activeUids : allUids;
}

export function generateRoomId(rng: () => number = Math.random): string {
  let result = '';
  for (let i = 0; i < ROOM_ID_LENGTH; i += 1) {
    const idx = Math.floor(rng() * ROOM_ID_ALPHABET.length);
    result += ROOM_ID_ALPHABET[idx];
  }
  return result;
}

export function normalizeRoomIdInput(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase();
}

export function isValidRoomId(roomId: string): boolean {
  return /^[A-Z0-9]{6}$/.test(normalizeRoomIdInput(roomId));
}

export function buildInviteUrl(roomId: string): string {
  const normalized = normalizeRoomIdInput(roomId);
  if (typeof window === 'undefined') {
    return `#/room/${normalized}`;
  }
  return `${window.location.origin}${window.location.pathname}#/room/${normalized}`;
}

export function normalizeStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((item): item is string => typeof item === 'string');
  }
  if (raw && typeof raw === 'object') {
    return Object.keys(raw)
      .sort((a, b) => Number(a) - Number(b))
      .map((k) => (raw as Record<string, unknown>)[k])
      .filter((item): item is string => typeof item === 'string');
  }
  return [];
}

export function normalizeBuzzHistory(raw: unknown): BuzzLogEntry[] {
  const items = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object'
      ? Object.keys(raw)
          .sort((a, b) => Number(a) - Number(b))
          .map((k) => (raw as Record<string, unknown>)[k])
      : [];

  const result: BuzzLogEntry[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.uid !== 'string') continue;
    const resVal =
      obj.result === 'correct' || obj.result === 'wrong' || obj.result === 'timeout'
        ? obj.result
        : 'wrong';
    const entry: BuzzLogEntry = {
      uid: obj.uid,
      charIndex: typeof obj.charIndex === 'number' ? obj.charIndex : 1,
      result: resVal,
    };
    if (typeof obj.wrongAnswer === 'string') {
      entry.wrongAnswer = obj.wrongAnswer;
    }
    result.push(entry);
  }
  return result;
}

function parseMultiBuzzes(raw: unknown): Record<string, MultiBuzzEntry> {
  const multiBuzzes: Record<string, MultiBuzzEntry> = {};
  if (!raw || typeof raw !== 'object') return multiBuzzes;

  for (const [uid, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!val || typeof val !== 'object') continue;
    const b = val as Record<string, unknown>;
    const status: MultiBuzzStatus =
      b.status === 'answering' ||
      b.status === 'correct' ||
      b.status === 'wrong' ||
      b.status === 'timeout'
        ? b.status
        : 'answering';

    const entry: MultiBuzzEntry = {
      uid: typeof b.uid === 'string' ? b.uid : uid,
      buzzedAt: typeof b.buzzedAt === 'number' ? b.buzzedAt : 0,
      charIndex: typeof b.charIndex === 'number' ? b.charIndex : 1,
      typedPrefix: typeof b.typedPrefix === 'string' ? b.typedPrefix : '',
      charDeadlineAt: typeof b.charDeadlineAt === 'number' ? b.charDeadlineAt : 0,
      status,
    };
    if (typeof b.wrongAnswer === 'string') {
      entry.wrongAnswer = b.wrongAnswer;
    }
    multiBuzzes[uid] = entry;
  }

  return multiBuzzes;
}

function parsePlayersMap(raw: unknown): Record<string, RoomPlayerState> {
  const players: Record<string, RoomPlayerState> = {};
  if (!raw || typeof raw !== 'object') return players;

  for (const [uid, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!val || typeof val !== 'object') continue;
    const p = val as Record<string, unknown>;
    players[uid] = {
      nickname: typeof p.nickname === 'string' ? p.nickname : 'プレイヤー',
      iconId: typeof p.iconId === 'string' ? p.iconId : 'stethoscope',
      rating: typeof p.rating === 'number' ? p.rating : 1200,
      score: typeof p.score === 'number' ? p.score : 0,
      online: Boolean(p.online),
      lastSeen: typeof p.lastSeen === 'number' ? p.lastSeen : 0,
      lockedOutInCurrentQ: Boolean(p.lockedOutInCurrentQ),
      ready: Boolean(p.ready),
    };
  }
  return players;
}

function parseBooleanMap(raw: unknown): Record<string, boolean> {
  const map: Record<string, boolean> = {};
  if (!raw || typeof raw !== 'object') return map;
  for (const [uid, val] of Object.entries(raw as Record<string, unknown>)) {
    map[uid] = val === true;
  }
  return map;
}

export function parseRoomSnapshot(roomId: string, raw: unknown): RoomData | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const mode: RoomMode = obj.mode === 'multi' ? 'multi' : '1v1';
  const hostUid = typeof obj.hostUid === 'string' ? obj.hostUid : '';
  const status: RoomStatus =
    obj.status === 'waiting' ||
    obj.status === 'playing' ||
    obj.status === 'question_end' ||
    obj.status === 'finished'
      ? obj.status
      : 'waiting';

  const rawSettings = (
    obj.settings && typeof obj.settings === 'object' ? obj.settings : {}
  ) as Record<string, unknown>;
  const settings: RoomSettings = {
    categories: normalizeStringArray(rawSettings.categories),
    totalQuestions:
      typeof rawSettings.totalQuestions === 'number' ? rawSettings.totalQuestions : 5,
    maxPlayers:
      typeof rawSettings.maxPlayers === 'number'
        ? rawSettings.maxPlayers
        : mode === '1v1'
          ? 2
          : MAX_MULTI_PLAYERS,
  };

  let currentBuzz: CurrentBuzzState | null = null;
  if (obj.currentBuzz && typeof obj.currentBuzz === 'object') {
    const b = obj.currentBuzz as Record<string, unknown>;
    if (typeof b.uid === 'string') {
      currentBuzz = {
        uid: b.uid,
        buzzedAt: typeof b.buzzedAt === 'number' ? b.buzzedAt : 0,
        charIndex: typeof b.charIndex === 'number' ? b.charIndex : 1,
        typedPrefix: typeof b.typedPrefix === 'string' ? b.typedPrefix : '',
        charDeadlineAt: typeof b.charDeadlineAt === 'number' ? b.charDeadlineAt : 0,
      };
    }
  }

  const roundLogs: Record<number, RoundLog> = {};
  if (obj.roundLogs && typeof obj.roundLogs === 'object') {
    for (const [key, val] of Object.entries(obj.roundLogs as Record<string, unknown>)) {
      const idx = Number(key);
      if (!Number.isInteger(idx) || !val || typeof val !== 'object') continue;
      const logObj = val as Record<string, unknown>;
      roundLogs[idx] = {
        questionId: typeof logObj.questionId === 'string' ? logObj.questionId : '',
        buzzHistory: normalizeBuzzHistory(logObj.buzzHistory),
        winnerUid: typeof logObj.winnerUid === 'string' ? logObj.winnerUid : null,
      };
    }
  }

  const finishReason =
    obj.finishReason === 'normal' || obj.finishReason === 'forfeit'
      ? obj.finishReason
      : null;

  return {
    roomId,
    mode,
    hostUid,
    status,
    settings,
    questionIds: normalizeStringArray(obj.questionIds),
    currentIndex: typeof obj.currentIndex === 'number' ? obj.currentIndex : 0,
    isSuddenDeath: Boolean(obj.isSuddenDeath),
    questionStartedAt: typeof obj.questionStartedAt === 'number' ? obj.questionStartedAt : 0,
    questionElapsedOffset:
      typeof obj.questionElapsedOffset === 'number' ? obj.questionElapsedOffset : 0,
    questionEndAt: typeof obj.questionEndAt === 'number' ? obj.questionEndAt : null,
    roundOutcomeText: typeof obj.roundOutcomeText === 'string' ? obj.roundOutcomeText : null,
    finishReason,
    forfeitWinnerUid: typeof obj.forfeitWinnerUid === 'string' ? obj.forfeitWinnerUid : null,
    rematchRoomId: typeof obj.rematchRoomId === 'string' ? obj.rematchRoomId : null,
    players: parsePlayersMap(obj.players),
    currentBuzz,
    multiBuzzEndAt: typeof obj.multiBuzzEndAt === 'number' ? obj.multiBuzzEndAt : null,
    multiBuzzes: parseMultiBuzzes(obj.multiBuzzes),
    roundLogs,
    ratingApplied: parseBooleanMap(obj.ratingApplied),
    rematchVotes: parseBooleanMap(obj.rematchVotes),
  };
}

/**
- コーディネーター（進行確定役）UIDを選出する。
- ホストがオンラインならホスト、オフラインならオンライン中UIDの辞書順先頭を返す。
 */
export function getCoordinatorUid(room: RoomData): string | null {
  if (room.players[room.hostUid]?.online) {
    return room.hostUid;
  }
  const onlineUids = Object.entries(room.players)
    .filter(([, p]) => p.online)
    .map(([uid]) => uid)
    .sort();
  return onlineUids[0] ?? null;
}

export function getSortedRoundLogs(room: RoomData): RoundLog[] {
  return Object.keys(room.roundLogs)
    .map(Number)
    .sort((a, b) => a - b)
    .map((idx) => room.roundLogs[idx]);
}

function buildInitialPlayerState(
  identity: RoomPlayerIdentity,
  ready: boolean,
): Record<string, unknown> {
  return {
    nickname: identity.nickname,
    iconId: identity.iconId,
    rating: identity.rating,
    score: 0,
    online: true,
    lastSeen: serverTimestamp(),
    lockedOutInCurrentQ: false,
    ready,
  };
}

/**
- 1v1対戦ルームを新規作成し、即座に playing 状態で開始する
 */
export async function create1v1Room(
  roomId: string,
  host: RoomPlayerIdentity,
  opponent: RoomPlayerIdentity,
  allQuestions: readonly Question[],
): Promise<void> {
  const rtdb = requireRtdb();
  const picked = selectQuestionsForMatch(allQuestions, [], ONE_V_ONE_MAX_QUESTIONS, 1);
  if (picked.length === 0) {
    throw new Error('出題できる問題データがありません。');
  }

  await set(ref(rtdb, `rooms/${roomId}`), {
    mode: '1v1',
    hostUid: host.uid,
    status: 'playing',
    settings: {
      categories: [],
      totalQuestions: Math.min(ONE_V_ONE_MAX_QUESTIONS, picked.length),
      maxPlayers: 2,
    },
    questionIds: picked.map((q) => q.id),
    currentIndex: 0,
    isSuddenDeath: false,
    questionStartedAt: serverTimestamp(),
    questionElapsedOffset: 0,
    players: {
      [host.uid]: buildInitialPlayerState(host, true),
      [opponent.uid]: buildInitialPlayerState(opponent, true),
    },
  });
}

/**
- 複数人ルームを作成して待機状態（waiting）で開く
 */
export async function createMultiRoom(
  host: RoomPlayerIdentity,
  defaultTotalQuestions: number = 5,
): Promise<string> {
  const rtdb = requireRtdb();

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidateId = generateRoomId();
    const roomRef = ref(rtdb, `rooms/${candidateId}`);
    const existing = await get(roomRef);
    if (existing.exists()) continue;

    await set(roomRef, {
      mode: 'multi',
      hostUid: host.uid,
      status: 'waiting',
      settings: {
        categories: [],
        totalQuestions: defaultTotalQuestions,
        maxPlayers: MAX_MULTI_PLAYERS,
      },
      questionIds: [],
      currentIndex: 0,
      isSuddenDeath: false,
      questionStartedAt: 0,
      questionElapsedOffset: 0,
      players: {
        [host.uid]: buildInitialPlayerState(host, true),
      },
    });
    return candidateId;
  }

  throw new Error('ルームIDの発行に失敗しました。もう一度お試しください。');
}

export async function joinRoomAsPlayer(
  roomId: string,
  identity: RoomPlayerIdentity,
  isHost: boolean,
): Promise<void> {
  const rtdb = requireRtdb();
  const playerRef = ref(rtdb, `rooms/${roomId}/players/${identity.uid}`);
  const existing = await get(playerRef);
  if (existing.exists()) {
    await update(playerRef, {
      nickname: identity.nickname,
      iconId: identity.iconId,
      rating: identity.rating,
      online: true,
      lastSeen: serverTimestamp(),
    });
    return;
  }
  await set(playerRef, buildInitialPlayerState(identity, isHost));
}

export async function updateMultiRoomSettings(
  roomId: string,
  settings: RoomSettings,
): Promise<void> {
  const rtdb = requireRtdb();
  await update(ref(rtdb, `rooms/${roomId}/settings`), {
    categories: settings.categories,
    totalQuestions: settings.totalQuestions,
    maxPlayers: settings.maxPlayers,
  });
}

export async function setPlayerReady(
  roomId: string,
  uid: string,
  ready: boolean,
): Promise<void> {
  const rtdb = requireRtdb();
  await update(ref(rtdb, `rooms/${roomId}/players/${uid}`), { ready });
}

export async function startMultiRoomGame(
  room: RoomData,
  allQuestions: readonly Question[],
): Promise<void> {
  const rtdb = requireRtdb();
  const picked = selectQuestionsForMatch(
    allQuestions,
    room.settings.categories,
    room.settings.totalQuestions,
    1,
  );
  if (picked.length === 0) {
    throw new Error('選択したジャンルに出題できる問題がありません。');
  }

  const updates: Record<string, unknown> = {
    questionIds: picked.map((q) => q.id),
    currentIndex: 0,
    isSuddenDeath: false,
    questionStartedAt: serverTimestamp(),
    questionElapsedOffset: 0,
    questionEndAt: null,
    roundOutcomeText: null,
    currentBuzz: null,
    multiBuzzEndAt: null,
    multiBuzzes: null,
    roundLogs: null,
    rematchRoomId: null,
    finishReason: null,
    forfeitWinnerUid: null,
    status: 'playing',
  };

  for (const uid of Object.keys(room.rematchVotes)) {
    updates[`rematchVotes/${uid}`] = null;
  }

  for (const uid of Object.keys(room.players)) {
    updates[`players/${uid}/score`] = 0;
    updates[`players/${uid}/lockedOutInCurrentQ`] = false;
  }

  await update(ref(rtdb, `rooms/${room.roomId}`), updates);
}

// =========================================================
// 1v1・2人対戦用：先着1人独占ロジック
// =========================================================

/**
- 早押し先着判定（RTDB runTransaction）。
- currentBuzz が null の場合のみ自分の解答権を書き込む。
 */
export async function claimBuzzTransaction(
  roomId: string,
  uid: string,
  charIndex: number,
  serverNowMs: number,
): Promise<boolean> {
  const rtdb = requireRtdb();
  const buzzRef = ref(rtdb, `rooms/${roomId}/currentBuzz`);

  const result = await runTransaction(
    buzzRef,
    (current: unknown) => {
      if (current !== null && current !== undefined) {
        return undefined;
      }
      return {
        uid,
        buzzedAt: serverTimestamp(),
        charIndex,
        typedPrefix: '',
        charDeadlineAt: serverNowMs + CHAR_TIME_LIMIT_MS,
      };
    },
    { applyLocally: false },
  );

  return result.committed;
}

/**
- 1文字正解時に typedPrefix と charDeadlineAt を更新（5秒リセット）する
 */
export async function updateBuzzProgress(
  roomId: string,
  uid: string,
  nextPrefix: string,
  charIndex: number,
  serverNowMs: number,
): Promise<void> {
  const rtdb = requireRtdb();
  const buzzRef = ref(rtdb, `rooms/${roomId}/currentBuzz`);
  await runTransaction(
    buzzRef,
    (current: unknown) => {
      if (!current || typeof current !== 'object') return undefined;
      const obj = current as Record<string, unknown>;
      if (obj.uid !== uid) return undefined;
      return {
        uid,
        buzzedAt: obj.buzzedAt ?? serverTimestamp(),
        charIndex,
        typedPrefix: nextPrefix,
        charDeadlineAt: serverNowMs + CHAR_TIME_LIMIT_MS,
      };
    },
    { applyLocally: false },
  );
}

async function appendRoundBuzzLog(
  roomId: string,
  roundIndex: number,
  questionId: string,
  entry: BuzzLogEntry,
  winnerUid: string | null,
): Promise<void> {
  const rtdb = requireRtdb();
  const logRef = ref(rtdb, `rooms/${roomId}/roundLogs/${roundIndex}`);
  await runTransaction(
    logRef,
    (current: unknown) => {
      const baseObj =
        current && typeof current === 'object' ? (current as Record<string, unknown>) : {};
      const history = normalizeBuzzHistory(baseObj.buzzHistory);
      history.push(entry);
      return {
        questionId,
        buzzHistory: history,
        winnerUid: winnerUid ?? (typeof baseObj.winnerUid === 'string' ? baseObj.winnerUid : null),
      };
    },
    { applyLocally: false },
  );
}

/**
- 正解確定処理：+10pt加算・ラウンドログ記録・question_end遷移
 */
export async function submitCorrectAnswer(
  room: RoomData,
  uid: string,
  questionId: string,
  buzzCharIndex: number,
  nickname: string,
): Promise<void> {
  const rtdb = requireRtdb();
  await appendRoundBuzzLog(
    room.roomId,
    room.currentIndex,
    questionId,
    {
      uid,
      charIndex: buzzCharIndex,
      result: 'correct',
    },
    uid,
  );

  await update(ref(rtdb, `rooms/${room.roomId}`), {
    [`players/${uid}/score`]: increment(CORRECT_SCORE),
    currentBuzz: null,
    status: 'question_end',
    questionEndAt: serverTimestamp(),
    roundOutcomeText: `${nickname} が${buzzCharIndex}文字目で正解！（+${CORRECT_SCORE}pt）`,
  });
}

/**
- 誤答／時間切れ処理：-10pt（下限0pt）・ロック・ログ記録・残りプレイヤーがいれば問題文再開
 */
export async function submitBuzzFailure(
  room: RoomData,
  targetUid: string,
  questionId: string,
  buzzCharIndex: number,
  reason: 'wrong' | 'timeout',
  resumeElapsedOffsetMs: number,
  wrongAnswer?: string,
): Promise<void> {
  const rtdb = requireRtdb();
  const entry: BuzzLogEntry = {
    uid: targetUid,
    charIndex: buzzCharIndex,
    result: reason,
  };
  if (reason === 'wrong' && wrongAnswer) {
    entry.wrongAnswer = wrongAnswer;
  }

  await appendRoundBuzzLog(room.roomId, room.currentIndex, questionId, entry, null);

  // 最新スコアを取得して 0pt 未満にならないように計算
  const scoreSnap = await get(ref(rtdb, `rooms/${room.roomId}/players/${targetUid}/score`));
  const currentScore =
    typeof scoreSnap.val() === 'number'
      ? (scoreSnap.val() as number)
      : (room.players[targetUid]?.score ?? 0);
  const nextScore = Math.max(0, currentScore + PENALTY_SCORE);

  const playerEntries = Object.entries(room.players);
  const allLockedOut = playerEntries.every(([uid, p]) => {
    if (uid === targetUid) return true;
    return p.lockedOutInCurrentQ || !p.online;
  });

  if (allLockedOut) {
    await update(ref(rtdb, `rooms/${room.roomId}`), {
      [`players/${targetUid}/score`]: nextScore,
      [`players/${targetUid}/lockedOutInCurrentQ`]: true,
      currentBuzz: null,
      status: 'question_end',
      questionEndAt: serverTimestamp(),
      roundOutcomeText: '全員お手つき（解答権なし）',
    });
    return;
  }

  await update(ref(rtdb, `rooms/${room.roomId}`), {
    [`players/${targetUid}/score`]: nextScore,
    [`players/${targetUid}/lockedOutInCurrentQ`]: true,
    currentBuzz: null,
    questionElapsedOffset: resumeElapsedOffsetMs,
    questionStartedAt: serverTimestamp(),
  });
}

// =========================================================
// 3人以上のフレンド対戦用：同時解答（締切まで非公開）ロジック
// =========================================================

/**
- 最初の早押しが発生したときの同時解答締切時刻をセットする（未設定時のみ書き込み）
 */
export async function ensureMultiBuzzEndAt(
  roomId: string,
  serverNowMs: number,
  minEndAtMs?: number,
): Promise<void> {
  const rtdb = requireRtdb();
  const endAtRef = ref(rtdb, `rooms/${roomId}/multiBuzzEndAt`);
  const targetEndAt = Math.max(
    serverNowMs + MULTI_SIMULTANEOUS_WINDOW_MS,
    minEndAtMs ?? 0,
  );

  await runTransaction(
    endAtRef,
    (current: unknown) => {
      if (typeof current === 'number' && current > 0) {
        return undefined;
      }
      return targetEndAt;
    },
    { applyLocally: false },
  );
}

/**
- 同時解答モードで自分の早押し枠を確保する（他の人が押していても参加可能）
 */
export async function claimMultiBuzz(
  roomId: string,
  uid: string,
  charIndex: number,
  serverNowMs: number,
  minEndAtMs?: number,
): Promise<boolean> {
  const rtdb = requireRtdb();
  const myBuzzRef = ref(rtdb, `rooms/${roomId}/multiBuzzes/${uid}`);

  const result = await runTransaction(
    myBuzzRef,
    (current: unknown) => {
      if (current !== null && current !== undefined) {
        return undefined;
      }
      return {
        uid,
        buzzedAt: serverTimestamp(),
        charIndex,
        typedPrefix: '',
        charDeadlineAt: serverNowMs + CHAR_TIME_LIMIT_MS,
        status: 'answering',
      };
    },
    { applyLocally: false },
  );

  if (result.committed) {
    await ensureMultiBuzzEndAt(roomId, serverNowMs, minEndAtMs);
  }

  return result.committed;
}

/**
- 同時解答モードで1文字正解時の進行更新（自分の枠のみ更新）
 */
export async function updateMultiBuzzProgress(
  roomId: string,
  uid: string,
  nextPrefix: string,
  serverNowMs: number,
): Promise<void> {
  const rtdb = requireRtdb();
  const myBuzzRef = ref(rtdb, `rooms/${roomId}/multiBuzzes/${uid}`);

  await runTransaction(
    myBuzzRef,
    (current: unknown) => {
      if (!current || typeof current !== 'object') return undefined;
      const obj = current as Record<string, unknown>;
      if (obj.uid !== uid || obj.status !== 'answering') return undefined;
      return {
        uid,
        buzzedAt: obj.buzzedAt ?? serverTimestamp(),
        charIndex: typeof obj.charIndex === 'number' ? obj.charIndex : 1,
        typedPrefix: nextPrefix,
        charDeadlineAt: serverNowMs + CHAR_TIME_LIMIT_MS,
        status: 'answering',
      };
    },
    { applyLocally: false },
  );
}

/**
- 同時解答モードで自分の解答結果を保存する（得点反映・他者公開は締切後に行う）
 */
export async function finishMyMultiBuzz(
  roomId: string,
  uid: string,
  status: 'correct' | 'wrong' | 'timeout',
  typedPrefix: string,
  wrongAnswer?: string,
): Promise<void> {
  const rtdb = requireRtdb();
  const myBuzzRef = ref(rtdb, `rooms/${roomId}/multiBuzzes/${uid}`);

  await runTransaction(
    myBuzzRef,
    (current: unknown) => {
      if (!current || typeof current !== 'object') return undefined;
      const obj = current as Record<string, unknown>;
      if (obj.uid !== uid || obj.status !== 'answering') return undefined;

      const next: Record<string, unknown> = {
        uid,
        buzzedAt: obj.buzzedAt ?? serverTimestamp(),
        charIndex: typeof obj.charIndex === 'number' ? obj.charIndex : 1,
        typedPrefix,
        charDeadlineAt: typeof obj.charDeadlineAt === 'number' ? obj.charDeadlineAt : 0,
        status,
      };
      if (status === 'wrong' && wrongAnswer) {
        next.wrongAnswer = wrongAnswer;
      }
      return next;
    },
    { applyLocally: false },
  );
}

/**
- 同時解答モードの締切／全員回答完了時に、コーディネーターが一括集計して結果を開示する。
- 正解: +10pt / 通常の誤答・時間切れ: -10pt / 一番初めに押した人の誤答・時間切れ: -20pt（いずれも下限0pt）。
 */
export async function finalizeMultiBuzzRound(
  room: RoomData,
  questionId: string,
): Promise<void> {
  const rtdb = requireRtdb();
  const statusRef = ref(rtdb, `rooms/${room.roomId}/status`);
  const claimed = await runTransaction(
    statusRef,
    (current: unknown) => {
      if (current !== 'playing') return undefined;
      return 'question_end';
    },
    { applyLocally: false },
  );
  if (!claimed.committed) return;

  // 直前の入力やスコアを取りこぼさないよう RTDB から最新データを取得
  const [buzzSnap, playersSnap] = await Promise.all([
    get(ref(rtdb, `rooms/${room.roomId}/multiBuzzes`)),
    get(ref(rtdb, `rooms/${room.roomId}/players`)),
  ]);
  const latestMap = parseMultiBuzzes(buzzSnap.val());
  const latestPlayers = parsePlayersMap(playersSnap.val());

  // ボタンを押した順（サーバー到達時刻 buzzedAt 昇順、同値時は文字数昇順）でソート
  const entries = Object.values(latestMap)
    .filter((entry) => Boolean(latestPlayers[entry.uid] ?? room.players[entry.uid]))
    .sort((a, b) => {
      const aTime = a.buzzedAt > 0 ? a.buzzedAt : Number.MAX_SAFE_INTEGER;
      const bTime = b.buzzedAt > 0 ? b.buzzedAt : Number.MAX_SAFE_INTEGER;
      if (aTime !== bTime) return aTime - bTime;
      return a.charIndex - b.charIndex;
    });

  const firstBuzzUid = entries[0]?.uid ?? null;

  const buzzHistory: BuzzLogEntry[] = [];
  const correctLabels: string[] = [];
  const wrongLabels: string[] = [];
  let winnerUid: string | null = null;

  const updates: Record<string, unknown> = {
    currentBuzz: null,
    multiBuzzes: null,
    multiBuzzEndAt: null,
    questionEndAt: serverTimestamp(),
  };

  for (const entry of entries) {
    const player = latestPlayers[entry.uid] ?? room.players[entry.uid];
    const nickname = player?.nickname ?? 'プレイヤー';
    const currentScore = player?.score ?? 0;
    const resolvedStatus: 'correct' | 'wrong' | 'timeout' =
      entry.status === 'answering' ? 'timeout' : entry.status;

    const logItem: BuzzLogEntry = {
      uid: entry.uid,
      charIndex: entry.charIndex,
      result: resolvedStatus,
    };
    if (resolvedStatus === 'wrong' && entry.wrongAnswer) {
      logItem.wrongAnswer = entry.wrongAnswer;
    }
    buzzHistory.push(logItem);

    if (resolvedStatus === 'correct') {
      if (!winnerUid) winnerUid = entry.uid;
      correctLabels.push(`${nickname}(${entry.charIndex}文字)`);
      updates[`players/${entry.uid}/score`] = currentScore + CORRECT_SCORE;
    } else {
      const isFirstBuzzer = entry.uid === firstBuzzUid;
      const penalty = isFirstBuzzer ? FIRST_BUZZ_MULTI_PENALTY_SCORE : PENALTY_SCORE;
      const nextScore = Math.max(0, currentScore + penalty);
      const reasonLabel = resolvedStatus === 'timeout' ? '時間切れ' : '誤答';
      wrongLabels.push(
        isFirstBuzzer
          ? `${nickname}(1番押し${reasonLabel} ${penalty}pt)`
          : `${nickname}(${reasonLabel} ${penalty}pt)`,
      );
      updates[`players/${entry.uid}/score`] = nextScore;
      updates[`players/${entry.uid}/lockedOutInCurrentQ`] = true;
    }
  }

  let outcomeText = 'スルー（解答なし）';
  if (correctLabels.length > 0 && wrongLabels.length > 0) {
    outcomeText = `正解(+${CORRECT_SCORE}pt)：${correctLabels.join('・')} ／ 不正解：${wrongLabels.join('・')}`;
  } else if (correctLabels.length > 0) {
    outcomeText = `正解(+${CORRECT_SCORE}pt)：${correctLabels.join('・')}`;
  } else if (wrongLabels.length > 0) {
    outcomeText = `正解者なし（${wrongLabels.join('・')}）`;
  }

  updates[`roundLogs/${room.currentIndex}`] = {
    questionId,
    buzzHistory,
    winnerUid,
  };
  updates.roundOutcomeText = outcomeText;

  await update(ref(rtdb, `rooms/${room.roomId}`), updates);
}

/**
 * 全文表示後に誰も押さなかった場合のスルー終了処理。
 * currentIndex と status === 'playing' を同時に検証し、別ラウンドへの誤適用を防ぐ。
 */
export async function finishRoundAsThrough(
  room: RoomData,
  questionId: string,
): Promise<void> {
  const rtdb = requireRtdb();
  const roomRef = ref(rtdb, `rooms/${room.roomId}`);

  await runTransaction(
    roomRef,
    (current: unknown) => {
      if (!current || typeof current !== 'object') return undefined;
      const obj = current as Record<string, unknown>;
      const currentIdx = typeof obj.currentIndex === 'number' ? obj.currentIndex : 0;

      // 対象ラウンドが playing かつ誰も押していないときだけスルー確定
      if (obj.status !== 'playing' || currentIdx !== room.currentIndex) {
        return undefined;
      }
      if (obj.currentBuzz !== null && obj.currentBuzz !== undefined) {
        return undefined;
      }

      const nextRoundLogs: Record<string, unknown> = {};
      if (obj.roundLogs && typeof obj.roundLogs === 'object') {
        for (const [k, v] of Object.entries(obj.roundLogs as Record<string, unknown>)) {
          if (v !== undefined) {
            nextRoundLogs[k] = v;
          }
        }
      }

      const existingLog = nextRoundLogs[String(currentIdx)];
      const baseLog =
        existingLog && typeof existingLog === 'object'
          ? (existingLog as Record<string, unknown>)
          : {};

      // すでに正解者が記録されていれば上書きしない
      if (typeof baseLog.winnerUid === 'string' && baseLog.winnerUid.length > 0) {
        return undefined;
      }

      nextRoundLogs[String(currentIdx)] = {
        questionId,
        buzzHistory: normalizeBuzzHistory(baseLog.buzzHistory),
        winnerUid: null,
      };

      return {
        ...obj,
        status: 'question_end',
        currentBuzz: null,
        multiBuzzes: null,
        multiBuzzEndAt: null,
        questionEndAt: serverTimestamp(),
        roundOutcomeText: 'スルー（解答なし）',
        roundLogs: nextRoundLogs,
      };
    },
    { applyLocally: false },
  );
}

export function determineRoomWinners(room: RoomData): {
  winnerUids: string[];
  isTie: boolean;
  topScore: number;
} {
  const entries = Object.entries(room.players);
  if (entries.length === 0) {
    return { winnerUids: [], isTie: false, topScore: 0 };
  }
  let topScore = Number.NEGATIVE_INFINITY;
  for (const [, p] of entries) {
    if (p.score > topScore) topScore = p.score;
  }
  const topPlayers = entries.filter(([, p]) => p.score === topScore).map(([uid]) => uid);
  return {
    winnerUids: topPlayers,
    isTie: topPlayers.length > 1,
    topScore,
  };
}

/**
- 1v1の最終勝敗（サドンデス後も同点の場合は平均押下文字数で決定）
 */
export function resolve1v1OutcomeForUser(
  room: RoomData,
  myUid: string,
): 'win' | 'loss' | 'draw' {
  if (room.finishReason === 'forfeit' && room.forfeitWinnerUid) {
    return room.forfeitWinnerUid === myUid ? 'win' : 'loss';
  }
  const opponentUid = Object.keys(room.players).find((uid) => uid !== myUid);
  if (!opponentUid) return 'draw';

  const myScore = room.players[myUid]?.score ?? 0;
  const oppScore = room.players[opponentUid]?.score ?? 0;
  if (myScore > oppScore) return 'win';
  if (myScore < oppScore) return 'loss';

  const logs = getSortedRoundLogs(room);
  const myAvg = calculateAverageCorrectBuzzChar(myUid, logs);
  const oppAvg = calculateAverageCorrectBuzzChar(opponentUid, logs);
  if (myAvg < oppAvg) return 'win';
  if (oppAvg < myAvg) return 'loss';
  return 'draw';
}

/**
- question_end から次の問題、サドンデス、または試合終了へ遷移させる
 */
/**
 * question_end から次の問題、サドンデス、または試合終了へ1回のトランザクションで遷移させる。
 */
export async function advanceToNextRoundOrFinish(room: RoomData): Promise<void> {
  const rtdb = requireRtdb();
  const roomRef = ref(rtdb, `rooms/${room.roomId}`);

  await runTransaction(
    roomRef,
    (current: unknown) => {
      if (!current || typeof current !== 'object') return undefined;
      const obj = current as Record<string, unknown>;
      const currentIdx = typeof obj.currentIndex === 'number' ? obj.currentIndex : 0;

      if (obj.status !== 'question_end' || currentIdx !== room.currentIndex) {
        return undefined;
      }

      const mode: RoomMode = obj.mode === 'multi' ? 'multi' : '1v1';
      const isSuddenDeath = Boolean(obj.isSuddenDeath);
      const questionIds = normalizeStringArray(obj.questionIds);
      const rawSettings =
        obj.settings && typeof obj.settings === 'object'
          ? (obj.settings as Record<string, unknown>)
          : {};
      const totalQ =
        typeof rawSettings.totalQuestions === 'number'
          ? rawSettings.totalQuestions
          : room.settings.totalQuestions;

      const latestPlayers = parsePlayersMap(obj.players);
      const { isTie, topScore } = determineRoomWinners({
        ...room,
        players: latestPlayers,
      });

      const nextIndex = currentIdx + 1;
      const hasReserve = nextIndex < questionIds.length;

      let shouldFinish = false;
      let nextSuddenDeath = false;

      if (isSuddenDeath) {
        shouldFinish = true;
      } else if (mode === '1v1') {
        if (topScore >= ONE_V_ONE_WIN_SCORE) {
          shouldFinish = true;
        } else if (nextIndex >= totalQ || !hasReserve) {
          if (isTie && hasReserve) {
            nextSuddenDeath = true;
          } else {
            shouldFinish = true;
          }
        }
      } else {
        if (nextIndex >= totalQ || !hasReserve) {
          if (isTie && hasReserve) {
            nextSuddenDeath = true;
          } else {
            shouldFinish = true;
          }
        }
      }

      if (shouldFinish) {
        return {
          ...obj,
          status: 'finished',
          finishReason: 'normal',
          currentBuzz: null,
          multiBuzzes: null,
          multiBuzzEndAt: null,
          questionEndAt: null,
        };
      }

      const rawPlayers =
        obj.players && typeof obj.players === 'object'
          ? (obj.players as Record<string, unknown>)
          : {};
      const nextPlayers: Record<string, unknown> = {};
      for (const [uid, val] of Object.entries(rawPlayers)) {
        if (val && typeof val === 'object') {
          nextPlayers[uid] = {
            ...(val as Record<string, unknown>),
            lockedOutInCurrentQ: false,
          };
        }
      }

      return {
        ...obj,
        status: 'playing',
        currentIndex: nextIndex,
        isSuddenDeath: nextSuddenDeath,
        questionStartedAt: serverTimestamp(),
        questionElapsedOffset: 0,
        questionEndAt: null,
        roundOutcomeText: null,
        currentBuzz: null,
        multiBuzzes: null,
        multiBuzzEndAt: null,
        players: nextPlayers,
      };
    },
    { applyLocally: false },
  );
}
/**
- 1v1で相手の切断が10秒継続した際の不戦勝確定
 */
export async function claimDisconnectForfeit(
  roomId: string,
  winnerUid: string,
): Promise<boolean> {
  const rtdb = requireRtdb();
  const statusRef = ref(rtdb, `rooms/${roomId}/status`);
  const claimed = await runTransaction(
    statusRef,
    (current: unknown) => {
      if (current !== 'playing' && current !== 'question_end') return undefined;
      return 'finished';
    },
    { applyLocally: false },
  );
  if (!claimed.committed) return false;

  await update(ref(rtdb, `rooms/${roomId}`), {
    finishReason: 'forfeit',
    forfeitWinnerUid: winnerUid,
    currentBuzz: null,
    multiBuzzes: null,
    multiBuzzEndAt: null,
  });
  return true;
}

/**
- RTDBの最新投票を確認し、必要人数が揃っていれば新ルームを作成して rematchRoomId を共有する
 */
export async function tryCreateRematchRoomIfReady(
  room: RoomData,
  myIdentity: RoomPlayerIdentity,
  allQuestions: readonly Question[],
): Promise<string | null> {
  const rtdb = requireRtdb();
  const [playersSnap, votesSnap, existingRematchSnap] = await Promise.all([
    get(ref(rtdb, `rooms/${room.roomId}/players`)),
    get(ref(rtdb, `rooms/${room.roomId}/rematchVotes`)),
    get(ref(rtdb, `rooms/${room.roomId}/rematchRoomId`)),
  ]);

  if (typeof existingRematchSnap.val() === 'string' && existingRematchSnap.val().length > 0) {
    return existingRematchSnap.val() as string;
  }

  const latestPlayers = parsePlayersMap(playersSnap.val());
  const latestVotes = parseBooleanMap(votesSnap.val());
  const playersMap = Object.keys(latestPlayers).length > 0 ? latestPlayers : room.players;

  const requiredUids = getRematchTargetUids({
    mode: room.mode,
    players: playersMap,
    rematchVotes: latestVotes,
  });

  const allVoted =
    requiredUids.length >= 2 && requiredUids.every((uid) => latestVotes[uid] === true);
  if (!allVoted) return null;

  const picked = selectQuestionsForMatch(
    allQuestions,
    room.mode === '1v1' ? [] : room.settings.categories,
    room.mode === '1v1' ? ONE_V_ONE_MAX_QUESTIONS : room.settings.totalQuestions,
    1,
  );
  if (picked.length === 0) return null;

  const nextPlayers: Record<string, unknown> = {};
  for (const uid of requiredUids) {
    const p = playersMap[uid];
    nextPlayers[uid] = buildInitialPlayerState(
      {
        uid,
        nickname: uid === myIdentity.uid ? myIdentity.nickname : (p?.nickname ?? 'プレイヤー'),
        iconId: uid === myIdentity.uid ? myIdentity.iconId : (p?.iconId ?? 'stethoscope'),
        rating: uid === myIdentity.uid ? myIdentity.rating : (p?.rating ?? 1200),
      },
      true,
    );
  }

  // 先に新ルームを作成してから rematchRoomId を書き込む（遷移先の未作成待ちを防ぐ）
  const candidateRoomId = generateRoomId();
  await set(ref(rtdb, `rooms/${candidateRoomId}`), {
    mode: room.mode,
    hostUid: room.hostUid && requiredUids.includes(room.hostUid) ? room.hostUid : myIdentity.uid,
    status: 'playing',
    settings: {
      categories: room.mode === '1v1' ? [] : room.settings.categories,
      totalQuestions:
        room.mode === '1v1'
          ? Math.min(ONE_V_ONE_MAX_QUESTIONS, picked.length)
          : Math.min(room.settings.totalQuestions, picked.length),
      maxPlayers: room.settings.maxPlayers,
    },
    questionIds: picked.map((q) => q.id),
    currentIndex: 0,
    isSuddenDeath: false,
    questionStartedAt: serverTimestamp(),
    questionElapsedOffset: 0,
    players: nextPlayers,
  });

  const rematchRoomIdRef = ref(rtdb, `rooms/${room.roomId}/rematchRoomId`);
  const claimed = await runTransaction(
    rematchRoomIdRef,
    (current: unknown) => {
      if (typeof current === 'string' && current.length > 0) return undefined;
      return candidateRoomId;
    },
    { applyLocally: false },
  );

  if (!claimed.committed) {
    const winnerId = claimed.snapshot.val();
    return typeof winnerId === 'string' ? winnerId : null;
  }

  return candidateRoomId;
}

/**
- 再戦投票を記録し、必要人数が揃ったら新しいルームを作成して rematchRoomId を共有する
 */
export async function castRematchVote(
  room: RoomData,
  myIdentity: RoomPlayerIdentity,
  allQuestions: readonly Question[],
): Promise<string | null> {
  const rtdb = requireRtdb();
  await set(ref(rtdb, `rooms/${room.roomId}/rematchVotes/${myIdentity.uid}`), true);
  return tryCreateRematchRoomIfReady(room, myIdentity, allQuestions);
}
