import Papa from 'papaparse';
import type { CharType, CsvParseResult, ExamType, Question } from '../types/quiz';

export const EXPECTED_CSV_HEADERS = [
  'id',
  'category',
  'exam_type',
  'question',
  'trigger_word',
  'display_answer',
  'answer_reading',
  'char_type',
  'trap_answers',
  'aliases',
  'confirm_prefix_length',
  'explanation',
  'author',
] as const;

const VALID_EXAM_TYPES = new Set<ExamType>(['CBT', '総合試験', '国試']);
const VALID_CHAR_TYPES = new Set<CharType>(['hiragana', 'katakana', 'alphanumeric']);

const HIRAGANA_REGEX = /^[ぁ-ゖー]+$/;
const KATAKANA_REGEX = /^[ァ-ヶー]+$/;
const ALPHANUMERIC_REGEX = /^[A-Za-z0-9-]+$/;

/**
 * UTF-8先頭BOM（\uFEFF）を除去する
 */
export function stripUtf8Bom(text: string): string {
  return text.startsWith('\uFEFF') ? text.slice(1) : text;
}

/**
 * 文字列から文字種を自動判定する。判定不能な場合はnullを返す。
 */
export function detectCharType(value: string): CharType | null {
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (HIRAGANA_REGEX.test(trimmed)) return 'hiragana';
  if (KATAKANA_REGEX.test(trimmed)) return 'katakana';
  if (ALPHANUMERIC_REGEX.test(trimmed)) return 'alphanumeric';
  return null;
}

/**
 * 文字列が指定された文字種に完全に一致するか検証する
 */
export function matchesCharType(value: string, charType: CharType): boolean {
  const trimmed = value.trim();
  if (trimmed.length === 0) return false;
  switch (charType) {
    case 'hiragana':
      return HIRAGANA_REGEX.test(trimmed);
    case 'katakana':
      return KATAKANA_REGEX.test(trimmed);
    case 'alphanumeric':
      return ALPHANUMERIC_REGEX.test(trimmed);
  }
}

/**
 * 文字種に応じて解答文字列を正規化する（英数字は大文字化）
 */
export function normalizeReading(value: string, charType: CharType): string {
  const trimmed = value.trim();
  return charType === 'alphanumeric' ? trimmed.toUpperCase() : trimmed;
}

