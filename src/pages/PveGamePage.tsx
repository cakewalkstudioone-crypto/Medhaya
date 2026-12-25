import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  BuzzerAndPanel,
  type BuzzerPanelMode,
} from '../components/game/BuzzerAndPanel';
import { PlayerBar, type DisplayPlayer } from '../components/game/PlayerBar';
import {
  QuestionCard,
  type QuestionFeedbackOverlay,
} from '../components/game/QuestionCard';
import { ResultSummary } from '../components/game/ResultSummary';
import { AppFrame, MuteToggleButton } from '../components/layout/AppFrame';
import { useAuth } from '../hooks/useAuth';
import { useQuestions } from '../hooks/useQuestions';
import { recordUserAnswerAndStats } from '../lib/answerLogs';
import {
  ANSWER_DISPLAY_MS,
  CHAR_TIME_LIMIT_MS,
  CORRECT_SCORE,
  CPU_SPEED_LIST,
  CPU_SPEED_PROFILES,
  DEFAULT_MAX_MISTAKES,
  DEFAULT_WIN_SCORE,
  MATCH_START_COUNTDOWN_MS,
  MAX_MAX_MISTAKES,
  MAX_MISTAKES_PRESETS,
  MAX_WIN_SCORE,
  MIN_WIN_SCORE,
  PENALTY_SCORE,
  QUESTION_CHAR_INTERVAL_MS,
  WAIT_AFTER_FULL_TEXT_MS,
  WIN_SCORE_PRESETS,
} from '../lib/gameConfig';
import { recordMistake } from '../lib/mistakes';
import { evaluateGodBuzz, evaluatePanelInput } from '../lib/panelGenerator';
import {
  calculateAverageCorrectBuzzChar,
  CPU_PLAYER_ID,
  createCpuRoundPlan,
  selectQuestionsForMatch,
  type CpuRoundPlan,
} from '../lib/pveEngine';
import { formatRuleLabel } from '../lib/roomService';
import { soundManager } from '../lib/soundManager';
import {
  applyPveRatedMatchResult,
  type PveRatingUpdateResult,
} from '../lib/userProfile';
import type { BuzzLogEntry, CpuSpeedId, Question, RoundLog } from '../types/quiz';

type PveStage = 'setup' | 'playing' | 'finished';
type RoundPhase = 'countdown' | 'reading' | 'my_answering' | 'cpu_answering' | 'answer_shown';
type RuleValueMode = 'preset' | 'custom';

interface PveAutoStartState {
  autoStartFromMatchmaking?: boolean;
  cpuSpeed?: CpuSpeedId;
  winScore?: number;
  maxMistakes?: number;
  category?: string;
}

const CPU_ICON_ID = 'brain';

const CPU_LEVEL_STYLE: Record<
  CpuSpeedId,
  { active: string; badge: string; tag: string }
> = {
  slow: {
    active: 'border-emerald-500 bg-emerald-50 text-emerald-950 shadow-sm',
    badge: 'bg-emerald-100 text-emerald-700',
    tag: '練習用',
  },
  normal: {
    active: 'border-amber-500 bg-amber-50 text-amber-950 shadow-sm',
    badge: 'bg-amber-100 text-amber-800',
    tag: 'レート対象',
  },
  fast: {
    active: 'border-rose-500 bg-rose-50 text-rose-950 shadow-sm',
    badge: 'bg-rose-100 text-rose-700',
    tag: 'レート対象',
  },
};

function resolvePveOutcome(
  myUid: string,
  myScore: number,
  cpuScore: number,
  myMistakes: number,
  cpuMistakes: number,
  winScore: number,
  maxMistakes: number,
  isSuddenDeath: boolean,
  roundLogs: readonly RoundLog[],
): {
  outcomeType: 'win' | 'lose' | 'draw';
  headline: string;
  subHeadline?: string;
} {
  const myDq = maxMistakes > 0 && myMistakes >= maxMistakes;
  const cpuDq = maxMistakes > 0 && cpuMistakes >= maxMistakes;

  if (myDq && !cpuDq) {
    return {
      outcomeType: 'lose',
      headline: 'LOSE...',
      subHeadline: `${maxMistakes}回ミスにより失格となりました（間違い履歴に自動記録済み）`,
    };
  }
  if (!myDq && cpuDq) {
    return {
      outcomeType: 'win',
      headline: 'WIN!',
      subHeadline: `CPUが${maxMistakes}回ミスで失格し勝利！`,
    };
  }

  if (myScore > cpuScore) {
    return {
      outcomeType: 'win',
      headline: 'WIN!',
      subHeadline: isSuddenDeath
        ? 'サドンデスを制しました！'
        : myScore >= winScore
          ? `${winScore}pt先取を達成しました！`
          : undefined,
    };
  }
  if (myScore < cpuScore) {
    return {
      outcomeType: 'lose',
      headline: 'LOSE...',
      subHeadline:
        cpuScore >= winScore
          ? `CPUに${winScore}ptを先取されました（間違い履歴に自動記録済み）`
          : '間違えた問題は「間違い履歴」に自動記録されました',
    };
  }

  const myAvg = calculateAverageCorrectBuzzChar(myUid, roundLogs);
  const cpuAvg = calculateAverageCorrectBuzzChar(CPU_PLAYER_ID, roundLogs);
  if (myAvg < cpuAvg) {
    return {
      outcomeType: 'win',
      headline: 'WIN!',
      subHeadline: `同点（平均押下文字数 ${myAvg.toFixed(1)} 文字で勝利）`,
    };
  }
  if (cpuAvg < myAvg) {
    return {
      outcomeType: 'lose',
      headline: 'LOSE...',
      subHeadline: '同点（平均押下文字数で惜敗）',
    };
  }
  return {
    outcomeType: 'draw',
    headline: '引き分け',
  };
}

