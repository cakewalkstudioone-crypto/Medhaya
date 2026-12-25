import { describe, expect, it } from 'vitest';
import { calculateEloDelta, getExpectedWinScore } from '../elo';
import { getMatchmakingRatingRange } from '../matchmakingService';
import {
  determineRoomWinners,
  formatRuleLabel,
  generateRoomId,
  getCoordinatorUid,
  getRoomMaxMistakes,
  getRoomWinScore,
  isValidRoomId,
  normalizeBuzzHistory,
  normalizeRoomIdInput,
  parseRoomSnapshot,
  resolve1v1OutcomeForUser,
} from '../roomService';

describe('elo', () => {
  it('同レート同士の勝敗はK=32で+16 / -16、引き分けは0になる', () => {
    expect(getExpectedWinScore(1200, 1200)).toBeCloseTo(0.5, 5);
    expect(calculateEloDelta(1200, 1200, 'win', 32)).toBe(16);
    expect(calculateEloDelta(1200, 1200, 'loss', 32)).toBe(-16);
    expect(calculateEloDelta(1200, 1200, 'draw', 32)).toBe(0);
  });

  it('格上に勝った場合の増加量は格下に勝った場合より大きい', () => {
    const beatStronger = calculateEloDelta(1200, 1400, 'win', 32);
    const beatWeaker = calculateEloDelta(1200, 1000, 'win', 32);
    expect(beatStronger).toBeGreaterThan(beatWeaker);
  });
});

describe('matchmakingService', () => {
  it('5秒ごとに許容レート幅が初期±300から+150ずつ拡大する', () => {
    expect(getMatchmakingRatingRange(0)).toBe(300);
    expect(getMatchmakingRatingRange(4999)).toBe(300);
    expect(getMatchmakingRatingRange(5000)).toBe(450);
    expect(getMatchmakingRatingRange(10000)).toBe(600);
    expect(getMatchmakingRatingRange(15000)).toBe(750);
  });
});

