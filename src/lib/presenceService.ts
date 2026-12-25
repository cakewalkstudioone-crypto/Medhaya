import {
  get,
  onDisconnect,
  onValue,
  push,
  ref,
  remove,
  serverTimestamp,
  set,
  update,
} from 'firebase/database';
import type { Question } from '../types/quiz';
import { requireRtdb } from './firebase';
import {
  create1v1Room,
  generateRoomId,
  type RoomPlayerIdentity,
} from './roomService';

export type PresenceState = 'online' | 'in_game';

export interface PresenceRecord {
  uid: string;
  state: PresenceState;
  nickname: string;
  iconId: string;
  rating: number;
  updatedAt: number;
}

export type InviteKind = 'ranked_1v1' | 'friend_room';
export type InviteStatus = 'pending' | 'accepted' | 'declined' | 'expired';

export interface GameInviteRecord {
  inviteId: string;
  targetUid: string;
  fromUid: string;
  fromNickname: string;
  fromIconId: string;
  fromRating: number;
  kind: InviteKind;
  roomId?: string;
  status: InviteStatus;
  createdAt: number;
  expiresAt: number;
}

export const INVITE_TTL_MS = 60_000;

/**
 * 自分のオンライン状態（presence/{uid}）をRTDBに同期し、切断時に自動削除する
 */
export function attachPresenceSync(
  uid: string,
  identity: Omit<RoomPlayerIdentity, 'uid'>,
  state: PresenceState,
): () => void {
  const rtdb = requireRtdb();
  const presenceRef = ref(rtdb, `presence/${uid}`);
  const connectedRef = ref(rtdb, '.info/connected');

  let activeDisconnect = onDisconnect(presenceRef);
  let disposed = false;

  const writePresence = async () => {
    if (disposed) return;
    activeDisconnect = onDisconnect(presenceRef);
    await activeDisconnect.remove().catch(() => undefined);
    await set(presenceRef, {
      state,
      nickname: identity.nickname,
      iconId: identity.iconId,
      rating: identity.rating,
      updatedAt: serverTimestamp(),
    }).catch(() => undefined);
  };

  const unsubscribe = onValue(connectedRef, (snap) => {
    if (snap.val() === true) {
      void writePresence();
    }
  });

  return () => {
    disposed = true;
    unsubscribe();
    void activeDisconnect.cancel().catch(() => undefined);
    void remove(presenceRef).catch(() => undefined);
  };
}

export function subscribeUserPresence(
  uid: string,
  onChange: (record: PresenceRecord | null) => void,
): () => void {
  const rtdb = requireRtdb();
  const presenceRef = ref(rtdb, `presence/${uid}`);
  return onValue(presenceRef, (snap) => {
    const val = snap.val();
    if (!val || typeof val !== 'object') {
      onChange(null);
      return;
    }
    const obj = val as Record<string, unknown>;
    const state: PresenceState = obj.state === 'in_game' ? 'in_game' : 'online';
    onChange({
      uid,
      state,
      nickname: typeof obj.nickname === 'string' ? obj.nickname : 'プレイヤー',
      iconId: typeof obj.iconId === 'string' ? obj.iconId : 'stethoscope',
      rating: typeof obj.rating === 'number' ? obj.rating : 1200,
      updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : 0,
    });
  });
}

export function subscribePresencesByUids(
  uids: readonly string[],
  onChange: (map: Record<string, PresenceRecord>) => void,
): () => void {
  const uniqueUids = Array.from(new Set(uids.filter(Boolean)));
  if (uniqueUids.length === 0) {
    onChange({});
    return () => undefined;
  }

  const rtdb = requireRtdb();
  const current: Record<string, PresenceRecord> = {};
  const unsubs = uniqueUids.map((uid) =>
    onValue(ref(rtdb, `presence/${uid}`), (snap) => {
      const val = snap.val();
      if (!val || typeof val !== 'object') {
        delete current[uid];
      } else {
        const obj = val as Record<string, unknown>;
        current[uid] = {
          uid,
          state: obj.state === 'in_game' ? 'in_game' : 'online',
          nickname: typeof obj.nickname === 'string' ? obj.nickname : 'プレイヤー',
          iconId: typeof obj.iconId === 'string' ? obj.iconId : 'stethoscope',
          rating: typeof obj.rating === 'number' ? obj.rating : 1200,
          updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : 0,
        };
      }
      onChange({ ...current });
    }),
  );

  return () => {
    for (const u of unsubs) u();
  };
}

/**
 * 招待を送信する（レート変動あり1v1 または フレンド対戦ルーム）
 */
export async function sendGameInvite(params: {
  targetUid: string;
  sender: RoomPlayerIdentity;
  kind: InviteKind;
  roomId?: string;
}): Promise<string> {
  const { targetUid, sender, kind, roomId } = params;
  if (!targetUid || targetUid === sender.uid) {
    throw new Error('自分自身は招待できません。');
  }

  const rtdb = requireRtdb();
  const listRef = ref(rtdb, `invites/${targetUid}`);
  const newRef = push(listRef);
  const now = Date.now();

  const payload: Record<string, unknown> = {
    fromUid: sender.uid,
    fromNickname: sender.nickname,
    fromIconId: sender.iconId,
    fromRating: sender.rating,
    kind,
    status: 'pending',
    createdAt: now,
    expiresAt: now + INVITE_TTL_MS,
  };
  if (roomId) {
    payload.roomId = roomId;
  }

  await set(newRef, payload);
  return newRef.key ?? '';
}

