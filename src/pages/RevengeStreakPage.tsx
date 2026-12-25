import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  BuzzerAndPanel,
  type BuzzerPanelMode,
} from '../components/game/BuzzerAndPanel';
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
  CHAR_TIME_LIMIT_MS,
  CORRECT_SCORE,
  QUESTION_CHAR_INTERVAL_MS,
  WAIT_AFTER_FULL_TEXT_MS,
} from '../lib/gameConfig';
import {
  recordMistake,
  setMistakeMastered,
  subscribeMistakes,
} from '../lib/mistakes';
import { evaluateGodBuzz, evaluatePanelInput } from '../lib/panelGenerator';
import { soundManager } from '../lib/soundManager';
import type { BuzzLogEntry, MistakeRecord, Question, RoundLog } from '../types/quiz';

type RevengeStage = 'setup' | 'playing' | 'finished';
type RoundPhase = 'countdown' | 'reading' | 'my_answering' | 'answer_shown';

const REVENGE_BATCH_SIZE = 5;
const REVENGE_COUNTDOWN_MS = 3000;

interface JoinedMistakeItem {
  record: MistakeRecord;
  question: Question;
}

function shuffleQuestions<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export const RevengeStreakPage: React.FC = () => {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialCategory = searchParams.get('category') ?? 'ALL';
  const shouldAutoStart = searchParams.get('autostart') === '1';

  const { questions, loading: questionsLoading } = useQuestions(true);

  // 間違い履歴の購読
  const [records, setRecords] = useState<MistakeRecord[]>([]);
  const [mistakesLoading, setMistakesLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // セットアップ設定
  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategory);
  const [includeMastered, setIncludeMastered] = useState<boolean>(false);

  // 連戦ステート
  const [stage, setStage] = useState<RevengeStage>('setup');
  const [matchQuestions, setMatchQuestions] = useState<Question[]>([]);
  const [questionIndex, setQuestionIndex] = useState<number>(0);
  const [myScore, setMyScore] = useState<number>(0);
  const [masteredInSessionCount, setMasteredInSessionCount] = useState<number>(0);
  const [roundLogs, setRoundLogs] = useState<RoundLog[]>([]);

  // 1問ごとのステート
  const [roundPhase, setRoundPhase] = useState<RoundPhase>('reading');
  const [startCountdownSec, setStartCountdownSec] = useState<number | null>(null);
  const [visibleCharCount, setVisibleCharCount] = useState<number>(0);
  const [throughRemainingSec, setThroughRemainingSec] = useState<number | null>(null);
  const [typedPrefix, setTypedPrefix] = useState<string>('');
  const [charDeadlineAt, setCharDeadlineAt] = useState<number | null>(null);
  const [revealFullReading, setRevealFullReading] = useState<boolean>(false);
  const [roundOutcomeText, setRoundOutcomeText] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<QuestionFeedbackOverlay>(null);
  const [panelSeed, setPanelSeed] = useState<string>('revenge-init');

  // Ref群
  const autoStartConsumedRef = useRef<boolean>(false);
  const readingStartedAtRef = useRef<number>(0);
  const fullTextReachedAtRef = useRef<number | null>(null);
  const currentBuzzCharRef = useRef<number>(0);
  const currentRoundBuzzesRef = useRef<BuzzLogEntry[]>([]);
  const roundPhaseRef = useRef<RoundPhase>('reading');
  const visibleCharCountRef = useRef<number>(0);
  const matchQuestionsRef = useRef<Question[]>([]);
  const questionIndexRef = useRef<number>(0);
  const overlayTimerRef = useRef<number | null>(null);

  roundPhaseRef.current = roundPhase;
  visibleCharCountRef.current = visibleCharCount;
  matchQuestionsRef.current = matchQuestions;
  questionIndexRef.current = questionIndex;

  useEffect(() => {
    if (!user) return;
    setMistakesLoading(true);
    setLoadError(null);
    const unsubscribe = subscribeMistakes(
      user.uid,
      (list) => {
        setRecords(list);
        setMistakesLoading(false);
      },
      () => {
        setLoadError('間違い履歴の読み込みに失敗しました。通信状況をご確認ください。');
        setMistakesLoading(false);
      },
    );
    return unsubscribe;
  }, [user]);

  useEffect(() => {
    return () => {
      if (overlayTimerRef.current !== null) {
        window.clearTimeout(overlayTimerRef.current);
      }
    };
  }, []);

  const allQuestionsMap = useMemo(() => {
    const map = new Map<string, Question>();
    for (const q of questions) {
      map.set(q.id, q);
    }
    return map;
  }, [questions]);

  const validItems = useMemo<JoinedMistakeItem[]>(() => {
    const joined: JoinedMistakeItem[] = [];
    for (const record of records) {
      const q = allQuestionsMap.get(record.questionId);
      if (!q) continue;
      joined.push({ record, question: q });
    }
    return joined;
  }, [records, allQuestionsMap]);

  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    for (const item of validItems) {
      set.add(item.question.category);
    }
    return Array.from(set);
  }, [validItems]);

  useEffect(() => {
    if (selectedCategory !== 'ALL' && !availableCategories.includes(selectedCategory)) {
      setSelectedCategory('ALL');
    }
  }, [availableCategories, selectedCategory]);

  const candidateItems = useMemo(() => {
    const byCategory =
      selectedCategory === 'ALL'
        ? validItems
        : validItems.filter((item) => item.question.category === selectedCategory);
    const unmastered = byCategory.filter((item) => !item.record.isMastered);
    if (!includeMastered && unmastered.length > 0) {
      return unmastered;
    }
    return byCategory;
  }, [includeMastered, selectedCategory, validItems]);

  const unmasteredInCategoryCount = useMemo(() => {
    return validItems.filter(
      (item) =>
        !item.record.isMastered &&
        (selectedCategory === 'ALL' || item.question.category === selectedCategory),
    ).length;
  }, [selectedCategory, validItems]);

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

  const startRound = useCallback((qList: Question[], nextIdx: number) => {
    const targetQuestion = qList[nextIdx];
    if (!targetQuestion) {
      setStage('finished');
      return;
    }

    currentRoundBuzzesRef.current = [];
    currentBuzzCharRef.current = 0;
    fullTextReachedAtRef.current = null;

    setQuestionIndex(nextIdx);
    setVisibleCharCount(0);
    visibleCharCountRef.current = 0;
    setThroughRemainingSec(null);
    setTypedPrefix('');
    setCharDeadlineAt(null);
    setRevealFullReading(false);
    setRoundOutcomeText(null);
    setOverlay(null);
    setPanelSeed(`revenge-${targetQuestion.id}-${nextIdx}-${Date.now()}`);

    if (nextIdx === 0) {
      setStartCountdownSec(Math.ceil(REVENGE_COUNTDOWN_MS / 1000));
      setRoundPhase('countdown');
    } else {
      setStartCountdownSec(null);
      readingStartedAtRef.current = performance.now();
      setRoundPhase('reading');
    }
  }, []);

  const startRevengeMatch = useCallback(
    (poolOverride?: readonly JoinedMistakeItem[]) => {
      const source = poolOverride ?? candidateItems;
      if (source.length === 0) return;

      soundManager.unlock();
      const picked = shuffleQuestions(source)
        .slice(0, REVENGE_BATCH_SIZE)
        .map((item) => item.question);

      setMatchQuestions(picked);
      matchQuestionsRef.current = picked;
      setMyScore(0);
      setMasteredInSessionCount(0);
      setRoundLogs([]);
      setStage('playing');
      startRound(picked, 0);
    },
    [candidateItems, startRound],
  );

  // 間違い履歴画面からワンタップ遷移（?autostart=1）された場合は読み込み完了後に自動開始
  const isInitialLoading = mistakesLoading || (questionsLoading && questions.length === 0);
  useEffect(() => {
    if (!shouldAutoStart || autoStartConsumedRef.current) return;
    if (isInitialLoading || stage !== 'setup') return;
    autoStartConsumedRef.current = true;
    if (candidateItems.length > 0) {
      startRevengeMatch(candidateItems);
    }
  }, [candidateItems, isInitialLoading, shouldAutoStart, stage, startRevengeMatch]);

  // 開始前3秒カウントダウン
  useEffect(() => {
    if (stage !== 'playing' || roundPhase !== 'countdown') return;

    const endAt = performance.now() + REVENGE_COUNTDOWN_MS;
    let lastSec: number | null = null;
    let rafId = 0;

    const tick = () => {
      const remainingMs = endAt - performance.now();
      if (remainingMs <= 0) {
        setStartCountdownSec(null);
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

  const finishRound = useCallback(
    (
      question: Question,
      winnerUid: string | null,
      outcomeText: string,
      revealFull: boolean,
    ) => {
      if (roundPhaseRef.current === 'answer_shown') return;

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
        const outcome = myBuzz ? myBuzz.result : 'through';
        void recordUserAnswerAndStats({
          uid: user.uid,
          question,
          mode: 'revenge',
          outcome,
          buzzCharIndex: myBuzz ? myBuzz.charIndex : null,
          wrongAnswer: myBuzz?.wrongAnswer,
        });
      }
    },
    [user],
  );

  const advanceToNextQuestion = useCallback(() => {
    const qList = matchQuestionsRef.current;
    const nextIdx = questionIndexRef.current + 1;
    if (nextIdx >= qList.length) {
      setStage('finished');
      return;
    }
    startRound(qList, nextIdx);
  }, [startRound]);

  const currentQuestion: Question | null = matchQuestions[questionIndex] ?? null;

  // 1文字流しループ
  useEffect(() => {
    if (stage !== 'playing' || roundPhase !== 'reading' || !currentQuestion) return;

    const totalChars = Array.from(currentQuestion.question).length;
    let rafId = 0;

    const tick = () => {
      if (roundPhaseRef.current !== 'reading') return;

      const now = performance.now();
      const elapsedMs = now - readingStartedAtRef.current;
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

        if (waitElapsed >= WAIT_AFTER_FULL_TEXT_MS) {
          soundManager.play('wrong');
          showTransientOverlay({ type: 'through', label: '時間切れ（スルー）' }, 750);
          if (user) {
            void recordMistake({
              uid: user.uid,
              question: currentQuestion,
              reason: 'timeout',
              wrongAnswer: 'スルー',
            }).catch((err) => {
              console.warn('[MedHaya] リベンジ履歴更新エラー:', err);
            });
          }
          finishRound(currentQuestion, null, 'スルー（復習して次に備えよう）', false);
          return;
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [currentQuestion, finishRound, roundPhase, showTransientOverlay, stage, user]);

  // 早押し押下
  const handleMyBuzz = useCallback(() => {
    if (roundPhaseRef.current !== 'reading' || !currentQuestion) return;

    soundManager.unlock();
    soundManager.play('buzz');

    const buzzedAtChar = Math.max(1, visibleCharCountRef.current);
    currentBuzzCharRef.current = buzzedAtChar;
    setTypedPrefix('');
    setCharDeadlineAt(Date.now() + CHAR_TIME_LIMIT_MS);
    setPanelSeed(`revenge-${currentQuestion.id}-${Date.now()}`);
    setRoundPhase('my_answering');
  }, [currentQuestion]);

  // 誤答・時間切れ
  const handleMyFailure = useCallback(
    (reason: 'wrong' | 'timeout', wrongAnswer: string) => {
      if (!currentQuestion || !user || roundPhaseRef.current !== 'my_answering') return;

      soundManager.play('wrong');
      setCharDeadlineAt(null);

      currentRoundBuzzesRef.current.push({
        uid: user.uid,
        charIndex: currentBuzzCharRef.current,
        result: reason,
        wrongAnswer: reason === 'wrong' ? wrongAnswer : undefined,
      });

      void recordMistake({
        uid: user.uid,
        question: currentQuestion,
        reason,
        wrongAnswer: reason === 'wrong' ? wrongAnswer : '時間切れ',
      }).catch((err) => {
        console.warn('[MedHaya] リベンジ誤答の履歴更新エラー:', err);
      });

      showTransientOverlay(
        {
          type: reason,
          label: reason === 'timeout' ? '時間切れ！' : `不正解（${wrongAnswer}）`,
        },
        800,
      );

      finishRound(
        currentQuestion,
        null,
        reason === 'timeout'
          ? '時間切れ（解説を確認しよう）'
          : `不正解「${wrongAnswer}」（解説を確認しよう）`,
        false,
      );
    },
    [currentQuestion, finishRound, showTransientOverlay, user],
  );

  // パネルタップ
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
        setMyScore((prev) => prev + CORRECT_SCORE);
        setMasteredInSessionCount((prev) => prev + 1);

        const buzzChar = currentBuzzCharRef.current;
        currentRoundBuzzesRef.current.push({
          uid: user.uid,
          charIndex: buzzChar,
          result: 'correct',
        });

        // 正解した問題を自動で「克服済み」へ更新
        void setMistakeMastered(user.uid, currentQuestion.id, true).catch((err) => {
          console.warn('[MedHaya] 克服済みフラグ更新エラー:', err);
        });

        const godEval = evaluateGodBuzz(currentQuestion, buzzChar);
        showTransientOverlay(
          {
            type: 'correct',
            label:
              godEval.isGodBuzz && godEval.label
                ? `⚡ ${godEval.label}！ 克服完了！`
                : 'リベンジ成功！ 克服済みに登録',
          },
          godEval.isGodBuzz ? 1150 : 850,
        );

        finishRound(
          currentQuestion,
          user.uid,
          godEval.isGodBuzz && godEval.label
            ? `⚡${godEval.label}！ ${buzzChar}文字目で克服完了！`
            : `${buzzChar}文字目でリベンジ成功！（自動で克服済みに登録）`,
          true,
        );
        return;
      }

      handleMyFailure('wrong', evalRes.wrongAnswer);
    },
    [currentQuestion, finishRound, handleMyFailure, showTransientOverlay, typedPrefix, user],
  );

  const handleMyTimeout = useCallback(() => {
    handleMyFailure('timeout', '時間切れ');
  }, [handleMyFailure]);

  const matchQuestionsMap = useMemo(() => {
    const map = new Map<string, Question>();
    for (const q of matchQuestions) {
      map.set(q.id, q);
    }
    return map;
  }, [matchQuestions]);

  if (!user || !profile) return null;

  // ===== 1. セットアップ画面 =====
  if (stage === 'setup') {
    const targetBatchCount = Math.min(REVENGE_BATCH_SIZE, candidateItems.length);

    const header = (
      <header className="sticky top-0 z-10 flex items-center justify-between bg-violet-600 px-3.5 py-3 text-white shadow-sm">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="quiz-tap rounded-lg bg-white/15 px-2.5 py-1.5 text-xs font-bold text-white active:bg-white/25"
        >
          ← ホーム
        </button>
        <h1 className="text-base font-black">弱点リベンジ（連戦）</h1>
        <MuteToggleButton className="bg-white/15 text-white active:bg-white/25" />
      </header>
    );

    return (
      <AppFrame header={header} bodyClassName="gap-3.5 p-3.5 pb-6">
        <section className="rounded-2xl bg-white p-4 shadow-card">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-black text-slate-800">
              間違い履歴からランダム{REVENGE_BATCH_SIZE}問を早押し連戦
            </h2>
            <span className="shrink-0 rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-black text-violet-700">
              自動克服
            </span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
            正解した問題は自動で「克服済み」に更新されます。1問ずつ解説を確認しながら弱点を復習できます。
          </p>
        </section>

        {loadError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-700">
            {loadError}
          </div>
        )}

        {isInitialLoading ? (
          <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-violet-200 border-t-violet-600" />
            <p className="mt-2.5 text-xs font-bold text-slate-500">間違い履歴を読み込み中...</p>
          </div>
        ) : validItems.length === 0 ? (
          <section className="rounded-2xl bg-white p-6 text-center shadow-card">
            <p className="text-sm font-black text-slate-800">まだ間違い履歴がありません</p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
              対戦や練習で誤答・時間切れ・押し負けになった問題が自動記録されると、ここから5問連戦で復習できるようになります。
            </p>
            <div className="mt-5 flex flex-col gap-2">
              <button
                type="button"
                onPointerDown={() => soundManager.unlock()}
                onClick={() => navigate('/pve')}
                className="quiz-tap w-full rounded-xl bg-violet-600 py-3 text-sm font-black text-white active:bg-violet-700"
              >
                ひとりで練習へ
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
        ) : (
          <>
            <section className="rounded-2xl bg-white p-4 shadow-card">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-slate-500">出題設定</p>
                <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-black text-violet-700 tabular-nums">
                  未克服 {unmasteredInCategoryCount} 問
                </span>
              </div>

              <p className="mt-2.5 text-[11px] font-bold text-slate-500">ジャンル</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('ALL')}
                  className={`quiz-tap rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                    selectedCategory === 'ALL'
                      ? 'bg-violet-600 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  全科目（{validItems.length}）
                </button>
                {availableCategories.map((cat) => {
                  const count = validItems.filter((item) => item.question.category === cat).length;
                  const active = selectedCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`quiz-tap rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                        active
                          ? 'bg-violet-600 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {cat}（{count}）
                    </button>
                  );
                })}
              </div>

              <div className="mt-3.5 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
                <div>
                  <p className="text-xs font-black text-slate-700">克服済みも含めて出題</p>
                  <p className="text-[10px] font-medium text-slate-500">
                    {unmasteredInCategoryCount === 0
                      ? '未克服が0問のため、克服済みから出題されます'
                      : 'OFFなら未克服の弱点だけ優先出題します'}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={includeMastered || unmasteredInCategoryCount === 0}
                  onClick={() => setIncludeMastered((prev) => !prev)}
                  className={`quiz-tap relative h-7 w-12 shrink-0 rounded-full transition-colors ${
                    includeMastered || unmasteredInCategoryCount === 0
                      ? 'bg-violet-600'
                      : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      includeMastered || unmasteredInCategoryCount === 0
                        ? 'translate-x-6'
                        : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </section>

            <div className="mt-auto flex flex-col gap-2">
              <button
                type="button"
                disabled={targetBatchCount === 0}
                onPointerDown={() => soundManager.unlock()}
                onClick={() => startRevengeMatch()}
                className="quiz-tap w-full rounded-2xl bg-amber-400 py-4 text-lg font-black text-amber-950 shadow-buzzer transition active:translate-y-0.5 disabled:opacity-50"
              >
                弱点リベンジ開始！（全 {targetBatchCount} 問）
              </button>
              <button
                type="button"
                onClick={() => navigate('/mistakes')}
                className="quiz-tap w-full rounded-xl bg-slate-100 py-2.5 text-xs font-bold text-slate-600 active:bg-slate-200"
              >
                間違い履歴一覧を見る
              </button>
            </div>
          </>
        )}
      </AppFrame>
    );
  }

  // ===== 2. リザルト画面 =====
  if (stage === 'finished') {
    const total = matchQuestions.length;
    const isAllCleared = total > 0 && masteredInSessionCount === total;
    const headline = isAllCleared
      ? '完全克服！'
      : `${masteredInSessionCount} / ${total} 問 克服！`;
    const subHeadline = isAllCleared
      ? 'このセットの弱点をすべて克服済みに登録しました'
      : '正解した問題は自動で「克服済み」に更新されました';
    const outcomeType =
      isAllCleared ? 'win' : masteredInSessionCount > 0 ? 'draw' : 'lose';

    const header = (
      <header className="sticky top-0 z-10 flex items-center justify-between bg-violet-600 px-4 py-3 text-white shadow-sm">
        <h1 className="text-base font-black">弱点リベンジ結果</h1>
        <MuteToggleButton className="bg-white/15 text-white active:bg-white/25" />
      </header>
    );

    const nextCandidateCount = Math.min(REVENGE_BATCH_SIZE, candidateItems.length);

    return (
      <AppFrame header={header}>
        <ResultSummary
          modeLabel={`弱点リベンジ（${selectedCategory === 'ALL' ? '全科目' : selectedCategory}・全${total}問）`}
          headline={headline}
          subHeadline={subHeadline}
          outcomeType={outcomeType}
          players={[
            {
              uid: user.uid,
              nickname: profile.nickname,
              iconId: profile.iconId,
              score: myScore,
              isMe: true,
            },
          ]}
          roundLogs={roundLogs}
          questionsMap={matchQuestionsMap}
          myUid={user.uid}
          rematchLabel={
            nextCandidateCount > 0
              ? `次の${nextCandidateCount}問へリベンジ`
              : '履歴一覧へ'
          }
          onRematch={() => {
            if (candidateItems.length > 0) {
              startRevengeMatch();
            } else {
              navigate('/mistakes');
            }
          }}
          onGoHome={() => navigate('/')}
        />
      </AppFrame>
    );
  }

  // ===== 3. 早押し連戦中画面 =====
  const isCountingDown = roundPhase === 'countdown' && startCountdownSec !== null;
  const buzzerMode: BuzzerPanelMode = isCountingDown
    ? 'locked'
    : roundPhase === 'my_answering'
      ? 'my_answering'
      : roundPhase === 'answer_shown'
        ? 'answer_shown'
        : 'ready';

  const isLastRound = questionIndex + 1 >= matchQuestions.length;

  const header = (
    <header className="flex items-center justify-between bg-violet-600 px-3 py-2 text-white">
      <button
        type="button"
        onClick={() => {
          setStartCountdownSec(null);
          setStage('setup');
        }}
        className="quiz-tap rounded-lg bg-white/15 px-2.5 py-1 text-xs font-bold text-white active:bg-white/25"
      >
        終了
      </button>
      <div className="flex items-center gap-2 text-xs font-black tracking-wide">
        <span>弱点リベンジ</span>
        <span className="rounded-full bg-white/20 px-2 py-0.5 text-[11px] tabular-nums">
          克服 {masteredInSessionCount}/{matchQuestions.length}
        </span>
      </div>
      <MuteToggleButton className="h-8 w-8 bg-white/15 text-white active:bg-white/25" />
    </header>
  );

  return (
    <AppFrame header={header} bodyClassName="h-[calc(100dvh-48px)] justify-between overflow-hidden">
      <div className="relative flex min-h-0 flex-1 flex-col px-3 py-2.5">
        {currentQuestion && (
          <QuestionCard
            question={currentQuestion}
            questionNumber={questionIndex + 1}
            totalQuestions={matchQuestions.length}
            visibleCharCount={visibleCharCount}
            isPausedByBuzz={roundPhase === 'my_answering'}
            showAnswer={roundPhase === 'answer_shown'}
            roundOutcomeText={roundOutcomeText}
            overlay={overlay}
            throughRemainingSec={throughRemainingSec}
          />
        )}

        {isCountingDown && (
          <div className="pointer-events-none absolute inset-3 flex flex-col items-center justify-center rounded-2xl bg-slate-900/75 text-white backdrop-blur-[2px]">
            <p className="text-xs font-bold tracking-widest text-violet-300">REVENGE START</p>
            <p className="mt-1 text-7xl font-black tabular-nums drop-shadow">
              {startCountdownSec}
            </p>
            <p className="mt-2 text-xs font-bold text-slate-200">
              全 {matchQuestions.length} 問の弱点リベンジが始まります
            </p>
          </div>
        )}
      </div>

      <div className="px-3 pb-3.5">
        {currentQuestion && (
          <BuzzerAndPanel
            mode={buzzerMode}
            question={currentQuestion}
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