function splitPipeList(raw: string): string[] {
  return raw
    .split('|')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

/**
 * RFC 4180準拠でCSVテキストをパースし、不正行を安全にスキップして返す
 */
export function parseQuestionsCsv(rawCsv: string): CsvParseResult {
  const warnings: string[] = [];
  const questions: Question[] = [];
  let skippedCount = 0;

  const cleaned = stripUtf8Bom(rawCsv);
  if (cleaned.trim().length === 0) {
    const msg = 'CSVデータが空です。';
    warnings.push(msg);
    console.warn(`[MedHaya CSV] ${msg}`);
    return { questions, skippedCount, warnings };
  }

  const parsed = Papa.parse<string[]>(cleaned, {
    header: false,
    skipEmptyLines: 'greedy',
    delimiter: ',',
  });

  if (parsed.errors.length > 0) {
    for (const err of parsed.errors) {
      const msg = `CSV構文警告 (row ${err.row ?? '?'}): ${err.message}`;
      warnings.push(msg);
      console.warn(`[MedHaya CSV] ${msg}`);
    }
  }

  const rows = parsed.data;
  if (rows.length === 0) {
    const msg = 'CSVにヘッダー行がありません。';
    warnings.push(msg);
    console.warn(`[MedHaya CSV] ${msg}`);
    return { questions, skippedCount, warnings };
  }

  const headerRow = rows[0].map((col) => (col ?? '').trim());
  const headerMatches =
    headerRow.length === EXPECTED_CSV_HEADERS.length &&
    EXPECTED_CSV_HEADERS.every((expected, idx) => headerRow[idx] === expected);

  if (!headerMatches) {
    const msg = `CSVヘッダーが規定の13列順序と一致しません。期待: ${EXPECTED_CSV_HEADERS.join(',')} / 実際: ${headerRow.join(',')}`;
    warnings.push(msg);
    console.warn(`[MedHaya CSV] ${msg}`);
    return { questions, skippedCount, warnings };
  }

  const seenIds = new Set<string>();

  for (let i = 1; i < rows.length; i += 1) {
    const rowNumber = i + 1;
    const cols = rows[i];

    if (cols.length < EXPECTED_CSV_HEADERS.length) {
      skippedCount += 1;
      const msg = `行${rowNumber}: 列数が不足しています（${cols.length}/${EXPECTED_CSV_HEADERS.length}列）。スキップします。`;
      warnings.push(msg);
      console.warn(`[MedHaya CSV] ${msg}`);
      continue;
    }

    const id = (cols[0] ?? '').trim();
    const category = (cols[1] ?? '').trim();
    const examTypeRaw = (cols[2] ?? '').trim();
    const question = (cols[3] ?? '').trim();
    const triggerWord = (cols[4] ?? '').trim();
    const displayAnswer = (cols[5] ?? '').trim();
    const answerReadingRaw = (cols[6] ?? '').trim();
    const charTypeRaw = (cols[7] ?? '').trim();
    const trapAnswersRaw = (cols[8] ?? '').trim();
    const aliasesRaw = (cols[9] ?? '').trim();
    const confirmPrefixRaw = (cols[10] ?? '').trim();
    const explanation = (cols[11] ?? '').trim();
    const author = (cols[12] ?? '').trim();

    if (
      !id ||
      !category ||
      !examTypeRaw ||
      !question ||
      !triggerWord ||
      !displayAnswer ||
      !answerReadingRaw ||
      !explanation
    ) {
      skippedCount += 1;
      const msg = `行${rowNumber} (id=${id || '空'}): 必須列が欠損しています。スキップします。`;
      warnings.push(msg);
      console.warn(`[MedHaya CSV] ${msg}`);
      continue;
    }

    if (seenIds.has(id)) {
      skippedCount += 1;
      const msg = `行${rowNumber} (id=${id}): IDが重複しています。スキップします。`;
      warnings.push(msg);
      console.warn(`[MedHaya CSV] ${msg}`);
      continue;
    }

    if (!VALID_EXAM_TYPES.has(examTypeRaw as ExamType)) {
      skippedCount += 1;
      const msg = `行${rowNumber} (id=${id}): 不正なexam_type "${examTypeRaw}" です。`;
      warnings.push(msg);
      console.warn(`[MedHaya CSV] ${msg}`);
      continue;
    }

    if (!question.includes(triggerWord)) {
      skippedCount += 1;
      const msg = `行${rowNumber} (id=${id}): trigger_word "${triggerWord}" がquestionに含まれていません。`;
      warnings.push(msg);
      console.warn(`[MedHaya CSV] ${msg}`);
      continue;
    }

    let charType: CharType | null = null;
    if (charTypeRaw.length > 0) {
      if (!VALID_CHAR_TYPES.has(charTypeRaw as CharType)) {
        skippedCount += 1;
        const msg = `行${rowNumber} (id=${id}): 不正なchar_type "${charTypeRaw}" です。`;
        warnings.push(msg);
        console.warn(`[MedHaya CSV] ${msg}`);
        continue;
      }
      charType = charTypeRaw as CharType;
    } else {
      charType = detectCharType(answerReadingRaw);
      if (!charType) {
        skippedCount += 1;
        const msg = `行${rowNumber} (id=${id}): answer_reading "${answerReadingRaw}" から文字種を判定できません。`;
        warnings.push(msg);
        console.warn(`[MedHaya CSV] ${msg}`);
        continue;
      }
    }

    if (!matchesCharType(answerReadingRaw, charType)) {
      skippedCount += 1;
      const msg = `行${rowNumber} (id=${id}): answer_reading "${answerReadingRaw}" がchar_type "${charType}" と一致しません。`;
      warnings.push(msg);
      console.warn(`[MedHaya CSV] ${msg}`);
      continue;
    }

    const answerReading = normalizeReading(answerReadingRaw, charType);
    const trapTokens = splitPipeList(trapAnswersRaw);
    const hasInvalidTrap = trapTokens.some((token) => !matchesCharType(token, charType));
    if (hasInvalidTrap) {
      skippedCount += 1;
      const msg = `行${rowNumber} (id=${id}): trap_answers にchar_type "${charType}" と不一致の項目が含まれています。`;
      warnings.push(msg);
      console.warn(`[MedHaya CSV] ${msg}`);
      continue;
    }

    const trapAnswers = Array.from(
      new Set(
        trapTokens
          .map((token) => normalizeReading(token, charType))
          .filter((token) => token !== answerReading),
      ),
    );

    const aliases = splitPipeList(aliasesRaw);

    let confirmPrefixLength: number | null = null;
    if (confirmPrefixRaw.length > 0) {
      const parsedNum = Number(confirmPrefixRaw);
      const readingLength = Array.from(answerReading).length;
      if (!Number.isInteger(parsedNum) || parsedNum <= 0 || parsedNum > readingLength) {
        skippedCount += 1;
        const msg = `行${rowNumber} (id=${id}): confirm_prefix_length "${confirmPrefixRaw}" が範囲外です（1〜${readingLength}）。`;
        warnings.push(msg);
        console.warn(`[MedHaya CSV] ${msg}`);
        continue;
      }
      confirmPrefixLength = parsedNum;
    }

    seenIds.add(id);
    questions.push({
      id,
      category,
      examType: examTypeRaw as ExamType,
      question,
      triggerWord,
      displayAnswer,
      answerReading,
      charType,
      trapAnswers,
      aliases,
      confirmPrefixLength,
      explanation,
      author,
    });
  }

  return { questions, skippedCount, warnings };
}