/**
 * 複数人へフレンド対戦ルーム招待を一斉送信する
 */
export async function sendFriendRoomInvites(params: {
  targetUids: readonly string[];
  sender: RoomPlayerIdentity;
  roomId: string;
}): Promise<{ sentUids: string[]; failedUids: string[] }> {
  const sentUids: string[] = [];
  const failedUids: string[] = [];

  for (const targetUid of params.targetUids) {
    try {
      await sendGameInvite({
        targetUid,
        sender: params.sender,
        kind: 'friend_room',
        roomId: params.roomId,
      });
      sentUids.push(targetUid);
    } catch {
      failedUids.push(targetUid);
    }
  }

  return { sentUids, failedUids };
}

/**
 * 自分宛ての招待をリアルタイム購読する（期限切れは除外）
 */
export function subscribeIncomingInvites(
  myUid: string,
  onChange: (invites: GameInviteRecord[]) => void,
): () => void {
  const rtdb = requireRtdb();
  const listRef = ref(rtdb, `invites/${myUid}`);

  return onValue(listRef, (snap) => {
    const val = snap.val();
    if (!val || typeof val !== 'object') {
      onChange([]);
      return;
    }

    const now = Date.now();
    const list: GameInviteRecord[] = [];
    for (const [inviteId, raw] of Object.entries(val as Record<string, unknown>)) {
      if (!raw || typeof raw !== 'object') continue;
      const obj = raw as Record<string, unknown>;
      const status: InviteStatus =
        obj.status === 'accepted' || obj.status === 'declined' || obj.status === 'expired'
          ? obj.status
          : 'pending';
      const expiresAt = typeof obj.expiresAt === 'number' ? obj.expiresAt : 0;
      if (status !== 'pending' || expiresAt <= now) continue;

      list.push({
        inviteId,
        targetUid: myUid,
        fromUid: typeof obj.fromUid === 'string' ? obj.fromUid : '',
        fromNickname: typeof obj.fromNickname === 'string' ? obj.fromNickname : 'プレイヤー',
        fromIconId: typeof obj.fromIconId === 'string' ? obj.fromIconId : 'stethoscope',
        fromRating: typeof obj.fromRating === 'number' ? obj.fromRating : 1200,
        kind: obj.kind === 'friend_room' ? 'friend_room' : 'ranked_1v1',
        roomId: typeof obj.roomId === 'string' ? obj.roomId : undefined,
        status,
        createdAt: typeof obj.createdAt === 'number' ? obj.createdAt : now,
        expiresAt,
      });
    }

    list.sort((a, b) => b.createdAt - a.createdAt);
    onChange(list);
  });
}

/**
 * 自分が送った招待のステータス変化を監視する（1v1招待が受諾されたときの自動遷移用）
 */
export function subscribeSentInviteStatus(
  targetUid: string,
  inviteId: string,
  onChange: (record: { status: InviteStatus; roomId?: string } | null) => void,
): () => void {
  const rtdb = requireRtdb();
  const inviteRef = ref(rtdb, `invites/${targetUid}/${inviteId}`);
  return onValue(inviteRef, (snap) => {
    const val = snap.val();
    if (!val || typeof val !== 'object') {
      onChange(null);
      return;
    }
    const obj = val as Record<string, unknown>;
    const status: InviteStatus =
      obj.status === 'accepted' || obj.status === 'declined' || obj.status === 'expired'
        ? obj.status
        : 'pending';
    onChange({
      status,
      roomId: typeof obj.roomId === 'string' ? obj.roomId : undefined,
    });
  });
}

/**
 * 招待を辞退する
 */
export async function declineGameInvite(myUid: string, inviteId: string): Promise<void> {
  const rtdb = requireRtdb();
  await update(ref(rtdb, `invites/${myUid}/${inviteId}`), {
    status: 'declined',
  });
}

/**
 * 招待を受諾する。
 * - ranked_1v1 の場合は1v1ルームを新規作成し、招待に roomId を書き込んで返す
 * - friend_room の場合は招待元の roomId を返す
 */
export async function acceptGameInvite(params: {
  myIdentity: RoomPlayerIdentity;
  invite: GameInviteRecord;
  allQuestions: readonly Question[];
}): Promise<{ kind: InviteKind; roomId: string }> {
  const { myIdentity, invite, allQuestions } = params;
  const rtdb = requireRtdb();
  const inviteRef = ref(rtdb, `invites/${myIdentity.uid}/${invite.inviteId}`);

  if (invite.kind === 'friend_room') {
    if (!invite.roomId) {
      throw new Error('招待先のルームIDが見つかりません。');
    }
    await update(inviteRef, { status: 'accepted' });
    return { kind: 'friend_room', roomId: invite.roomId };
  }

  // レート変動あり 1v1 ルームを作成して双方を /game/:roomId へ誘導
  const roomId = generateRoomId();
  const existing = await get(ref(rtdb, `rooms/${roomId}`));
  const finalRoomId = existing.exists() ? generateRoomId() : roomId;

  await create1v1Room(
    finalRoomId,
    {
      uid: invite.fromUid,
      nickname: invite.fromNickname,
      iconId: invite.fromIconId,
      rating: invite.fromRating,
    },
    myIdentity,
    allQuestions,
  );

  await update(inviteRef, {
    status: 'accepted',
    roomId: finalRoomId,
  });

  return { kind: 'ranked_1v1', roomId: finalRoomId };
}
