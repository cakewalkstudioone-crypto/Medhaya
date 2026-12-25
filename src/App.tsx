import React, { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { FirebaseUnconfiguredScreen } from './components/FirebaseUnconfiguredScreen';
import { AppFrame } from './components/layout/AppFrame';
import { InviteToastBanner } from './components/social/InviteToastBanner';
import { isAdminUid } from './config/appConfig';
import {
  AuthProvider,
  consumePendingRedirect,
  savePendingRedirect,
  useAuth,
} from './hooks/useAuth';
import { firebaseStatus } from './lib/firebase';
import { attachPresenceSync } from './lib/presenceService';
import { AdminProposalsPage } from './pages/AdminProposalsPage';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { MatchmakingPage } from './pages/MatchmakingPage';
import { MistakesPage } from './pages/MistakesPage';
import { OnboardingPage } from './pages/OnboardingPage';
import { OnlineGamePage } from './pages/OnlineGamePage';
import { ProfilePage } from './pages/ProfilePage';
import { ProposePage } from './pages/ProposePage';
import { PveGamePage } from './pages/PveGamePage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { RevengeStreakPage } from './pages/RevengeStreakPage';
import { RoomLobbyPage } from './pages/RoomLobbyPage';
import { SignupPage } from './pages/SignupPage';
import { UserProfilePage } from './pages/UserProfilePage';

const FullScreenLoader: React.FC<{ message?: string }> = ({ message = '読み込み中...' }) => (
  <AppFrame bodyClassName="items-center justify-center p-6 text-center">
    <div className="h-9 w-9 animate-spin rounded-full border-4 border-brand-200 border-t-brand-600" />
    <p className="mt-3 text-xs font-bold text-slate-500">{message}</p>
  </AppFrame>
);

const GuestOnlyRoute: React.FC<{ children: React.ReactElement }> = ({ children }) => {
  const { user, profile, authLoading, profileLoading } = useAuth();

  if (authLoading || (user && profileLoading)) {
    return <FullScreenLoader />;
  }

  if (user && !profile) {
    return <Navigate to="/onboarding" replace />;
  }

  if (user && profile) {
    const nextPath = consumePendingRedirect() ?? '/';
    return <Navigate to={nextPath} replace />;
  }

  return children;
};

const OnboardingRoute: React.FC<{ children: React.ReactElement }> = ({ children }) => {
  const { user, profile, authLoading, profileLoading } = useAuth();

  if (authLoading || (user && profileLoading)) {
    return <FullScreenLoader />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (profile) {
    const nextPath = consumePendingRedirect() ?? '/';
    return <Navigate to={nextPath} replace />;
  }

  return children;
};

const ProtectedRoute: React.FC<{ children: React.ReactElement; adminOnly?: boolean }> = ({
  children,
  adminOnly = false,
}) => {
  const { user, profile, authLoading, profileLoading, profileError } = useAuth();
  const location = useLocation();
  const myUid = user?.uid ?? null;
  const myNickname = profile?.nickname ?? null;
  const myIconId = profile?.iconId ?? null;
  const myRating = profile?.rating ?? null;
  const inGame = location.pathname.startsWith('/game/');

  useEffect(() => {
    if (!authLoading && !user) {
      const fullPath = `${location.pathname}${location.search}`;
      savePendingRedirect(fullPath);
    }
  }, [authLoading, user, location.pathname, location.search]);

  useEffect(() => {
    if (!myUid || myNickname === null || myIconId === null || myRating === null) return;
    return attachPresenceSync(
      myUid,
      {
        nickname: myNickname,
        iconId: myIconId,
        rating: myRating,
      },
      inGame ? 'in_game' : 'online',
    );
  }, [inGame, myIconId, myNickname, myRating, myUid]);

  if (authLoading || (user && profileLoading)) {
    return <FullScreenLoader />;
  }

  if (!user) {
    const fullPath = `${location.pathname}${location.search}`;
    savePendingRedirect(fullPath);
    return <Navigate to="/login" replace />;
  }

  if (profileError) {
    return (
      <AppFrame bodyClassName="justify-center p-5">
        <div className="rounded-2xl border border-rose-200 bg-white p-5 text-center shadow-card">
          <p className="text-sm font-bold text-rose-700">{profileError}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="quiz-tap mt-4 rounded-xl bg-brand-600 px-4 py-2.5 text-xs font-black text-white"
          >
            再読み込み
          </button>
        </div>
      </AppFrame>
    );
  }

  if (!profile) {
    return <Navigate to="/onboarding" replace />;
  }

  if (adminOnly && !isAdminUid(user.uid)) {
    return <Navigate to="/" replace />;
  }

  return (
    <>
      <InviteToastBanner />
      {children}
    </>
  );
};

const AppRoutes: React.FC = () => {
  return (
    <Routes>
      {/* 認証3画面 */}
      <Route
        path="/login"
        element={
          <GuestOnlyRoute>
            <LoginPage />
          </GuestOnlyRoute>
        }
      />
      <Route
        path="/signup"
        element={
          <GuestOnlyRoute>
            <SignupPage />
          </GuestOnlyRoute>
        }
      />
      <Route
        path="/reset-password"
        element={
          <GuestOnlyRoute>
            <ResetPasswordPage />
          </GuestOnlyRoute>
        }
      />

      {/* 初回オンボーディング */}
      <Route
        path="/onboarding"
        element={
          <OnboardingRoute>
            <OnboardingPage />
          </OnboardingRoute>
        }
      />

      {/* ログイン必須画面 */}
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <HomePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/profile"
        element={
          <ProtectedRoute>
            <ProfilePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/user/:uid"
        element={
          <ProtectedRoute>
            <UserProfilePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/pve"
        element={
          <ProtectedRoute>
            <PveGamePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/revenge"
        element={
          <ProtectedRoute>
            <RevengeStreakPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/mistakes"
        element={
          <ProtectedRoute>
            <MistakesPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/propose"
        element={
          <ProtectedRoute>
            <ProposePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin/proposals"
        element={
          <ProtectedRoute adminOnly>
            <AdminProposalsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/matchmaking"
        element={
          <ProtectedRoute>
            <MatchmakingPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/room/:roomId"
        element={
          <ProtectedRoute>
            <RoomLobbyPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/game/:roomId"
        element={
          <ProtectedRoute>
            <OnlineGamePage />
          </ProtectedRoute>
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};

export const App: React.FC = () => {
  if (!firebaseStatus.configured) {
    return <FirebaseUnconfiguredScreen />;
  }

  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
};

export default App;
