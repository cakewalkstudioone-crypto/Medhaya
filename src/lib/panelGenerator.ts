import type { CharType, Question } from '../types/quiz';
import { MAX_PANEL_COUNT, MIN_PANEL_COUNT, PANEL_COUNT } from './gameConfig';
import { normalizeReading } from './questionParser';

const HIRAGANA_POOL: readonly string[] = Array.from(
  'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわん' +
    'がぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽ' +
    'ぁぃぅぇぉゃゅょっー',
);

const KATAKANA_POOL: readonly string[] = Array.from(
  'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン' +
    'ガギグゲゴザジズゼゾダヂヅデドバビブベボパピプペポ' +
    'ァィゥェォャュョッー',
);

const ALPHANUMERIC_BASE_POOL: readonly string[] = Array.from(
  'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
);

const CONFUSABLE_MAP: Record<string, readonly string[]> = {
  // ひらがな（清音・濁音・半濁音・小文字）
  あ: ['ぁ', 'お'],
  い: ['ぃ', 'り'],
  う: ['ぅ', 'っ', 'ら'],
  え: ['ぇ', 'ん'],
  お: ['ぉ', 'あ'],
  ぁ: ['あ', 'ぃ'],
  ぃ: ['い', 'ぅ'],
  ぅ: ['う', 'ぇ'],
  ぇ: ['え', 'ぉ'],
  ぉ: ['お', 'ぁ'],
  か: ['が', 'た'],
  が: ['か', 'ぎ'],
  き: ['ぎ', 'さ'],
  ぎ: ['き', 'ぐ'],
  く: ['ぐ', 'へ'],
  ぐ: ['く', 'げ'],
  け: ['げ', 'は'],
  げ: ['け', 'ご'],
  こ: ['ご', 'た'],
  ご: ['こ', 'が'],
  さ: ['ざ', 'き'],
  ざ: ['さ', 'じ'],
  し: ['じ', 'つ'],
  じ: ['し', 'ず'],
  す: ['ず', 'む'],
  ず: ['す', 'ぜ'],
  せ: ['ぜ', 'さ'],
  ぜ: ['せ', 'ぞ'],
  そ: ['ぞ', 'る'],
  ぞ: ['そ', 'ざ'],
  た: ['だ', 'な'],
  だ: ['た', 'ぢ'],
  ち: ['ぢ', 'さ'],
  ぢ: ['ち', 'じ'],
  つ: ['っ', 'づ', 'し'],
  っ: ['つ', 'づ', 'う'],
  づ: ['つ', 'ず', 'っ'],
  て: ['で', 'そ'],
  で: ['て', 'ど'],
  と: ['ど', 'こ'],
  ど: ['と', 'だ'],
  は: ['ば', 'ぱ', 'ほ'],
  ば: ['は', 'ぱ', 'び'],
  ぱ: ['は', 'ば', 'ぴ'],
  ひ: ['び', 'ぴ'],
  び: ['ひ', 'ぴ'],
  ぴ: ['ひ', 'び'],
  ふ: ['ぶ', 'ぷ'],
  ぶ: ['ふ', 'ぷ'],
  ぷ: ['ふ', 'ぶ'],
  へ: ['べ', 'ぺ'],
  べ: ['へ', 'ぺ'],
  ぺ: ['へ', 'べ'],
  ほ: ['ぼ', 'ぽ', 'は'],
  ぼ: ['ほ', 'ぽ'],
  ぽ: ['ほ', 'ぼ'],
  や: ['ゃ', 'ゆ'],
  ゃ: ['や', 'ゅ', 'ょ'],
  ゆ: ['ゅ', 'や', 'よ'],
  ゅ: ['ゆ', 'ゃ', 'ょ'],
  よ: ['ょ', 'ゆ'],
  ょ: ['よ', 'ゃ', 'ゅ'],
  // カタカナ（清音・濁音・半濁音・小文字）
  ア: ['ァ', 'マ'],
  イ: ['ィ', 'ト'],
  ウ: ['ゥ', 'ワ'],
  エ: ['ェ', '工'],
  オ: ['ォ', 'ホ'],
  ァ: ['ア', 'ィ'],
  ィ: ['イ', 'ゥ'],
  ゥ: ['ウ', 'ェ'],
  ェ: ['エ', 'ォ'],
  ォ: ['オ', 'ァ'],
  カ: ['ガ', 'タ'],
  ガ: ['カ', 'ギ'],
  キ: ['ギ', 'サ'],
  ギ: ['キ', 'グ'],
  ク: ['グ', 'ワ'],
  グ: ['ク', 'ゲ'],
  ケ: ['ゲ', 'ク'],
  ゲ: ['ケ', 'ゴ'],
  コ: ['ゴ', 'ユ'],
  ゴ: ['コ', 'ガ'],
  サ: ['ザ', 'セ'],
  ザ: ['サ', 'ジ'],
  シ: ['ジ', 'ツ', 'ン'],
  ジ: ['シ', 'ズ'],
  ス: ['ズ', 'ヌ'],
  ズ: ['ス', 'ゼ'],
  セ: ['ゼ', 'ヒ'],
  ゼ: ['セ', 'ゾ'],
  ソ: ['ゾ', 'ン'],
  ゾ: ['ソ', 'ザ'],
  タ: ['ダ', 'ク'],
  ダ: ['タ', 'ヂ'],
  チ: ['ヂ', 'テ'],
  ヂ: ['チ', 'ジ'],
  ツ: ['ッ', 'ヅ', 'シ'],
  ッ: ['ツ', 'ヅ', 'シ'],
  ヅ: ['ツ', 'ズ', 'ッ'],
  テ: ['デ', 'チ'],
  デ: ['テ', 'ド'],
  ト: ['ド', 'イ'],
  ド: ['ト', 'ダ'],
  ハ: ['バ', 'パ'],
  バ: ['ハ', 'パ'],
  パ: ['ハ', 'バ'],
  ヒ: ['ビ', 'ピ'],
  ビ: ['ヒ', 'ピ'],
  ピ: ['ヒ', 'ビ'],
  フ: ['ブ', 'プ'],
  ブ: ['フ', 'プ'],
  プ: ['フ', 'ブ'],
  ヘ: ['ベ', 'ペ'],
  ベ: ['ヘ', 'ペ'],
  ペ: ['ヘ', 'ベ'],
  ホ: ['ボ', 'ポ'],
  ボ: ['ホ', 'ポ'],
  ポ: ['ホ', 'ボ'],
  ヤ: ['ャ', 'ユ'],
  ャ: ['ヤ', 'ュ', 'ョ'],
  ユ: ['ュ', 'コ', 'ヨ'],
  ュ: ['ユ', 'ャ', 'ョ'],
  ヨ: ['ョ', 'コ', 'ユ'],
  ョ: ['ヨ', 'ャ', 'ュ'],
  ン: ['ソ', 'シ'],
  // 英数字（視認上紛らわしい文字）
  O: ['0', 'Q', 'D'],
  '0': ['O', 'Q', '8'],
  I: ['1', 'L', 'T'],
  '1': ['I', 'L', '7'],
  L: ['I', '1', 'C'],
  B: ['8', 'P', 'R'],
  S: ['5', 'C', 'Z'],
  '5': ['S', '6', '2'],
  Z: ['2', 'S', '7'],
  '2': ['Z', '5', '7'],
  C: ['G', 'O', 'S'],
  G: ['C', '6', 'O'],
  M: ['N', 'W', 'H'],
  N: ['M', 'H', 'V'],
  D: ['O', 'B', 'P'],
  P: ['R', 'B', 'D'],
  R: ['P', 'B', 'K'],
  E: ['F', 'B', 'L'],
  F: ['E', 'P', 'T'],
  U: ['V', 'O', 'Y'],
  V: ['U', 'W', 'Y'],
};

