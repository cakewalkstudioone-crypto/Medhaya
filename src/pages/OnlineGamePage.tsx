import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  BuzzerAndPanel,
  type BuzzerPanelMode,
} from '../components/game/BuzzerAndPanel';
import { PlayerBar, type DisplayPlayer } from '../components/game/PlayerBar';
import {
  QuestionCard,
  type QuestionFeedbackOverlay,
} from '../components/game/QuestionCard';
import { ResultSummary, type ResultPlayerEntry } from '../components/game/ResultSummary';
import { AppFrame, MuteToggleButton } from '../components/layout/AppFrame';
import { useAuth } from '../hooks/useAuth';
import { useQuestions } from '../hooks/useQuestions';
import { useRoom, useRoomPresence } from '../hooks/useRoom';
import { useServerTimeOffset } from '../hooks/useServerTimeOffset';
import { apply1v1RatingIdempotent, calculateEloDelta } from '../lib/elo';
import {
  ANSWER_DISPLAY_MS,
  DISCONNECT_FORFEIT_MS,
  QUESTION_CHAR_INTERVAL_MS,
  WAIT_AFTER_FULL_TEXT_MS,
} from '../lib/gameConfig';
import { recordMistake } from '../lib/mistakes';
import { evaluatePanelInput } from '../lib/panelGenerator';
import {
  advanceToNextRoundOrFinish,
  castRematchVote,
  claimBuzzTransaction,
  claimDisconnectForfeit,
  determineRoomWinners,
  finishRoundAsThrough,
  getCoordinatorUid,
  getSortedRoundLogs,
  isValidRoomId,
  normalizeRoomIdInput,
  resolve1v1OutcomeForUser,
  submitBuzzFailure,
  submitCorrectAnswer,
  updateBuzzProgress,
} from '../lib/roomService';
import { soundManager } from '../lib/soundManager';
import type { Question } from '../types/quiz';

