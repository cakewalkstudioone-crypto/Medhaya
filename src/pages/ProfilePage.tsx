import React, { useEffect, useRef, useState } from 'react';
import {
  isCustomAvatarUrl,
  PRESET_ICONS,
  PresetAvatar,
} from '../components/icons/PresetIcons';
import { AppFrame, MuteToggleButton } from '../components/layout/AppFrame';
import {
  FollowListModal,
  type SocialModalMode,
} from '../components/social/FollowListModal';
import { useAuth } from '../hooks/useAuth';
import { copyTextToClipboard } from '../lib/csvFormatter';
import { fetchFollowSummary } from '../lib/followService';
import { getRankByRating } from '../lib/gameConfig';
import { formatJstDateTime } from '../lib/jstDate';
import {
  BIO_MAX_LENGTH,
  calculateWinRatePercent,
  createAvatarDataUrl,
  NICKNAME_MAX_LENGTH,
  NICKNAME_MIN_LENGTH,
  updateUserBio,
  updateUserIcon,
  updateUserNickname,
  validateBio,
  validateNickname,
} from '../lib/userProfile';

export const ProfilePage: React.FC = () => {
  const { user, profile, logout } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [editingNickname, setEditingNickname] = useState<boolean>(false);
  const [nicknameDraft, setNicknameDraft] = useState<string>('');
  const [editingIcon, setEditingIcon] = useState<boolean>(false);
  const [iconDraft, setIconDraft] = useState<string>('');
  const [editingBio, setEditingBio] = useState<boolean>(false);
  const [bioDraft, setBioDraft] = useState<string>('');
  const [processingImage, setProcessingImage] = useState<boolean>(false);
  const [actionMessage, setActionMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );
  const [saving, setSaving] = useState<boolean>(false);
  const [loggingOut, setLoggingOut] = useState<boolean>(false);

  // フォロー・フォロワー状態
  const [followingUids, setFollowingUids] = useState<string[]>([]);
  const [followerUids, setFollowerUids] = useState<string[]>([]);
  const [socialModalOpen, setSocialModalOpen] = useState<boolean>(false);
  const [socialModalMode, setSocialModalMode] = useState<SocialModalMode>('following');

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void fetchFollowSummary(user.uid)
      .then((summary) => {
        if (cancelled) return;
        setFollowingUids(summary.followingUids);
        setFollowerUids(summary.followerUids);
      })
      .catch((err) => {
        console.warn('[MedHaya] フォロー情報取得エラー:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  if (!user || !profile) {
    return null;
  }

  const rank = getRankByRating(profile.rating);
  const winRate = calculateWinRatePercent(profile.wins, profile.losses);

  const openNicknameEditor = () => {
    setActionMessage(null);
    setEditingIcon(false);
    setEditingBio(false);
    setNicknameDraft(profile.nickname);
    setEditingNickname(true);
  };

  const openIconEditor = () => {
    setActionMessage(null);
    setEditingNickname(false);
    setEditingBio(false);
    setIconDraft(profile.iconId);
    setEditingIcon(true);
  };

  const openBioEditor = () => {
    setActionMessage(null);
    setEditingNickname(false);
    setEditingIcon(false);
    setBioDraft(profile.bio);
    setEditingBio(true);
  };

  const openSocialModal = (mode: SocialModalMode) => {
    setSocialModalMode(mode);
    setSocialModalOpen(true);
  };

  const handleCopyMyId = async () => {
    const ok = await copyTextToClipboard(user.uid);
    setActionMessage(
      ok
        ? { type: 'ok', text: 'ユーザーIDをコピーしました。' }
        : { type: 'err', text: 'コピーに失敗しました。' },
    );
  };

  const handleSaveNickname = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionMessage(null);
    const validation = validateNickname(nicknameDraft);
    if (!validation.ok) {
      setActionMessage({ type: 'err', text: validation.error });
      return;
    }
    setSaving(true);
    try {
      await updateUserNickname(user.uid, validation.value);
      setEditingNickname(false);
      setActionMessage({ type: 'ok', text: 'ニックネームを更新しました。' });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'ニックネームの更新に失敗しました。';
      setActionMessage({ type: 'err', text: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleSelectImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setActionMessage(null);
    setProcessingImage(true);
    try {
      const dataUrl = await createAvatarDataUrl(file);
      setIconDraft(dataUrl);
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : '画像の読み込みに失敗しました。';
      setActionMessage({ type: 'err', text: msg });
    } finally {
      setProcessingImage(false);
    }
  };

  const handleSaveIcon = async () => {
    setActionMessage(null);
    setSaving(true);
    try {
      await updateUserIcon(user.uid, iconDraft);
      setEditingIcon(false);
      setActionMessage({ type: 'ok', text: 'アイコンを更新しました。' });
    } catch {
      setActionMessage({ type: 'err', text: 'アイコンの更新に失敗しました。' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBio = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionMessage(null);
    const validation = validateBio(bioDraft);
    if (!validation.ok) {
      setActionMessage({ type: 'err', text: validation.error });
      return;
    }
    setSaving(true);
    try {
      await updateUserBio(user.uid, validation.value);
      setEditingBio(false);
      setActionMessage({ type: 'ok', text: '自己紹介を更新しました。' });
    } catch (error) {
      const msg = error instanceof Error ? error.message : '自己紹介の更新に失敗しました。';
      setActionMessage({ type: 'err', text: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      setLoggingOut(false);
    }
  };

  const header = (
    <header className="sticky top-0 z-10 flex items-center justify-between bg-brand-600 px-4 py-3 text-white shadow-sm">
      <h1 className="text-base font-black tracking-tight">プロフィール</h1>
      <MuteToggleButton className="bg-white/15 text-white active:bg-white/25" />
    </header>
  );

  return (
    <AppFrame header={header} showBottomNav bodyClassName="gap-3.5 p-4">
      {/* ブロック1：アカウント情報 */}
      <section className="rounded-2xl bg-white p-4 shadow-card">
        <div className="flex items-center gap-3.5">
          <PresetAvatar iconId={profile.iconId} size={56} className="shadow-sm ring-2 ring-slate-100" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold text-slate-400">アカウント情報</p>
              <button
                type="button"
                onClick={() => void handleCopyMyId()}
                className="quiz-tap rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 active:bg-slate-200"
              >
                IDコピー
              </button>
            </div>
            <p className="truncate text-lg font-black text-slate-800">{profile.nickname}</p>
            <div className="mt-1 flex items-center gap-3">
              <button
                type="button"
                onClick={() => openSocialModal('following')}
                className="quiz-tap text-xs font-bold text-slate-600 active:opacity-70"
              >
                <span className="font-black text-slate-900 tabular-nums">
                  {followingUids.length}
                </span>{' '}
                フォロー中
              </button>
              <button
                type="button"
                onClick={() => openSocialModal('followers')}
                className="quiz-tap text-xs font-bold text-slate-600 active:opacity-70"
              >
                <span className="font-black text-slate-900 tabular-nums">
                  {followerUids.length}
                </span>{' '}
                フォロワー
              </button>
            </div>
          </div>
        </div>

        {/* 自己紹介表示 */}
        <div className="mt-3 rounded-xl bg-slate-50 px-3 py-2.5">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold text-slate-400">自己紹介（公開）</p>
            <button
              type="button"
              onClick={openBioEditor}
              className="quiz-tap text-[11px] font-bold text-brand-600 active:opacity-70"
            >
              編集
            </button>
          </div>
          {profile.bio ? (
            <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-700">
              {profile.bio}
            </p>
          ) : (
            <p className="mt-1 text-xs text-slate-400">
              自己紹介が未設定です（得意科目や目標など）
            </p>
          )}
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={openNicknameEditor}
            className="quiz-tap rounded-xl border border-slate-200 bg-slate-50 py-2.5 text-xs font-bold text-slate-700 transition active:bg-slate-100"
          >
            名前変更
          </button>
          <button
            type="button"
            onClick={openIconEditor}
            className="quiz-tap rounded-xl border border-slate-200 bg-slate-50 py-2.5 text-xs font-bold text-slate-700 transition active:bg-slate-100"
          >
            アイコン変更
          </button>
          <button
            type="button"
            onClick={() => openSocialModal('search')}
            className="quiz-tap rounded-xl border border-brand-200 bg-brand-50 py-2.5 text-xs font-black text-brand-700 transition active:bg-brand-100"
          >
            ユーザー検索
          </button>
        </div>

        {editingNickname && (
          <form onSubmit={handleSaveNickname} className="mt-3.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-center justify-between">
              <label htmlFor="edit-nickname" className="text-xs font-bold text-slate-700">
                新しいニックネーム
              </label>
              <span className="text-[11px] text-slate-400">
                {NICKNAME_MIN_LENGTH}〜{NICKNAME_MAX_LENGTH}文字
              </span>
            </div>
            <input
              id="edit-nickname"
              type="text"
              maxLength={24}
              value={nicknameDraft}
              onChange={(e) => setNicknameDraft(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-800 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
            />
            <div className="mt-2.5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingNickname(false)}
                className="quiz-tap rounded-lg px-3 py-1.5 text-xs font-bold text-slate-500"
              >
                キャンセル
              </button>
              <button
                type="submit"
                disabled={saving}
                className="quiz-tap rounded-lg bg-brand-600 px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-60"
              >
                {saving ? '保存中...' : '保存'}
              </button>
            </div>
          </form>
        )}

        {editingBio && (
          <form onSubmit={handleSaveBio} className="mt-3.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-center justify-between">
              <label htmlFor="edit-bio" className="text-xs font-bold text-slate-700">
                自己紹介
              </label>
              <span className="text-[11px] text-slate-400 tabular-nums">
                {bioDraft.length}/{BIO_MAX_LENGTH}
              </span>
            </div>
            <textarea
              id="edit-bio"
              rows={3}
              maxLength={BIO_MAX_LENGTH}
              value={bioDraft}
              onChange={(e) => setBioDraft(e.target.value)}
              placeholder="例：医学部4年。循環器と神経内科を勉強中です！"
              className="mt-1.5 w-full resize-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs leading-relaxed text-slate-800 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
            />
            <div className="mt-2.5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingBio(false)}
                className="quiz-tap rounded-lg px-3 py-1.5 text-xs font-bold text-slate-500"
              >
                キャンセル
              </button>
              <button
                type="submit"
                disabled={saving}
                className="quiz-tap rounded-lg bg-brand-600 px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-60"
              >
                {saving ? '保存中...' : '保存'}
              </button>
            </div>
          </form>
        )}

        {editingIcon && (
          <div className="mt-3.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
            {/* 選択中プレビュー＆画像アップロード */}
            <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-2.5">
              <PresetAvatar
                iconId={iconDraft}
                size={48}
                className="ring-2 ring-brand-200"
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-slate-700">
                  {isCustomAvatarUrl(iconDraft) ? 'カスタム画像を選択中' : 'プリセットを選択中'}
                </p>
                <p className="mt-0.5 text-[10px] text-slate-400">
                  自動で正方形トリミング・軽量化されます
                </p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/*"
                className="hidden"
                onChange={handleSelectImageFile}
              />
              <button
                type="button"
                disabled={processingImage || saving}
                onClick={() => fileInputRef.current?.click()}
                className="quiz-tap shrink-0 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-xs font-black text-brand-700 transition active:bg-brand-100 disabled:opacity-60"
              >
                {processingImage ? '処理中...' : '画像を選択'}
              </button>
            </div>

            <p className="mt-3 text-xs font-bold text-slate-700">またはプリセットから選択</p>
            <div className="mt-2 grid grid-cols-5 gap-2">
              {PRESET_ICONS.map((icon) => {
                const isSelected = icon.id === iconDraft;
                return (
                  <button
                    key={icon.id}
                    type="button"
                    onClick={() => setIconDraft(icon.id)}
                    aria-pressed={isSelected}
                    className={`quiz-tap flex flex-col items-center gap-1 rounded-lg p-1 ${
                      isSelected ? 'bg-brand-50 ring-2 ring-brand-600' : 'hover:bg-white'
                    }`}
                  >
                    <PresetAvatar iconId={icon.id} size={38} />
                    <span className="text-[10px] font-bold text-slate-600">{icon.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingIcon(false)}
                className="quiz-tap rounded-lg px-3 py-1.5 text-xs font-bold text-slate-500"
              >
                キャンセル
              </button>
              <button
                type="submit"
                disabled={saving || processingImage}
                onClick={() => void handleSaveIcon()}
                className="quiz-tap rounded-lg bg-brand-600 px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-60"
              >
                {saving ? '保存中...' : '保存'}
              </button>
            </div>
          </div>
        )}

        {actionMessage && (
          <p
            className={`mt-3 rounded-lg px-3 py-2 text-xs font-bold ${
              actionMessage.type === 'ok'
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-rose-50 text-rose-700'
            }`}
          >
            {actionMessage.text}
          </p>
        )}

        <div className="mt-3.5 border-t border-slate-100 pt-3">
          <button
            type="button"
            disabled={loggingOut}
            onClick={() => void handleLogout()}
            className="quiz-tap w-full rounded-xl border border-rose-200 bg-rose-50 py-2.5 text-xs font-bold text-rose-600 transition active:bg-rose-100 disabled:opacity-60"
          >
            {loggingOut ? 'ログアウト中...' : 'ログアウト'}
          </button>
        </div>
      </section>

      {/* ブロック2：レート／戦績カード */}
      <section className="rounded-2xl bg-white p-4 shadow-card">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold text-slate-400">1v1 レート</p>
            <p className="mt-0.5 text-3xl font-black tracking-tight text-slate-800 tabular-nums">
              {profile.rating}
            </p>
          </div>
          <div className="flex flex-col items-end">
            <span className="text-[11px] font-bold text-slate-400">ランク</span>
            <span
              className={`mt-1 inline-flex min-w-[48px] items-center justify-center rounded-xl px-3 py-1 text-lg font-black ${rank.badgeColor} ${rank.textColor}`}
            >
              {rank.label}
            </span>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3.5 text-center">
          <div className="rounded-xl bg-slate-50 px-2 py-2.5">
            <p className="text-[11px] font-bold text-slate-400">1v1戦績</p>
            <p className="mt-1 text-sm font-black text-slate-800 tabular-nums">
              {profile.wins}勝{profile.losses}敗
            </p>
            {profile.draws > 0 && (
              <p className="text-[10px] font-medium text-slate-400 tabular-nums">
                ({profile.draws}分)
              </p>
            )}
          </div>
          <div className="rounded-xl bg-slate-50 px-2 py-2.5">
            <p className="text-[11px] font-bold text-slate-400">勝率</p>
            <p className="mt-1 text-sm font-black text-slate-800 tabular-nums">{winRate}%</p>
          </div>
          <div className="rounded-xl bg-slate-50 px-2 py-2.5">
            <p className="text-[11px] font-bold text-slate-400">最高連勝</p>
            <p className="mt-1 text-sm font-black text-slate-800 tabular-nums">
              {profile.maxStreak}連勝
            </p>
            <p className="text-[10px] font-medium text-slate-500 tabular-nums">
              現在 {profile.currentStreak}連勝
            </p>
          </div>
        </div>
      </section>

      {/* ブロック3：ログイン状況 */}
      <section className="rounded-2xl bg-white p-4 shadow-card">
        <p className="text-[11px] font-bold text-slate-400">ログイン状況</p>
        <div className="mt-2.5 grid grid-cols-2 gap-2.5">
          <div className="rounded-xl bg-amber-50 px-3 py-3">
            <p className="text-[11px] font-bold text-amber-700">連続ログイン</p>
            <p className="mt-1 text-xl font-black text-amber-900 tabular-nums">
              {profile.loginStreak}
              <span className="ml-0.5 text-xs font-bold">日</span>
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 px-3 py-3">
            <p className="text-[11px] font-bold text-slate-500">最終ログイン（JST）</p>
            <p className="mt-1.5 text-xs font-black text-slate-700 tabular-nums">
              {formatJstDateTime(profile.lastLoginAt)}
            </p>
          </div>
        </div>
      </section>

      <FollowListModal
        open={socialModalOpen}
        initialMode={socialModalMode}
        allowSearch
        myUid={user.uid}
        followingUids={followingUids}
        followerUids={followerUids}
        onClose={() => setSocialModalOpen(false)}
      />
    </AppFrame>
  );
};
