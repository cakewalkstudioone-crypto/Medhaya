import React, { useEffect, useMemo, useState } from 'react';
import { AppFrame, MuteToggleButton } from '../components/layout/AppFrame';
import { useAuth } from '../hooks/useAuth';
import { useQuestions } from '../hooks/useQuestions';
import {
  copyTextToClipboard,
  formatQuestionCsvRow,
  parseMultiValueList,
  suggestNextQuestionId,
  validateProposalFields,
} from '../lib/csvFormatter';
import { EXAM_TYPES } from '../lib/gameConfig';
import { getProposalCooldownRemainingMs, submitProposal } from '../lib/proposals';
import { detectCharType } from '../lib/questionParser';
import type { CharType, ExamType, ProposalFields } from '../types/quiz';

const CUSTOM_CATEGORY_VALUE = '__CUSTOM__';

const DEFAULT_CATEGORIES = [
  '消化器',
  '循環器',
  '呼吸器',
  '腎臓',
  '内分泌',
  '血液',
  '神経',
  '生化学',
  '微生物',
  '薬理',
  '免疫',
  '解剖',
];

const CHAR_TYPE_OPTIONS: readonly { value: CharType; label: string }[] = [
  { value: 'hiragana', label: 'ひらがな' },
  { value: 'katakana', label: 'カタカナ' },
  { value: 'alphanumeric', label: '英数字（A-Z, 0-9, -）' },
];

