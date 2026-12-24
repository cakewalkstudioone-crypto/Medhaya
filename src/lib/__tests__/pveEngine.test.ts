import { describe, expect, it } from 'vitest';
import {
  calculateAverageCorrectBuzzChar,
  createCpuRoundPlan,
  getTriggerEndCharIndex,
  selectQuestionsForMatch,
} from '../pveEngine';
import { SAMPLE_FALLBACK_QUESTIONS } from '../sampleQuestions';

describe('pveEngine', () => {
  it('trigger_wordの末尾文字位置を正しく算出する', () => {
    const q = SAMPLE_FALLBACK_QUESTIONS[0]; // 「...痛みの背部放散や...」
    const endIdx = getTriggerEndCharIndex(q);
    const chars = Array.from(q.question);
    expect(chars.slice(0, endIdx).join('').endsWith(q.triggerWord)).toBe(true);
  });

  it('CPU速度（はやい < ふつう < ゆっくり）に応じて反応文字位置とタップ間隔が変わる', () => {
    const q = SAMPLE_FALLBACK_QUESTIONS[0];
    // 常に中央値寄りの乱数（誤答判定は0.5 > mistakeProbabilityなので正解プラン）
    const fast = createCpuRoundPlan(q, 'fast', () => 0.5);
    const normal = createCpuRoundPlan(q, 'normal', () => 0.5);
    const slow = createCpuRoundPlan(q, 'slow', () => 0.5);

    expect(fast.willMistake).toBe(false);
    expect(fast.buzzCharIndex).toBeLessThanOrEqual(normal.buzzCharIndex);
    expect(normal.buzzCharIndex).toBeLessThanOrEqual(slow.buzzCharIndex);
    expect(fast.tapIntervalMs).toBeLessThan(normal.tapIntervalMs);
    expect(normal.tapIntervalMs).toBeLessThan(slow.tapIntervalMs);
  });

  it('CPUが誤答プランになったとき、trap_answers由来の分岐点で誤答ステップを生成する', () => {
    const q = SAMPLE_FALLBACK_QUESTIONS[0]; // きゅうせいすいえん vs まんせいすいえん / きゅうせいたんのうえん
    // 最初の乱数が0.01（mistakeProbability未満）なので誤答プランになる
    const plan = createCpuRoundPlan(q, 'normal', () => 0.01);
    expect(plan.willMistake).toBe(true);
    const lastStep = plan.steps[plan.steps.length - 1];
    expect(lastStep.isCorrect).toBe(false);
  });

  it('confirmPrefixLength設定問題では先頭N文字到達でCPUの正解ステップが完了する', () => {
    const q = SAMPLE_FALLBACK_QUESTIONS[4]; // confirmPrefixLength: 11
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
