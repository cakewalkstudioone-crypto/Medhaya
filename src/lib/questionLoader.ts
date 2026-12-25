import { APP_CONFIG } from '../config/appConfig';
import type { Question, QuestionLoadResult } from '../types/quiz';
import { parseQuestionsCsv } from './questionParser';
import { SAMPLE_FALLBACK_QUESTIONS } from './sampleQuestions';

interface StoredQuestionCache {
  savedAt: number;
  questions: Question[];
}

interface SingleCsvFetchOutcome {
  url: string;
  questions: Question[];
  skippedCount: number;
  warnings: string[];
}

let memoryCache: QuestionLoadResult | null = null;
let inflightPromise: Promise<QuestionLoadResult> | null = null;

function readLocalCache(): StoredQuestionCache | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(APP_CONFIG.QUESTIONS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredQuestionCache>;
    if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) return null;
    return {
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
      questions: parsed.questions,
    };
  } catch (error) {
    console.warn('[MedHaya] 問題キャッシュの読み込みに失敗しました:', error);
    return null;
  }
}

function writeLocalCache(questions: Question[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const payload: StoredQuestionCache = {
      savedAt: Date.now(),
      questions,
    };
    window.localStorage.setItem(APP_CONFIG.QUESTIONS_CACHE_KEY, JSON.stringify(payload));
  } catch (error) {
    console.warn('[MedHaya] 問題キャッシュの保存に失敗しました:', error);
  }
}

async function fetchAndParseSingleCsv(url: string): Promise<SingleCsvFetchOutcome> {
  const response = await fetch(url, {
    cache: 'no-cache',
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}`);
  }

  const csvText = await response.text();
  const parsed = parseQuestionsCsv(csvText);

  return {
    url,
    questions: parsed.questions,
    skippedCount: parsed.skippedCount,
    warnings: parsed.warnings,
  };
}

function getConfiguredCsvUrls(): readonly string[] {
  const urls = APP_CONFIG.QUESTIONS_CSV_URLS.map((u) => u.trim()).filter((u) => u.length > 0);
  if (urls.length > 0) return urls;
  return [APP_CONFIG.QUESTIONS_CSV_URL];
}

export interface LoadQuestionsOptions {
  forceRefresh?: boolean;
}

/**
 * ブラウザから設定済みの全CSVを並列取得・結合し、メモリ・localStorageへキャッシュする。
 * 一部ファイルの取得失敗時は成功分のみで続行し警告を記録。
 * 全ファイル失敗または有効問題0件時は ①localStorageキャッシュ → ②アプリ内蔵サンプルデータ の順にフォールバック。
 */
export async function loadQuestions(
  options: LoadQuestionsOptions = {},
): Promise<QuestionLoadResult> {
  const { forceRefresh = false } = options;

  if (!forceRefresh && memoryCache !== null) {
    return memoryCache;
  }

  if (inflightPromise !== null) {
    return inflightPromise;
  }

  inflightPromise = (async (): Promise<QuestionLoadResult> => {
    try {
      const urls = getConfiguredCsvUrls();
      const settled = await Promise.allSettled(urls.map((url) => fetchAndParseSingleCsv(url)));

      const mergedQuestions: Question[] = [];
      const seenIds = new Set<string>();
      const warnings: string[] = [];
      let totalSkipped = 0;
      let successFileCount = 0;
      const showFileTag = urls.length > 1;

      settled.forEach((outcome, index) => {
        const url = urls[index];
        if (outcome.status === 'rejected') {
          const reason =
            outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason);
          warnings.push(`[${url}] 取得失敗: ${reason}`);
          console.warn(`[MedHaya] CSV取得失敗 (${url}): ${reason}`);
          return;
        }

        successFileCount += 1;
        const { questions, skippedCount, warnings: fileWarnings } = outcome.value;
        totalSkipped += skippedCount;

        for (const w of fileWarnings) {
          warnings.push(showFileTag ? `[${url}] ${w}` : w);
        }

        for (const q of questions) {
          if (seenIds.has(q.id)) {
            totalSkipped += 1;
            warnings.push(`[${url}] 重複ID "${q.id}" をスキップしました。`);
            continue;
          }
          seenIds.add(q.id);
          mergedQuestions.push(q);
        }
      });

      if (successFileCount === 0 || mergedQuestions.length === 0) {
        const detail = warnings.length > 0 ? warnings.join(' / ') : '有効な問題行が0件でした。';
        throw new Error(detail);
      }

      writeLocalCache(mergedQuestions);
      const result: QuestionLoadResult = {
        questions: mergedQuestions,
        source: 'network',
        skippedCount: totalSkipped,
        warnings,
        loadedAt: Date.now(),
      };
      memoryCache = result;
      return result;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      console.warn(`[MedHaya] CSV取得に失敗したためフォールバックします: ${reason}`);

      const cached = readLocalCache();
      if (cached !== null) {
        const result: QuestionLoadResult = {
          questions: cached.questions,
          source: 'cache',
          skippedCount: 0,
          warnings: [`最新CSVの取得に失敗したためキャッシュを使用中: ${reason}`],
          loadedAt: cached.savedAt,
        };
        memoryCache = result;
        return result;
      }

      const result: QuestionLoadResult = {
        questions: [...SAMPLE_FALLBACK_QUESTIONS],
        source: 'fallback',
        skippedCount: 0,
        warnings: [`CSVとキャッシュが利用できないため内蔵サンプル問題を使用中: ${reason}`],
        loadedAt: Date.now(),
      };
      memoryCache = result;
      return result;
    } finally {
      inflightPromise = null;
    }
  })();

  return inflightPromise;
}

/**
 * 画面表示をブロックせずにバックグラウンドで最新CSVを再取得する
 */
export function refreshQuestionsInBackground(): void {
  void loadQuestions({ forceRefresh: true }).catch((error) => {
    console.warn('[MedHaya] バックグラウンドCSV更新エラー:', error);
  });
}

export function getCachedQuestions(): Question[] {
  return memoryCache?.questions ?? readLocalCache()?.questions ?? [...SAMPLE_FALLBACK_QUESTIONS];
}

export function getQuestionById(id: string): Question | undefined {
  return getCachedQuestions().find((q) => q.id === id);
}

export function getAvailableCategories(questions: readonly Question[]): string[] {
  return Array.from(new Set(questions.map((q) => q.category)));
}