describe('roomService', () => {
  it('6桁英数字ルームIDの生成と入力検証ができる', () => {
    const generated = generateRoomId(() => 0.25);
    expect(generated).toHaveLength(6);
    expect(isValidRoomId(generated)).toBe(true);
    expect(normalizeRoomIdInput(' ab 12cd ')).toBe('AB12CD');
    expect(isValidRoomId('AB12')).toBe(false);
    expect(isValidRoomId('AB-123')).toBe(false);
  });

  it('RTDBのオブジェクト形式buzzHistoryも正しく配列へ正規化する', () => {
    const normalized = normalizeBuzzHistory({
      '1': { uid: 'u2', charIndex: 12, result: 'correct' },
      '0': { uid: 'u1', charIndex: 8, result: 'wrong', wrongAnswer: 'あ' },
    });
    expect(normalized).toEqual([
      { uid: 'u1', charIndex: 8, result: 'wrong', wrongAnswer: 'あ' },
      { uid: 'u2', charIndex: 12, result: 'correct' },
    ]);
  });

  it('ホストがオフライン時はオンライン中UIDの辞書順先頭をコーディネーターに選ぶ', () => {
    const parsed = parseRoomSnapshot('AB12CD', {
      mode: 'multi',
      hostUid: 'u_host',
      status: 'playing',
      settings: { categories: [], totalQuestions: 5, maxPlayers: 6 },
      questionIds: ['GI001'],
      currentIndex: 0,
      players: {
        u_host: { nickname: 'Host', iconId: 'stethoscope', rating: 1200, score: 0, online: false },
        u_c: { nickname: 'C', iconId: 'pulse', rating: 1200, score: 2, online: true },
        u_b: { nickname: 'B', iconId: 'dna', rating: 1200, score: 2, online: true },
      },
    });
    expect(parsed).not.toBeNull();
    if (!parsed) return;
    expect(getCoordinatorUid(parsed)).toBe('u_b');
    expect(determineRoomWinners(parsed)).toEqual({
      winnerUids: ['u_c', 'u_b'],
      isTie: true,
      topScore: 2,
      aliveCount: 3,
    });
  });

  it('先取点・失格ミス数のデフォルト値（60pt・5ミス）とカスタム値を正しく解釈する', () => {
    const defaultRoom = parseRoomSnapshot('AB12CD', {
      mode: 'multi',
      hostUid: 'u1',
      status: 'waiting',
      settings: { categories: [], totalQuestions: 60, maxPlayers: 50 },
      players: {
        u1: { nickname: 'A', iconId: 'stethoscope', rating: 1200, score: 0, online: true },
      },
    });
    expect(defaultRoom).not.toBeNull();
    if (!defaultRoom) return;
    expect(getRoomWinScore(defaultRoom.settings)).toBe(60);
    expect(getRoomMaxMistakes(defaultRoom.settings)).toBe(5);
    expect(formatRuleLabel(60, 5)).toBe('60pt先取・5ミス失格');
    expect(defaultRoom.players.u1.mistakes).toBe(0);
    expect(defaultRoom.players.u1.disqualified).toBe(false);

    const customRoom = parseRoomSnapshot('EF34GH', {
      mode: 'multi',
      hostUid: 'u1',
      status: 'waiting',
      settings: {
        categories: [],
        totalQuestions: 60,
        maxPlayers: 50,
        winScore: 100,
        maxMistakes: 0,
      },
      players: {},
    });
    expect(customRoom).not.toBeNull();
    if (!customRoom) return;
    expect(getRoomWinScore(customRoom.settings)).toBe(100);
    expect(getRoomMaxMistakes(customRoom.settings)).toBe(0);
    expect(formatRuleLabel(100, 0)).toBe('100pt先取・失格なし');
  });

  it('複数人対戦では失格者を勝者候補から除外して生存者内の最高得点者を勝者にする', () => {
    const parsed = parseRoomSnapshot('AB12CD', {
      mode: 'multi',
      hostUid: 'u_a',
      status: 'finished',
      settings: { categories: [], totalQuestions: 60, maxPlayers: 6, winScore: 60, maxMistakes: 5 },
      questionIds: ['GI001'],
      currentIndex: 0,
      players: {
        u_a: {
          nickname: 'A',
          iconId: 'stethoscope',
          rating: 1200,
          score: 50,
          mistakes: 5,
          disqualified: true,
          online: true,
        },
        u_b: {
          nickname: 'B',
          iconId: 'pulse',
          rating: 1200,
          score: 20,
          mistakes: 2,
          disqualified: false,
          online: true,
        },
        u_c: {
          nickname: 'C',
          iconId: 'dna',
          rating: 1200,
          score: 10,
          mistakes: 1,
          disqualified: false,
          online: true,
        },
      },
    });
    expect(parsed).not.toBeNull();
    if (!parsed) return;
    expect(determineRoomWinners(parsed)).toEqual({
      winnerUids: ['u_b'],
      isTie: false,
      topScore: 20,
      aliveCount: 2,
    });
  });

  it('1v1でスコア同点時は平均押下文字数が少ない方を勝者にする（不戦勝・失格優先）', () => {
    const tieRoom = parseRoomSnapshot('AB12CD', {
      mode: '1v1',
      hostUid: 'u1',
      status: 'finished',
      finishReason: 'normal',
      settings: { categories: [], totalQuestions: 10, maxPlayers: 2 },
      questionIds: ['GI001', 'GI002'],
      currentIndex: 1,
      players: {
        u1: { nickname: 'A', iconId: 'stethoscope', rating: 1200, score: 1, online: true },
        u2: { nickname: 'B', iconId: 'pulse', rating: 1200, score: 1, online: true },
      },
      roundLogs: {
        0: { questionId: 'GI001', winnerUid: 'u1', buzzHistory: [{ uid: 'u1', charIndex: 10, result: 'correct' }] },
        1: { questionId: 'GI002', winnerUid: 'u2', buzzHistory: [{ uid: 'u2', charIndex: 18, result: 'correct' }] },
      },
    });
    expect(tieRoom).not.toBeNull();
    if (!tieRoom) return;
    expect(resolve1v1OutcomeForUser(tieRoom, 'u1')).toBe('win');
    expect(resolve1v1OutcomeForUser(tieRoom, 'u2')).toBe('loss');

    const forfeitRoom = { ...tieRoom, finishReason: 'forfeit' as const, forfeitWinnerUid: 'u2' };
    expect(resolve1v1OutcomeForUser(forfeitRoom, 'u1')).toBe('loss');
    expect(resolve1v1OutcomeForUser(forfeitRoom, 'u2')).toBe('win');

    const dqRoom = {
      ...tieRoom,
      players: {
        u1: { ...tieRoom.players.u1, score: 50, mistakes: 5, disqualified: true },
        u2: { ...tieRoom.players.u2, score: 10, mistakes: 0, disqualified: false },
      },
    };
    expect(resolve1v1OutcomeForUser(dqRoom, 'u1')).toBe('loss');
    expect(resolve1v1OutcomeForUser(dqRoom, 'u2')).toBe('win');
  });
});