function shuffleInPlace<T>(items: T[], rng: () => number): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = items[i];
    items[i] = items[j];
    items[j] = tmp;
  }
  return items;
}

function getPoolForCharType(charType: CharType, allowHyphen: boolean): readonly string[] {
  switch (charType) {
    case 'hiragana':
      return HIRAGANA_POOL;
    case 'katakana':
      return KATAKANA_POOL;
    case 'alphanumeric':
      return allowHyphen ? [...ALPHANUMERIC_BASE_POOL, '-'] : ALPHANUMERIC_BASE_POOL;
  }
}

export function normalizeSingleChar(ch: string, charType: CharType): string {
  return charType === 'alphanumeric' ? ch.toUpperCase() : ch;
}

export function getRequiredAnswerLength(
  question: Pick<Question, 'answerReading' | 'confirmPrefixLength'>,
): number {
  const fullLength = Array.from(question.answerReading).length;
  if (
    question.confirmPrefixLength !== null &&
    question.confirmPrefixLength > 0 &&
    question.confirmPrefixLength < fullLength
  ) {
    return question.confirmPrefixLength;
  }
  return fullLength;
}

/**
 * 指定文字位置 charIndex の文字パネル配列を生成する（重複なし・シャッフル済み）。
 * 優先順位：
 * 1. 正解の i 文字目（必須）
 * 2. trap_answers 各語の i 文字目
 * 3. trap_answers に含まれるその他の文字
 * 4. 紛らわしい近接文字（小文字/清音/濁音など）→ 同文字種プールからランダム補充
 */
