import { useCallback, useEffect, useMemo, useState } from 'react';
import { getAvailableCategories, loadQuestions } from '../lib/questionLoader';
import type { Question, QuestionLoadResult } from '../types/quiz';

export interface UseQuestionsReturn {
  questions: Question[];
  categories: string[];
  loadResult: QuestionLoadResult | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<QuestionLoadResult | null>;
}

export function useQuestions(autoRefresh: boolean = false): UseQuestionsReturn {
  const [loadResult, setLoadResult] = useState<QuestionLoadResult | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchNow = useCallback(async (forceRefresh: boolean): Promise<QuestionLoadResult | null> => {
    setLoading(true);
    setError(null);
    try {
      const result = await loadQuestions({ forceRefresh });
      setLoadResult(result);
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '問題データの読み込みに失敗しました。';
      setError(msg);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    void loadQuestions({ forceRefresh: autoRefresh })
      .then((res) => {
        if (!mounted) return;
        setLoadResult(res);
      })
      .catch((err) => {
        if (!mounted) return;
        const msg = err instanceof Error ? err.message : '問題データの読み込みに失敗しました。';
        setError(msg);
      })
      .finally(() => {
        if (!mounted) return;
        setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [autoRefresh]);

  const refresh = useCallback(() => fetchNow(true), [fetchNow]);

  const questions = useMemo(() => loadResult?.questions ?? [], [loadResult]);
  const categories = useMemo(() => getAvailableCategories(questions), [questions]);

  return {
    questions,
    categories,
    loadResult,
    loading,
    error,
    refresh,
  };
}
