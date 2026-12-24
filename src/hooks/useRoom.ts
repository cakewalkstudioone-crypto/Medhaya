import { useEffect, useState } from 'react';
import { onDisconnect, onValue, ref, serverTimestamp, update } from 'firebase/database';
import { rtdb } from '../lib/firebase';
import { parseRoomSnapshot, type RoomData } from '../lib/roomService';

export interface UseRoomResult {
  room: RoomData | null;
  loading: boolean;
  error: string | null;
}

/**
 * rooms/{roomId} をリアルタイム購読する
 */
export function useRoom(roomId: string | null | undefined): UseRoomResult {
  const [room, setRoom] = useState<RoomData | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(roomId));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!roomId || !rtdb) {
      setRoom(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    const roomRef = ref(rtdb, `rooms/${roomId}`);
    const unsubscribe = onValue(
      roomRef,
      (snapshot) => {
        if (!snapshot.exists()) {
          setRoom(null);
        } else {
          setRoom(parseRoomSnapshot(roomId, snapshot.val()));
        }
        setLoading(false);
      },
      (err) => {
        console.error('[MedHaya] ルーム購読エラー:', err);
        setError('対戦ルームの通信に失敗しました。');
        setLoading(false);
      },
    );

    return unsubscribe;
  }, [roomId]);

  return { room, loading, error };
}

/**
 * ルーム内でのオンライン状態と onDisconnect によるオフライン自動検知を登録する
 */
export function useRoomPresence(
  roomId: string | null | undefined,
  uid: string | null | undefined,
  enabled: boolean,
): void {
  useEffect(() => {
    if (!enabled || !roomId || !uid || !rtdb) return;

    const database = rtdb;
    const connectedRef = ref(database, '.info/connected');
    const playerRef = ref(database, `rooms/${roomId}/players/${uid}`);

    const unsubscribe = onValue(connectedRef, (snapshot) => {
      if (snapshot.val() !== true) return;
      void onDisconnect(playerRef)
        .update({
          online: false,
          lastSeen: serverTimestamp(),
        })
        .then(() =>
          update(playerRef, {
            online: true,
            lastSeen: serverTimestamp(),
          }),
        )
        .catch((err) => {
          console.warn('[MedHaya] プレゼンス登録エラー:', err);
        });
    });

    return () => {
      unsubscribe();
      void update(playerRef, {
        online: false,
        lastSeen: serverTimestamp(),
      }).catch(() => undefined);
    };
  }, [enabled, roomId, uid]);
}