export const ProposePage: React.FC = () => {
  const { user, profile } = useAuth();
  const { questions, categories: loadedCategories } = useQuestions(false);

  const categoryChoices = useMemo(() => {
    return Array.from(new Set([...loadedCategories, ...DEFAULT_CATEGORIES]));
  }, [loadedCategories]);

  const existingIds = useMemo(() => new Set(questions.map((q) => q.id)), [questions]);

  const [categorySelect, setCategorySelect] = useState<string>('消化器');
  const [customCategory, setCustomCategory] = useState<string>('');
  const [examType, setExamType] = useState<ExamType>('CBT');
  const [questionText, setQuestionText] = useState<string>('');
  const [triggerWord, setTriggerWord] = useState<string>('');
  const [displayAnswer, setDisplayAnswer] = useState<string>('');
  const [answerReading, setAnswerReading] = useState<string>('');
  const [charType, setCharType] = useState<CharType>('hiragana');
  const [charTypeManuallySet, setCharTypeManuallySet] = useState<boolean>(false);
  const [trapAnswersRaw, setTrapAnswersRaw] = useState<string>('');
  const [aliasesRaw, setAliasesRaw] = useState<string>('');
  const [confirmPrefixRaw, setConfirmPrefixRaw] = useState<string>('');
  const [explanation, setExplanation] = useState<string>('');
  const [author, setAuthor] = useState<string>(profile?.nickname ?? '');

  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [submitState, setSubmitState] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [cooldownSec, setCooldownSec] = useState<number>(() =>
    Math.ceil(getProposalCooldownRemainingMs() / 1000),
  );

  // プロフィール取得後に作成者が未入力ならニックネームを自動セット
  useEffect(() => {
    if (profile?.nickname && author === '') {
      setAuthor(profile.nickname);
    }
  }, [profile?.nickname, author]);

  // 連投防止クールダウンの1秒更新
  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      const rem = Math.ceil(getProposalCooldownRemainingMs() / 1000);
      setCooldownSec(rem);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSec]);

  // 正解の読みから文字種を自動検出（手動変更していない場合）
  const handleAnswerReadingChange = (value: string) => {
    setAnswerReading(value);
    if (!charTypeManuallySet) {
      const detected = detectCharType(value);
      if (detected) {
        setCharType(detected);
      }
    }
  };

  const resolvedCategory =
    categorySelect === CUSTOM_CATEGORY_VALUE ? customCategory.trim() : categorySelect;

  const confirmPrefixLength = useMemo<number | null>(() => {
    const trimmed = confirmPrefixRaw.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : -1;
  }, [confirmPrefixRaw]);

  const draftFields: ProposalFields = useMemo(
    () => ({
      category: resolvedCategory,
      examType,
      question: questionText,
      triggerWord,
      displayAnswer,
      answerReading,
      charType,
      trapAnswers: parseMultiValueList(trapAnswersRaw),
      aliases: parseMultiValueList(aliasesRaw),
      confirmPrefixLength,
      explanation,
      author,
    }),
    [
      resolvedCategory,
      examType,
      questionText,
      triggerWord,
      displayAnswer,
      answerReading,
      charType,
      trapAnswersRaw,
      aliasesRaw,
      confirmPrefixLength,
      explanation,
      author,
    ],
  );

  const validation = useMemo(() => validateProposalFields(draftFields), [draftFields]);

  const previewId = useMemo(
    () => suggestNextQuestionId(resolvedCategory || 'MD', existingIds),
    [resolvedCategory, existingIds],
  );

  const csvPreviewRow = useMemo(() => {
    if (!validation.valid) return '';
    return formatQuestionCsvRow(previewId, validation.normalizedFields);
  }, [previewId, validation]);

  const triggerMatchState = useMemo<'empty' | 'ok' | 'mismatch'>(() => {
    if (!triggerWord.trim()) return 'empty';
    return questionText.includes(triggerWord.trim()) ? 'ok' : 'mismatch';
  }, [questionText, triggerWord]);

  const handleCopyCsv = async () => {
    if (!csvPreviewRow) return;
    const ok = await copyTextToClipboard(csvPreviewRow);
    setCopyFeedback(ok ? 'CSV行をコピーしました！' : 'コピーに失敗しました（手動選択してください）');
    window.setTimeout(() => setCopyFeedback(null), 2200);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitState(null);

    if (!user || !profile) return;
    if (!validation.valid) {
      setSubmitState({ type: 'err', text: validation.errors[0] });
      return;
    }

    setSubmitting(true);
    try {
      await submitProposal({
        csvRow: csvPreviewRow,
        fields: validation.normalizedFields,
        submitterUid: user.uid,
        submitterNickname: profile.nickname,
      });

      setCooldownSec(Math.ceil(getProposalCooldownRemainingMs() / 1000));
      setSubmitState({
        type: 'ok',
        text: '問題提案を送信しました！管理者の確認後に問題集へ反映されます。',
      });

      // 次の問題を入力しやすいように入力欄をクリア（科目・試験区分・作成者は保持）
      setQuestionText('');
      setTriggerWord('');
      setDisplayAnswer('');
      setAnswerReading('');
      setCharTypeManuallySet(false);
      setTrapAnswersRaw('');
      setAliasesRaw('');
      setConfirmPrefixRaw('');
      setExplanation('');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : '提案の送信に失敗しました。通信環境を確認してください。';
      setSubmitState({ type: 'err', text: msg });
    } finally {
      setSubmitting(false);
    }
  };

  const header = (
    <header className="sticky top-0 z-10 flex items-center justify-between bg-brand-600 px-4 py-3 text-white shadow-sm">
      <div>
        <h1 className="text-base font-black leading-tight">問題提案</h1>
        <p className="text-[11px] font-bold text-blue-100">CSV行プレビュー＆送信</p>
      </div>
      <MuteToggleButton className="bg-white/15 text-white active:bg-white/25" />
    </header>
  );

  return (
    <AppFrame header={header} showBottomNav bodyClassName="gap-3.5 p-3.5 pb-6">
      <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
        <section className="space-y-3 rounded-2xl bg-white p-4 shadow-card">
          {/* 1. 科目・ジャンル & 2. 試験区分 */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="prop-cat" className="block text-xs font-bold text-slate-700">
                科目・ジャンル <span className="text-rose-500">*</span>
              </label>
              <select
                id="prop-cat"
                value={categorySelect}
                onChange={(e) => setCategorySelect(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-2.5 text-sm font-bold text-slate-800 outline-none focus:border-brand-500 focus:bg-white"
              >
                {categoryChoices.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
                <option value={CUSTOM_CATEGORY_VALUE}>その他（自由入力）</option>
              </select>
            </div>

            <div>
              <label htmlFor="prop-exam" className="block text-xs font-bold text-slate-700">
                試験区分 <span className="text-rose-500">*</span>
              </label>
              <select
                id="prop-exam"
                value={examType}
                onChange={(e) => setExamType(e.target.value as ExamType)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-2.5 text-sm font-bold text-slate-800 outline-none focus:border-brand-500 focus:bg-white"
              >
                {EXAM_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {categorySelect === CUSTOM_CATEGORY_VALUE && (
            <div>
              <label htmlFor="prop-custom-cat" className="block text-xs font-bold text-slate-700">
                科目名を入力 <span className="text-rose-500">*</span>
              </label>
              <input
                id="prop-custom-cat"
                type="text"
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                placeholder="例：救急・公衆衛生"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-brand-500 focus:bg-white"
              />
            </div>
          )}

          {/* 3. 問題文 */}
          <div>
            <label htmlFor="prop-question" className="block text-xs font-bold text-slate-700">
              問題文（広い条件 → 決定ワードの順） <span className="text-rose-500">*</span>
            </label>
            <textarea
              id="prop-question"
              rows={3}
              value={questionText}
              onChange={(e) => setQuestionText(e.target.value)}
              placeholder="例：激しい心窩部痛を主訴とし、痛みの背部放散や血中リパーゼ上昇を認める急性疾患は何？"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm leading-relaxed text-slate-800 outline-none focus:border-brand-500 focus:bg-white"
            />
          </div>

          {/* 4. 確定ワード（リアルタイム検証） */}
          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="prop-trigger" className="text-xs font-bold text-slate-700">
                確定ワード（trigger_word） <span className="text-rose-500">*</span>
              </label>
              {triggerMatchState === 'ok' && (
                <span className="text-[11px] font-black text-emerald-600">○ 問題文に一致</span>
              )}
              {triggerMatchState === 'mismatch' && (
                <span className="text-[11px] font-black text-rose-600">× 問題文内にありません</span>
              )}
            </div>
            <input
              id="prop-trigger"
              type="text"
              value={triggerWord}
              onChange={(e) => setTriggerWord(e.target.value)}
              placeholder="例：背部放散"
              className={`mt-1 w-full rounded-xl border px-3 py-2.5 text-sm text-slate-800 outline-none ${
                triggerMatchState === 'mismatch'
                  ? 'border-rose-400 bg-rose-50'
                  : 'border-slate-300 bg-slate-50 focus:border-brand-500 focus:bg-white'
              }`}
            />
          </div>

          {/* 5. 正式名称 & 6. 正解の読み */}
          <div>
            <label htmlFor="prop-display" className="block text-xs font-bold text-slate-700">
              正式名称（display_answer） <span className="text-rose-500">*</span>
            </label>
            <input
              id="prop-display"
              type="text"
              value={displayAnswer}
              onChange={(e) => setDisplayAnswer(e.target.value)}
              placeholder="例：急性膵炎 / 膵管内乳頭粘液性腫瘍（IPMN）"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-brand-500 focus:bg-white"
            />
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label htmlFor="prop-reading" className="block text-xs font-bold text-slate-700">
                正解の読み・パネル文字 <span className="text-rose-500">*</span>
              </label>
              <input
                id="prop-reading"
                type="text"
                value={answerReading}
                onChange={(e) => handleAnswerReadingChange(e.target.value)}
                placeholder="例：きゅうせいすいえん / IPMN"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm font-bold text-slate-800 outline-none focus:border-brand-500 focus:bg-white"
              />
            </div>

            {/* 7. 文字種 */}
            <div>
              <label htmlFor="prop-chartype" className="block text-xs font-bold text-slate-700">
                文字種（自動検出＋手動修正可）
              </label>
              <select
                id="prop-chartype"
                value={charType}
                onChange={(e) => {
                  setCharType(e.target.value as CharType);
                  setCharTypeManuallySet(true);
                }}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-2.5 text-sm font-bold text-slate-800 outline-none focus:border-brand-500 focus:bg-white"
              >
                {CHAR_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 8. ひっかけ用の間違い解答 */}
          <div>
            <label htmlFor="prop-traps" className="block text-xs font-bold text-slate-700">
              ひっかけ用の間違い解答（カンマ・改行・| 区切り）
            </label>
            <textarea
              id="prop-traps"
              rows={2}
              value={trapAnswersRaw}
              onChange={(e) => setTrapAnswersRaw(e.target.value)}
              placeholder="正解と同じ文字種で最大5個程度（例：まんせいすいえん, きゅうせいたんのうえん）"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-800 outline-none focus:border-brand-500 focus:bg-white"
            />
            {draftFields.trapAnswers.length > 0 && (
              <p className="mt-1 text-[11px] font-medium text-slate-500">
                結合プレビュー：<code className="rounded bg-slate-100 px-1">{draftFields.trapAnswers.join('|')}</code>
              </p>
            )}
          </div>

          {/* 9. 略称・別解 & 10. 先頭確定文字数 */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="prop-aliases" className="block text-xs font-bold text-slate-700">
                略称・別解（任意）
              </label>
              <input
                id="prop-aliases"
                type="text"
                value={aliasesRaw}
                onChange={(e) => setAliasesRaw(e.target.value)}
                placeholder="例：AP, 急性すい炎"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-800 outline-none focus:border-brand-500 focus:bg-white"
              />
            </div>

            <div>
              <label htmlFor="prop-prefix" className="block text-xs font-bold text-slate-700">
                先頭確定文字数（任意）
              </label>
              <input
                id="prop-prefix"
                type="number"
                min={1}
                inputMode="numeric"
                value={confirmPrefixRaw}
                onChange={(e) => setConfirmPrefixRaw(e.target.value)}
                placeholder="空欄＝全文字"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-800 outline-none focus:border-brand-500 focus:bg-white"
              />
            </div>
          </div>

          {/* 11. 解説 */}
          <div>
            <label htmlFor="prop-explanation" className="block text-xs font-bold text-slate-700">
              解説（1〜2行） <span className="text-rose-500">*</span>
            </label>
            <textarea
              id="prop-explanation"
              rows={2}
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              placeholder="例：重症例では早期経腸栄養を検討する。原因は男性でアルコール、女性で胆石が多い。"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm leading-relaxed text-slate-800 outline-none focus:border-brand-500 focus:bg-white"
            />
          </div>

          {/* 作成者 */}
          <div>
            <label htmlFor="prop-author" className="block text-xs font-bold text-slate-700">
              作成者ニックネーム（任意・空欄可）
            </label>
            <input
              id="prop-author"
              type="text"
              maxLength={24}
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-800 outline-none focus:border-brand-500 focus:bg-white"
            />
          </div>
        </section>

        {/* RFC 4180 CSV 1行プレビュー＆コピー */}
        <section className="rounded-2xl bg-white p-4 shadow-card">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-black text-slate-700">
              CSV 1行プレビュー（RFC 4180準拠・仮ID: {previewId}）
            </h2>
            <button
              type="button"
              disabled={!validation.valid}
              onClick={() => void handleCopyCsv()}
              className="quiz-tap rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40"
            >
              CSV行をコピー
            </button>
          </div>

          {validation.valid ? (
            <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all rounded-xl bg-slate-900 p-3 font-mono text-[11px] leading-relaxed text-emerald-300">
              {csvPreviewRow}
            </pre>
          ) : (
            <ul className="mt-2 space-y-1 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
              {validation.errors.map((err, idx) => (
                <li key={idx}>・{err}</li>
              ))}
            </ul>
          )}

          {copyFeedback && (
            <p className="mt-2 text-xs font-bold text-emerald-700">{copyFeedback}</p>
          )}
        </section>

        {submitState && (
          <div
            role="status"
            className={`rounded-xl border px-3.5 py-2.5 text-xs font-bold ${
              submitState.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-700'
            }`}
          >
            {submitState.text}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting || !validation.valid || cooldownSec > 0}
          className="quiz-tap w-full rounded-2xl bg-brand-600 py-4 text-sm font-black text-white shadow-sm transition active:translate-y-0.5 active:bg-brand-700 disabled:opacity-50"
        >
          {submitting
            ? '送信中...'
            : cooldownSec > 0
              ? `連続送信待機中（あと ${cooldownSec} 秒）`
              : '提案を送信する'}
        </button>
      </form>
    </AppFrame>
  );
};
