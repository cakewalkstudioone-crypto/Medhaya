import {
  type DatabaseReference,
  get,
  onDisconnect,
  onValue,
  ref,
  remove,
  runTransaction,
  serverTimestamp,
  set,
} from 'firebase/database';
import type { Question } from '../types/quiz';
import { requireRtdb } from './firebase';
import {
  MATCHMAKING_ANY_RATING_AFTER_MS,
  MATCHMAKING_EXPAND_INTERVAL_MS,
  MATCHMAKING_EXPAND_STEP,
  MATCHMAKING_INITIAL_RANGE,
} from './gameConfig';
import { create1v1Room, generateRoomId, type RoomPlayerIdentity } from './roomService';

export interface MatchmakingQueueEntry {
  uid: string;
  rating: number;
  nickname: string;
  iconId: string;
  joinedAt: number;
  status: 'waiting' | 'matched';
  roomId: string | null;
}

/**
- 経過時間に応じた段階的な許容レート幅を返す（初期±300 → 5秒ごとに+150拡大）
 */
export function getMatchmakingRatingRange(elapsedMs: number): number {
  const safeElapsed = Math.max(0, elapsedMs);
  const expandCount = Math.floor(safeElapsed / MATCHMAKING_EXPAND_INTERVAL_MS);
  return MATCHMAKING_INITIAL_RANGE + expandCount * MATCHMAKING_EXPAND_STEP;
}

/**
- 一定時間以上経過して「レート無視（全レート帯）」モードに入っているか判定する
 */
export function isAnyRatingMatchmaking(elapsedMs: number): boolean {
  return Math.max(0, elapsedMs) >= MATCHMAKING_ANY_RATING_AFTER_MS;
}

/**
- 実マッチ判定に使う許容レート幅を返す。
- MATCHMAKING_ANY_RATING_AFTER_MS（8秒）以降は Infinity（レート無視）となる。
 */
export function getEffectiveMatchmakingRatingRange(elapsedMs: number): number {
  if (isAnyRatingMatchmaking(elapsedMs)) {
    return Number.POSITIVE_INFINITY;
  }
  return getMatchmakingRatingRange(elapsedMs);
}

function parseQueueEntry(uid: string, raw: unknown): MatchmakingQueueEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const status = obj.status === 'matched' ? 'matched' : obj.status === 'waiting' ? 'waiting' : null;
  if (!status) return null;
  return {
    uid,
    rating: typeof obj.rating === 'number' ? obj.rating : 1200,
    nickname: typeof obj.nickname === 'string' ? obj.nickname : 'プレイヤー',
    iconId: typeof obj.iconId === 'string' ? obj.iconId : 'stethoscope',
    joinedAt: typeof obj.joinedAt === 'number' ? obj.joinedAt : 0,
    status,
    roomId: typeof obj.roomId === 'string' ? obj.roomId : null,
  };
}

/**
- 未購読パスの runTransaction で初回 current === null による空振り中断を防ぐため、
- 一時的に onValue でサーバー値をローカルキャッシュへ同期してからトランザクションを実行する。
 */
async function runTransactionWithSyncedCache<T>(
  targetRef: DatabaseReference,
  updateFn: (current: unknown) => T | undefined,
) {
  let resolveSync!: () => void;
  const synced = new Promise<void>((resolve) => {
    resolveSync = resolve;
  });

  let settled = false;
  const unsubscribe = onValue(
    targetRef,
    () => {
      if (!settled) {
        settled = true;
        resolveSync();
      }
    },
    () => {
      if (!settled) {
        settled = true;
        resolveSync();
      }
    },
  );

  try {
    await synced;
    return await runTransaction(targetRef, updateFn, { applyLocally: false });
  } finally {
    unsubscribe();
  }
}

/**
- RTDBマッチングキューへ参加し、切断時は自動削除（onDisconnect）を登録する
 */
export async function enterMatchmakingQueue(identity: RoomPlayerIdentity): Promise<void> {
  const rtdb = requireRtdb();
  const entryRef = ref(rtdb, `matchmakingQueue/${identity.uid}`);
  await onDisconnect(entryRef).remove();
  await set(entryRef, {
    rating: identity.rating,
    nickname: identity.nickname,
    iconId: identity.iconId,
    joinedAt: serverTimestamp(),
    status: 'waiting',
    roomId: null,
  });
}

export async function leaveMatchmakingQueue(uid: string): Promise<void> {
  const rtdb = requireRtdb();
  const entryRef = ref(rtdb, `matchmakingQueue/${uid}`);
  try {
    await onDisconnect(entryRef).cancel();
  } catch {
    // すでに切断済みの場合は無視
  }
  await remove(entryRef);
}

/**
- 自分のキューエントリを監視し、相手側からペアリングされた roomId を受け取る
 */