export const PveGamePage: React.FC = () => {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { questions, categories, loading: questionsLoading } = useQuestions(true);

  const autoStartState = (location.state as PveAutoStartState | null) ?? null;
  const autoStartHandledRef = useRef<boolean>(false);
  const [startedFromMatchmaking, setStartedFromMatchmaking] = useState<boolean>(
    Boolean(autoStartState?.autoStartFromMatchmaking),
  );

  // セットアップ設定
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [cpuSpeed, setCpuSpeed] = useState<CpuSpeedId>('normal');
  const [winScoreMode, setWinScoreMode] = useState<RuleValueMode>('preset');
  const [presetWinScore, setPresetWinScore] = useState<number>(DEFAULT_WIN_SCORE);
  const [customWinScoreInput, setCustomWinScoreInput] = useState<string>('80');

  const [maxMistakesMode, setMaxMistakesMode] = useState<RuleValueMode>('preset');
  const [presetMaxMistakes, setPresetMaxMistakes] = useState<number>(DEFAULT_MAX_MISTAKES);
  const [customMaxMistakesInput, setCustomMaxMistakesInput] = useState<string>('4');

  // 試合全体ステート
  const [stage, setStage] = useState<PveStage>('setup');
  const [matchQuestions, setMatchQuestions] = useState<Question[]>([]);
  const [activeWinScore, setActiveWinScore] = useState<number>(DEFAULT_WIN_SCORE);
  const [activeMaxMistakes, setActiveMaxMistakes] = useState<number>(DEFAULT_MAX_MISTAKES);
  const [questionIndex, setQuestionIndex] = useState<number>(0);
  const [isSuddenDeath, setIsSuddenDeath] = useState<boolean>(false);
  const [myScore, setMyScore] = useState<number>(0);
  const [cpuScore, setCpuScore] = useState<number>(0);
  const [myMistakes, setMyMistakes] = useState<number>(0);
  const [cpuMistakes, setCpuMistakes] = useState<number>(0);
  const [roundLogs, setRoundLogs] = useState<RoundLog[]>([]);
  const [ratingResult, setRatingResult] = useState<PveRatingUpdateResult | null>(null);

  // 1問ごとの進行ステート
  const [roundPhase, setRoundPhase] = useState<RoundPhase>('reading');
  const [startCountdownSec, setStartCountdownSec] = useState<number | null>(null);
  const [visibleCharCount, setVisibleCharCount] = useState<number>(0);
  const [throughRemainingSec, setThroughRemainingSec] = useState<number | null>(null);
  const [myLocked, setMyLocked] = useState<boolean>(false);
  const [cpuLocked, setCpuLocked] = useState<boolean>(false);
  const [typedPrefix, setTypedPrefix] = useState<string>('');
  const [charDeadlineAt, setCharDeadlineAt] = useState<number | null>(null);
  const [revealFullReading, setRevealFullReading] = useState<boolean>(false);
  const [roundOutcomeText, setRoundOutcomeText] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<QuestionFeedbackOverlay>(null);
  const [panelSeed, setPanelSeed] = useState<string>('init');

  // タイマー・非同期競合を防ぐためのRef群
  const readingStartedAtRef = useRef<number>(0);
  const readingOffsetMsRef = useRef<number>(0);
  const fullTextReachedAtRef = useRef<number | null>(null);
  const cpuPlanRef = useRef<CpuRoundPlan | null>(null);
  const currentBuzzCharRef = useRef<number>(0);
  const currentRoundBuzzesRef = useRef<BuzzLogEntry[]>([]);
  const myMistakeRecordedInRoundRef = useRef<boolean>(false);
  const ratingAppliedForMatchRef = useRef<boolean>(false);
  const roundPhaseRef = useRef<RoundPhase>('reading');
  const visibleCharCountRef = useRef<number>(0);
  const myLockedRef = useRef<boolean>(false);
  const cpuLockedRef = useRef<boolean>(false);
  const myScoreRef = useRef<number>(0);
  const cpuScoreRef = useRef<number>(0);
  const myMistakesRef = useRef<number>(0);
  const cpuMistakesRef = useRef<number>(0);
  const matchQuestionsRef = useRef<Question[]>([]);
  const questionIndexRef = useRef<number>(0);
  const activeWinScoreRef = useRef<number>(activeWinScore);
  const activeMaxMistakesRef = useRef<number>(activeMaxMistakes);
  const isSuddenDeathRef = useRef<boolean>(false);

  const cpuStepTimerRef = useRef<number | null>(null);
  const overlayTimerRef = useRef<number | null>(null);
  const nextRoundTimerRef = useRef<number | null>(null);
  const cpuResumeBuzzTimerRef = useRef<number | null>(null);

  roundPhaseRef.current = roundPhase;
  visibleCharCountRef.current = visibleCharCount;
  myLockedRef.current = myLocked;
  cpuLockedRef.current = cpuLocked;
  myScoreRef.current = myScore;
  cpuScoreRef.current = cpuScore;
  myMistakesRef.current = myMistakes;
  cpuMistakesRef.current = cpuMistakes;
  matchQuestionsRef.current = matchQuestions;
  questionIndexRef.current = questionIndex;
  activeWinScoreRef.current = activeWinScore;
  activeMaxMistakesRef.current = activeMaxMistakes;
  isSuddenDeathRef.current = isSuddenDeath;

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

  const requestedWinScore: number | null =
    winScoreMode === 'preset' ? presetWinScore : parsedCustomWinScore;
  const requestedMaxMistakes: number | null =
    maxMistakesMode === 'preset' ? presetMaxMistakes : parsedCustomMaxMistakes;

  const currentQuestion: Question | null = matchQuestions[questionIndex] ?? null;
  const cpuProfile = CPU_SPEED_PROFILES[cpuSpeed];

  const clearAllTimers = useCallback(() => {
    if (cpuStepTimerRef.current !== null) {
      window.clearTimeout(cpuStepTimerRef.current);
      cpuStepTimerRef.current = null;
    }
    if (overlayTimerRef.current !== null) {
      window.clearTimeout(overlayTimerRef.current);
      overlayTimerRef.current = null;
    }
    if (nextRoundTimerRef.current !== null) {
      window.clearTimeout(nextRoundTimerRef.current);
      nextRoundTimerRef.current = null;
    }
    if (cpuResumeBuzzTimerRef.current !== null) {
      window.clearTimeout(cpuResumeBuzzTimerRef.current);
      cpuResumeBuzzTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearAllTimers();
    };
  }, [clearAllTimers]);

  // 研修医・教授との試合終了時にレート・ランクを集計してFirestoreへ反映
  useEffect(() => {
    if (stage !== 'finished' || !user) return;
    if (!cpuProfile.rated) return;
    if (ratingAppliedForMatchRef.current) return;

    ratingAppliedForMatchRef.current = true;
    const resolved = resolvePveOutcome(
      user.uid,
      myScore,
      cpuScore,
      myMistakes,
      cpuMistakes,
      activeWinScore,
      activeMaxMistakes,
      isSuddenDeath,
      roundLogs,
    );

    void applyPveRatedMatchResult(
      user.uid,
      cpuProfile.virtualRating,
      resolved.outcomeType,
    )
      .then((res) => {
        setRatingResult(res);
      })
      .catch((err) => {
        console.warn('[MedHaya] PvEレート集計に失敗しました:', err);
      });
  }, [
    activeMaxMistakes,
    activeWinScore,
    cpuMistakes,
    cpuProfile,
    cpuScore,
    isSuddenDeath,
    myMistakes,
    myScore,
    roundLogs,
    stage,
    user,
  ]);

  const showTransientOverlay = useCallback(
    (nextOverlay: QuestionFeedbackOverlay, durationMs = 850) => {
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

  const persistMistakeSafe = useCallback(
    (question: Question, reason: 'wrong' | 'timeout' | 'outbuzzed', wrongAnswer?: string) => {
      if (!user) return;
      if (myMistakeRecordedInRoundRef.current) return;
      myMistakeRecordedInRoundRef.current = true;
      void recordMistake({
        uid: user.uid,
        question,
        reason,
        wrongAnswer,
      }).catch((err) => {
        console.warn('[MedHaya] 間違い履歴の自動保存に失敗しました:', err);
      });
    },
    [user],
  );

  const startRound = useCallback(
    (qList: Question[], nextIdx: number, suddenDeath: boolean, speed: CpuSpeedId) => {
      clearAllTimers();
      const targetQuestion = qList[nextIdx];
      if (!targetQuestion) {
        setStage('finished');
        return;
      }

      cpuPlanRef.current = createCpuRoundPlan(targetQuestion, speed);
      currentRoundBuzzesRef.current = [];
      myMistakeRecordedInRoundRef.current = false;
      currentBuzzCharRef.current = 0;

      readingOffsetMsRef.current = 0;
      fullTextReachedAtRef.current = null;

      setQuestionIndex(nextIdx);
      setIsSuddenDeath(suddenDeath);
      setVisibleCharCount(0);
      setThroughRemainingSec(null);
      setMyLocked(false);
      setCpuLocked(false);
      setTypedPrefix('');
      setCharDeadlineAt(null);
      setRevealFullReading(false);
      setRoundOutcomeText(null);
      setOverlay(null);
      setPanelSeed(`${targetQuestion.id}-${nextIdx}-${Date.now()}`);

      if (nextIdx === 0 && !suddenDeath) {
        setStartCountdownSec(Math.ceil(MATCH_START_COUNTDOWN_MS / 1000));
        setRoundPhase('countdown');
      } else {
        setStartCountdownSec(null);
        readingStartedAtRef.current = performance.now();
        setRoundPhase('reading');
      }
    },
    [clearAllTimers],
  );

  // 第1問開始前の5秒カウントダウンループ
  useEffect(() => {
    if (stage !== 'playing' || roundPhase !== 'countdown') return;

    const endAt = performance.now() + MATCH_START_COUNTDOWN_MS;
    let lastSec: number | null = null;
    let rafId = 0;

    const tick = () => {
      const remainingMs = endAt - performance.now();
      if (remainingMs <= 0) {
        setStartCountdownSec(null);
        readingOffsetMsRef.current = 0;
        readingStartedAtRef.current = performance.now();
        fullTextReachedAtRef.current = null;
        setRoundPhase('reading');
        return;
      }

      const leftSec = Math.max(1, Math.ceil(remainingMs / 1000));
      if (lastSec !== leftSec) {
        lastSec = leftSec;
        setStartCountdownSec(leftSec);
        soundManager.play('tick');
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [roundPhase, stage]);

  const isMatchDecided = useCallback(() => {
    const winTarget = activeWinScoreRef.current;
    const mistakeLimit = activeMaxMistakesRef.current;
    const myDq = mistakeLimit > 0 && myMistakesRef.current >= mistakeLimit;
    const cpuDq = mistakeLimit > 0 && cpuMistakesRef.current >= mistakeLimit;
    return (
      isSuddenDeathRef.current ||
      myDq ||
      cpuDq ||
      myScoreRef.current >= winTarget ||
      cpuScoreRef.current >= winTarget
    );
  }, []);

  const advanceToNextQuestion = useCallback(() => {
    if (nextRoundTimerRef.current !== null) {
      window.clearTimeout(nextRoundTimerRef.current);
      nextRoundTimerRef.current = null;
    }

    const qList = matchQuestionsRef.current;
    const currentIdx = questionIndexRef.current;
    const nextIdx = currentIdx + 1;

    if (isMatchDecided() || nextIdx >= qList.length) {
      setStage('finished');
      return;
    }

    startRound(qList, nextIdx, false, cpuSpeed);
  }, [cpuSpeed, isMatchDecided, startRound]);

  const finishRound = useCallback(
    (
      question: Question,
      winnerUid: string | null,
      outcomeText: string,
      revealFull: boolean,
    ) => {
      if (roundPhaseRef.current === 'answer_shown') return;

      if (cpuStepTimerRef.current !== null) {
        window.clearTimeout(cpuStepTimerRef.current);
        cpuStepTimerRef.current = null;
      }
      if (cpuResumeBuzzTimerRef.current !== null) {
        window.clearTimeout(cpuResumeBuzzTimerRef.current);
        cpuResumeBuzzTimerRef.current = null;
      }

      const fullLen = Array.from(question.question).length;
      setVisibleCharCount(fullLen);
      setThroughRemainingSec(null);
      setCharDeadlineAt(null);
      setRevealFullReading(revealFull);
      setRoundOutcomeText(outcomeText);
      setRoundPhase('answer_shown');

      const log: RoundLog = {
        questionId: question.id,
        buzzHistory: [...currentRoundBuzzesRef.current],
        winnerUid,
      };
      setRoundLogs((prev) => [...prev, log]);

      if (user) {
        const myBuzz = currentRoundBuzzesRef.current.find((b) => b.uid === user.uid);
        const outcome = myBuzz
          ? myBuzz.result
          : winnerUid !== null
            ? 'outbuzzed'
            : 'through';
        void recordUserAnswerAndStats({
          uid: user.uid,
          question,
          mode: 'pve',
          outcome,
          buzzCharIndex: myBuzz ? myBuzz.charIndex : null,
          wrongAnswer: myBuzz?.wrongAnswer,
        });
      }

      nextRoundTimerRef.current = window.setTimeout(() => {
        advanceToNextQuestion();
      }, ANSWER_DISPLAY_MS);
    },
    [advanceToNextQuestion, user],
  );

  /**
   * 先に押したプレイヤーが誤答・ロックされた後、止まった文字位置の続きから問題文を再開する
   */
  const resumeReadingAfterLock = useCallback(() => {
    const pausedChars = visibleCharCountRef.current;
    readingOffsetMsRef.current = pausedChars * QUESTION_CHAR_INTERVAL_MS;
    readingStartedAtRef.current = performance.now();
    fullTextReachedAtRef.current = null;
    setTypedPrefix('');
    setCharDeadlineAt(null);
    setRoundPhase('reading');
  }, []);

  /**
   * CPUの早押し＆1文字ずつパネル入力シミュレーション
   */
  const triggerCpuBuzz = useCallback(
    (question: Question) => {
      if (roundPhaseRef.current !== 'reading') return;
      if (cpuLockedRef.current) return;
      const plan = cpuPlanRef.current;
      if (!plan) return;

      soundManager.play('buzz');
      const buzzedAtChar = Math.max(1, visibleCharCountRef.current);
      currentBuzzCharRef.current = buzzedAtChar;
      setTypedPrefix('');
      setCharDeadlineAt(Date.now() + CHAR_TIME_LIMIT_MS);
      setRoundPhase('cpu_answering');

      let stepIdx = 0;
      let builtPrefix = '';

      const runNextCpuStep = () => {
        if (roundPhaseRef.current !== 'cpu_answering') return;
        const step = plan.steps[stepIdx];
        if (!step) return;

        if (step.isCorrect) {
          builtPrefix += step.tappedChar;
          setTypedPrefix(builtPrefix);
          setCharDeadlineAt(Date.now() + CHAR_TIME_LIMIT_MS);
          stepIdx += 1;

          if (stepIdx >= plan.steps.length) {
            soundManager.play('correct');
            const nextCpuScore = cpuScoreRef.current + CORRECT_SCORE;
            cpuScoreRef.current = nextCpuScore;
            setCpuScore(nextCpuScore);
            currentRoundBuzzesRef.current.push({
              uid: CPU_PLAYER_ID,
              charIndex: buzzedAtChar,
              result: 'correct',
            });
            persistMistakeSafe(question, 'outbuzzed', '押し負け');

            const godEval = evaluateGodBuzz(question, buzzedAtChar);
            const cpuLabel = CPU_SPEED_PROFILES[cpuSpeed].label;
            showTransientOverlay(
              {
                type: 'correct',
                label:
                  godEval.isGodBuzz && godEval.label
                    ? `⚡ ${cpuLabel}CPU ${godEval.label}！`
                    : `${cpuLabel}CPU 正解！`,
              },
              godEval.isGodBuzz ? 1050 : 750,
            );
            finishRound(
              question,
              CPU_PLAYER_ID,
              godEval.isGodBuzz && godEval.label
                ? `⚡${godEval.label}！ CPU（${cpuLabel}）が${buzzedAtChar}文字目で正解！（+${CORRECT_SCORE}pt）`
                : `CPU（${cpuLabel}）が${buzzedAtChar}文字目で正解！（+${CORRECT_SCORE}pt）`,
              true,
            );
            return;
          }

          soundManager.play('tap');
          cpuStepTimerRef.current = window.setTimeout(runNextCpuStep, plan.tapIntervalMs);
        } else {
          const wrongAnswer = `${builtPrefix}${step.tappedChar}`;
          soundManager.play('wrong');
          const nextCpuScore = Math.max(0, cpuScoreRef.current + PENALTY_SCORE);
          cpuScoreRef.current = nextCpuScore;
          setCpuScore(nextCpuScore);

          const nextCpuMistakes = cpuMistakesRef.current + 1;
          cpuMistakesRef.current = nextCpuMistakes;
          setCpuMistakes(nextCpuMistakes);

          setCpuLocked(true);
          cpuLockedRef.current = true;
          currentRoundBuzzesRef.current.push({
            uid: CPU_PLAYER_ID,
            charIndex: buzzedAtChar,
            result: 'wrong',
            wrongAnswer,
          });

          const mistakeLimit = activeMaxMistakesRef.current;
          const cpuDisqualified = mistakeLimit > 0 && nextCpuMistakes >= mistakeLimit;
          const cpuLabel = CPU_SPEED_PROFILES[cpuSpeed].label;

          showTransientOverlay(
            {
              type: 'wrong',
              label: cpuDisqualified
                ? `CPU ${nextCpuMistakes}ミスで失格！`
                : `CPU 誤答（${wrongAnswer}）`,
            },
            850,
          );

          if (cpuDisqualified) {
            finishRound(
              question,
              user?.uid ?? null,
              `CPU（${cpuLabel}）が ${nextCpuMistakes} 回目のミスで失格！（試合終了）`,
              false,
            );
          } else if (myLockedRef.current) {
            finishRound(question, null, '両者お手つき（解答権なし）', false);
          } else {
            cpuStepTimerRef.current = window.setTimeout(() => {
              resumeReadingAfterLock();
            }, 650);
          }
        }
      };

      cpuStepTimerRef.current = window.setTimeout(runNextCpuStep, plan.tapIntervalMs);
    },
    [
      cpuSpeed,
      finishRound,
      persistMistakeSafe,
      resumeReadingAfterLock,
      showTransientOverlay,
      user?.uid,
    ],
  );

  // 問題文1文字流しループ（readingフェーズ中のみ稼働）
  useEffect(() => {
    if (stage !== 'playing' || roundPhase !== 'reading' || !currentQuestion) return;

    const totalChars = Array.from(currentQuestion.question).length;
    const plan = cpuPlanRef.current;

    // すでに再開時点でCPU反応文字数を超えていた場合、レベルごとの間を置いてCPUが押す
    if (
      plan &&
      !cpuLockedRef.current &&
      visibleCharCountRef.current >= plan.buzzCharIndex
    ) {
      cpuResumeBuzzTimerRef.current = window.setTimeout(() => {
        triggerCpuBuzz(currentQuestion);
      }, plan.resumeDelayMs);
    }

    let rafId = 0;
    const tick = () => {
      if (roundPhaseRef.current !== 'reading') return;

      const now = performance.now();
      const elapsedMs = readingOffsetMsRef.current + (now - readingStartedAtRef.current);
      const nextCount = Math.min(totalChars, Math.floor(elapsedMs / QUESTION_CHAR_INTERVAL_MS));

      if (nextCount !== visibleCharCountRef.current) {
        visibleCharCountRef.current = nextCount;
        setVisibleCharCount(nextCount);
      }

      if (nextCount >= totalChars) {
        if (fullTextReachedAtRef.current === null) {
          fullTextReachedAtRef.current = now;
        }
        const waitElapsed = now - fullTextReachedAtRef.current;
        const leftSec = Math.max(0, (WAIT_AFTER_FULL_TEXT_MS - waitElapsed) / 1000);
        setThroughRemainingSec(leftSec);

        // 全文表示後の追加思考時間（医学生など）を経過したらCPUが押す
        if (
          plan &&
          !cpuLockedRef.current &&
          cpuResumeBuzzTimerRef.current === null &&
          nextCount >= plan.buzzCharIndex &&
          waitElapsed >= plan.postFullTextDelayMs
        ) {
          triggerCpuBuzz(currentQuestion);
          return;
        }

        if (waitElapsed >= WAIT_AFTER_FULL_TEXT_MS) {
          soundManager.play('wrong');
          showTransientOverlay({ type: 'through', label: 'スルー' }, 700);
          finishRound(currentQuestion, null, 'スルー（解答なし）', false);
          return;
        }
      } else if (
        plan &&
        !cpuLockedRef.current &&
        cpuResumeBuzzTimerRef.current === null &&
        nextCount >= plan.buzzCharIndex
      ) {
        // 問題文の途中で目標文字位置に到達したら早押し（研修医・教授）
        triggerCpuBuzz(currentQuestion);
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      if (cpuResumeBuzzTimerRef.current !== null) {
        window.clearTimeout(cpuResumeBuzzTimerRef.current);
        cpuResumeBuzzTimerRef.current = null;
      }
    };
  }, [stage, roundPhase, currentQuestion, finishRound, showTransientOverlay, triggerCpuBuzz]);

  // 自分の早押しボタン押下
  const handleMyBuzz = useCallback(() => {
    if (roundPhaseRef.current !== 'reading') return;
    if (myLockedRef.current || !currentQuestion) return;

    soundManager.unlock();
    soundManager.play('buzz');

    if (cpuResumeBuzzTimerRef.current !== null) {
      window.clearTimeout(cpuResumeBuzzTimerRef.current);
      cpuResumeBuzzTimerRef.current = null;
    }

    const buzzedAtChar = Math.max(1, visibleCharCountRef.current);
    currentBuzzCharRef.current = buzzedAtChar;
    setTypedPrefix('');
    setCharDeadlineAt(Date.now() + CHAR_TIME_LIMIT_MS);
    setPanelSeed(`${currentQuestion.id}-my-${Date.now()}`);
    setRoundPhase('my_answering');
  }, [currentQuestion]);

  // 自分の誤答・時間切れ処理（下限0pt＆ミス数加算・失格判定）
  const handleMyFailure = useCallback(
    (reason: 'wrong' | 'timeout', wrongAnswer: string) => {
      if (!currentQuestion || roundPhaseRef.current !== 'my_answering' || !user) return;

      soundManager.play('wrong');
      const nextMyScore = Math.max(0, myScoreRef.current + PENALTY_SCORE);
      myScoreRef.current = nextMyScore;
      setMyScore(nextMyScore);

      const nextMyMistakes = myMistakesRef.current + 1;
      myMistakesRef.current = nextMyMistakes;
      setMyMistakes(nextMyMistakes);

      setMyLocked(true);
      myLockedRef.current = true;
      setCharDeadlineAt(null);

      currentRoundBuzzesRef.current.push({
        uid: user.uid,
        charIndex: currentBuzzCharRef.current,
        result: reason,
        wrongAnswer: reason === 'wrong' ? wrongAnswer : undefined,
      });

      persistMistakeSafe(
        currentQuestion,
        reason,
        reason === 'wrong' ? wrongAnswer : '時間切れ',
      );

      const mistakeLimit = activeMaxMistakesRef.current;
      const myDisqualified = mistakeLimit > 0 && nextMyMistakes >= mistakeLimit;

      showTransientOverlay(
        {
          type: reason,
          label: myDisqualified
            ? `${nextMyMistakes}回ミスで失格！`
            : reason === 'timeout'
              ? '時間切れ！'
              : `不正解（${wrongAnswer}）`,
        },
        850,
      );

      if (myDisqualified) {
        const nickname = profile?.nickname ?? 'あなた';
        finishRound(
          currentQuestion,
          CPU_PLAYER_ID,
          `${nickname} が ${nextMyMistakes} 回目のミスで失格！（試合終了）`,
          false,
        );
      } else if (cpuLockedRef.current) {
        finishRound(currentQuestion, null, '両者お手つき（解答権なし）', false);
      } else {
        cpuStepTimerRef.current = window.setTimeout(() => {
          resumeReadingAfterLock();
        }, 650);
      }
    },
    [
      currentQuestion,
      finishRound,
      persistMistakeSafe,
      profile?.nickname,
      resumeReadingAfterLock,
      showTransientOverlay,
      user,
    ],
  );

  // 自分の文字パネルタップ
  const handleTapPanel = useCallback(
    (char: string, expectedCharIndex: number) => {
      if (!currentQuestion || !user || roundPhaseRef.current !== 'my_answering') return;
      if (Array.from(typedPrefix).length !== expectedCharIndex) return;

      const evalRes = evaluatePanelInput(currentQuestion, typedPrefix, char);
      if (evalRes.status === 'continue') {
        soundManager.play('tap');
        setTypedPrefix(evalRes.nextPrefix);
        setCharDeadlineAt(Date.now() + CHAR_TIME_LIMIT_MS);
        return;
      }

      if (evalRes.status === 'correct') {
        soundManager.play('correct');
        setTypedPrefix(currentQuestion.answerReading);
        setCharDeadlineAt(null);
        const nextMyScore = myScoreRef.current + CORRECT_SCORE;
        myScoreRef.current = nextMyScore;
        setMyScore(nextMyScore);

        const buzzChar = currentBuzzCharRef.current;
        currentRoundBuzzesRef.current.push({
          uid: user.uid,
          charIndex: buzzChar,
          result: 'correct',
        });

        const godEval = evaluateGodBuzz(currentQuestion, buzzChar);
        const nickname = profile?.nickname ?? 'あなた';
        showTransientOverlay(
          {
            type: 'correct',
            label:
              godEval.isGodBuzz && godEval.label
                ? `⚡ ${godEval.label}！ +${CORRECT_SCORE}pt`
                : `正解！ +${CORRECT_SCORE}pt`,
          },
          godEval.isGodBuzz ? 1150 : 750,
        );
        finishRound(
          currentQuestion,
          user.uid,
          godEval.isGodBuzz && godEval.label
            ? `⚡${godEval.label}！ ${nickname} が${buzzChar}文字目で正解！（+${CORRECT_SCORE}pt）`
            : `${nickname} が${buzzChar}文字目で正解！（+${CORRECT_SCORE}pt）`,
          true,
        );
        return;
      }

      handleMyFailure('wrong', evalRes.wrongAnswer);
    },
    [
      currentQuestion,
      finishRound,
      handleMyFailure,
      profile?.nickname,
      showTransientOverlay,
      typedPrefix,
      user,
    ],
  );

  const handleMyTimeout = useCallback(() => {
    handleMyFailure('timeout', '時間切れ');
  }, [handleMyFailure]);

  const launchMatch = useCallback(
    (params: {
      category: string;
      speed: CpuSpeedId;
      winScore: number;
      maxMistakes: number;
    }) => {
      soundManager.unlock();
      const categoryFilter = params.category === 'ALL' ? [] : [params.category];
      const filteredCount =
        params.category === 'ALL'
          ? questions.length
          : questions.filter((q) => q.category === params.category).length;
      if (filteredCount === 0) return false;

      const picked = selectQuestionsForMatch(questions, categoryFilter, filteredCount, 0);
      if (picked.length === 0) return false;

      ratingAppliedForMatchRef.current = false;
      setRatingResult(null);
      setMatchQuestions(picked);
      matchQuestionsRef.current = picked;

      setActiveWinScore(params.winScore);
      activeWinScoreRef.current = params.winScore;
      setActiveMaxMistakes(params.maxMistakes);
      activeMaxMistakesRef.current = params.maxMistakes;

      myScoreRef.current = 0;
      cpuScoreRef.current = 0;
      myMistakesRef.current = 0;
      cpuMistakesRef.current = 0;
      setMyScore(0);
      setCpuScore(0);
      setMyMistakes(0);
      setCpuMistakes(0);
      setRoundLogs([]);
      setStage('playing');
      startRound(picked, 0, false, params.speed);
      return true;
    },
    [questions, startRound],
  );

  // 試合開始（セットアップまたは再戦から呼ばれる）
  const startMatch = useCallback(() => {
    if (requestedWinScore === null || requestedMaxMistakes === null) return;
    launchMatch({
      category: selectedCategory,
      speed: cpuSpeed,
      winScore: requestedWinScore,
      maxMistakes: requestedMaxMistakes,
    });
  }, [cpuSpeed, launchMatch, requestedMaxMistakes, requestedWinScore, selectedCategory]);

  // ランダムマッチ30秒タイムアウトからの自動開始（研修医レベル・レート戦）
  const isPendingAutoStart =
    Boolean(autoStartState?.autoStartFromMatchmaking) &&
    !autoStartHandledRef.current &&
    stage === 'setup';

  useEffect(() => {
    if (!autoStartState?.autoStartFromMatchmaking) return;
    if (autoStartHandledRef.current) return;
    if (!user || !profile || questionsLoading) return;

    autoStartHandledRef.current = true;
    const targetSpeed: CpuSpeedId = autoStartState.cpuSpeed ?? 'normal';
    const targetCategory = autoStartState.category ?? 'ALL';
    const targetWinScore = autoStartState.winScore ?? DEFAULT_WIN_SCORE;
    const targetMaxMistakes = autoStartState.maxMistakes ?? DEFAULT_MAX_MISTAKES;

    setSelectedCategory(targetCategory);
    setCpuSpeed(targetSpeed);
    setWinScoreMode('preset');
    setPresetWinScore(targetWinScore);
    setMaxMistakesMode('preset');
    setPresetMaxMistakes(targetMaxMistakes);
    setStartedFromMatchmaking(true);

    // ルートstateを消してリロード時の再発動を防ぐ
    navigate('/pve', { replace: true, state: null });

    if (questions.length > 0) {
      launchMatch({
        category: targetCategory,
        speed: targetSpeed,
        winScore: targetWinScore,
        maxMistakes: targetMaxMistakes,
      });
    }
  }, [
    autoStartState,
    launchMatch,
    navigate,
    profile,
    questions.length,
    questionsLoading,
    user,
  ]);

  const adjustCustomWinScore = (delta: number) => {
    const base = parsedCustomWinScore ?? DEFAULT_WIN_SCORE;
    const next = Math.min(MAX_WIN_SCORE, Math.max(MIN_WIN_SCORE, base + delta));
    setCustomWinScoreInput(String(next));
  };

  const adjustCustomMaxMistakes = (delta: number) => {
    const base = parsedCustomMaxMistakes ?? DEFAULT_MAX_MISTAKES;
    const next = Math.min(MAX_MAX_MISTAKES, Math.max(1, base + delta));
    setCustomMaxMistakesInput(String(next));
  };

  const questionsMap = useMemo(() => {
    const map = new Map<string, Question>();
    for (const q of matchQuestions) {
      map.set(q.id, q);
    }
    return map;
  }, [matchQuestions]);

  if (!user || !profile) return null;

  if (isPendingAutoStart) {
    return (
      <AppFrame bodyClassName="items-center justify-center p-6 text-center">
        <div className="h-9 w-9 animate-spin rounded-full border-4 border-brand-200 border-t-brand-600" />
        <p className="mt-3 text-xs font-bold text-slate-600">
          CPU（{CPU_SPEED_PROFILES[autoStartState?.cpuSpeed ?? 'normal'].label}・レート戦）との対戦を準備中...
        </p>
      </AppFrame>
    );
  }

  const cpuName = `CPU（${cpuProfile.label}）`;
  const activeRuleLabel = formatRuleLabel(activeWinScore, activeMaxMistakes);

  // ===== 1. セットアップ画面 =====
  if (stage === 'setup') {
    const filteredCount =
      selectedCategory === 'ALL'
        ? questions.length
        : questions.filter((q) => q.category === selectedCategory).length;

    const header = (
      <header className="sticky top-0 z-10 flex items-center justify-between bg-brand-600 px-3.5 py-3 text-white shadow-sm">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="quiz-tap rounded-lg bg-white/15 px-2.5 py-1.5 text-xs font-bold text-white active:bg-white/25"
        >
          ← ホーム
        </button>
        <h1 className="text-base font-black">ひとりで練習（PvE）</h1>
        <MuteToggleButton className="bg-white/15 text-white active:bg-white/25" />
      </header>
    );

    return (
      <AppFrame header={header} bodyClassName="gap-4 p-4 pb-6">
        <section className="rounded-2xl bg-white p-4 shadow-card">
          <p className="text-xs font-bold text-slate-500">出題ジャンル</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedCategory('ALL')}
              className={`quiz-tap rounded-xl px-3 py-2 text-xs font-black transition ${
                selectedCategory === 'ALL'
                  ? 'bg-brand-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              全科目（{questions.length}）
            </button>
            {categories.map((cat) => {
              const count = questions.filter((q) => q.category === cat).length;
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`quiz-tap rounded-xl px-3 py-2 text-xs font-bold transition ${
                    active
                      ? 'bg-brand-600 text-white shadow-sm'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {cat}（{count}）
                </button>
              );
            })}
          </div>
        </section>

        <section className="rounded-2xl bg-white p-4 shadow-card">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-slate-500">CPUレベル</p>
            <span className="text-[10px] font-bold text-amber-700">
              研修医・教授はランク＆レート集計対象
            </span>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {CPU_SPEED_LIST.map((item) => {
              const active = cpuSpeed === item.id;
              const style = CPU_LEVEL_STYLE[item.id];
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setCpuSpeed(item.id)}
                  className={`quiz-tap flex flex-col items-center justify-center rounded-xl border-2 px-1.5 py-3 text-center transition ${
                    active
                      ? style.active
                      : 'border-slate-200 bg-slate-50 text-slate-600'
                  }`}
                >
                  <span
                    className={`rounded-full px-2 py-0.5 text-[9px] font-black ${
                      active ? style.badge : 'bg-slate-200 text-slate-500'
                    }`}
                  >
                    {style.tag}
                  </span>
                  <span className="mt-1.5 text-sm font-black leading-tight">{item.label}</span>
                  <span className="mt-0.5 text-[10px] font-bold tabular-nums opacity-70">
                    {item.rated ? `想定 R${item.virtualRating}` : 'レート変動なし'}
                  </span>
                  <span className="mt-1 text-[10px] font-bold leading-tight opacity-75">
                    {item.subtitle}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 勝利ルール（先取点＆失格ミス数） */}
        <section className="rounded-2xl bg-white p-4 shadow-card">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-slate-500">先取点（勝利スコア）</p>
            <span className="text-[10px] font-bold text-slate-400">正解 +{CORRECT_SCORE}pt</span>
          </div>
          <div className="mt-2 grid grid-cols-4 gap-2">
            {WIN_SCORE_PRESETS.map((scoreVal) => {
              const active = winScoreMode === 'preset' && presetWinScore === scoreVal;
              return (
                <button
                  key={scoreVal}
                  type="button"
                  onClick={() => {
                    setWinScoreMode('preset');
                    setPresetWinScore(scoreVal);
                  }}
                  className={`quiz-tap rounded-xl border-2 py-2.5 text-xs font-black tabular-nums transition ${
                    active
                      ? 'border-brand-500 bg-brand-50 text-brand-700'
                      : 'border-slate-200 bg-slate-50 text-slate-600'
                  }`}
                >
                  {scoreVal}pt
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setWinScoreMode('custom')}
              className={`quiz-tap rounded-xl border-2 py-2.5 text-xs font-black transition ${
                winScoreMode === 'custom'
                  ? 'border-brand-500 bg-brand-50 text-brand-700'
                  : 'border-slate-200 bg-slate-50 text-slate-600'
              }`}
            >
              任意
            </button>
          </div>

          {winScoreMode === 'custom' && (
            <div className="mt-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="pve-custom-win-score"
                  className="text-xs font-bold text-slate-600"
                >
                  先取点（{MIN_WIN_SCORE}〜{MAX_WIN_SCORE}pt）
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="先取点を10減らす"
                    onClick={() => adjustCustomWinScore(-10)}
                    className="quiz-tap flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-sm font-black text-slate-700 active:bg-slate-100"
                  >
                    −10
                  </button>
                  <input
                    id="pve-custom-win-score"
                    type="number"
                    inputMode="numeric"
                    min={MIN_WIN_SCORE}
                    max={MAX_WIN_SCORE}
                    step={10}
                    value={customWinScoreInput}
                    onChange={(e) => setCustomWinScoreInput(e.target.value)}
                    className="w-16 rounded-lg border border-slate-300 bg-white py-1.5 text-center text-sm font-black text-slate-800 tabular-nums focus:border-brand-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    aria-label="先取点を10増やす"
                    onClick={() => adjustCustomWinScore(10)}
                    className="quiz-tap flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-sm font-black text-slate-700 active:bg-slate-100"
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
          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3.5">
            <p className="text-xs font-bold text-slate-500">失格ミス数</p>
            <span className="text-[10px] font-bold text-slate-400">誤答・時間切れで加算</span>
          </div>
          <div className="mt-2 grid grid-cols-4 gap-2">
            {MAX_MISTAKES_PRESETS.map((limitVal) => {
              const active = maxMistakesMode === 'preset' && presetMaxMistakes === limitVal;
              return (
                <button
                  key={limitVal}
                  type="button"
                  onClick={() => {
                    setMaxMistakesMode('preset');
                    setPresetMaxMistakes(limitVal);
                  }}
                  className={`quiz-tap rounded-xl border-2 py-2.5 text-xs font-black tabular-nums transition ${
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
              onClick={() => setMaxMistakesMode('custom')}
              className={`quiz-tap rounded-xl border-2 py-2.5 text-xs font-black transition ${
                maxMistakesMode === 'custom'
                  ? 'border-rose-500 bg-rose-50 text-rose-700'
                  : 'border-slate-200 bg-slate-50 text-slate-600'
              }`}
            >
              任意
            </button>
          </div>

          {maxMistakesMode === 'custom' && (
            <div className="mt-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="pve-custom-max-mistakes"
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
                    id="pve-custom-max-mistakes"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={MAX_MAX_MISTAKES}
                    value={customMaxMistakesInput}
                    onChange={(e) => setCustomMaxMistakesInput(e.target.value)}
                    className="w-16 rounded-lg border border-slate-300 bg-white py-1.5 text-center text-sm font-black text-slate-800 tabular-nums focus:border-brand-500 focus:outline-none"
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

          {requestedWinScore !== null &&
            filteredCount > 0 &&
            filteredCount * CORRECT_SCORE < requestedWinScore && (
              <p className="mt-2.5 text-[11px] font-medium text-amber-700">
                ※ 選択ジャンルの収録数は {filteredCount} 問のため、全問消化時点のスコアで決着します。
              </p>
            )}
        </section>

        <button
          type="button"
          disabled={
            questionsLoading ||
            filteredCount === 0 ||
            requestedWinScore === null ||
            requestedMaxMistakes === null
          }
          onClick={() => {
            setStartedFromMatchmaking(false);
            startMatch();
          }}
          className="quiz-tap mt-auto rounded-2xl bg-amber-400 py-4 text-lg font-black text-amber-950 shadow-buzzer transition active:translate-y-0.5 disabled:opacity-50"
        >
          {questionsLoading ? '問題データ読み込み中...' : '対戦スタート！'}
        </button>
      </AppFrame>
    );
  }

  // ===== 2. リザルト画面 =====
  if (stage === 'finished') {
    const resolved = resolvePveOutcome(
      user.uid,
      myScore,
      cpuScore,
      myMistakes,
      cpuMistakes,
      activeWinScore,
      activeMaxMistakes,
      isSuddenDeath,
      roundLogs,
    );

    const header = (
      <header className="sticky top-0 z-10 flex items-center justify-between bg-brand-600 px-4 py-3 text-white shadow-sm">
        <h1 className="text-base font-black">
          {cpuProfile.rated ? '対戦結果（PvE・レート戦）' : '対戦結果（PvE）'}
        </h1>
        <MuteToggleButton className="bg-white/15 text-white active:bg-white/25" />
      </header>
    );

    return (
      <AppFrame header={header}>
        <ResultSummary
          modeLabel={
            startedFromMatchmaking
              ? `ランダムマッチ・${cpuName}・${activeRuleLabel}${cpuProfile.rated ? `（R${cpuProfile.virtualRating}）` : ''}`
              : `ひとりで練習・${cpuName}・${activeRuleLabel}${cpuProfile.rated ? `（R${cpuProfile.virtualRating}）` : ''}`
          }
          headline={resolved.headline}
          subHeadline={resolved.subHeadline}
          outcomeType={resolved.outcomeType}
          currentStreak={ratingResult?.currentStreak}
          players={[
            {
              uid: user.uid,
              nickname: profile.nickname,
              iconId: profile.iconId,
              score: myScore,
              isMe: true,
              ratingBefore: ratingResult?.ratingBefore,
              ratingDelta: ratingResult?.ratingDelta,
            },
            {
              uid: CPU_PLAYER_ID,
              nickname: cpuName,
              iconId: CPU_ICON_ID,
              score: cpuScore,
              isCpu: true,
            },
          ]}
          roundLogs={roundLogs}
          questionsMap={questionsMap}
          myUid={user.uid}
          rematchLabel="もう一度対戦"
          onRematch={startMatch}
          onGoHome={() => navigate('/')}
        />
      </AppFrame>
    );
  }

  // ===== 3. 対戦画面（1画面固定・スクロール不要） =====
  const myDisqualified = activeMaxMistakes > 0 && myMistakes >= activeMaxMistakes;
  const cpuDisqualified = activeMaxMistakes > 0 && cpuMistakes >= activeMaxMistakes;

  const displayPlayers: DisplayPlayer[] = [
    {
      uid: user.uid,
      nickname: profile.nickname,
      iconId: profile.iconId,
      score: myScore,
      rating: cpuProfile.rated ? profile.rating : undefined,
      mistakes: myMistakes,
      maxMistakes: activeMaxMistakes,
      isDisqualified: myDisqualified,
      isMe: true,
      isBuzzed: roundPhase === 'my_answering',
      isLocked: myLocked,
    },
    {
      uid: CPU_PLAYER_ID,
      nickname: cpuName,
      iconId: CPU_ICON_ID,
      score: cpuScore,
      rating: cpuProfile.rated ? cpuProfile.virtualRating : undefined,
      mistakes: cpuMistakes,
      maxMistakes: activeMaxMistakes,
      isDisqualified: cpuDisqualified,
      isCpu: true,
      isBuzzed: roundPhase === 'cpu_answering',
      isLocked: cpuLocked,
    },
  ];

  const isCountingDown = roundPhase === 'countdown' && startCountdownSec !== null;

  const buzzerMode: BuzzerPanelMode = isCountingDown
    ? 'locked'
    : roundPhase === 'my_answering'
      ? 'my_answering'
      : roundPhase === 'cpu_answering'
        ? 'other_answering'
        : roundPhase === 'answer_shown'
          ? 'answer_shown'
          : myLocked || myDisqualified
            ? 'locked'
            : 'ready';

  const isLastRound =
    isSuddenDeath ||
    myDisqualified ||
    cpuDisqualified ||
    myScore >= activeWinScore ||
    cpuScore >= activeWinScore ||
    questionIndex + 1 >= matchQuestions.length;

  const header = (
    <header className="flex shrink-0 items-center justify-between bg-brand-600 px-3 py-2 text-white">
      <button
        type="button"
        onClick={() => {
          clearAllTimers();
          setStartCountdownSec(null);
          setStartedFromMatchmaking(false);
          setStage('setup');
        }}
        className="quiz-tap rounded-lg bg-white/15 px-2.5 py-1 text-xs font-bold text-white active:bg-white/25"
      >
        終了
      </button>
      <span className="truncate px-2 text-xs font-black tracking-wide">
        {startedFromMatchmaking
          ? `ランダムマッチ（${cpuProfile.label}CPU）`
          : cpuProfile.rated
            ? `ひとりで対戦（${cpuProfile.label}）`
            : 'ひとりで練習（医学生）'}
      </span>
      <MuteToggleButton className="h-8 w-8 bg-white/15 text-white active:bg-white/25" />
    </header>
  );

  return (
    <AppFrame header={header} lockViewport bodyClassName="justify-between overflow-hidden">
      <PlayerBar players={displayPlayers} mode="1v1" />

      <div className="relative flex min-h-0 flex-1 flex-col px-3 py-2">
        {currentQuestion && (
          <QuestionCard
            question={currentQuestion}
            questionNumber={questionIndex + 1}
            ruleLabel={activeRuleLabel}
            isSuddenDeath={isSuddenDeath}
            visibleCharCount={visibleCharCount}
            isPausedByBuzz={roundPhase === 'my_answering' || roundPhase === 'cpu_answering'}
            showAnswer={roundPhase === 'answer_shown'}
            roundOutcomeText={roundOutcomeText}
            overlay={overlay}
            throughRemainingSec={throughRemainingSec}
          />
        )}

        {isCountingDown && (
          <div className="pointer-events-none absolute inset-2 flex flex-col items-center justify-center rounded-2xl bg-slate-900/75 text-white backdrop-blur-[2px]">
            <p className="text-xs font-bold tracking-widest text-amber-300">READY...</p>
            <p className="mt-1 text-7xl font-black tabular-nums drop-shadow">
              {startCountdownSec}
            </p>
            <p className="mt-2 text-xs font-bold text-slate-200">
              {activeRuleLabel}・第1問スタート！
            </p>
          </div>
        )}
      </div>

      <div className="shrink-0 px-3 pb-2.5">
        {currentQuestion && (
          <BuzzerAndPanel
            mode={buzzerMode}
            question={currentQuestion}
            activeAnswererName={cpuName}
            typedPrefix={typedPrefix}
            charDeadlineAt={charDeadlineAt}
            revealFullReading={revealFullReading}
            panelSeed={panelSeed}
            lockedTitle={isCountingDown ? 'まもなく開始！' : undefined}
            lockedSubtitle={
              isCountingDown
                ? `あと ${startCountdownSec} 秒で第1問がスタートします`
                : undefined
            }
            lockedTone="neutral"
            onBuzz={handleMyBuzz}
            onTapChar={handleTapPanel}
            onCharTimeout={handleMyTimeout}
            onSkipToNext={advanceToNextQuestion}
            nextButtonLabel={isLastRound ? '結果を見る' : '次の問題へ'}
          />
        )}
      </div>
    </AppFrame>
  );
};