export function generatePanelsForIndex(
  question: Pick<Question, 'answerReading' | 'charType' | 'trapAnswers'>,
  charIndex: number,
  panelCount: number = PANEL_COUNT,
  rng: () => number = Math.random,
): string[] {
  const effectiveCount = Math.min(
    MAX_PANEL_COUNT,
    Math.max(MIN_PANEL_COUNT, Math.floor(panelCount)),
  );
  const normalizedAnswer = normalizeReading(question.answerReading, question.charType);
  const answerChars = Array.from(normalizedAnswer);

  if (charIndex < 0 || charIndex >= answerChars.length) {
    throw new RangeError(
      `charIndex (${charIndex}) が answerReading 長 (${answerChars.length}) の範囲外です。`,
    );
  }

  const allowHyphen =
    question.charType === 'alphanumeric' && normalizedAnswer.includes('-');
  const pool = getPoolForCharType(question.charType, allowHyphen);
  const poolSet = new Set(pool);

  const selected = new Set<string>();
  const targetChar = answerChars[charIndex];
  selected.add(targetChar);

  const addIfEligible = (rawChar: string): boolean => {
    if (selected.size >= effectiveCount) return false;
    const ch = normalizeSingleChar(rawChar, question.charType);
    if (ch === '-' && !allowHyphen) return false;
    if (!poolSet.has(ch)) return false;
    if (selected.has(ch)) return false;
    selected.add(ch);
    return true;
  };

  // 優先順位2: trap_answers の各語における同じ位置 i 文字目
  const normalizedTraps = question.trapAnswers.map((trap) =>
    normalizeReading(trap, question.charType),
  );
  for (const trap of normalizedTraps) {
    if (selected.size >= effectiveCount) break;
    const trapChars = Array.from(trap);
    if (charIndex < trapChars.length) {
      addIfEligible(trapChars[charIndex]);
    }
  }

  // 優先順位3: trap_answers に含まれるその他の文字
  if (selected.size < effectiveCount) {
    const otherTrapChars: string[] = [];
    for (const trap of normalizedTraps) {
      for (const ch of Array.from(trap)) {
        otherTrapChars.push(ch);
      }
    }
    shuffleInPlace(otherTrapChars, rng);
    for (const ch of otherTrapChars) {
      if (selected.size >= effectiveCount) break;
      addIfEligible(ch);
    }
  }

  // 優先順位4-a: 正解文字に紛らわしい近接文字（小文字・濁音・半濁音・類似英数字）
  if (selected.size < effectiveCount) {
    const confusables = [...(CONFUSABLE_MAP[targetChar] ?? [])];
    shuffleInPlace(confusables, rng);
    for (const ch of confusables) {
      if (selected.size >= effectiveCount) break;
      addIfEligible(ch);
    }
  }

  // 優先順位4-b: 同一char_typeのプールからランダム補充
  if (selected.size < effectiveCount) {
    const remainingPool = [...pool];
    shuffleInPlace(remainingPool, rng);
    for (const ch of remainingPool) {
      if (selected.size >= effectiveCount) break;
      addIfEligible(ch);
    }
  }

  const result = Array.from(selected);
  return shuffleInPlace(result, rng);
}

export type PanelEvaluationResult =
  | {
      status: 'continue';
      nextPrefix: string;
      nextCharIndex: number;
    }
  | {
      status: 'correct';
      finalPrefix: string;
      completedLength: number;
    }
  | {
      status: 'wrong';
      wrongAnswer: string;
      expectedChar: string;
      tappedChar: string;
      charIndex: number;
    };

/**
 * 1文字タップを判定する。1文字目のミスでも即座に wrong を返す。
 * confirmPrefixLength が指定されている場合、その文字数到達で即座に correct を返す。
 */
