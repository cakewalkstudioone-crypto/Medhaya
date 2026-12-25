import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PresetAvatar } from '../components/icons/PresetIcons';
import { AppFrame, MuteToggleButton } from '../components/layout/AppFrame';
import { useAuth } from '../hooks/useAuth';
import { useQuestions } from '../hooks/useQuestions';
import { useRoom, useRoomPresence } from '../hooks/useRoom';
import { copyTextToClipboard } from '../lib/csvFormatter';
import {
  fetchFollowSummary,
  fetchPublicProfilesByUids,
} from '../lib/followService';
import {
  CORRECT_SCORE,
  DEFAULT_MAX_MISTAKES,
  DEFAULT_WIN_SCORE,
  MAX_MAX_MISTAKES,
  MAX_MISTAKES_PRESETS,
  MAX_MULTI_PLAYERS,
  MAX_WIN_SCORE,
  MIN_MULTI_PLAYERS,
  MIN_WIN_SCORE,
  WIN_SCORE_PRESETS,
} from '../lib/gameConfig';
import {
  INVITE_TTL_MS,
  sendFriendRoomInvites,
  subscribePresencesByUids,
  type PresenceRecord,
} from '../lib/presenceService';
import {
  buildInviteUrl,
  createMultiRoom,
  formatRuleLabel,
  getRoomMaxMistakes,
  getRoomWinScore,
  isValidRoomId,
  joinRoomAsPlayer,
  normalizeRoomIdInput,
  setPlayerReady,
  startMultiRoomGame,
  updateMultiRoomSettings,
} from '../lib/roomService';
import { soundManager } from '../lib/soundManager';
import type { PublicUserProfile } from '../types/quiz';

function isPresetWinScore(score: number): boolean {
  return (WIN_SCORE_PRESETS as readonly number[]).includes(score);
}

function isPresetMaxMistakes(limit: number): boolean {
  return (MAX_MISTAKES_PRESETS as readonly number[]).includes(limit);
}

