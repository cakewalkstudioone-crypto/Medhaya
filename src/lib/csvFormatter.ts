import type { CharType, ProposalFields } from '../types/quiz';
import { matchesCharType, normalizeReading } from './questionParser';

const CATEGORY_PREFIX_MAP: Record<string, string> = {
  消化器: 'GI',
  循環器: 'CV',
  呼吸器: 'RS',
  腎臓: 'NE',
  内分泌: 'EN',
  代謝: 'MT',
  血液: 'HM',
  神経: 'NR',
  脳神経: 'NS',
  生化学: 'BC',
  微生物: 'MI',
  感染症: 'ID',
  薬理: 'PH',
  免疫: 'IM',
  膠原病: 'CT',
  解剖: 'AN',
  生理: 'PY',
  病理: 'PA',
  小児科: 'PD',
  産婦人科: 'OB',
  精神科: 'PS',
  救急: 'EM',
  公衆衛生: 'PH',
};

/**
 * RFC 4180準拠のCSVフィールドエスケープ。
 * カンマ・ダブルクォート・改行（CR/LF）を含む場合は全体を二重引用符で囲み、
 * 内部のダブルクォートは "" にエスケープする。
 */
export function escapeCsvField(raw: string): string {
  const normalized = raw.replace(/\r\n/g, '\n');
  if (/[",\r\n]/.test(normalized)) {
    return `"${normalized.replace(/"/g, '""')}"`;
  }
  return normalized;
}

/**
 * カンマ・読点・改行・パイプ区切りの入力をトリム済み配列へ正規化する
 */
export function parseMultiValueList(raw: string): string[] {
  const tokens = raw
    .split(/[|,\n\r、，]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  return Array.from(new Set(tokens));
}

/**
 * 13列固定スキーマ順序でRFC 4180準拠のCSV 1行を生成する
 */
export function formatQuestionCsvRow(id: string, fields: ProposalFields): string {
  const normalizedReading = normalizeReading(fields.answerReading, fields.charType);
  const normalizedTraps = fields.trapAnswers
    .map((item) => normalizeReading(item, fields.charType))
    .filter((item) => item.length > 0 && item !== normalizedReading);
  const uniqueTraps = Array.from(new Set(normalizedTraps));
  const uniqueAliases = Array.from(
    new Set(fields.aliases.map((item) => item.trim()).filter((item) => item.length > 0)),
  );

  const columns: string[] = [
    id.trim(),
    fields.category.trim(),
    fields.examType,
    fields.question.trim(),
    fields.triggerWord.trim(),
    fields.displayAnswer.trim(),
    normalizedReading,
    fields.charType,
    uniqueTraps.join('|'),
    uniqueAliases.join('|'),
    fields.confirmPrefixLength !== null ? String(fields.confirmPrefixLength) : '',
    fields.explanation.trim(),
    fields.author.trim(),
  ];

  return columns.map(escapeCsvField).join(',');
}

export interface ProposalValidationResult {
  valid: boolean;
  errors: string[];
  normalizedFields: ProposalFields;
}

/**
 * 問題提案フォームの入力値をCSVパーサーと同一基準で厳密に検証する
 */
export function validateProposalFields(fields: ProposalFields): ProposalValidationResult {
  const errors: string[] = [];

  const category = fields.category.trim();
  const question = fields.question.trim();
  const triggerWord = fields.triggerWord.trim();
  const displayAnswer = fields.displayAnswer.trim();
  const answerReadingRaw = fields.answerReading.trim();
  const explanation = fields.explanation.trim();
  const author = fields.author.trim();
  const charType: CharType = fields.charType;

  if (!category) errors.push('科目・ジャンルを入力してください。');
  if (!question) errors.push('問題文を入力してください。');
  if (!triggerWord) {
    errors.push('確定ワード（trigger_word）を入力してください。');
  } else if (question && !question.includes(triggerWord)) {
    errors.push('確定ワードは問題文の中にそのまま含まれる文字列を指定してください。');
  }

  if (!displayAnswer) errors.push('正式名称（display_answer）を入力してください。');

  let normalizedReading = answerReadingRaw;
  if (!answerReadingRaw) {
    errors.push('正解の読み・パネル入力文字（answer_reading）を入力してください。');
  } else if (!matchesCharType(answerReadingRaw, charType)) {
    const label =
      charType === 'hiragana'
        ? 'ひらがな（長音ー含む）'
        : charType === 'katakana'
          ? 'カタカナ（長音ー含む）'
          : '半角英数字（ハイフン-含む）';
    errors.push(`正解の読みは選択した文字種「${label}」のみで入力してください。`);
  } else {
    normalizedReading = normalizeReading(answerReadingRaw, charType);
  }

  const normalizedTraps: string[] = [];
  const invalidTraps: string[] = [];
  for (const rawTrap of fields.trapAnswers) {
    const trimmed = rawTrap.trim();
    if (!trimmed) continue;
    if (!matchesCharType(trimmed, charType)) {
      invalidTraps.push(trimmed);
      continue;
    }
    const norm = normalizeReading(trimmed, charType);
    if (norm !== normalizedReading && !normalizedTraps.includes(norm)) {
      normalizedTraps.push(norm);
    }
  }
  if (invalidTraps.length > 0) {
    errors.push(
      `ひっかけ解答「${invalidTraps.join(' / ')}」が文字種（${charType}）と一致しません。`,
    );
  }

  let confirmPrefixLength: number | null = fields.confirmPrefixLength;
  if (confirmPrefixLength !== null) {
    const readingLen = Array.from(normalizedReading).length;
    if (
      !Number.isInteger(confirmPrefixLength) ||
      confirmPrefixLength <= 0 ||
      (readingLen > 0 && confirmPrefixLength > readingLen)
    ) {
      errors.push(
        `先頭確定文字数は 1〜${Math.max(1, readingLen)} の整数で入力してください（空欄なら全文字入力）。`,
      );
    }
  }

  if (!explanation) errors.push('解説（1〜2行）を入力してください。');

  const aliases = Array.from(
    new Set(fields.aliases.map((item) => item.trim()).filter((item) => item.length > 0)),
  );

  return {
    valid: errors.length === 0,
    errors,
    normalizedFields: {
      category,
      examType: fields.examType,
      question,
      triggerWord,
      displayAnswer,
      answerReading: normalizedReading,
      charType,
      trapAnswers: normalizedTraps,
      aliases,
      confirmPrefixLength,
      explanation,
      author,
    },
  };
}

/**
 * カテゴリと既存ID集合から重複しない次の問題IDを自動提案する（例：GI004 / MD001）
 */
export function suggestNextQuestionId(
  category: string,
  existingIds: ReadonlySet<string>,
): string {
  const prefix = CATEGORY_PREFIX_MAP[category.trim()] ?? 'MD';
  const pattern = new RegExp(`^${prefix}(\\d+)$`);
  let maxNum = 0;

  for (const id of existingIds) {
    const match = pattern.exec(id.trim());
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
      }
    }
  }

  let nextNum = maxNum + 1;
  let candidate = `${prefix}${String(nextNum).padStart(3, '0')}`;
  while (existingIds.has(candidate)) {
    nextNum += 1;
    candidate = `${prefix}${String(nextNum).padStart(3, '0')}`;
  }
  return candidate;
}

/**
 * クリップボードへ安全にテキストをコピーする（非HTTPS環境向けフォールバック含む）
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback へ進む
  }

  try {
    if (typeof document === 'undefined') return false;
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