export function evaluatePanelInput(
  question: Pick<Question, 'answerReading' | 'charType' | 'confirmPrefixLength'>,
  currentTypedPrefix: string,
  tappedChar: string,
): PanelEvaluationResult {
  const normalizedAnswer = normalizeReading(question.answerReading, question.charType);
  const answerChars = Array.from(normalizedAnswer);
  const normalizedPrefix = normalizeReading(currentTypedPrefix, question.charType);
  const charIndex = Array.from(normalizedPrefix).length;
  const normalizedTap = normalizeSingleChar(tappedChar, question.charType);
  const expectedChar = answerChars[charIndex] ?? '';

  if (normalizedTap !== expectedChar) {
    return {
      status: 'wrong',
      wrongAnswer: `${normalizedPrefix}${normalizedTap}`,
      expectedChar,
      tappedChar: normalizedTap,
      charIndex,
    };
  }

  const nextPrefix = `${normalizedPrefix}${normalizedTap}`;
  const nextLength = Array.from(nextPrefix).length;
  const requiredLength = getRequiredAnswerLength(question);

  if (nextLength >= requiredLength) {
    return {
      status: 'correct',
      finalPrefix: nextPrefix,
      completedLength: nextLength,
    };
  }

  return {
    status: 'continue',
    nextPrefix,
    nextCharIndex: nextLength,
  };
}

export interface TriggerHighlightSegments {
  before: string;
  trigger: string;
  after: string;
  found: boolean;
}

/**
 * 問題文から trigger_word を切り出し、ハイライト表示用の3分割にする
 */
export function splitQuestionWithTrigger(
  questionText: string,
  triggerWord: string,
): TriggerHighlightSegments {
  if (!triggerWord) {
    return { before: questionText, trigger: '', after: '', found: false };
  }
  const index = questionText.indexOf(triggerWord);
  if (index === -1) {
    return { before: questionText, trigger: '', after: '', found: false };
  }
  return {
    before: questionText.slice(0, index),
    trigger: triggerWord,
    after: questionText.slice(index + triggerWord.length),
    found: true,
  };
}

export interface GodBuzzEvaluation {
  isGodBuzz: boolean;
  triggerFound: boolean;
  /** triggerWord 開始位置（1始まりの文字数） */
  triggerStartChar: number | null;
  /** triggerWord 終了位置（1始まりの文字数） */
  triggerEndChar: number | null;
  /** triggerWord の開始より前に押したか（完全先読み） */
  isBeforeTrigger: boolean;
  /** 演出ラベル（非該当なら null） */
  label: string | null;
}

/**
 * 正解時の押下位置が「神押し」かどうかを判定する。
 * - triggerWord がある場合：triggerWord が表示されきる前（charIndex <= triggerEndChar）の押下
 * - triggerWord が見つからない場合：問題文全体の前半35%以内での押下
 */
export function evaluateGodBuzz(
  question: Pick<Question, 'question' | 'triggerWord'>,
  buzzCharIndex: number,
): GodBuzzEvaluation {
  const totalChars = Array.from(question.question).length;
  if (buzzCharIndex <= 0 || totalChars === 0) {
    return {
      isGodBuzz: false,
      triggerFound: false,
      triggerStartChar: null,
      triggerEndChar: null,
      isBeforeTrigger: false,
      label: null,
    };
  }

  const seg = splitQuestionWithTrigger(question.question, question.triggerWord);
  if (seg.found) {
    const beforeLen = Array.from(seg.before).length;
    const triggerLen = Array.from(seg.trigger).length;
    const triggerStartChar = beforeLen + 1;
    const triggerEndChar = beforeLen + triggerLen;
    const isBeforeTrigger = buzzCharIndex < triggerStartChar;
    const isGodBuzz = buzzCharIndex <= triggerEndChar;

    return {
      isGodBuzz,
      triggerFound: true,
      triggerStartChar,
      triggerEndChar,
      isBeforeTrigger,
      label: isBeforeTrigger ? '確定前・神押し' : isGodBuzz ? '神押し' : null,
    };
  }

  const fallbackThreshold = Math.max(1, Math.floor(totalChars * 0.35));
  const isGodBuzz = buzzCharIndex <= fallbackThreshold;
  return {
    isGodBuzz,
    triggerFound: false,
    triggerStartChar: null,
    triggerEndChar: null,
    isBeforeTrigger: false,
    label: isGodBuzz ? '超速・神押し' : null,
  };
}
