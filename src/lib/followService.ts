import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { PublicUserProfile } from '../types/quiz';
import { requireDb } from './firebase';
import { fetchPublicUserProfile, toPublicUserProfile } from './userProfile';

export interface FollowRelation {
  isFollowing: boolean;
  isFollowedBy: boolean;
}

export interface FollowSummary {
  followingUids: string[];
  followerUids: string[];
}

export async function followUser(myUid: string, targetUid: string): Promise<void> {
  if (!myUid || !targetUid || myUid === targetUid) {
    throw new Error('自分自身はフォローできません。');
  }
  const db = requireDb();
  const now = Date.now();
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', myUid, 'following', targetUid), {
    targetUid,
    createdAt: now,
  });
  batch.set(doc(db, 'users', targetUid, 'followers', myUid), {
    followerUid: myUid,
    createdAt: now,
  });
  await batch.commit();
}

export async function unfollowUser(myUid: string, targetUid: string): Promise<void> {
  if (!myUid || !targetUid || myUid === targetUid) return;
  const db = requireDb();
  const batch = writeBatch(db);
  batch.delete(doc(db, 'users', myUid, 'following', targetUid));
  batch.delete(doc(db, 'users', targetUid, 'followers', myUid));
  await batch.commit();
}

export async function fetchFollowRelation(
  myUid: string,
  targetUid: string,
): Promise<FollowRelation> {
  if (!myUid || !targetUid || myUid === targetUid) {
    return { isFollowing: false, isFollowedBy: false };
  }
  const db = requireDb();
  const [followingSnap, followerSnap] = await Promise.all([
    getDoc(doc(db, 'users', myUid, 'following', targetUid)),
    getDoc(doc(db, 'users', myUid, 'followers', targetUid)),
  ]);
  return {
    isFollowing: followingSnap.exists(),
    isFollowedBy: followerSnap.exists(),
  };
}

export async function fetchFollowSummary(uid: string): Promise<FollowSummary> {
  const db = requireDb();
  const [followingSnap, followersSnap] = await Promise.all([
    getDocs(
      query(collection(db, 'users', uid, 'following'), orderBy('createdAt', 'desc')),
    ),
    getDocs(
      query(collection(db, 'users', uid, 'followers'), orderBy('createdAt', 'desc')),
    ),
  ]);
  return {
    followingUids: followingSnap.docs.map((d) => d.id),
    followerUids: followersSnap.docs.map((d) => d.id),
  };
}

export async function fetchPublicProfilesByUids(
  uids: readonly string[],
): Promise<PublicUserProfile[]> {
  if (uids.length === 0) return [];
  const results = await Promise.all(
    uids.map((uid) => fetchPublicUserProfile(uid).catch(() => null)),
  );
  return results.filter((p): p is PublicUserProfile => p !== null);
}

/**
 * ニックネーム前方一致またはユーザーID完全一致でプレイヤーを検索する
 */
export async function searchUsers(
  rawKeyword: string,
  excludeUid?: string,
  maxResults = 20,
): Promise<PublicUserProfile[]> {
  const keyword = rawKeyword.trim();
  if (!keyword) return [];

  const db = requireDb();
  const map = new Map<string, PublicUserProfile>();

  // 1. ユーザーIDの直接一致チェック（スペースを含まない英数字の場合）
  if (/^[A-Za-z0-9_-]{16,40}$/.test(keyword)) {
    const direct = await fetchPublicUserProfile(keyword).catch(() => null);
    if (direct && direct.uid !== excludeUid) {
      map.set(direct.uid, direct);
    }
  }

  // 2. ニックネーム前方一致検索
  const q = query(
    collection(db, 'users'),
    where('nickname', '>=', keyword),
    where('nickname', '<=', `${keyword}\uf8ff`),
    limit(maxResults),
  );
  const snap = await getDocs(q);
  for (const docSnap of snap.docs) {
    if (docSnap.id === excludeUid) continue;
    const profile = toPublicUserProfile(docSnap.id, docSnap.data());
    if (profile) {
      map.set(profile.uid, profile);
    }
  }

  return Array.from(map.values());
}

/**
 * 検索キーワード未入力時に表示するレート上位プレイヤー一覧
 */
export async function fetchTopRatedUsers(
  excludeUid?: string,
  maxResults = 15,
): Promise<PublicUserProfile[]> {
  const db = requireDb();
  const q = query(
    collection(db, 'users'),
    orderBy('rating', 'desc'),
    limit(maxResults + 1),
  );
  const snap = await getDocs(q);
  const list: PublicUserProfile[] = [];
  for (const docSnap of snap.docs) {
    if (docSnap.id === excludeUid) continue;
    const profile = toPublicUserProfile(docSnap.id, docSnap.data());
    if (profile) {
      list.push(profile);
    }
    if (list.length >= maxResults) break;
  }
  return list;
}
