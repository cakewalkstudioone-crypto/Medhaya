import { describe, expect, it } from 'vitest';
import { CPU_FIXED_TAP_INTERVAL_MS } from '../gameConfig';
import {
  calculateAverageCorrectBuzzChar,
  createCpuRoundPlan,
  getTriggerEndCharIndex,
  selectQuestionsForMatch,
} from '../pveEngine';
import { SAMPLE_FALLBACK_QUESTIONS } from '../sampleQuestions';

describe('pveEngine', () => {
  it('trigger_wordの末尾文字位置を正しく算出する', () => {
    const q = SAMPLE_FALLBACK_QUESTIONS[0];
    const endIdx = getTriggerEndCharIndex(q);
    const chars = Array.from(q.question);
    expect(chars.slice(0, endIdx).join('').endsWith(q.triggerWord)).toBe(true);
  });

  it('CPUレベル（教授 < 研修医 < 医学生）で押下タイミングに大きな差がつき、入力速度は研修医基準で固定される', () => {
    const q = SAMPLE_FALLBACK_QUESTIONS[0];
    const totalChars = Array.from(q.question).length;
    const professor = createCpuRoundPlan(q, 'fast', () => 0.5);
    const resident = createCpuRoundPlan(q, 'normal', () => 0.5);
    const student = createCpuRoundPlan(q, 'slow', () => 0.5);

    expect(professor.willMistake).toBe(false);
    expect(resident.willMistake).toBe(false);
    expect(student.willMistake).toBe(false);

    expect(professor.buzzCharIndex).toBeLessThan(resident.buzzCharIndex);
    expect(resident.buzzCharIndex).toBeLessThanOrEqual(student.buzzCharIndex);
    expect(student.buzzCharIndex).toBe(totalChars);

    expect(professor.postFullTextDelayMs).toBe(0);
    expect(student.postFullTextDelayMs).toBeGreaterThan(resident.postFullTextDelayMs);

    expect(professor.tapIntervalMs).toBe(CPU_FIXED_TAP_INTERVAL_MS);
    expect(resident.tapIntervalMs).toBe(CPU_FIXED_TAP_INTERVAL_MS);
    expect(student.tapIntervalMs).toBe(CPU_FIXED_TAP_INTERVAL_MS);

    expect(professor.resumeDelayMs).toBeLessThan(resident.resumeDelayMs);
    expect(resident.resumeDelayMs).toBeLessThan(student.resumeDelayMs);
  });

  it('CPUが誤答プランになったとき、trap_answers由来の分岐点で誤答ステップを生成する', () => {
    const q = SAMPLE_FALLBACK_QUESTIONS[0];
    const plan = createCpuRoundPlan(q, 'normal', () => 0.01);
    expect(plan.willMistake).toBe(true);
    const lastStep = plan.steps[plan.steps.length - 1];
    expect(lastStep.isCorrect).toBe(false);
  });

  it('confirmPrefixLength設定問題では先頭N文字到達でCPUの正解ステップが完了する', () => {
    const q = SAMPLE_FALLBACK_QUESTIONS[4];
    const plan = createCpuRoundPlan(q, 'normal', () => 0.8);
    expect(plan.willMistake).toBe(false);
    expect(plan.steps).toHaveLength(11);
  });

  it('カテゴリ絞り込みと予備問題選出が正しく動作する', () => {
    const selected = selectQuestionsForMatch(SAMPLE_FALLBACK_QUESTIONS, ['消化器'], 2, 1, () => 0.3);
    expect(selected.every((q) => q.category === '消化器')).toBe(true);
    expect(selected.length).toBeLessThanOrEqual(3);
  });

  it('平均押下文字数を正解ログのみから算出する', () => {
    const avg = calculateAverageCorrectBuzzChar('u1', [
      {
        buzzHistory: [
          { uid: 'u1', charIndex: 12, result: 'correct' },
          { uid: 'u2', charIndex: 10, result: 'wrong' },
        ],
      },
      {
        buzzHistory: [
          { uid: 'u1', charIndex: 8, result: 'wrong' },
          { uid: 'u1', charIndex: 18, result: 'correct' },
        ],
      },
    ]);
    expect(avg).toBe(15);
    expect(calculateAverageCorrectBuzzChar('u3', [])).toBe(Number.POSITIVE_INFINITY);
  });
});
