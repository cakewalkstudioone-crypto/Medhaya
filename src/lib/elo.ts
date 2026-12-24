import { ref, runTransaction } from 'firebase/database';
import { doc, runTransaction as runFirestoreTransaction } from 'firebase/firestore';
import { requireDb, requireRtdb } from './firebase';
import { ELO_INITIAL_RATING, ELO_K_FACTOR } from './gameConfig';

export type MatchOutcome = 'win' | 'loss' | 'draw';

export function getExpectedWinScore(myRating: number, opponentRating: number): number {
  return 1 / (1 + Math.pow(10, (opponentRating - myRating) / 400));
}

export function calculateEloDelta(
  myRating: number,
  opponentRating: number,
  outcome: MatchOutcome,
  kFactor: number = ELO_K_FACTOR,
): number {
  const actual = outcome === 'win' ? 1 : outcome === 'draw' ? 0.5 : 0;
  const expected = getExpectedWinScore(myRating, opponentRating);
  return Math.round(kFactor * (actual - expected));
}

export interface Apply1v1ResultInput {
  roomId: string;
  myUid: string;
  opponentRatingAtStart: number;
  outcome: MatchOutcome;
}

export interface Apply1v1ResultOutput {
  applied: boolean;
  delta: number;
  newRating: number;
}

/**
 * 1v1試合終了時のレート・勝敗・連勝数更新を冪等（1試合1回限り）に実行する。
 * RTDBの rooms/{roomId}/ratingApplied/{myUid} で二重加算を防止し、
 * 取得できたクライアントのみが Firestore users/{myUid} をトランザクション更新する。
 */
export async function apply1v1RatingIdempotent({
  roomId,
  myUid,
  opponentRatingAtStart,
  outcome,
}: Apply1v1ResultInput): Promise<Apply1v1ResultOutput> {
  const rtdb = requireRtdb();
  const db = requireDb();

  const appliedRef = ref(rtdb, `rooms/${roomId}/ratingApplied/${myUid}`);
  const claim = await runTransaction(
    appliedRef,
    (current: unknown) => {
      if (current === true) return undefined;
      return true;
    },
    { applyLocally: false },
  );

  if (!claim.committed) {
    return { applied: false, delta: 0, newRating: 0 };
  }

  const userRef = doc(db, 'users', myUid);
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await runFirestoreTransaction(db, async (tx) => {
        const snap = await tx.get(userRef);
        if (!snap.exists()) {
          throw new Error('ユーザープロフィールが見つかりません。');
        }
        const data = snap.data();
        const currentRating =
          typeof data.rating === 'number' ? data.rating : ELO_INITIAL_RATING;
        const currentWins = typeof data.wins === 'number' ? data.wins : 0;
        const currentLosses = typeof data.losses === 'number' ? data.losses : 0;
        const currentDraws = typeof data.draws === 'number' ? data.draws : 0;
        const currentStreak =
          typeof data.currentStreak === 'number' ? data.currentStreak : 0;
        const maxStreak = typeof data.maxStreak === 'number' ? data.maxStreak : 0;

        const delta = calculateEloDelta(currentRating, opponentRatingAtStart, outcome);
        const newRating = Math.max(0, currentRating + delta);

        const nextWins = outcome === 'win' ? currentWins + 1 : currentWins;
        const nextLosses = outcome === 'loss' ? currentLosses + 1 : currentLosses;
        const nextDraws = outcome === 'draw' ? currentDraws + 1 : currentDraws;
        const nextStreak = outcome === 'win' ? currentStreak + 1 : 0;
        const nextMaxStreak = Math.max(maxStreak, nextStreak);

        tx.update(userRef, {
          rating: newRating,
          wins: nextWins,
          losses: nextLosses,
          draws: nextDraws,
          currentStreak: nextStreak,
          maxStreak: nextMaxStreak,
          updatedAt: Date.now(),
        });

        return { delta, newRating };
      });

      return { applied: true, delta: res.delta, newRating: res.newRating };
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('レート・戦績の更新に失敗しました。');
}
