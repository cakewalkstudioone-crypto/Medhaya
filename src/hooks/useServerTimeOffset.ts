import { useCallback, useEffect, useRef, useState } from 'react';
import { onValue, ref } from 'firebase/database';
import { rtdb } from '../lib/firebase';

/**
 * RTDB の .info/serverTimeOffset を購読し、端末時計ズレを補正した現在時刻を提供する。
 */
export function useServerTimeOffset(): {
  offsetMs: number;
  getServerNow: () => number;
} {
  const [offsetMs, setOffsetMs] = useState<number>(0);
  const offsetRef = useRef<number>(0);

  useEffect(() => {
    if (!rtdb) return;
    const offsetDbRef = ref(rtdb, '.info/serverTimeOffset');
    const unsubscribe = onValue(offsetDbRef, (snapshot) => {
      const value = typeof snapshot.val() === 'number' ? snapshot.val() : 0;
      offsetRef.current = value;
      setOffsetMs(value);
    });
    return unsubscribe;
  }, []);

  const getServerNow = useCallback(() => Date.now() + offsetRef.current, []);

  return { offsetMs, getServerNow };
}
