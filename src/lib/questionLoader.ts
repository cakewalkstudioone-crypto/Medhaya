import { APP_CONFIG } from '../config/appConfig';
import type { Question, QuestionLoadResult } from '../types/quiz';
import { parseQuestionsCsv } from './questionParser';
import { SAMPLE_FALLBACK_QUESTIONS } from './sampleQuestions';

interface StoredQuestionCache {
  savedAt: number;
  questions: Question[];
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

export interface LoadQuestionsOptions {
  forceRefresh?: boolean;
}

/**
 * ブラウザから直接CSVを取得し、メモリ・localStorageへキャッシュする。
 * 失敗時は ①localStorageキャッシュ → ②アプリ内蔵サンプルデータ の順にフォールバック。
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
      const response = await fetch(APP_CONFIG.QUESTIONS_CSV_URL, {
        cache: 'no-cache',
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}`);
      }

      const csvText = await response.text();
      const parsed = parseQuestionsCsv(csvText);

      if (parsed.questions.length === 0) {
        throw new Error('有効な問題行が0件でした。');
      }

      writeLocalCache(parsed.questions);
      const result: QuestionLoadResult = {
        questions: parsed.questions,
        source: 'network',
        skippedCount: parsed.skippedCount,
        warnings: parsed.warnings,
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
