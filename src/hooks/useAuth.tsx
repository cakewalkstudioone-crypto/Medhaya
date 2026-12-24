import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db, firebaseStatus } from '../lib/firebase';
import { parseUserProfileDoc, touchUserLogin } from '../lib/userProfile';
import type { UserProfile } from '../types/quiz';

const REDIRECT_STORAGE_KEY = 'medhaya_pending_redirect_v1';

const AUTH_ROUTE_PREFIXES = ['/login', '/signup', '/reset-password', '/onboarding'];

export function savePendingRedirect(path: string): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    if (!path || path === '/') return;
    if (AUTH_ROUTE_PREFIXES.some((prefix) => path.startsWith(prefix))) return;
    window.sessionStorage.setItem(REDIRECT_STORAGE_KEY, path);
  } catch {
    // sessionStorage不可環境ではスキップ
  }
}

export function peekPendingRedirect(): string | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const value = window.sessionStorage.getItem(REDIRECT_STORAGE_KEY);
    if (!value || !value.startsWith('/')) return null;
    return value;
  } catch {
    return null;
  }
}

export function consumePendingRedirect(): string | null {
  const value = peekPendingRedirect();
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(REDIRECT_STORAGE_KEY);
    }
  } catch {
    // noop
  }
  return value;
}

export interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authLoading: boolean;
  profileLoading: boolean;
  profileError: string | null;
  touchLoginHistory: (force?: boolean) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(firebaseStatus.configured);
  const [profileLoading, setProfileLoading] = useState<boolean>(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // 同一セッションでのログイン履歴初回更新トラッキング
  const touchedSessionUidRef = useRef<string | null>(null);
  const profileRef = useRef<UserProfile | null>(null);
  profileRef.current = profile;

  useEffect(() => {
    if (!auth) {
      setAuthLoading(false);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthLoading(false);
      if (!nextUser) {
        setProfile(null);
        setProfileLoading(false);
        setProfileError(null);
        touchedSessionUidRef.current = null;
      } else {
        setProfileLoading(true);
      }
    });

    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!user || !db) return;

    setProfileLoading(true);
    setProfileError(null);

    const userDocRef = doc(db, 'users', user.uid);
    const unsubscribe = onSnapshot(
      userDocRef,
      (snapshot) => {
        if (!snapshot.exists()) {
          setProfile(null);
          setProfileLoading(false);
          return;
        }
        const parsed = parseUserProfileDoc(snapshot.data());
        setProfile(parsed);
        setProfileLoading(false);

        if (parsed && touchedSessionUidRef.current !== user.uid) {
          touchedSessionUidRef.current = user.uid;
          void touchUserLogin(user.uid, parsed, { force: true }).catch((err) => {
            console.warn('[MedHaya] ログイン履歴の自動更新に失敗しました:', err);
          });
        }
      },
      (err) => {
        console.error('[MedHaya] プロフィール購読エラー:', err);
        setProfileError('プロフィール情報の読み込みに失敗しました。通信状況を確認してください。');
        setProfileLoading(false);
      },
    );

    return unsubscribe;
  }, [user]);

  const touchLoginHistory = useCallback(
    async (force: boolean = false) => {
      if (!user || !profileRef.current) return;
      try {
        await touchUserLogin(user.uid, profileRef.current, { force });
      } catch (err) {
        console.warn('[MedHaya] ログイン履歴更新エラー:', err);
      }
    },
    [user],
  );

  const logout = useCallback(async () => {
    if (!auth) return;
    await signOut(auth);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      profile,
      authLoading,
      profileLoading,
      profileError,
      touchLoginHistory,
      logout,
    }),
    [user, profile, authLoading, profileLoading, profileError, touchLoginHistory, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth は AuthProvider の内部で使用してください。');
  }
  return ctx;
}
