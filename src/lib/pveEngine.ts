import type { CpuSpeedId, Question } from '../types/quiz';
import { CPU_SPEED_PROFILES, PANEL_COUNT } from './gameConfig';
import { generatePanelsForIndex, getRequiredAnswerLength } from './panelGenerator';

export const CPU_PLAYER_ID = '__cpu__';

export interface CpuActionStep {
  tappedChar: string;
  isCorrect: boolean;
}

export interface CpuRoundPlan {
  /** CPUが早押しする問題文の表示文字数（1始まり） */
  buzzCharIndex: number;
  /** 問題文が全文表示された後に追加で待つ思考時間（ms） */
  postFullTextDelayMs: number;
  /** プレイヤー誤答後の再開時にCPUが押し直すまでの待ち時間（ms） */
  resumeDelayMs: number;
  /** パネル1文字あたりの入力間隔（ms） */
  tapIntervalMs: number;
  /** CPUが順番に押す文字の計画（途中誤答を含む場合がある） */
  steps: CpuActionStep[];
  /** このプランでCPUが最終的に誤答するか */
  willMistake: boolean;
}

export function shuffleQuestions(
  questions: readonly Question[],
  rng: () => number = Math.random,
): Question[] {
  const copy = [...questions];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

/**
 * 指定カテゴリで問題を絞り込み、必要数（＋サドンデス用予備）をシャッフルして選出する。
 * categories が空配列の場合は全科目対象。
 */
export function selectQuestionsForMatch(
  allQuestions: readonly Question[],
  categories: readonly string[],
  count: number,
  extraReserve: number = 1,
  rng: () => number = Math.random,
): Question[] {
  const filtered =
    categories.length === 0
      ? [...allQuestions]
      : allQuestions.filter((q) => categories.includes(q.category));

  const pool = filtered.length > 0 ? filtered : [...allQuestions];
  const shuffled = shuffleQuestions(pool, rng);
  return shuffled.slice(0, Math.min(shuffled.length, count + extraReserve));
}

/**
 * 問題文中の trigger_word 末尾の文字位置（1始まり）を返す。
 * 見つからない場合は問題文の約65%位置を基準とする。
 */
export function getTriggerEndCharIndex(question: Pick<Question, 'question' | 'triggerWord'>): number {
  const totalChars = Array.from(question.question).length;
  if (totalChars === 0) return 1;

  const byteIndex = question.question.indexOf(question.triggerWord);
  if (byteIndex === -1 || !question.triggerWord) {
    return Math.max(1, Math.round(totalChars * 0.65));
  }

  const prefixChars = Array.from(question.question.slice(0, byteIndex)).length;
  const triggerChars = Array.from(question.triggerWord).length;
  return Math.min(totalChars, Math.max(1, prefixChars + triggerChars));
}

function randomIntInclusive(min: number, max: number, rng: () => number): number {
  const low = Math.min(min, max);
  const high = Math.max(min, max);
  return low + Math.floor(rng() * (high - low + 1));
}

/**
 * CPUの1問あたりの挙動（押下文字数・全文後ディレイ・入力ステップ・ひっかけ誤答）を生成する。
 */
export function createCpuRoundPlan(
  question: Question,
  speed: CpuSpeedId,
  rng: () => number = Math.random,
): CpuRoundPlan {
  const profile = CPU_SPEED_PROFILES[speed];
  const totalChars = Math.max(1, Array.from(question.question).length);
  const triggerEnd = getTriggerEndCharIndex(question);

  let buzzCharIndex: number;
  if (profile.forceFullText) {
    buzzCharIndex = totalChars;
  } else {
    const offset = randomIntInclusive(profile.triggerOffsetMin, profile.triggerOffsetMax, rng);
    const minBuzzChar = Math.min(
      totalChars,
      Math.max(4, triggerEnd - profile.maxLeadBeforeTrigger),
    );
    buzzCharIndex = Math.min(totalChars, Math.max(minBuzzChar, triggerEnd + offset));
  }

  const postFullTextDelayMs =
    buzzCharIndex >= totalChars && profile.postFullTextDelayMaxMs > 0
      ? randomIntInclusive(profile.postFullTextDelayMinMs, profile.postFullTextDelayMaxMs, rng)
      : 0;

  const requiredLength = getRequiredAnswerLength(question);
  const answerChars = Array.from(question.answerReading).slice(0, requiredLength);
  const willMistake = rng() < profile.mistakeProbability;

  if (!willMistake) {
    return {
      buzzCharIndex,
      postFullTextDelayMs,
      resumeDelayMs: profile.resumeDelayMs,
      tapIntervalMs: profile.tapIntervalMs,
      steps: answerChars.map((ch) => ({ tappedChar: ch, isCorrect: true })),
      willMistake: false,
    };
  }

  // ひっかけ解答と途中まで一致している場合、分岐点で誤答しやすくする
  let mistakeIndex = randomIntInclusive(0, Math.max(0, answerChars.length - 1), rng);
  let chosenWrongChar: string | null = null;

  for (const trap of question.trapAnswers) {
    const trapChars = Array.from(trap);
    const compareLen = Math.min(answerChars.length, trapChars.length);
    for (let i = 0; i < compareLen; i += 1) {
      if (trapChars[i] !== answerChars[i]) {
        mistakeIndex = i;
        chosenWrongChar = trapChars[i];
        break;
      }
    }
    if (chosenWrongChar) break;
  }

  if (!chosenWrongChar) {
    const panels = generatePanelsForIndex(question, mistakeIndex, PANEL_COUNT, rng);
    const wrongCandidates = panels.filter((ch) => ch !== answerChars[mistakeIndex]);
    chosenWrongChar = wrongCandidates[0] ?? panels[0];
  }

  const steps: CpuActionStep[] = [];
  for (let i = 0; i < mistakeIndex; i += 1) {
    steps.push({ tappedChar: answerChars[i], isCorrect: true });
  }
  steps.push({ tappedChar: chosenWrongChar, isCorrect: false });

  return {
    buzzCharIndex,
    postFullTextDelayMs,
    resumeDelayMs: profile.resumeDelayMs,
    tapIntervalMs: profile.tapIntervalMs,
    steps,
    willMistake: true,
  };
}

/**
 * 引き分け時の平均押下文字数を算出する（正解時の押下文字数のみ対象）。
 * 正解数が0の場合は Infinity を返す。
 */
export function calculateAverageCorrectBuzzChar(
  uid: string,
  roundLogs: readonly { buzzHistory: readonly { uid: string; charIndex: number; result: string }[] }[],
): number {
  let sum = 0;
  let count = 0;
  for (const log of roundLogs) {
    for (const entry of log.buzzHistory) {
      if (entry.uid === uid && entry.result === 'correct') {
        sum += entry.charIndex;
        count += 1;
      }
    }
  }
  return count > 0 ? sum / count : Number.POSITIVE_INFINITY;
}