export const RoomLobbyPage: React.FC = () => {
  const { roomId: rawRoomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { questions, categories, loading: questionsLoading } = useQuestions(true);

  const isEntryMode = !rawRoomId || rawRoomId === 'new';
  const normalizedRoomId = !isEntryMode && rawRoomId ? normalizeRoomIdInput(rawRoomId) : null;
  const validRoomId = normalizedRoomId && isValidRoomId(normalizedRoomId) ? normalizedRoomId : null;

  // 入口画面（作成 or ID参加）ステート
  const [joinInput, setJoinInput] = useState<string>('');
  const [entryError, setEntryError] = useState<string | null>(null);
  const [creating, setCreating] = useState<boolean>(false);

  // ロビー画面ステート
  const { room, loading: roomLoading, error: roomError } = useRoom(validRoomId);
  const [joinedDone, setJoinedDone] = useState<boolean>(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const [starting, setStarting] = useState<boolean>(false);

  // オンラインのフォロー中プレイヤーへの複数人招待ステート
  const [followProfiles, setFollowProfiles] = useState<PublicUserProfile[]>([]);
  const [loadingFollows, setLoadingFollows] = useState<boolean>(false);
  const [presenceMap, setPresenceMap] = useState<Record<string, PresenceRecord>>({});
  const [selectedInviteUids, setSelectedInviteUids] = useState<string[]>([]);
  const [invitedUids, setInvitedUids] = useState<Set<string>>(() => new Set());
  const [sendingRoomInvites, setSendingRoomInvites] = useState<boolean>(false);
  const [inviteNotice, setInviteNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const inviteTimersRef = useRef<number[]>([]);

  // 任意ルールUIステート（先取点・失格ミス数）
  const [showCustomWinScore, setShowCustomWinScore] = useState<boolean>(false);
  const [customWinScoreInput, setCustomWinScoreInput] = useState<string>('80');
  const [showCustomMaxMistakes, setShowCustomMaxMistakes] = useState<boolean>(false);
  const [customMaxMistakesInput, setCustomMaxMistakesInput] = useState<string>('4');

  const isMeInRoom = Boolean(room && user && room.players[user.uid]);

  useRoomPresence(validRoomId, user?.uid, Boolean(validRoomId && isMeInRoom));

  // ルーム切替時に招待ステート・タイマーを初期化
  useEffect(() => {
    setSelectedInviteUids([]);
    setInvitedUids(new Set());
    setInviteNotice(null);
    for (const id of inviteTimersRef.current) {
      window.clearTimeout(id);
    }
    inviteTimersRef.current = [];
  }, [validRoomId]);

  useEffect(() => {
    return () => {
      for (const id of inviteTimersRef.current) {
        window.clearTimeout(id);
      }
      inviteTimersRef.current = [];
    };
  }, []);

  // フォロー中のプロフィール一覧を取得
  useEffect(() => {
    if (!user || !validRoomId) {
      setFollowProfiles([]);
      return;
    }
    let cancelled = false;
    setLoadingFollows(true);
    void fetchFollowSummary(user.uid)
      .then((summary) => fetchPublicProfilesByUids(summary.followingUids))
      .then((profiles) => {
        if (!cancelled) setFollowProfiles(profiles);
      })
      .catch((err) => {
        console.warn('[MedHaya] フォロー中リスト取得エラー:', err);
        if (!cancelled) setFollowProfiles([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingFollows(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user, validRoomId]);

  // フォロー中のオンライン状態をリアルタイム購読
  useEffect(() => {
    if (!validRoomId || followProfiles.length === 0) {
      setPresenceMap({});
      return;
    }
    return subscribePresencesByUids(
      followProfiles.map((p) => p.uid),
      setPresenceMap,
    );
  }, [followProfiles, validRoomId]);

  // ルームの先取点・失格ミス数がプリセット以外の値なら任意入力欄へ同期
  useEffect(() => {
    if (!room) return;
    const winScore = getRoomWinScore(room.settings);
    if (!isPresetWinScore(winScore)) {
      setShowCustomWinScore(true);
      setCustomWinScoreInput(String(winScore));
    }
  }, [room?.settings.winScore]);

  useEffect(() => {
    if (!room) return;
    const maxMistakes = getRoomMaxMistakes(room.settings);
    if (!isPresetMaxMistakes(maxMistakes)) {
      setShowCustomMaxMistakes(true);
      setCustomMaxMistakesInput(String(maxMistakes));
    }
  }, [room?.settings.maxMistakes]);

  // ルームに入室（未参加かつ定員内なら自動参加）
  useEffect(() => {
    if (!validRoomId || !room || !user || !profile) return;
    if (joinedDone) return;

    const alreadyIn = Boolean(room.players[user.uid]);
    const currentCount = Object.keys(room.players).length;

    if (!alreadyIn && room.status !== 'waiting') {
      setJoinError('このルームはすでに対戦を開始しています。');
      return;
    }

    if (!alreadyIn && currentCount >= room.settings.maxPlayers) {
      setJoinError(`このルームは満員です（最大 ${room.settings.maxPlayers} 人）。`);
      return;
    }

    setJoinError(null);
    setJoinedDone(true);
    void joinRoomAsPlayer(
      validRoomId,
      {
        uid: user.uid,
        nickname: profile.nickname,
        iconId: profile.iconId,
        rating: profile.rating,
      },
      room.hostUid === user.uid,
    ).catch((err) => {
      console.error('[MedHaya] ルーム参加エラー:', err);
      setJoinedDone(false);
      setJoinError('ルームへの参加に失敗しました。');
    });
  }, [joinedDone, profile, room, user, validRoomId]);

  // ルームが playing 状態へ切り替わったら全員自動で対戦画面へ遷移
  useEffect(() => {
    if (!validRoomId || !room || !user) return;
    if (!room.players[user.uid]) return;
    if (room.status === 'playing' || room.status === 'question_end') {
      navigate(`/game/${validRoomId}`, { replace: true });
    }
  }, [navigate, room, user, validRoomId]);

  const parsedCustomWinScore = useMemo(() => {
    const trimmed = customWinScoreInput.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const value = Number(trimmed);
    if (!Number.isInteger(value) || value < MIN_WIN_SCORE || value > MAX_WIN_SCORE) {
      return null;
    }
    return value;
  }, [customWinScoreInput]);

  const parsedCustomMaxMistakes = useMemo(() => {
    const trimmed = customMaxMistakesInput.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const value = Number(trimmed);
    if (!Number.isInteger(value) || value < 1 || value > MAX_MAX_MISTAKES) {
      return null;
    }
    return value;
  }, [customMaxMistakesInput]);

  const onlineFollowing = useMemo(
    () =>
      followProfiles.filter(
        (u) =>
          u.uid !== user?.uid &&
          presenceMap[u.uid]?.state === 'online' &&
          !room?.players[u.uid],
      ),
    [followProfiles, presenceMap, room?.players, user?.uid],
  );

  const selectableInviteUids = useMemo(
    () => onlineFollowing.filter((u) => !invitedUids.has(u.uid)).map((u) => u.uid),
    [invitedUids, onlineFollowing],
  );

  const activeSelectedInviteUids = useMemo(
    () => selectedInviteUids.filter((uid) => selectableInviteUids.includes(uid)),
    [selectableInviteUids, selectedInviteUids],
  );

  const toggleInviteTarget = (uid: string) => {
    setSelectedInviteUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
    );
  };

  const handleToggleSelectAllInvites = () => {
    const allSelected =
      selectableInviteUids.length > 0 &&
      activeSelectedInviteUids.length === selectableInviteUids.length;
    setSelectedInviteUids(allSelected ? [] : [...selectableInviteUids]);
  };

  const handleSendRoomInvites = async () => {
    if (
      !user ||
      !profile ||
      !room ||
      activeSelectedInviteUids.length === 0 ||
      sendingRoomInvites ||
      Object.keys(room.players).length >= room.settings.maxPlayers
    ) {
      return;
    }
    setSendingRoomInvites(true);
    setInviteNotice(null);
    try {
      const { sentUids, failedUids } = await sendFriendRoomInvites({
        targetUids: activeSelectedInviteUids,
        sender: {
          uid: user.uid,
          nickname: profile.nickname,
          iconId: profile.iconId,
          rating: profile.rating,
        },
        roomId: room.roomId,
      });

      if (sentUids.length > 0) {
        setInvitedUids((prev) => {
          const next = new Set(prev);
          for (const id of sentUids) next.add(id);
          return next;
        });

        const timerId = window.setTimeout(() => {
          inviteTimersRef.current = inviteTimersRef.current.filter((t) => t !== timerId);
          setInvitedUids((prev) => {
            const next = new Set(prev);
            for (const id of sentUids) next.delete(id);
            return next;
          });
        }, INVITE_TTL_MS);
        inviteTimersRef.current.push(timerId);
      }

      setSelectedInviteUids(failedUids);
      if (failedUids.length > 0 && sentUids.length === 0) {
        setInviteNotice({
          type: 'error',
          text: `${failedUids.length}人への招待送信に失敗しました。通信環境をご確認ください。`,
        });
      } else if (failedUids.length > 0) {
        setInviteNotice({
          type: 'error',
          text: `${sentUids.length}人に送信しました（${failedUids.length}人失敗）。`,
        });
      } else {
        setInviteNotice({
          type: 'success',
          text: `${sentUids.length}人に招待を送信しました（60秒間有効）。`,
        });
      }
    } catch {
      setInviteNotice({
        type: 'error',
        text: '招待の送信に失敗しました。通信環境をご確認ください。',
      });
    } finally {
      setSendingRoomInvites(false);
    }
  };

  const handleCreateRoom = async () => {
    if (!user || !profile) return;
    soundManager.unlock();
    setEntryError(null);
    setCreating(true);
    try {
      const newId = await createMultiRoom(
        {
          uid: user.uid,
          nickname: profile.nickname,
          iconId: profile.iconId,
          rating: profile.rating,
        },
        DEFAULT_WIN_SCORE,
        DEFAULT_MAX_MISTAKES,
      );
      navigate(`/room/${newId}`, { replace: true });
    } catch (err) {
      setEntryError(
        err instanceof Error ? err.message : 'ルームの作成に失敗しました。',
      );
    } finally {
      setCreating(false);
    }
  };

  const handleJoinById = (e: React.FormEvent) => {
    e.preventDefault();
    setEntryError(null);
    const cleaned = normalizeRoomIdInput(joinInput);
    if (!isValidRoomId(cleaned)) {
      setEntryError('6桁の英数字ルームIDを入力してください。');
      return;
    }
    navigate(`/room/${cleaned}`);
  };

  const showCopyToast = (msg: string) => {
    setCopyMessage(msg);
    window.setTimeout(() => {
      setCopyMessage((curr) => (curr === msg ? null : curr));
    }, 2000);
  };

  const handleCopyInviteUrl = async () => {
    if (!validRoomId) return;
    const url = buildInviteUrl(validRoomId);
    const ok = await copyTextToClipboard(url);
    showCopyToast(ok ? '招待URLをコピーしました！' : 'コピーに失敗しました');
  };

  const handleCopyRoomId = async () => {
    if (!validRoomId) return;
    const ok = await copyTextToClipboard(validRoomId);
    showCopyToast(ok ? `ルームID「${validRoomId}」をコピーしました` : 'コピーに失敗しました');
  };

  const handleToggleCategory = (cat: string) => {
    if (!room || !user || room.hostUid !== user.uid) return;
    const current = room.settings.categories;
    const next = current.includes(cat)
      ? current.filter((c) => c !== cat)
      : [...current, cat];
    void updateMultiRoomSettings(room.roomId, {
      ...room.settings,
      categories: next,
    });
  };

  const handleSelectAllCategories = () => {
    if (!room || !user || room.hostUid !== user.uid) return;
    void updateMultiRoomSettings(room.roomId, {
      ...room.settings,
      categories: [],
    });
  };

  // 先取点ハンドラ
  const handleChangeWinScore = (score: number) => {
    if (!room || !user || room.hostUid !== user.uid) return;
    void updateMultiRoomSettings(room.roomId, {
      ...room.settings,
      winScore: score,
    });
  };

  const handleSelectPresetWinScore = (score: number) => {
    setShowCustomWinScore(false);
    handleChangeWinScore(score);
  };

  const handleSelectCustomWinScoreMode = () => {
    if (!room || !user || room.hostUid !== user.uid) return;
    setShowCustomWinScore(true);
    if (parsedCustomWinScore !== null) {
      handleChangeWinScore(parsedCustomWinScore);
    }
  };

  const handleCustomWinScoreChange = (raw: string) => {
    setCustomWinScoreInput(raw);
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return;
    const val = Number(trimmed);
    if (Number.isInteger(val) && val >= MIN_WIN_SCORE && val <= MAX_WIN_SCORE) {
      handleChangeWinScore(val);
    }
  };

  const adjustCustomWinScore = (delta: number) => {
    const base =
      parsedCustomWinScore ?? (room ? getRoomWinScore(room.settings) : DEFAULT_WIN_SCORE);
    const next = Math.min(MAX_WIN_SCORE, Math.max(MIN_WIN_SCORE, base + delta));
    setCustomWinScoreInput(String(next));
    handleChangeWinScore(next);
  };

  // 失格ミス数ハンドラ
  const handleChangeMaxMistakes = (limit: number) => {
    if (!room || !user || room.hostUid !== user.uid) return;
    void updateMultiRoomSettings(room.roomId, {
      ...room.settings,
      maxMistakes: limit,
    });
  };

  const handleSelectPresetMaxMistakes = (limit: number) => {
    setShowCustomMaxMistakes(false);
    handleChangeMaxMistakes(limit);
  };

  const handleSelectCustomMaxMistakesMode = () => {
    if (!room || !user || room.hostUid !== user.uid) return;
    setShowCustomMaxMistakes(true);
    if (parsedCustomMaxMistakes !== null) {
      handleChangeMaxMistakes(parsedCustomMaxMistakes);
    }
  };

  const handleCustomMaxMistakesChange = (raw: string) => {
    setCustomMaxMistakesInput(raw);
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return;
    const val = Number(trimmed);
    if (Number.isInteger(val) && val >= 1 && val <= MAX_MAX_MISTAKES) {
      handleChangeMaxMistakes(val);
    }
  };

  const adjustCustomMaxMistakes = (delta: number) => {
    const fallback = room ? getRoomMaxMistakes(room.settings) : DEFAULT_MAX_MISTAKES;
    const base = parsedCustomMaxMistakes ?? (fallback > 0 ? fallback : DEFAULT_MAX_MISTAKES);
    const next = Math.min(MAX_MAX_MISTAKES, Math.max(1, base + delta));
    setCustomMaxMistakesInput(String(next));
    handleChangeMaxMistakes(next);
  };

  const handleToggleReady = () => {
    if (!room || !user) return;
    const currentReady = Boolean(room.players[user.uid]?.ready);
    void setPlayerReady(room.roomId, user.uid, !currentReady);
  };

  const handleStartGame = async () => {
    if (!room || !user || room.hostUid !== user.uid) return;
    soundManager.unlock();
    setStarting(true);
    try {
      await startMultiRoomGame(room, questions);
    } catch (err) {
      setJoinError(
        err instanceof Error ? err.message : '対戦の開始に失敗しました。',
      );
      setStarting(false);
    }
  };

  const playerList = useMemo(() => {
    if (!room) return [];
    return Object.entries(room.players).map(([uid, state]) => ({
      uid,
      ...state,
      isHost: uid === room.hostUid,
      isMe: uid === user?.uid,
    }));
  }, [room, user?.uid]);

  if (!user || !profile) return null;

  // ===== 1. 入口画面（#/room/new） =====
  if (isEntryMode) {
    const header = (
      <header className="sticky top-0 z-10 flex items-center justify-between bg-emerald-600 px-3.5 py-3 text-white shadow-sm">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="quiz-tap rounded-lg bg-white/15 px-2.5 py-1.5 text-xs font-bold text-white active:bg-white/25"
        >
          ← ホーム
        </button>
        <h1 className="text-base font-black">フレンド対戦（複数人）</h1>
        <MuteToggleButton className="bg-white/15 text-white active:bg-white/25" />
      </header>
    );

    return (
      <AppFrame header={header} bodyClassName="justify-center gap-4 p-4">
        <section className="rounded-2xl bg-white p-5 shadow-card">
          <h2 className="text-base font-black text-slate-800">ルームを新しく作る</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            6桁のルームIDと招待URLを自動発行します（最大 {MAX_MULTI_PLAYERS} 人・初期ルール {DEFAULT_WIN_SCORE}pt先取／{DEFAULT_MAX_MISTAKES}ミス失格・変更可）。
          </p>
          <button
            type="button"
            disabled={creating}
            onClick={() => void handleCreateRoom()}
            className="quiz-tap mt-4 w-full rounded-xl bg-emerald-600 py-3.5 text-sm font-black text-white shadow-sm transition active:translate-y-0.5 active:bg-emerald-700 disabled:opacity-60"
          >
            {creating ? '作成中...' : 'ルームを作成する'}
          </button>
        </section>

        <section className="rounded-2xl bg-white p-5 shadow-card">
          <h2 className="text-base font-black text-slate-800">ルームIDで参加する</h2>
          <form onSubmit={handleJoinById} className="mt-3 flex gap-2">
            <input
              type="text"
              maxLength={6}
              value={joinInput}
              onChange={(e) => setJoinInput(normalizeRoomIdInput(e.target.value))}
              placeholder="例：AB12CD"
              className="flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-3 font-mono text-base font-black tracking-widest text-slate-800 outline-none focus:border-emerald-500 focus:bg-white"
            />
            <button
              type="submit"
              className="quiz-tap rounded-xl bg-slate-800 px-5 py-3 text-sm font-black text-white active:bg-slate-700"
            >
              参加
            </button>
          </form>
        </section>

        {entryError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-700">
            {entryError}
          </div>
        )}
      </AppFrame>
    );
  }

  // ===== 2. 無効ID・存在しないルーム =====
  if (!validRoomId || (!roomLoading && !room)) {
    const header = (
      <header className="sticky top-0 z-10 flex items-center justify-between bg-emerald-600 px-4 py-3 text-white shadow-sm">
        <h1 className="text-base font-black">フレンド対戦</h1>
        <MuteToggleButton className="bg-white/15 text-white active:bg-white/25" />
      </header>
    );
    return (
      <AppFrame header={header} bodyClassName="justify-center p-5">
        <section className="rounded-2xl bg-white p-6 text-center shadow-card">
          <h2 className="text-base font-black text-slate-800">
            {validRoomId ? `ルーム「${validRoomId}」が見つかりません` : 'ルームIDの形式が正しくありません'}
          </h2>
          <p className="mt-1.5 text-xs text-slate-500">
            IDが間違っているか、すでに終了した可能性があります。
          </p>
          <div className="mt-5 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => navigate('/room/new', { replace: true })}
              className="quiz-tap w-full rounded-xl bg-emerald-600 py-3 text-sm font-black text-white"
            >
              ルーム作成・参加へ
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="quiz-tap py-2 text-xs font-bold text-slate-500"
            >
              ホームへ戻る
            </button>
          </div>
        </section>
      </AppFrame>
    );
  }

  if (roomLoading || !room) {
    return (
      <AppFrame bodyClassName="items-center justify-center p-6 text-center">
        <div className="h-9 w-9 animate-spin rounded-full border-4 border-emerald-200 border-t-emerald-600" />
        <p className="mt-3 text-xs font-bold text-slate-500">ルーム情報を読み込み中...</p>
      </AppFrame>
    );
  }

  const isHost = room.hostUid === user.uid;
  const myPlayer = room.players[user.uid];
  const onlineCount = playerList.filter((p) => p.online).length;
  const isRoomFull = playerList.length >= room.settings.maxPlayers;
  const allReady = playerList.every((p) => p.isHost || p.ready || !p.online);
  const inviteUrl = buildInviteUrl(room.roomId);
  const filteredQuestionCount =
    room.settings.categories.length === 0
      ? questions.length
      : questions.filter((q) => room.settings.categories.includes(q.category)).length;

  const currentWinScore = getRoomWinScore(room.settings);
  const currentMaxMistakes = getRoomMaxMistakes(room.settings);
  const currentRuleLabel = formatRuleLabel(currentWinScore, currentMaxMistakes);

  const isCustomWinScoreActive = showCustomWinScore || !isPresetWinScore(currentWinScore);
  const isCustomMaxMistakesActive =
    showCustomMaxMistakes || !isPresetMaxMistakes(currentMaxMistakes);

  const isRuleInvalid =
    isHost &&
    ((isCustomWinScoreActive && parsedCustomWinScore === null) ||
      (isCustomMaxMistakesActive && parsedCustomMaxMistakes === null));

  const header = (
    <header className="sticky top-0 z-10 flex items-center justify-between bg-emerald-600 px-3.5 py-3 text-white shadow-sm">
      <button
        type="button"
        onClick={() => navigate('/')}
        className="quiz-tap rounded-lg bg-white/15 px-2.5 py-1.5 text-xs font-bold text-white active:bg-white/25"
      >
        ← 退出
      </button>
      <h1 className="text-base font-black">
        ルーム待機（{playerList.length}/{room.settings.maxPlayers}）
      </h1>
      <MuteToggleButton className="bg-white/15 text-white active:bg-white/25" />
    </header>
  );

  return (
    <AppFrame header={header} bodyClassName="gap-3.5 p-3.5 pb-6">
      {/* 招待ID / ハッシュURL / フォロー中複数人招待 */}
      <section className="rounded-2xl bg-white p-4 shadow-card">
        <p className="text-[11px] font-bold text-slate-400">ルームID・招待URL</p>
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <span className="font-mono text-2xl font-black tracking-[0.2em] text-slate-800">
            {room.roomId}
          </span>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => void handleCopyRoomId()}
              className="quiz-tap rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-bold text-slate-700 active:bg-slate-200"
            >
              IDコピー
            </button>
            <button
              type="button"
              onClick={() => void handleCopyInviteUrl()}
              className="quiz-tap rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-black text-white active:bg-emerald-700"
            >
              招待URLコピー
            </button>
          </div>
        </div>
        <p className="mt-2 truncate rounded-lg bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] text-slate-500">
          {inviteUrl}
        </p>
        {copyMessage && (
          <p className="mt-1.5 text-xs font-bold text-emerald-700">{copyMessage}</p>
        )}

        {/* フォロー中のオンラインメンバーを複数人招待 */}
        <div className="mt-3 border-t border-slate-100 pt-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-slate-500">
              オンラインのフォロー中を招待
              {activeSelectedInviteUids.length > 0 && (
                <span className="ml-1 text-emerald-700 tabular-nums">
                  （{activeSelectedInviteUids.length}人選択）
                </span>
              )}
            </p>
            <div className="flex items-center gap-1.5">
              {!isRoomFull && selectableInviteUids.length >= 2 && (
                <button
                  type="button"
                  onClick={handleToggleSelectAllInvites}
                  className="quiz-tap rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-600 active:bg-slate-200"
                >
                  {activeSelectedInviteUids.length === selectableInviteUids.length
                    ? '選択解除'
                    : '全員選択'}
                </button>
              )}
              <button
                type="button"
                disabled={
                  isRoomFull ||
                  activeSelectedInviteUids.length === 0 ||
                  sendingRoomInvites
                }
                onClick={() => void handleSendRoomInvites()}
                className="quiz-tap rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-black text-white disabled:opacity-40"
              >
                {sendingRoomInvites ? '送信中...' : 'まとめて招待'}
              </button>
            </div>
          </div>

          {loadingFollows ? (
            <p className="mt-2 text-[11px] text-slate-400">オンライン状況を確認中...</p>
          ) : isRoomFull ? (
            <p className="mt-2 text-[11px] text-amber-700">
              定員に達しているため追加で招待できません
            </p>
          ) : onlineFollowing.length === 0 ? (
            <p className="mt-2 text-[11px] text-slate-400">
              現在オンライン中の招待可能なフォロー中プレイヤーはいません
            </p>
          ) : (
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {onlineFollowing.map((u) => {
                const checked = activeSelectedInviteUids.includes(u.uid);
                const alreadySent = invitedUids.has(u.uid);
                return (
                  <li key={u.uid}>
                    <button
                      type="button"
                      disabled={alreadySent}
                      onClick={() => toggleInviteTarget(u.uid)}
                      className={`quiz-tap flex items-center gap-1.5 rounded-full border py-1 pl-1.5 pr-2.5 text-[11px] font-bold transition ${
                        alreadySent
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : checked
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 active:bg-slate-100'
                      }`}
                    >
                      <PresetAvatar iconId={u.iconId} size={18} />
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          checked ? 'bg-emerald-200' : 'bg-emerald-400'
                        }`}
                      />
                      <span className="max-w-[110px] truncate">{u.nickname}</span>
                      {alreadySent && <span className="text-[10px]">招待済</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {inviteNotice && (
            <p
              className={`mt-2 text-[11px] font-bold ${
                inviteNotice.type === 'error' ? 'text-rose-700' : 'text-emerald-700'
              }`}
            >
              {inviteNotice.text}
            </p>
          )}
        </div>
      </section>

      {/* プレイヤー枠（最大50人でも崩れないスクロールリスト） */}
      <section className="rounded-2xl bg-white p-4 shadow-card">
        <div className="flex items-center justify-between">
          <p className="text-xs font-bold text-slate-500">
            参加プレイヤー（{MIN_MULTI_PLAYERS}〜{room.settings.maxPlayers}人）
          </p>
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-black text-emerald-700 tabular-nums">
            {playerList.length}人参加中
          </span>
        </div>
        <ul className="mt-2.5 grid max-h-56 grid-cols-2 gap-2 overflow-y-auto pr-0.5">
          {playerList.map((p) => (
            <li key={p.uid}>
              <button
                type="button"
                disabled={p.isMe}
                onClick={() => {
                  if (!p.isMe) navigate(`/user/${p.uid}`);
                }}
                className={`quiz-tap flex w-full items-center gap-2 rounded-xl border p-2 text-left transition ${
                  p.isMe
                    ? 'border-emerald-300 bg-emerald-50/60'
                    : 'border-slate-200 bg-slate-50 active:bg-slate-100'
                }`}
              >
                <PresetAvatar iconId={p.iconId} size={32} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-black text-slate-800">{p.nickname}</p>
                  <div className="mt-0.5 flex items-center gap-1">
                    {p.isHost ? (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-black text-amber-800">
                        ホスト
                      </span>
                    ) : p.ready ? (
                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-black text-emerald-700">
                        準備OK
                      </span>
                    ) : (
                      <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[9px] font-bold text-slate-600">
                        待機中
                      </span>
                    )}
                    {!p.online && (
                      <span className="rounded bg-rose-100 px-1 py-0.5 text-[9px] font-bold text-rose-600">
                        切断
                      </span>
                    )}
                  </div>
                </div>
                {!p.isMe && <span className="text-xs font-bold text-slate-400">›</span>}
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* ルーム設定（ホストのみ変更可） */}
      <section className="rounded-2xl bg-white p-4 shadow-card">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-bold text-slate-500">出題・勝敗ルール設定</p>
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-black text-emerald-700 tabular-nums">
            {currentRuleLabel}
          </span>
        </div>
        {!isHost && (
          <p className="mt-1 text-[11px] font-bold text-slate-400">
            ※ ルールはホストが変更できます
          </p>
        )}

        <p className="mt-2.5 text-[11px] font-bold text-slate-500">ジャンル</p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={!isHost}
            onClick={handleSelectAllCategories}
            className={`quiz-tap rounded-lg px-2.5 py-1.5 text-xs font-bold transition disabled:opacity-80 ${
              room.settings.categories.length === 0
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            全科目
          </button>
          {categories.map((cat) => {
            const active = room.settings.categories.includes(cat);
            return (
              <button
                key={cat}
                type="button"
                disabled={!isHost}
                onClick={() => handleToggleCategory(cat)}
                className={`quiz-tap rounded-lg px-2.5 py-1.5 text-xs font-bold transition disabled:opacity-80 ${
                  active ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        {/* 先取点 */}
        <div className="mt-3.5 flex items-center justify-between">
          <p className="text-[11px] font-bold text-slate-500">先取点（勝利スコア）</p>
          <span className="text-[10px] font-bold text-slate-400">正解 +{CORRECT_SCORE}pt</span>
        </div>
        <div className="mt-1.5 grid grid-cols-4 gap-2">
          {WIN_SCORE_PRESETS.map((scoreVal) => {
            const active = !isCustomWinScoreActive && currentWinScore === scoreVal;
            return (
              <button
                key={scoreVal}
                type="button"
                disabled={!isHost}
                onClick={() => handleSelectPresetWinScore(scoreVal)}
                className={`quiz-tap rounded-xl border-2 py-2 text-xs font-black tabular-nums transition disabled:opacity-80 ${
                  active
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 bg-slate-50 text-slate-600'
                }`}
              >
                {scoreVal}pt
              </button>
            );
          })}

          <button
            type="button"
            disabled={!isHost}
            onClick={handleSelectCustomWinScoreMode}
            className={`quiz-tap rounded-xl border-2 py-2 text-xs font-black transition disabled:opacity-80 ${
              isCustomWinScoreActive
                ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                : 'border-slate-200 bg-slate-50 text-slate-600'
            }`}
          >
            {!isHost && isCustomWinScoreActive ? `${currentWinScore}pt` : '任意'}
          </button>
        </div>

        {isHost && isCustomWinScoreActive && (
          <div className="mt-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="room-custom-win-score"
                className="text-xs font-bold text-slate-600"
              >
                先取点（{MIN_WIN_SCORE}〜{MAX_WIN_SCORE}pt）
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="先取点を10減らす"
                  onClick={() => adjustCustomWinScore(-10)}
                  className="quiz-tap flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-xs font-black text-slate-700 active:bg-slate-100"
                >
                  −10
                </button>
                <input
                  id="room-custom-win-score"
                  type="number"
                  inputMode="numeric"
                  min={MIN_WIN_SCORE}
                  max={MAX_WIN_SCORE}
                  step={10}
                  value={customWinScoreInput}
                  onChange={(e) => handleCustomWinScoreChange(e.target.value)}
                  className="w-16 rounded-lg border border-slate-300 bg-white py-1.5 text-center text-sm font-black text-slate-800 tabular-nums focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="button"
                  aria-label="先取点を10増やす"
                  onClick={() => adjustCustomWinScore(10)}
                  className="quiz-tap flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-xs font-black text-slate-700 active:bg-slate-100"
                >
                  +10
                </button>
              </div>
            </div>
            {parsedCustomWinScore === null && (
              <p className="mt-1.5 text-[11px] font-bold text-rose-600">
                {MIN_WIN_SCORE}〜{MAX_WIN_SCORE} の半角数字を入力してください。
              </p>
            )}
          </div>
        )}

        {/* 失格ミス数 */}
        <div className="mt-3.5 flex items-center justify-between border-t border-slate-100 pt-3">
          <p className="text-[11px] font-bold text-slate-500">失格ミス数</p>
          <span className="text-[10px] font-bold text-slate-400">誤答・時間切れで加算</span>
        </div>
        <div className="mt-1.5 grid grid-cols-4 gap-2">
          {MAX_MISTAKES_PRESETS.map((limitVal) => {
            const active = !isCustomMaxMistakesActive && currentMaxMistakes === limitVal;
            return (
              <button
                key={limitVal}
                type="button"
                disabled={!isHost}
                onClick={() => handleSelectPresetMaxMistakes(limitVal)}
                className={`quiz-tap rounded-xl border-2 py-2 text-xs font-black tabular-nums transition disabled:opacity-80 ${
                  active
                    ? 'border-rose-500 bg-rose-50 text-rose-700'
                    : 'border-slate-200 bg-slate-50 text-slate-600'
                }`}
              >
                {limitVal === 0 ? 'なし' : `${limitVal}ミス`}
              </button>
            );
          })}

          <button
            type="button"
            disabled={!isHost}
            onClick={handleSelectCustomMaxMistakesMode}
            className={`quiz-tap rounded-xl border-2 py-2 text-xs font-black transition disabled:opacity-80 ${
              isCustomMaxMistakesActive
                ? 'border-rose-500 bg-rose-50 text-rose-700'
                : 'border-slate-200 bg-slate-50 text-slate-600'
            }`}
          >
            {!isHost && isCustomMaxMistakesActive ? `${currentMaxMistakes}ミス` : '任意'}
          </button>
        </div>

        {isHost && isCustomMaxMistakesActive && (
          <div className="mt-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="room-custom-max-mistakes"
                className="text-xs font-bold text-slate-600"
              >
                失格ミス数（1〜{MAX_MAX_MISTAKES}回）
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="失格ミス数を1減らす"
                  onClick={() => adjustCustomMaxMistakes(-1)}
                  className="quiz-tap flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-base font-black text-slate-700 active:bg-slate-100"
                >
                  −
                </button>
                <input
                  id="room-custom-max-mistakes"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={MAX_MAX_MISTAKES}
                  value={customMaxMistakesInput}
                  onChange={(e) => handleCustomMaxMistakesChange(e.target.value)}
                  className="w-16 rounded-lg border border-slate-300 bg-white py-1.5 text-center text-sm font-black text-slate-800 tabular-nums focus:border-rose-500 focus:outline-none"
                />
                <button
                  type="button"
                  aria-label="失格ミス数を1増やす"
                  onClick={() => adjustCustomMaxMistakes(1)}
                  className="quiz-tap flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-base font-black text-slate-700 active:bg-slate-100"
                >
                  ＋
                </button>
              </div>
            </div>
            {parsedCustomMaxMistakes === null && (
              <p className="mt-1.5 text-[11px] font-bold text-rose-600">
                1〜{MAX_MAX_MISTAKES} の半角数字を入力してください。
              </p>
            )}
          </div>
        )}

        {filteredQuestionCount > 0 && filteredQuestionCount * CORRECT_SCORE < currentWinScore && (
          <p className="mt-2.5 text-[11px] text-amber-700">
            ※ 選択ジャンルの収録数は {filteredQuestionCount} 問のため、全問消化時点のスコアで決着します。
          </p>
        )}
      </section>

      {(roomError || joinError) && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-700">
          {joinError ?? roomError}
        </div>
      )}

      {/* 開始・準備ボタン */}
      <div className="mt-auto">
        {isHost ? (
          <div className="space-y-1.5">
            {onlineCount < MIN_MULTI_PLAYERS && (
              <p className="text-center text-xs font-bold text-slate-500">
                あと {MIN_MULTI_PLAYERS - onlineCount} 人参加すると開始できます
              </p>
            )}
            {onlineCount >= MIN_MULTI_PLAYERS && !allReady && (
              <p className="text-center text-[11px] font-medium text-amber-700">
                未準備のメンバーがいますが、ホスト操作で開始できます
              </p>
            )}
            <button
              type="button"
              disabled={
                starting ||
                questionsLoading ||
                filteredQuestionCount === 0 ||
                onlineCount < MIN_MULTI_PLAYERS ||
                isRuleInvalid
              }
              onClick={() => void handleStartGame()}
              className="quiz-tap w-full rounded-2xl bg-amber-400 py-4 text-lg font-black text-amber-950 shadow-buzzer transition active:translate-y-0.5 disabled:opacity-50"
            >
              {starting ? '開始中...' : 'スタート！'}
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={!myPlayer}
            onClick={handleToggleReady}
            className={`quiz-tap w-full rounded-2xl py-4 text-base font-black shadow-sm transition active:translate-y-0.5 disabled:opacity-50 ${
              myPlayer?.ready
                ? 'border-2 border-emerald-500 bg-white text-emerald-700'
                : 'bg-emerald-600 text-white'
            }`}
          >
            {myPlayer?.ready ? '準備完了（押して解除）' : '準備完了にする'}
          </button>
        )}
      </div>
    </AppFrame>
  );
};