const OnlineGameInner: React.FC<{ roomId: string }> = ({ roomId }) => {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const { questions } = useQuestions(false);
  const { getServerNow, offsetMs } = useServerTimeOffset();
  const { room, loading: roomLoading, error: roomError } = useRoom(roomId);

  const isParticipant = Boolean(room && user && room.players[user.uid]);
  useRoomPresence(roomId, user?.uid, Boolean(room && isParticipant && room.status !== 'finished'));

  const [visibleCharCount, setVisibleCharCount] = useState<number>(0);
  const [throughRemainingSec, setThroughRemainingSec] = useState<number | null>(null);
  const [overlay, setOverlay] = useState<QuestionFeedbackOverlay>(null);
  const [panelSeed, setPanelSeed] = useState<string>(`${roomId}-0`);
  const [opponentOfflineLeftSec, setOpponentOfflineLeftSec] = useState<number | null>(null);
  const [ratingSavedError, setRatingSavedError] = useState<string | null>(null);
  const [appliedDelta, setAppliedDelta] = useState<number | null>(null);
  const [rematchBusy, setRematchBusy] = useState<boolean>(false);

  // 多重発火・競合防止用Ref群
  const buzzBusyRef = useRef<boolean>(false);
  const actionSubmittingRef = useRef<boolean>(false);
  const visibleCharCountRef = useRef<number>(0);
  const lastRoundKeyRef = useRef<string>('');
  const lastObservedBuzzLogCountRef = useRef<number>(0);
  const lastObservedQuestionEndRef = useRef<number | null>(null);
  const mistakeRecordedRoundsRef = useRef<Set<string>>(new Set());
  const overlayTimerRef = useRef<number | null>(null);
  const ratingApplyStartedRef = useRef<boolean>(false);
  const staleBuzzCleanupRef = useRef<string>('');
  const throughFiredRoundRef = useRef<number>(-1);
  const advanceFiredRoundRef = useRef<number>(-1);
  const offlineSinceMapRef = useRef<Record<string, number>>({});
  const forfeitClaimedRef = useRef<boolean>(false);

  const questionsMap = useMemo(() => {
    const map = new Map<string, Question>();
    for (const q of questions) {
      map.set(q.id, q);
    }
    return map;
  }, [questions]);

  const showTransientOverlay = useCallback(
    (nextOverlay: QuestionFeedbackOverlay, durationMs: number = 850) => {
      if (overlayTimerRef.current !== null) {
        window.clearTimeout(overlayTimerRef.current);
      }
      setOverlay(nextOverlay);
      overlayTimerRef.current = window.setTimeout(() => {
        setOverlay(null);
        overlayTimerRef.current = null;
      }, durationMs);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (overlayTimerRef.current !== null) {
        window.clearTimeout(overlayTimerRef.current);
      }
    };
  }, []);

  const currentQuestion: Question | null = useMemo(() => {
    if (!room) return null;
    const qId = room.questionIds[room.currentIndex];
    return qId ? (questionsMap.get(qId) ?? null) : null;
  }, [questionsMap, room]);

  // ラウンド切替時のローカル初期化
  useEffect(() => {
    if (!room) return;
    const roundKey = `${room.currentIndex}-${room.questionIds[room.currentIndex] ?? ''}`;
    if (lastRoundKeyRef.current !== roundKey) {
      lastRoundKeyRef.current = roundKey;
      visibleCharCountRef.current = 0;
      setVisibleCharCount(0);
      setThroughRemainingSec(null);
      setOverlay(null);
      setPanelSeed(`${room.roomId}-${room.currentIndex}-${Date.now()}`);
      lastObservedBuzzLogCountRef.current = 0;
      buzzBusyRef.current = false;
      actionSubmittingRef.current = false;
    }
  }, [room]);

  // 再戦ルームが発行されたら自動遷移
  useEffect(() => {
    if (room?.rematchRoomId && room.rematchRoomId !== roomId) {
      soundManager.play('matchFound');
      navigate(`/game/${room.rematchRoomId}`, { replace: true });
    }
  }, [navigate, room?.rematchRoomId, roomId]);

  // 複数人ルームで waiting に戻された場合ロビーへ
  useEffect(() => {
    if (room?.status === 'waiting') {
      navigate(`/room/${roomId}`, { replace: true });
    }
  }, [navigate, room?.status, roomId]);

  // 他プレイヤーの誤答・時間切れ・正解・スルーのSEと瞬間○×演出を同期再生
  useEffect(() => {
    if (!room || !user) return;
    const log = room.roundLogs[room.currentIndex];
    const buzzHistory = log?.buzzHistory ?? [];

    if (buzzHistory.length > lastObservedBuzzLogCountRef.current) {
      const latest = buzzHistory[buzzHistory.length - 1];
      lastObservedBuzzLogCountRef.current = buzzHistory.length;
      if (latest && latest.uid !== user.uid) {
        const actorName = room.players[latest.uid]?.nickname ?? '相手';
        if (latest.result === 'correct') {
          soundManager.play('correct');
          showTransientOverlay({ type: 'correct', label: `${actorName} 正解！` }, 800);
        } else if (latest.result === 'wrong') {
          soundManager.play('wrong');
          showTransientOverlay(
            {
              type: 'wrong',
              label: `${actorName} 誤答${latest.wrongAnswer ? `（${latest.wrongAnswer}）` : ''}`,
            },
            800,
          );
        } else {
          soundManager.play('wrong');
          showTransientOverlay({ type: 'timeout', label: `${actorName} 時間切れ` }, 800);
        }
      }
    }

    if (
      room.status === 'question_end' &&
      room.questionEndAt !== null &&
      lastObservedQuestionEndRef.current !== room.questionEndAt
    ) {
      lastObservedQuestionEndRef.current = room.questionEndAt;
      if (!log?.winnerUid && buzzHistory.length === 0) {
        soundManager.play('wrong');
        showTransientOverlay({ type: 'through', label: 'スルー' }, 750);
      }

      // 押し負けの自動記録（自分がまだ誤答・時間切れしておらず、他プレイヤーが正解したときのみ）
      if (
        log?.winnerUid &&
        log.winnerUid !== user.uid &&
        currentQuestion
      ) {
        const roundKey = `${room.currentIndex}:${currentQuestion.id}`;
        if (!mistakeRecordedRoundsRef.current.has(roundKey)) {
          mistakeRecordedRoundsRef.current.add(roundKey);
          void recordMistake({
            uid: user.uid,
            question: currentQuestion,
            reason: 'outbuzzed',
            wrongAnswer: '押し負け',
          }).catch((err) => {
            console.warn('[MedHaya] 押し負け履歴の保存に失敗しました:', err);
          });
        }
      }
    }
  }, [currentQuestion, room, showTransientOverlay, user]);

  // 問題文進行のサーバー時刻同期ループ（.info/serverTimeOffset + questionStartedAt）
  useEffect(() => {
    if (!room || !currentQuestion) return;
    const allChars = Array.from(currentQuestion.question);
    const totalChars = allChars.length;

    if (room.status === 'question_end' || room.status === 'finished') {
      visibleCharCountRef.current = totalChars;
      setVisibleCharCount(totalChars);
      setThroughRemainingSec(null);
      return;
    }

    // 早押し中は全員同じ文字位置でピタッと停止
    if (room.currentBuzz !== null) {
      const stoppedAt = Math.min(totalChars, Math.max(1, room.currentBuzz.charIndex));
      visibleCharCountRef.current = stoppedAt;
      setVisibleCharCount(stoppedAt);
      setThroughRemainingSec(null);
      return;
    }

    if (room.status !== 'playing' || room.questionStartedAt <= 0) return;

    const fullTextMs = totalChars * QUESTION_CHAR_INTERVAL_MS;
    let rafId = 0;

    const tick = () => {
      const serverNow = getServerNow();
      const elapsedMs =
        room.questionElapsedOffset + Math.max(0, serverNow - room.questionStartedAt);
      const nextCount = Math.min(totalChars, Math.floor(elapsedMs / QUESTION_CHAR_INTERVAL_MS));

      if (nextCount !== visibleCharCountRef.current) {
        visibleCharCountRef.current = nextCount;
        setVisibleCharCount(nextCount);
      }

      if (elapsedMs >= fullTextMs) {
        const waitLeftSec = Math.max(
          0,
          (fullTextMs + WAIT_AFTER_FULL_TEXT_MS - elapsedMs) / 1000,
        );
        setThroughRemainingSec(waitLeftSec);

        // スルー終了はコーディネーターが1回だけ確定
        if (
          elapsedMs >= fullTextMs + WAIT_AFTER_FULL_TEXT_MS &&
          user &&
          getCoordinatorUid(room) === user.uid &&
          throughFiredRoundRef.current !== room.currentIndex
        ) {
          throughFiredRoundRef.current = room.currentIndex;
          void finishRoundAsThrough(room, currentQuestion.id).catch((err) => {
            throughFiredRoundRef.current = -1;
            console.warn('[MedHaya] スルー終了処理エラー:', err);
          });
          return;
        }
      } else {
        setThroughRemainingSec(null);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [currentQuestion, getServerNow, room, user]);

  // 回答権保持者が切断等で応答不能になった場合の自動タイムアウト救済（コーディネーター実行）
  useEffect(() => {
    if (!room || !user || !currentQuestion) return;
    if (room.status !== 'playing' || !room.currentBuzz) return;
    if (room.currentBuzz.uid === user.uid) return;
    if (getCoordinatorUid(room) !== user.uid) return;

    const buzz = room.currentBuzz;
    const key = `${room.currentIndex}-${buzz.uid}-${buzz.charDeadlineAt}`;
    const waitMs = Math.max(0, buzz.charDeadlineAt + 1500 - getServerNow());

    const timer = window.setTimeout(() => {
      if (staleBuzzCleanupRef.current === key) return;
      staleBuzzCleanupRef.current = key;
      const resumeOffset = Math.max(
        room.questionElapsedOffset,
        buzz.charIndex * QUESTION_CHAR_INTERVAL_MS,
      );
      void submitBuzzFailure(
        room,
        buzz.uid,
        currentQuestion.id,
        buzz.charIndex,
        'timeout',
        resumeOffset,
      ).catch((err) => {
        staleBuzzCleanupRef.current = '';
        console.warn('[MedHaya] タイムアウト回収エラー:', err);
      });
    }, waitMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [currentQuestion, getServerNow, room, user]);

  // 正解・解説表示後（2.5秒）の自動次問題遷移（コーディネーター実行）
  useEffect(() => {
    if (!room || !user) return;
    if (room.status !== 'question_end' || room.questionEndAt === null) return;
    if (getCoordinatorUid(room) !== user.uid) return;

    const waitMs = Math.max(100, room.questionEndAt + ANSWER_DISPLAY_MS - getServerNow());
    const targetRound = room.currentIndex;

    const timer = window.setTimeout(() => {
      if (advanceFiredRoundRef.current === targetRound) return;
      advanceFiredRoundRef.current = targetRound;
      void advanceToNextRoundOrFinish(room).catch((err) => {
        advanceFiredRoundRef.current = -1;
        console.warn('[MedHaya] 次問題遷移エラー:', err);
      });
    }, waitMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [getServerNow, room, user]);

  // 1v1切断検知（相手のオフラインが10秒継続したら不戦勝確定）
  useEffect(() => {
    if (!room || !user || room.mode !== '1v1') {
      setOpponentOfflineLeftSec(null);
      return;
    }
    if (room.status !== 'playing' && room.status !== 'question_end') {
      setOpponentOfflineLeftSec(null);
      return;
    }

    const oppEntry = Object.entries(room.players).find(([uid]) => uid !== user.uid);
    if (!oppEntry) return;
    const [oppUid, oppState] = oppEntry;

    if (oppState.online) {
      delete offlineSinceMapRef.current[oppUid];
      setOpponentOfflineLeftSec(null);
      return;
    }

    if (!offlineSinceMapRef.current[oppUid]) {
      const serverNow = getServerNow();
      const base =
        oppState.lastSeen > 0 && serverNow - oppState.lastSeen < DISCONNECT_FORFEIT_MS * 6
          ? oppState.lastSeen
          : serverNow;
      offlineSinceMapRef.current[oppUid] = base;
    }

    const timer = window.setInterval(() => {
      const since = offlineSinceMapRef.current[oppUid] ?? getServerNow();
      const elapsed = Math.max(0, getServerNow() - since);
      const leftMs = Math.max(0, DISCONNECT_FORFEIT_MS - elapsed);
      setOpponentOfflineLeftSec(Math.ceil(leftMs / 1000));

      if (leftMs <= 0 && !forfeitClaimedRef.current) {
        forfeitClaimedRef.current = true;
        window.clearInterval(timer);
        void claimDisconnectForfeit(room.roomId, user.uid).catch((err) => {
          forfeitClaimedRef.current = false;
          console.warn('[MedHaya] 不戦勝確定エラー:', err);
        });
      }
    }, 300);

    return () => {
      window.clearInterval(timer);
    };
  }, [getServerNow, room, user]);

  // 1v1終了時のEloレーティング・戦績 冪等更新
  useEffect(() => {
    if (!room || !user || room.mode !== '1v1' || room.status !== 'finished') return;
    if (ratingApplyStartedRef.current) return;
    ratingApplyStartedRef.current = true;

    const opponentUid = Object.keys(room.players).find((uid) => uid !== user.uid);
    if (!opponentUid) return;
    const oppRating = room.players[opponentUid]?.rating ?? 1200;
    const outcome = resolve1v1OutcomeForUser(room, user.uid);

    void apply1v1RatingIdempotent({
      roomId: room.roomId,
      myUid: user.uid,
      opponentRatingAtStart: oppRating,
      outcome,
    })
      .then((res) => {
        if (res.applied) {
          setAppliedDelta(res.delta);
        }
      })
      .catch((err) => {
        console.error('[MedHaya] レート更新エラー:', err);
        setRatingSavedError('レート更新の保存に失敗しました。通信環境をご確認ください。');
      });
  }, [room, user]);

  // 早押しボタン押下（RTDB runTransaction）
  const handleBuzz = useCallback(async () => {
    if (!room || !user || !currentQuestion) return;
    if (room.status !== 'playing' || room.currentBuzz !== null) return;
    if (room.players[user.uid]?.lockedOutInCurrentQ) return;
    if (buzzBusyRef.current) return;

    buzzBusyRef.current = true;
    soundManager.unlock();

    const totalChars = Array.from(currentQuestion.question).length;
    const elapsedMs =
      room.questionElapsedOffset + Math.max(0, getServerNow() - room.questionStartedAt);
    const charIndex = Math.max(
      1,
      Math.min(totalChars, Math.floor(elapsedMs / QUESTION_CHAR_INTERVAL_MS)),
    );

    try {
      const won = await claimBuzzTransaction(room.roomId, user.uid, charIndex, getServerNow());
      if (won) {
        soundManager.play('buzz');
        setPanelSeed(`${room.roomId}-${room.currentIndex}-${Date.now()}`);
      }
    } catch (err) {
      console.warn('[MedHaya] 早押し送信エラー:', err);
    } finally {
      buzzBusyRef.current = false;
    }
  }, [currentQuestion, getServerNow, room, user]);

  // 誤答・時間切れ共通ハンドラ
  const handleMyFailure = useCallback(
    (reason: 'wrong' | 'timeout', wrongAnswer: string) => {
      if (!room || !user || !currentQuestion || !room.currentBuzz) return;
      if (room.currentBuzz.uid !== user.uid) return;
      if (actionSubmittingRef.current) return;
      actionSubmittingRef.current = true;

      soundManager.play('wrong');
      showTransientOverlay(
        {
          type: reason,
          label: reason === 'timeout' ? '時間切れ！' : `不正解（${wrongAnswer}）`,
        },
        800,
      );

      const roundKey = `${room.currentIndex}:${currentQuestion.id}`;
      if (!mistakeRecordedRoundsRef.current.has(roundKey)) {
        mistakeRecordedRoundsRef.current.add(roundKey);
        void recordMistake({
          uid: user.uid,
          question: currentQuestion,
          reason,
          wrongAnswer: reason === 'wrong' ? wrongAnswer : '時間切れ',
        }).catch((err) => {
          console.warn('[MedHaya] 間違い履歴保存エラー:', err);
        });
      }

      const resumeOffsetMs = Math.max(
        room.questionElapsedOffset,
        room.currentBuzz.charIndex * QUESTION_CHAR_INTERVAL_MS,
      );

      void submitBuzzFailure(
        room,
        user.uid,
        currentQuestion.id,
        room.currentBuzz.charIndex,
        reason,
        resumeOffsetMs,
        reason === 'wrong' ? wrongAnswer : undefined,
      )
        .catch((err) => {
          console.warn('[MedHaya] 誤答確定エラー:', err);
        })
        .finally(() => {
          actionSubmittingRef.current = false;
        });
    },
    [currentQuestion, room, showTransientOverlay, user],
  );

  // 文字パネルタップ
  const handleTapChar = useCallback(
    (char: string, expectedCharIndex: number) => {
      if (!room || !user || !profile || !currentQuestion || !room.currentBuzz) return;
      if (room.currentBuzz.uid !== user.uid) return;
      if (actionSubmittingRef.current) return;

      const typedPrefix = room.currentBuzz.typedPrefix;
      if (Array.from(typedPrefix).length !== expectedCharIndex) return;

      const evalRes = evaluatePanelInput(currentQuestion, typedPrefix, char);
      if (evalRes.status === 'continue') {
        soundManager.play('tap');
        void updateBuzzProgress(
          room.roomId,
          user.uid,
          evalRes.nextPrefix,
          room.currentBuzz.charIndex,
          getServerNow(),
        ).catch((err) => {
          console.warn('[MedHaya] 入力進行同期エラー:', err);
        });
        return;
      }

      if (evalRes.status === 'correct') {
        actionSubmittingRef.current = true;
        soundManager.play('correct');
        showTransientOverlay({ type: 'correct', label: '正解！ +1pt' }, 800);
        void submitCorrectAnswer(
          room,
          user.uid,
          currentQuestion.id,
          room.currentBuzz.charIndex,
          profile.nickname,
        )
          .catch((err) => {
            console.warn('[MedHaya] 正解確定エラー:', err);
          })
          .finally(() => {
            actionSubmittingRef.current = false;
          });
        return;
      }

      handleMyFailure('wrong', evalRes.wrongAnswer);
    },
    [currentQuestion, getServerNow, handleMyFailure, profile, room, showTransientOverlay, user],
  );

  const handleMyTimeout = useCallback(() => {
    handleMyFailure('timeout', '時間切れ');
  }, [handleMyFailure]);

  const handleRematch = useCallback(async () => {
    if (!room || !user || !profile) return;
    soundManager.unlock();
    setRematchBusy(true);
    try {
      await castRematchVote(
        room,
        {
          uid: user.uid,
          nickname: profile.nickname,
          iconId: profile.iconId,
          rating: profile.rating,
        },
        questions,
      );
    } catch (err) {
      console.warn('[MedHaya] 再戦投票エラー:', err);
    } finally {
      setRematchBusy(false);
    }
  }, [profile, questions, room, user]);

  // 読み込み中（マッチング直後の数ミリ秒のルーム作成待ちを含む）
  if (roomLoading || !room || !user || !profile) {
    return (
      <AppFrame bodyClassName="items-center justify-center gap-3 p-6 text-center">
        <div className="h-9 w-9 animate-spin rounded-full border-4 border-brand-200 border-t-brand-600" />
        <p className="text-xs font-bold text-slate-600">
          {roomError ?? '対戦ルームを準備しています...'}
        </p>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="quiz-tap mt-3 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-600"
        >
          ホームへ戻る
        </button>
      </AppFrame>
    );
  }

  // ===== リザルト画面 =====
  if (room.status === 'finished') {
    const sortedLogs = getSortedRoundLogs(room);
    const resultPlayers: ResultPlayerEntry[] = [];
    let outcomeType: 'win' | 'lose' | 'draw' | 'multi' = 'multi';
    let headline = '対戦終了';
    let subHeadline: string | undefined;

    if (room.mode === '1v1') {
      const oppUid = Object.keys(room.players).find((uid) => uid !== user.uid);
      const outcome = resolve1v1OutcomeForUser(room, user.uid);
      outcomeType = outcome === 'win' ? 'win' : outcome === 'loss' ? 'lose' : 'draw';
      headline = outcome === 'win' ? 'WIN!' : outcome === 'loss' ? 'LOSE...' : 'DRAW';
      if (room.finishReason === 'forfeit') {
        subHeadline =
          outcome === 'win'
            ? '相手の切断により不戦勝となりました'
            : '切断により不戦敗となりました';
      }

      const oppRating = oppUid ? (room.players[oppUid]?.rating ?? 1200) : 1200;
      const estimatedDelta = calculateEloDelta(
        room.players[user.uid]?.rating ?? profile.rating,
        oppRating,
        outcome,
      );

      for (const [uid, p] of Object.entries(room.players)) {
        resultPlayers.push({
          uid,
          nickname: p.nickname,
          iconId: p.iconId,
          score: p.score,
          isMe: uid === user.uid,
          ratingBefore: uid === user.uid ? p.rating : undefined,
          ratingDelta: uid === user.uid ? (appliedDelta ?? estimatedDelta) : undefined,
        });
      }
    } else {
      const { winnerUids } = determineRoomWinners(room);
      const winnerNames = winnerUids
        .map((uid) => room.players[uid]?.nickname)
        .filter(Boolean)
        .join('・');
      headline = winnerUids.includes(user.uid) ? '1位！' : '対戦終了';
      subHeadline = winnerNames ? `優勝：${winnerNames}` : undefined;

      for (const [uid, p] of Object.entries(room.players)) {
        resultPlayers.push({
          uid,
          nickname: p.nickname,
          iconId: p.iconId,
          score: p.score,
          isMe: uid === user.uid,
        });
      }
    }

    const myVoted = Boolean(room.rematchVotes[user.uid]);
    const votedCount = Object.values(room.rematchVotes).filter(Boolean).length;
    const targetVoterCount =
      room.mode === '1v1'
        ? Object.keys(room.players).length
        : Math.max(
            2,
            Object.values(room.players).filter((p) => p.online).length,
          );
    const rematchLabel = myVoted
      ? `再戦待機中 (${votedCount}/${targetVoterCount})`
      : votedCount > 0
        ? `再戦に応じる (${votedCount}/${targetVoterCount})`
        : 'もう一度対戦';

    const header = (
      <header className="sticky top-0 z-10 flex items-center justify-between bg-brand-600 px-4 py-3 text-white shadow-sm">
        <h1 className="text-base font-black">
          対戦結果（{room.mode === '1v1' ? '1v1レート戦' : 'フレンド対戦'}）
        </h1>
        <MuteToggleButton className="bg-white/15 text-white active:bg-white/25" />
      </header>
    );

    return (
      <AppFrame header={header}>
        {ratingSavedError && (
          <div className="mx-4 mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
            {ratingSavedError}
          </div>
        )}
        <ResultSummary
          modeLabel={
            room.mode === '1v1' ? 'ランダムマッチ（1v1）' : `フレンド対戦（ルーム ${room.roomId}）`
          }
          headline={headline}
          subHeadline={subHeadline}
          outcomeType={outcomeType}
          players={resultPlayers}
          roundLogs={sortedLogs}
          questionsMap={questionsMap}
          myUid={user.uid}
          currentStreak={room.mode === '1v1' ? profile.currentStreak : undefined}
          rematchLabel={rematchLabel}
          rematchDisabled={rematchBusy || myVoted}
          onRematch={() => void handleRematch()}
          onGoHome={() => navigate('/')}
        />
      </AppFrame>
    );
  }

  // ===== 対戦中画面（ナビバー非表示） =====
  const myPlayer = room.players[user.uid];
  const displayPlayers: DisplayPlayer[] = Object.entries(room.players)
    .sort(([uidA], [uidB]) => {
      if (uidA === user.uid) return -1;
      if (uidB === user.uid) return 1;
      return uidA.localeCompare(uidB);
    })
    .map(([uid, p]) => ({
      uid,
      nickname: p.nickname,
      iconId: p.iconId,
      score: p.score,
      rating: room.mode === '1v1' ? p.rating : undefined,
      isMe: uid === user.uid,
      isBuzzed: room.currentBuzz?.uid === uid,
      isLocked: p.lockedOutInCurrentQ,
      isOffline: !p.online,
    }));

  const isMyBuzz = room.currentBuzz?.uid === user.uid;
  const isOtherBuzz = room.currentBuzz !== null && room.currentBuzz.uid !== user.uid;
  const activeAnswererName = room.currentBuzz
    ? room.players[room.currentBuzz.uid]?.nickname
    : undefined;

  const buzzerMode: BuzzerPanelMode =
    room.status === 'question_end'
      ? 'answer_shown'
      : isMyBuzz
        ? 'my_answering'
        : isOtherBuzz
          ? 'other_answering'
          : myPlayer?.lockedOutInCurrentQ
            ? 'locked'
            : 'ready';

  // RTDBサーバー時刻基準の charDeadlineAt を端末ローカル時刻基準へ変換
  const localCharDeadlineAt =
    room.currentBuzz && room.currentBuzz.charDeadlineAt > 0
      ? room.currentBuzz.charDeadlineAt - offsetMs
      : null;

  const currentLog = room.roundLogs[room.currentIndex];
  const revealFullReading = room.status === 'question_end' && Boolean(currentLog?.winnerUid);

  const header = (
    <header className="flex items-center justify-between bg-brand-600 px-3 py-2 text-white">
      <button
        type="button"
        onClick={() => navigate('/')}
        className="quiz-tap rounded-lg bg-white/15 px-2.5 py-1 text-xs font-bold text-white active:bg-white/25"
      >
        退出
      </button>
      <span className="text-xs font-black tracking-wide">
        {room.mode === '1v1' ? 'ランダムマッチ（1v1）' : `ルーム ${room.roomId}`}
      </span>
      <MuteToggleButton className="h-8 w-8 bg-white/15 text-white active:bg-white/25" />
    </header>
  );

  return (
    <AppFrame header={header} bodyClassName="h-[calc(100dvh-48px)] justify-between overflow-hidden">
      {/* 1v1切断カウントダウンバナー */}
      {opponentOfflineLeftSec !== null && (
        <div className="bg-rose-600 px-3 py-1.5 text-center text-xs font-black text-white tabular-nums">
          相手が切断しました（あと {opponentOfflineLeftSec} 秒で不戦勝）
        </div>
      )}

      {/* 上部：プレイヤー枠 */}
      <PlayerBar players={displayPlayers} mode={room.mode === '1v1' ? '1v1' : 'multi'} />

      {/* 中央：カード型問題文エリア */}
      <div className="flex min-h-0 flex-1 flex-col px-3 py-2.5">
        {currentQuestion ? (
          <QuestionCard
            question={currentQuestion}
            questionNumber={Math.min(room.currentIndex + 1, room.settings.totalQuestions)}
            totalQuestions={room.settings.totalQuestions}
            isSuddenDeath={room.isSuddenDeath}
            visibleCharCount={visibleCharCount}
            isPausedByBuzz={room.currentBuzz !== null}
            showAnswer={room.status === 'question_end'}
            roundOutcomeText={room.roundOutcomeText}
            overlay={overlay}
            throughRemainingSec={throughRemainingSec}
          />
        ) : (
          <div className="flex flex-1 items-center justify-center rounded-2xl bg-white p-5 text-xs font-bold text-slate-500 shadow-card">
            問題データを読み込んでいます...
          </div>
        )}
      </div>

      {/* 下部：早押しボタン ⇄ 文字パネル＋1文字ごと5秒タイマー */}
      <div className="px-3 pb-3.5">
        {currentQuestion && (
          <BuzzerAndPanel
            mode={buzzerMode}
            question={currentQuestion}
            activeAnswererName={activeAnswererName}
            typedPrefix={room.currentBuzz?.typedPrefix ?? ''}
            charDeadlineAt={localCharDeadlineAt}
            revealFullReading={revealFullReading}
            panelSeed={panelSeed}
            onBuzz={() => void handleBuzz()}
            onTapChar={handleTapChar}
            onCharTimeout={handleMyTimeout}
          />
        )}
      </div>
    </AppFrame>
  );
};

export const OnlineGamePage: React.FC = () => {
  const { roomId: rawRoomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();

  const normalized = rawRoomId ? normalizeRoomIdInput(rawRoomId) : '';
  if (!isValidRoomId(normalized)) {
    return (
      <AppFrame bodyClassName="justify-center p-5 text-center">
        <section className="rounded-2xl bg-white p-6 shadow-card">
          <p className="text-sm font-black text-slate-800">ルームIDが無効です</p>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="quiz-tap mt-4 rounded-xl bg-brand-600 px-5 py-2.5 text-xs font-black text-white"
          >
            ホームへ戻る
          </button>
        </section>
      </AppFrame>
    );
  }

  return <OnlineGameInner key={normalized} roomId={normalized} />;
};