export function subscribeOwnMatchmakingEntry(
  uid: string,
  onEntry: (entry: MatchmakingQueueEntry | null) => void,
): () => void {
  const rtdb = requireRtdb();
  const entryRef = ref(rtdb, `matchmakingQueue/${uid}`);
  return onValue(entryRef, (snapshot) => {
    if (!snapshot.exists()) {
      onEntry(null);
      return;
    }
    onEntry(parseQueueEntry(uid, snapshot.val()));
  });
}

/**
- 近いレートの待機ユーザーを探索し、トランザクションで二重マッチを防ぎつつルームを生成する。
- 自分または相手のどちらかが一定時間以上待機している場合はレート差を無視してペアリングする。
- 対称デッドロックを避けるため、UIDの辞書順で小さい側がペアリングを開始する。
 */
export async function tryPairInMatchmaking(
  me: RoomPlayerIdentity,
  allowedRange: number,
  allQuestions: readonly Question[],
  serverNowMs: number,
  onClaimRoomId?: (roomId: string | null) => void,
): Promise<string | null> {
  const rtdb = requireRtdb();
  const queueSnap = await get(ref(rtdb, 'matchmakingQueue'));
  if (!queueSnap.exists()) return null;

  const candidates: MatchmakingQueueEntry[] = [];
  const rawQueue = queueSnap.val() as Record<string, unknown>;

  for (const [uid, val] of Object.entries(rawQueue)) {
    if (uid === me.uid) continue;
    const entry = parseQueueEntry(uid, val);
    if (!entry || entry.status !== 'waiting') continue;
    // 60秒以上古いゴースト残骸は除外
    if (entry.joinedAt > 0 && serverNowMs - entry.joinedAt > 60_000) continue;

    // 自分または相手の待機時間に応じて許容範囲を拡大（8秒以降は Infinity でレート無視）
    const peerElapsedMs = entry.joinedAt > 0 ? Math.max(0, serverNowMs - entry.joinedAt) : 0;
    const effectiveRange = Math.max(
      allowedRange,
      getEffectiveMatchmakingRatingRange(peerElapsedMs),
    );
    if (Math.abs(entry.rating - me.rating) > effectiveRange) continue;

    // 両者同時起動の競合を避けるため、小さいUID側がイニシエートする
    if (me.uid > uid) continue;
    candidates.push(entry);
  }

  if (candidates.length === 0) return null;

  // 複数候補がいる場合は常にレート差が最も近い相手を優先
  candidates.sort(
    (a, b) => Math.abs(a.rating - me.rating) - Math.abs(b.rating - me.rating),
  );

  for (const peer of candidates) {
    const newRoomId = generateRoomId();
    onClaimRoomId?.(newRoomId);

    try {
      // 1. 先にルームを作成しておく（どちらの端末が遷移しても部屋が確実に存在する状態にする）
      await create1v1Room(
        newRoomId,
        me,
        {
          uid: peer.uid,
          nickname: peer.nickname,
          iconId: peer.iconId,
          rating: peer.rating,
        },
        allQuestions,
      );

      // 2. 自分のエントリを waiting -> matched にロック
      const myRef = ref(rtdb, `matchmakingQueue/${me.uid}`);
      const myClaim = await runTransactionWithSyncedCache(myRef, (current: unknown) => {
        if (!current || typeof current !== 'object') return undefined;
        const obj = current as Record<string, unknown>;
        if (obj.status !== 'waiting') return undefined;
        return {
          ...obj,
          status: 'matched',
          roomId: newRoomId,
        };
      });

      if (!myClaim.committed) {
        onClaimRoomId?.(null);
        return null;
      }

      // 3. 相手のエントリを waiting -> matched にロック（キャッシュ同期後に実行するため空振りしない）
      const peerRef = ref(rtdb, `matchmakingQueue/${peer.uid}`);
      const peerClaim = await runTransactionWithSyncedCache(peerRef, (current: unknown) => {
        if (!current || typeof current !== 'object') return undefined;
        const obj = current as Record<string, unknown>;
        if (obj.status !== 'waiting') return undefined;
        return {
          ...obj,
          status: 'matched',
          roomId: newRoomId,
        };
      });

      if (!peerClaim.committed) {
        // 相手が既に他とマッチ or キャンセルした場合は自分を waiting へ戻す
        await runTransactionWithSyncedCache(myRef, (current: unknown) => {
          if (!current || typeof current !== 'object') return undefined;
          const obj = current as Record<string, unknown>;
          if (obj.roomId !== newRoomId) return undefined;
          return {
            ...obj,
            status: 'waiting',
            roomId: null,
          };
        });
        onClaimRoomId?.(null);
        continue;
      }

      return newRoomId;
    } catch (error) {
      onClaimRoomId?.(null);
      throw error;
    }
  }

  onClaimRoomId?.(null);
  return null;
}
