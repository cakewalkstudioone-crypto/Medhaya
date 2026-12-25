import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppFrame, MuteToggleButton } from '../components/layout/AppFrame';
import { RevengeModal } from '../components/mistakes/RevengeModal';
import { useAuth } from '../hooks/useAuth';
import { useQuestions } from '../hooks/useQuestions';
import { copyAnkiCsvToClipboard, downloadAnkiCsv } from '../lib/ankiExport';
import { evaluateQuestionBadge, useQuestionStats } from '../lib/answerLogs';
import { formatJstDateTime } from '../lib/jstDate';
import {
  deleteMistake,
  MISTAKE_REASON_LABELS,
  setMistakeMastered,
  subscribeMistakes,
} from '../lib/mistakes';
import { splitQuestionWithTrigger } from '../lib/panelGenerator';
import { soundManager } from '../lib/soundManager';
import type { MistakeRecord, Question } from '../types/quiz';

interface JoinedMistakeItem {
  record: MistakeRecord;
  question: Question;
}

function truncateText(text: string, maxChars: number): string {
  const chars = Array.from(text);
  if (chars.length <= maxChars) return text;
  return `${chars.slice(0, maxChars).join('')}…`;
}

export const MistakesPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  // 間違い履歴アクセス時にバックグラウンドで最新CSVを再取得
  const { questions, loading: questionsLoading } = useQuestions(true);
  const questionStats = useQuestionStats();

  const [records, setRecords] = useState<MistakeRecord[]>([]);
  const [mistakesLoading, setMistakesLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [showMastered, setShowMastered] = useState<boolean>(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [revengeQuestion, setRevengeQuestion] = useState<Question | null>(null);
  const [busyQuestionId, setBusyQuestionId] = useState<string | null>(null);
  const [ankiNotice, setAnkiNotice] = useState<string | null>(null);
  const ankiNoticeTimerRef = useRef<number | null>(null);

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
      if (ankiNoticeTimerRef.current !== null) {
        window.clearTimeout(ankiNoticeTimerRef.current);
      }
    };
  }, []);

  const showAnkiFeedback = useCallback((message: string) => {
    if (ankiNoticeTimerRef.current !== null) {
      window.clearTimeout(ankiNoticeTimerRef.current);
    }
    setAnkiNotice(message);
    ankiNoticeTimerRef.current = window.setTimeout(() => {
      setAnkiNotice(null);
      ankiNoticeTimerRef.current = null;
    }, 2800);
  }, []);

  const questionsMap = useMemo(() => {
    const map = new Map<string, Question>();
    for (const q of questions) {
      map.set(q.id, q);
    }
    return map;
  }, [questions]);

  // CSV側から削除された問題IDはクラッシュさせず安全にスキップ／非表示にする
  const validItems = useMemo<JoinedMistakeItem[]>(() => {
    const joined: JoinedMistakeItem[] = [];
    for (const record of records) {
      const q = questionsMap.get(record.questionId);
      if (!q) continue;
      joined.push({ record, question: q });
    }
    return joined;
  }, [records, questionsMap]);

  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    for (const item of validItems) {
      set.add(item.question.category);
    }
    return Array.from(set);
  }, [validItems]);

  // 絞り込み中カテゴリが存在しなくなったら「すべて」へ戻す
  useEffect(() => {
    if (selectedCategory !== 'ALL' && !availableCategories.includes(selectedCategory)) {
      setSelectedCategory('ALL');
    }
  }, [availableCategories, selectedCategory]);

  const filteredItems = useMemo(() => {
    return validItems.filter(({ record, question }) => {
      if (!showMastered && record.isMastered) return false;
      if (selectedCategory !== 'ALL' && question.category !== selectedCategory) return false;
      return true;
    });
  }, [validItems, showMastered, selectedCategory]);

  const unmasteredCount = useMemo(
    () => validItems.filter((item) => !item.record.isMastered).length,
    [validItems],
  );

  const handleStartRevengeStreak = useCallback(() => {
    soundManager.unlock();
    const params = new URLSearchParams();
    params.set('autostart', '1');
    if (selectedCategory !== 'ALL') {
      params.set('category', selectedCategory);
    }
    navigate(`/revenge?${params.toString()}`);
  }, [navigate, selectedCategory]);

  const handleDownloadAnki = useCallback(() => {
    if (filteredItems.length === 0) return;
    const targetQuestions = filteredItems.map((item) => item.question);
    downloadAnkiCsv(targetQuestions);
    showAnkiFeedback(`${targetQuestions.length}問をAnki用CSVでダウンロードしました`);
  }, [filteredItems, showAnkiFeedback]);

  const handleCopyAnki = useCallback(async () => {
    if (filteredItems.length === 0) return;
    const targetQuestions = filteredItems.map((item) => item.question);
    const ok = await copyAnkiCsvToClipboard(targetQuestions);
    showAnkiFeedback(
      ok
        ? `${targetQuestions.length}問のAnki用CSVをコピーしました`
        : 'コピーに失敗しました。ダウンロードをご利用ください',
    );
  }, [filteredItems, showAnkiFeedback]);

  const handleToggleMastered = useCallback(
    async (questionId: string, nextValue: boolean) => {
      if (!user) return;
      setBusyQuestionId(questionId);
      try {
        await setMistakeMastered(user.uid, questionId, nextValue);
      } catch (err) {
        console.warn('[MedHaya] 克服状態の更新に失敗しました:', err);
      } finally {
        setBusyQuestionId(null);
      }
    },
    [user],
  );

  const handleDelete = useCallback(
    async (questionId: string) => {
      if (!user) return;
      setBusyQuestionId(questionId);
      try {
        await deleteMistake(user.uid, questionId);
        if (expandedId === questionId) {
          setExpandedId(null);
        }
      } catch (err) {
        console.warn('[MedHaya] 間違い履歴の削除に失敗しました:', err);
      } finally {
        setBusyQuestionId(null);
      }
    },
    [expandedId, user],
  );

  const handleMasteredFromRevenge = useCallback(
    async (questionId: string) => {
      if (!user) return;
      await setMistakeMastered(user.uid, questionId, true);
    },
    [user],
  );

  const header = (
    <header className="sticky top-0 z-10 flex items-center justify-between bg-brand-600 px-4 py-3 text-white shadow-sm">
      <div>
        <h1 className="text-base font-black leading-tight">間違い履歴</h1>
        <p className="text-[11px] font-bold text-blue-100 tabular-nums">
          未克服 {unmasteredCount} 問 / 合計 {validItems.length} 問
        </p>
      </div>
      <MuteToggleButton className="bg-white/15 text-white active:bg-white/25" />
    </header>
  );

  const isLoading = mistakesLoading || (questionsLoading && questions.length === 0);
  const revengeCountLabel = Math.min(
    5,
    selectedCategory === 'ALL'
      ? unmasteredCount > 0
        ? unmasteredCount
        : validItems.length
      : validItems.filter(
          (item) => item.question.category === selectedCategory && !item.record.isMastered,
        ).length ||
        validItems.filter((item) => item.question.category === selectedCategory).length,
  );

  return (
    <AppFrame header={header} showBottomNav bodyClassName="gap-3 p-3.5 pb-5">
      {/* 弱点リベンジ（連戦）＆ Anki用CSV書き出しバー */}
      {validItems.length > 0 && (
        <section className="flex flex-col gap-2.5 rounded-2xl bg-white p-3 shadow-card">
          <button
            type="button"
            disabled={revengeCountLabel === 0}
            onPointerDown={() => soundManager.unlock()}
            onClick={handleStartRevengeStreak}
            className="quiz-tap flex items-center justify-between rounded-xl bg-gradient-to-r from-violet-600 via-purple-600 to-fuchsia-600 px-4 py-3 text-left text-white shadow-sm transition active:scale-[0.99] disabled:opacity-50"
          >
            <div className="min-w-0 pr-2">
              <p className="text-sm font-black leading-tight">
                弱点リベンジ（ランダム{revengeCountLabel}問 早押し）
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-white/90">
                {selectedCategory === 'ALL' ? '全科目' : selectedCategory}
                の履歴から一気に早押し・正解で自動克服
              </p>
            </div>
            <span className="shrink-0 rounded-lg bg-white/20 px-2.5 py-1 text-xs font-black">
              開始 →
            </span>
          </button>

          <div className="rounded-xl border border-slate-200/90 bg-slate-50/80 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-black text-slate-700">
                Anki用CSV書き出し（表示中 {filteredItems.length} 問）
              </p>
              <span className="text-[10px] font-medium text-slate-400">
                表:問題 / 裏:答・確定・解説
              </span>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={filteredItems.length === 0}
                onClick={handleDownloadAnki}
                className="quiz-tap rounded-lg bg-slate-800 px-3 py-2 text-xs font-black text-white transition active:bg-slate-900 disabled:opacity-40"
              >
                CSVダウンロード
              </button>
              <button
                type="button"
                disabled={filteredItems.length === 0}
                onClick={() => void handleCopyAnki()}
                className="quiz-tap rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-black text-slate-700 transition active:bg-slate-100 disabled:opacity-40"
              >
                CSVをコピー
              </button>
            </div>
            {ankiNotice && (
              <p className="mt-1.5 text-center text-[11px] font-bold text-emerald-700">
                ✓ {ankiNotice}
              </p>
            )}
          </div>
        </section>
      )}

      {/* 絞り込みバー */}
      <section className="rounded-2xl bg-white p-3 shadow-card">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-bold text-slate-500">絞り込み</p>
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setShowMastered(false)}
              className={`quiz-tap rounded-md px-2.5 py-1 transition ${
                !showMastered ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500'
              }`}
            >
              未克服のみ
            </button>
            <button
              type="button"
              onClick={() => setShowMastered(true)}
              className={`quiz-tap rounded-md px-2.5 py-1 transition ${
                showMastered ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500'
              }`}
            >
              克服済みも表示
            </button>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedCategory('ALL')}
            className={`quiz-tap rounded-lg px-2.5 py-1 text-xs font-bold transition ${
              selectedCategory === 'ALL'
                ? 'bg-brand-600 text-white'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            すべて
          </button>
          {availableCategories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`quiz-tap rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                selectedCategory === cat
                  ? 'bg-brand-600 text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </section>

      {loadError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-700">
          {loadError}
        </div>
      )}

      {isLoading ? (
        <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-brand-200 border-t-brand-600" />
          <p className="mt-2.5 text-xs font-bold text-slate-500">履歴を読み込み中...</p>
        </div>
      ) : filteredItems.length === 0 ? (
        <section className="rounded-2xl bg-white p-6 text-center shadow-card">
          <p className="text-sm font-black text-slate-700">
            {validItems.length === 0
              ? 'まだ間違い履歴はありません'
              : '表示対象の問題がありません'}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            {validItems.length === 0
              ? '対戦やPvEで誤答・時間切れ・押し負けになった問題がここに自動記録されます。'
              : 'すべて克服済みか、別の科目を選択しています。「克服済みも表示」または科目フィルタを切り替えて確認できます。'}
          </p>
        </section>
      ) : (
        <ul className="space-y-2.5">
          {filteredItems.map(({ record, question }) => {
            const isExpanded = expandedId === question.id;
            const seg = splitQuestionWithTrigger(question.question, question.triggerWord);
            const isBusy = busyQuestionId === question.id;
            const difficultyBadge = evaluateQuestionBadge(
              questionStats.get(question.id),
              record.wrongCount,
            );

            const reasonBadgeClass =
              record.lastReason === 'outbuzzed'
                ? 'bg-amber-100 text-amber-800'
                : 'bg-rose-100 text-rose-700';

            return (
              <li
                key={question.id}
                className={`overflow-hidden rounded-2xl border bg-white shadow-card ${
                  record.isMastered ? 'border-emerald-200 bg-emerald-50/30' : 'border-slate-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(isExpanded ? null : question.id)}
                  className="quiz-tap w-full p-3.5 text-left"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                        {question.category}
                      </span>
                      <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-700">
                        {question.examType}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-black ${reasonBadgeClass}`}
                      >
                        {MISTAKE_REASON_LABELS[record.lastReason]}
                      </span>
                      {difficultyBadge && (
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-black ${difficultyBadge.badgeClass}`}
                        >
                          {difficultyBadge.type === 'hard' ? '🔥 ' : '⚠ '}
                          {difficultyBadge.label}
                        </span>
                      )}
                      {record.isMastered && (
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-black text-emerald-700">
                          克服済み
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 text-[11px] font-black text-rose-600 tabular-nums">
                      ×{record.wrongCount}回
                    </span>
                  </div>

                  {/* 問題文短縮プレビュー */}
                  <p className="mt-2 text-xs font-medium leading-relaxed text-slate-600">
                    {truncateText(question.question, 48)}
                  </p>

                  {/* 正解と自分の間違い */}
                  <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                    <p className="text-sm font-black text-slate-900">{question.displayAnswer}</p>
                    <p className="text-[11px] font-bold text-rose-600">
                      自分：{record.lastWrongAnswer}
                    </p>
                  </div>

                  <div className="mt-1.5 flex items-center justify-between text-[10px] font-medium text-slate-400 tabular-nums">
                    <span>最終：{formatJstDateTime(record.lastMistakenAt)}</span>
                    <span>{isExpanded ? '閉じる ▲' : '詳細・復習 ▼'}</span>
                  </div>
                </button>

                {isExpanded && (
                  <div className="border-t border-slate-100 bg-slate-50/80 px-3.5 py-3">
                    <p className="text-xs font-bold leading-relaxed text-slate-800">
                      {seg.found ? (
                        <>
                          {seg.before}
                          <mark className="rounded bg-amber-200 px-0.5 font-black text-slate-900">
                            {seg.trigger}
                          </mark>
                          {seg.after}
                        </>
                      ) : (
                        question.question
                      )}
                    </p>

                    <div className="mt-2.5 rounded-xl bg-white p-2.5 text-xs">
                      <p className="font-black text-slate-900">
                        {question.displayAnswer}
                        <span className="ml-1.5 font-bold text-slate-500">
                          ({question.answerReading})
                        </span>
                      </p>
                      {question.aliases.length > 0 && (
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          別解・略称：{question.aliases.join(' / ')}
                        </p>
                      )}
                      <p className="mt-1.5 leading-relaxed text-slate-700">
                        {question.explanation}
                      </p>
                    </div>

                    {/* 単問リベンジ & 克服切替 & 削除 */}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setRevengeQuestion(question)}
                        className="quiz-tap flex-1 rounded-xl bg-amber-400 px-3 py-2.5 text-xs font-black text-amber-950 shadow-sm active:translate-y-0.5"
                      >
                        パネルでリベンジ
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void handleToggleMastered(question.id, !record.isMastered)
                        }
                        className={`quiz-tap rounded-xl border px-3 py-2.5 text-xs font-bold disabled:opacity-50 ${
                          record.isMastered
                            ? 'border-slate-300 bg-white text-slate-600'
                            : 'border-emerald-300 bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {record.isMastered ? '未克服に戻す' : '克服済みにする'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDelete(question.id)}
                        className="quiz-tap rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-bold text-rose-600 disabled:opacity-50"
                      >
                        削除
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {revengeQuestion && (
        <RevengeModal
          question={revengeQuestion}
          onMastered={handleMasteredFromRevenge}
          onClose={() => setRevengeQuestion(null)}
        />
      )}
    </AppFrame>
  );
};
