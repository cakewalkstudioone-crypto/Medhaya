import React, { useEffect, useMemo, useState } from 'react';
import { AppFrame, MuteToggleButton } from '../components/layout/AppFrame';
import { useQuestions } from '../hooks/useQuestions';
import {
  copyTextToClipboard,
  formatQuestionCsvRow,
  suggestNextQuestionId,
} from '../lib/csvFormatter';
import { formatJstDateTime } from '../lib/jstDate';
import { subscribeProposals, updateProposalStatus } from '../lib/proposals';
import {
  subscribeQuestionReports,
  updateQuestionReportStatus,
  type QuestionReportRecord,
  type QuestionReportStatus,
} from '../lib/questionReports';
import type { ProposalRecord, ProposalStatus } from '../types/quiz';

type AdminSection = 'proposals' | 'reports';

const STATUS_TABS: readonly { value: ProposalStatus; label: string }[] = [
  { value: 'pending', label: '未反映 (pending)' },
  { value: 'approved', label: '反映済み' },
  { value: 'rejected', label: '却下' },
];

const REPORT_STATUS_TABS: readonly { value: QuestionReportStatus; label: string }[] = [
  { value: 'open', label: '未対応' },
  { value: 'resolved', label: '対応済み' },
  { value: 'dismissed', label: '却下' },
];

