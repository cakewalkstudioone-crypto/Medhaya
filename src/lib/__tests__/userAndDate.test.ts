import { describe, expect, it } from 'vitest';
import {
  calculateNextLoginStreak,
  formatJstDateTime,
  getJstDateString,
} from '../jstDate';
import {
  calculateWinRatePercent,
  sanitizeNickname,
  validateNickname,
} from '../userProfile';

describe('jstDate (Asia/Tokyo基準の連続ログイン判定)', () => {
  it('UTC時刻から日本時間(Asia/Tokyo)の日付境界を正確に判定できる', () => {
    // 2026-05-01 14:59:59 UTC = 2026-05-01 23:59:59 JST
    const beforeMidnightJst = Date.UTC(2026, 4, 1, 14, 59, 59);
    // 2026-05-01 15:00:00 UTC = 2026-05-02 00:00:00 JST
    const afterMidnightJst = Date.UTC(2026, 4, 1, 15, 0, 0);

    expect(getJstDateString(beforeMidnightJst)).toBe('2026-05-01');
    expect(getJstDateString(afterMidnightJst)).toBe('2026-05-02');
    expect(formatJstDateTime(afterMidnightJst)).toBe('2026/05/02 00:00');
  });

  it('同日ログインは据え置き、翌日ログインは+1、2日以上空いたら1にリセットされる', () => {
    const day2MorningJst = Date.UTC(2026, 4, 1, 22, 0, 0); // 2026-05-02 07:00 JST

    // 同日
    expect(calculateNextLoginStreak('2026-05-02', 5, day2MorningJst)).toEqual({
      nextDateJst: '2026-05-02',
      nextStreak: 5,
      dateChanged: false,
    });

    // 昨日 → +1
    expect(calculateNextLoginStreak('2026-05-01', 5, day2MorningJst)).toEqual({
      nextDateJst: '2026-05-02',
      nextStreak: 6,
      dateChanged: true,
    });

    // 一昨日 → 1にリセット
    expect(calculateNextLoginStreak('2026-04-30', 5, day2MorningJst)).toEqual({
      nextDateJst: '2026-05-02',
      nextStreak: 1,
      dateChanged: true,
    });
  });

  it('月跨ぎ・うるう年の翌日判定を正確に処理できる', () => {
    // 2024-03-01 00:30 JST (2024年はうるう年)
    const march1Jst = Date.UTC(2024, 1, 29, 15, 30, 0);
    expect(calculateNextLoginStreak('2024-02-29', 3, march1Jst)).toEqual({
      nextDateJst: '2024-03-01',
      nextStreak: 4,
      dateChanged: true,
    });
  });
});

describe('userProfile validation', () => {
  it('制御文字除去・前後半角/全角スペースのトリムを行う', () => {
    expect(sanitizeNickname('  \u3000医学生\u0000\u200B太郎\n ')).toBe('医学生太郎');
  });

  it('2〜12文字のニックネーム制約を検証する', () => {
    expect(validateNickname('あ')).toEqual({
      ok: false,
      error: 'ニックネームは2文字以上で入力してください。',
    });
    expect(validateNickname('あいうえおかきくけこさしす')).toEqual({
      ok: false,
      error: 'ニックネームは12文字以内で入力してください。',
    });
    expect(validateNickname('  Dr.タロウ  ')).toEqual({
      ok: true,
      value: 'Dr.タロウ',
    });
  });

  it('勝率(%)を小数第1位で正しく計算する', () => {
    expect(calculateWinRatePercent(0, 0)).toBe(0);
    expect(calculateWinRatePercent(3, 1)).toBe(75);
    expect(calculateWinRatePercent(2, 1)).toBe(66.7);
  });
});
