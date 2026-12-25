import type { Question } from '../types/quiz';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&')
    .replace(/</g, '<')
    .replace(/>/g, '>');
}

function escapeCsvCell(value: string): string {
  const escaped = value.replace(/"/g, '""');
  return `"${escaped}"`;
}

function buildAnkiFront(question: Question): string {
  return escapeHtml(question.question).replace(/\r?\n/g, '<br>');
}

function buildAnkiBack(question: Question): string {
  const lines: string[] = [];

  lines.push(
    `<b>${escapeHtml(question.displayAnswer)}</b> (${escapeHtml(question.answerReading)})`,
  );

  if (question.aliases.length > 0) {
    lines.push(`別解・略称：${escapeHtml(question.aliases.join(' / '))}`);
  }

  if (question.triggerWord.trim().length > 0) {
    lines.push(`【確定ワード】${escapeHtml(question.triggerWord.trim())}`);
  }

  if (question.explanation.trim().length > 0) {
    const expHtml = escapeHtml(question.explanation.trim()).replace(/\r?\n/g, '<br>');
    lines.push(`【解説】${expHtml}`);
  }

  return lines.join('<br>');
}

/**
 * Ankiの基本ノートタイプ（表面 / 裏面）にそのまま読み込めるCSV文字列を生成する。
 * インポート時は「フィールド内でHTMLを許可」をONにして取り込む。
 */
export function buildAnkiCsvContent(questions: readonly Question[]): string {
  const rows = questions.map((q) => {
    const front = escapeCsvCell(buildAnkiFront(q));
    const back = escapeCsvCell(buildAnkiBack(q));
    return `${front},${back}`;
  });
  return rows.join('\r\n');
}

/**
 * UTF-8 BOM付きで Anki用CSV をダウンロードする
 */
export function downloadAnkiCsv(
  questions: readonly Question[],
  filenamePrefix: string = 'medhaya_anki_mistakes',
): void {
  const csv = buildAnkiCsvContent(questions);
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('');

  const link = document.createElement('a');
  link.href = url;
  link.download = `${filenamePrefix}_${stamp}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Anki用CSVテキストをクリップボードへコピーする（iOS Safari向けフォールバック付き）
 */
export async function copyAnkiCsvToClipboard(
  questions: readonly Question[],
): Promise<boolean> {
  const csv = buildAnkiCsvContent(questions);

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(csv);
      return true;
    }
  } catch {
    // フォールバックへ進む
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = csv;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, csv.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