export const AdminProposalsPage: React.FC = () => {
  // 管理画面アクセス時にバックグラウンドで最新CSVを再取得してID重複を防ぐ
  const { questions } = useQuestions(true);

  const [section, setSection] = useState<AdminSection>('proposals');

  // 問題提案ステート
  const [proposals, setProposals] = useState<ProposalRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<ProposalStatus>('pending');
  const [assignedIds, setAssignedIds] = useState<Record<string, string>>({});
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // 誤植・別解報告ステート
  const [reports, setReports] = useState<QuestionReportRecord[]>([]);
  const [reportsLoading, setReportsLoading] = useState<boolean>(true);
  const [reportsError, setReportsError] = useState<string | null>(null);
  const [reportStatusFilter, setReportStatusFilter] = useState<QuestionReportStatus>('open');
  const [busyReportId, setBusyReportId] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setErrorMessage(null);
    const unsubscribe = subscribeProposals(
      (list) => {
        setProposals(list);
        setLoading(false);
      },
      () => {
        setErrorMessage(
          '提案一覧を読み込めませんでした。firestore.rules の管理者UID設定をご確認ください。',
        );
        setLoading(false);
      },
    );
    return unsubscribe;
  }, []);

  useEffect(() => {
    setReportsLoading(true);
    setReportsError(null);
    const unsubscribe = subscribeQuestionReports(
      (list) => {
        setReports(list);
        setReportsLoading(false);
      },
      () => {
        setReportsError(
          '誤植・別解報告を読み込めませんでした。firestore.rules の更新をご確認ください。',
        );
        setReportsLoading(false);
      },
    );
    return unsubscribe;
  }, []);

  // 既存CSVのID群＋提案間の重複を避けて初期割り当てIDを自動付与
  useEffect(() => {
    if (proposals.length === 0) return;
    setAssignedIds((prev) => {
      const next = { ...prev };
      const used = new Set<string>(questions.map((q) => q.id));
      for (const idVal of Object.values(next)) {
        if (idVal.trim()) used.add(idVal.trim());
      }
      let changed = false;
      for (const p of proposals) {
        if (!next[p.id]) {
          const suggested = suggestNextQuestionId(p.fields.category, used);
          next[p.id] = suggested;
          used.add(suggested);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [proposals, questions]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((current) => (current === msg ? null : current));
    }, 2400);
  };

  const pendingProposals = useMemo(
    () => proposals.filter((p) => p.status === 'pending'),
    [proposals],
  );

  const visibleProposals = useMemo(
    () => proposals.filter((p) => p.status === statusFilter),
    [proposals, statusFilter],
  );

  const openReports = useMemo(
    () => reports.filter((r) => r.status === 'open'),
    [reports],
  );

  const visibleReports = useMemo(
    () => reports.filter((r) => r.status === reportStatusFilter),
    [reports, reportStatusFilter],
  );

  const buildRowForProposal = (proposal: ProposalRecord): string => {
    const id = (assignedIds[proposal.id] ?? '').trim() || 'MD001';
    return formatQuestionCsvRow(id, proposal.fields);
  };

  const handleCopyOne = async (proposal: ProposalRecord) => {
    const row = buildRowForProposal(proposal);
    const ok = await copyTextToClipboard(row);
    showToast(
      ok
        ? `ID「${assignedIds[proposal.id] ?? 'MD001'}」でCSV行をコピーしました`
        : 'コピーに失敗しました',
    );
  };

  const handleCopySelected = async () => {
    const targets = visibleProposals.filter((p) => selectedIds.has(p.id));
    if (targets.length === 0) return;
    const text = targets.map(buildRowForProposal).join('\n');
    const ok = await copyTextToClipboard(text);
    showToast(ok ? `選択した ${targets.length} 件のCSV行をコピーしました` : 'コピーに失敗しました');
  };

  const handleCopyAllPending = async () => {
    if (pendingProposals.length === 0) return;
    const text = pendingProposals.map(buildRowForProposal).join('\n');
    const ok = await copyTextToClipboard(text);
    showToast(
      ok
        ? `未反映 ${pendingProposals.length} 件をまとめてコピーしました`
        : 'コピーに失敗しました',
    );
  };

  const handleChangeStatus = async (proposalId: string, nextStatus: ProposalStatus) => {
    setBusyId(proposalId);
    try {
      await updateProposalStatus(proposalId, nextStatus);
      setSelectedIds((prev) => {
        if (!prev.has(proposalId)) return prev;
        const copy = new Set(prev);
        copy.delete(proposalId);
        return copy;
      });
      showToast(
        nextStatus === 'approved'
          ? '反映済み（approved）に更新しました'
          : nextStatus === 'rejected'
            ? '却下（rejected）に更新しました'
            : '未反映（pending）に戻しました',
      );
    } catch {
      showToast('ステータス更新に失敗しました');
    } finally {
      setBusyId(null);
    }
  };

  const handleChangeReportStatus = async (
    reportId: string,
    nextStatus: QuestionReportStatus,
  ) => {
    setBusyReportId(reportId);
    try {
      await updateQuestionReportStatus(reportId, nextStatus);
      showToast(
        nextStatus === 'resolved'
          ? '対応済み（resolved）に更新しました'
          : nextStatus === 'dismissed'
            ? '却下（dismissed）に更新しました'
            : '未対応（open）に戻しました',
      );
    } catch {
      showToast('報告ステータスの更新に失敗しました');
    } finally {
      setBusyReportId(null);
    }
  };

  const toggleSelect = (proposalId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(proposalId)) {
        next.delete(proposalId);
      } else {
        next.add(proposalId);
      }
      return next;
    });
  };

  const header = (
    <header className="sticky top-0 z-10 flex items-center justify-between bg-slate-800 px-4 py-3 text-white shadow-sm">
      <div>
        <h1 className="text-base font-black leading-tight">管理者：提案・報告確認</h1>
        <p className="text-[11px] font-bold text-slate-300 tabular-nums">
          提案 {pendingProposals.length} / 報告 {openReports.length} / 収録 {questions.length} 問
        </p>
      </div>
      <MuteToggleButton className="bg-white/15 text-white active:bg-white/25" />
    </header>
  );

  return (
    <AppFrame header={header} showBottomNav bodyClassName="gap-3 p-3.5 pb-6">
      {/* 上部セクション切替：問題提案 ⇄ 誤植・別解報告 */}
      <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-200/80 p-1">
        <button
          type="button"
          onClick={() => setSection('proposals')}
          className={`quiz-tap rounded-xl py-2 text-xs font-black transition ${
            section === 'proposals'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600'
          }`}
        >
          問題提案 ({pendingProposals.length})
        </button>
        <button
          type="button"
          onClick={() => setSection('reports')}
          className={`quiz-tap rounded-xl py-2 text-xs font-black transition ${
            section === 'reports'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600'
          }`}
        >
          誤植・別解報告 ({openReports.length})
        </button>
      </div>

      {toast && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800"
        >
          {toast}
        </div>
      )}

      {section === 'proposals' ? (
        <>
          {/* 運用フロー＆まとめコピー */}
          <section className="rounded-2xl bg-white p-3.5 shadow-card">
            <p className="text-[11px] leading-relaxed text-slate-600">
              CSV行をコピー →{' '}
              <code className="rounded bg-slate-100 px-1 font-mono">public/questions.csv</code>{' '}
              末尾へ貼付 → GitHubへpushで自動反映。
            </p>

            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={pendingProposals.length === 0}
                onClick={() => void handleCopyAllPending()}
                className="quiz-tap rounded-xl bg-brand-600 px-3 py-2 text-xs font-black text-white disabled:opacity-40"
              >
                未反映分をすべてコピー ({pendingProposals.length})
              </button>
              <button
                type="button"
                disabled={selectedIds.size === 0}
                onClick={() => void handleCopySelected()}
                className="quiz-tap rounded-xl bg-slate-800 px-3 py-2 text-xs font-black text-white disabled:opacity-40"
              >
                選択行をコピー ({selectedIds.size})
              </button>
            </div>

            {/* ステータス切替 */}
            <div className="mt-3 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
              {STATUS_TABS.map((tab) => (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => {
                    setStatusFilter(tab.value);
                    setSelectedIds(new Set());
                  }}
                  className={`quiz-tap rounded-lg py-1.5 text-[11px] font-bold transition ${
                    statusFilter === tab.value
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </section>

          {errorMessage && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-700">
              {errorMessage}
            </div>
          )}

          {loading ? (
            <div className="flex flex-1 flex-col items-center justify-center py-10">
              <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-300 border-t-slate-800" />
              <p className="mt-2 text-xs font-bold text-slate-500">提案を読み込み中...</p>
            </div>
          ) : visibleProposals.length === 0 ? (
            <section className="rounded-2xl bg-white p-6 text-center shadow-card">
              <p className="text-sm font-black text-slate-700">該当する提案はありません</p>
            </section>
          ) : (
            <ul className="space-y-3">
              {visibleProposals.map((proposal) => {
                const isChecked = selectedIds.has(proposal.id);
                const assignedId = assignedIds[proposal.id] ?? '';
                const rowPreview = buildRowForProposal(proposal);
                const isBusy = busyId === proposal.id;

                return (
                  <li
                    key={proposal.id}
                    className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-card"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSelect(proposal.id)}
                          className="h-4 w-4 rounded border-slate-300 text-brand-600"
                        />
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px]">
                          {proposal.fields.category}
                        </span>
                        <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] text-sky-700">
                          {proposal.fields.examType}
                        </span>
                      </label>
                      <span className="text-[10px] font-medium text-slate-400 tabular-nums">
                        {formatJstDateTime(proposal.createdAt)} / {proposal.submitterNickname}
                      </span>
                    </div>

                    <p className="mt-2 text-xs font-bold leading-relaxed text-slate-800">
                      {proposal.fields.question}
                    </p>
                    <p className="mt-1 text-xs font-black text-brand-700">
                      正解：{proposal.fields.displayAnswer}（{proposal.fields.answerReading}）
                    </p>

                    {/* ID割り当て入力 */}
                    <div className="mt-2.5 flex items-center gap-2">
                      <label
                        htmlFor={`assign-${proposal.id}`}
                        className="shrink-0 text-[11px] font-bold text-slate-600"
                      >
                        割当ID
                      </label>
                      <input
                        id={`assign-${proposal.id}`}
                        type="text"
                        value={assignedId}
                        onChange={(e) =>
                          setAssignedIds((prev) => ({
                            ...prev,
                            [proposal.id]: e.target.value,
                          }))
                        }
                        className="w-28 rounded-lg border border-slate-300 bg-slate-50 px-2 py-1 font-mono text-xs font-bold text-slate-800 outline-none focus:border-brand-500 focus:bg-white"
                      />
                      <button
                        type="button"
                        onClick={() => void handleCopyOne(proposal)}
                        className="quiz-tap ml-auto rounded-lg bg-slate-800 px-2.5 py-1.5 text-[11px] font-bold text-white"
                      >
                        IDを割り振ってCSV行をコピー
                      </button>
                    </div>

                    <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-slate-900 p-2 font-mono text-[10px] text-emerald-300">
                      {rowPreview}
                    </pre>

                    {/* ステータス更新ボタン */}
                    <div className="mt-2.5 flex justify-end gap-2">
                      {proposal.status !== 'approved' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleChangeStatus(proposal.id, 'approved')}
                          className="quiz-tap rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                        >
                          反映済み
                        </button>
                      )}
                      {proposal.status !== 'rejected' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleChangeStatus(proposal.id, 'rejected')}
                          className="quiz-tap rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-600 disabled:opacity-50"
                        >
                          却下
                        </button>
                      )}
                      {proposal.status !== 'pending' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleChangeStatus(proposal.id, 'pending')}
                          className="quiz-tap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 disabled:opacity-50"
                        >
                          未反映に戻す
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      ) : (
        <>
          {/* 誤植・別解報告 ステータス切替 */}
          <section className="rounded-2xl bg-white p-3.5 shadow-card">
            <p className="text-[11px] leading-relaxed text-slate-600">
              リザルト画面の「誤植・別解かも」ボタンから送信された報告一覧です。CSV修正後に「対応済み」にしてください。
            </p>
            <div className="mt-2.5 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
              {REPORT_STATUS_TABS.map((tab) => (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => setReportStatusFilter(tab.value)}
                  className={`quiz-tap rounded-lg py-1.5 text-[11px] font-bold transition ${
                    reportStatusFilter === tab.value
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </section>

          {reportsError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-700">
              {reportsError}
            </div>
          )}

          {reportsLoading ? (
            <div className="flex flex-1 flex-col items-center justify-center py-10">
              <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-300 border-t-slate-800" />
              <p className="mt-2 text-xs font-bold text-slate-500">報告を読み込み中...</p>
            </div>
          ) : visibleReports.length === 0 ? (
            <section className="rounded-2xl bg-white p-6 text-center shadow-card">
              <p className="text-sm font-black text-slate-700">該当する報告はありません</p>
            </section>
          ) : (
            <ul className="space-y-3">
              {visibleReports.map((report) => {
                const isBusy = busyReportId === report.id;
                return (
                  <li
                    key={report.id}
                    className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-card"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                          {report.questionId}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                          {report.category}
                        </span>
                      </div>
                      <span className="text-[10px] font-medium text-slate-400 tabular-nums">
                        {formatJstDateTime(report.createdAt)} / {report.reporterNickname}
                      </span>
                    </div>

                    <p className="mt-2 text-xs font-bold leading-relaxed text-slate-800">
                      {report.questionText}
                    </p>
                    <p className="mt-1 text-xs font-black text-brand-700">
                      正解：{report.displayAnswer}（{report.answerReading}）
                    </p>
                    {report.note && (
                      <p className="mt-1.5 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
                        メモ：{report.note}
                      </p>
                    )}

                    <div className="mt-2.5 flex justify-end gap-2">
                      {report.status !== 'resolved' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleChangeReportStatus(report.id, 'resolved')}
                          className="quiz-tap rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                        >
                          対応済み
                        </button>
                      )}
                      {report.status !== 'dismissed' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleChangeReportStatus(report.id, 'dismissed')}
                          className="quiz-tap rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-600 disabled:opacity-50"
                        >
                          却下
                        </button>
                      )}
                      {report.status !== 'open' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleChangeReportStatus(report.id, 'open')}
                          className="quiz-tap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 disabled:opacity-50"
                        >
                          未対応に戻す
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </AppFrame>
  );
};
