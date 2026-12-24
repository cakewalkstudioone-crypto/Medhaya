import { describe, expect, it } from 'vitest';
import {
  escapeCsvField,
  formatQuestionCsvRow,
  parseMultiValueList,
  suggestNextQuestionId,
  validateProposalFields,
} from '../csvFormatter';
import { EXPECTED_CSV_HEADERS, parseQuestionsCsv } from '../questionParser';
import type { ProposalFields } from '../../types/quiz';

describe('csvFormatter', () => {
  it('RFC 4180準拠でカンマ・二重引用符・改行を正しくエスケープする', () => {
    expect(escapeCsvField('通常文字列')).toBe('通常文字列');
    expect(escapeCsvField('A, B')).toBe('"A, B"');
    expect(escapeCsvField('引用 "TRAb" テスト')).toBe('"引用 ""TRAb"" テスト"');
    expect(escapeCsvField('1行目\n2行目')).toBe('"1行目\n2行目"');
  });

  it('カンマ・読点・改行・パイプ混在入力を重複なく配列へ正規化する', () => {
    expect(
      parseMultiValueList('MCN, SCN\nSPN|PDAC、MCN'),
    ).toEqual(['MCN', 'SCN', 'SPN', 'PDAC']);
  });

  it('生成したCSV行をparseQuestionsCsvへ通して完全ラウンドトリップできる', () => {
    const fields: ProposalFields = {
      category: '消化器',
      examType: '国試',
      question: '激しい痛みがあり, "背部放散" を認める急性疾患は？',
      triggerWord: '背部放散',
      displayAnswer: '急性膵炎',
      answerReading: 'きゅうせいすいえん',
      charType: 'hiragana',
      trapAnswers: ['まんせいすいえん', 'きゅうせいたんのうえん'],
      aliases: ['AP'],
      confirmPrefixLength: 6,
      explanation: '1行目の解説, "引用" あり\n2行目の補足。',
      author: 'Dr.テスト',
    };

    const validation = validateProposalFields(fields);
    expect(validation.valid).toBe(true);

    const csvRow = formatQuestionCsvRow('GI099', validation.normalizedFields);
    const fullCsv = `${EXPECTED_CSV_HEADERS.join(',')}\n${csvRow}`;
    const parsed = parseQuestionsCsv(fullCsv);

    expect(parsed.skippedCount).toBe(0);
    expect(parsed.questions).toHaveLength(1);
    expect(parsed.questions[0]).toEqual({
      id: 'GI099',
      category: '消化器',
      examType: '国試',
      question: '激しい痛みがあり, "背部放散" を認める急性疾患は？',
      triggerWord: '背部放散',
      displayAnswer: '急性膵炎',
      answerReading: 'きゅうせいすいえん',
      charType: 'hiragana',
      trapAnswers: ['まんせいすいえん', 'きゅうせいたんのうえん'],
      aliases: ['AP'],
      confirmPrefixLength: 6,
      explanation: '1行目の解説, "引用" あり\n2行目の補足。',
      author: 'Dr.テスト',
    });
  });

  it('trigger_word不一致やtrap_answers文字種不一致をバリデーションで検出する', () => {
    const bad = validateProposalFields({
      category: '循環器',
      examType: 'CBT',
      question: '心電図でf波を認める不整脈は？',
      triggerWord: '存在しない語',
      displayAnswer: '心房細動',
      answerReading: 'AF',
      charType: 'alphanumeric',
      trapAnswers: ['しんぼうそどう'],
      aliases: [],
      confirmPrefixLength: 5,
      explanation: '解説テキスト',
      author: '',
    });

    expect(bad.valid).toBe(false);
    expect(bad.errors.length).toBeGreaterThanOrEqual(3);
  });

  it('既存IDと重複しない連番IDを自動提案できる', () => {
    const existing = new Set(['GI001', 'GI002', 'GI003']);
    expect(suggestNextQuestionId('消化器', existing)).toBe('GI004');
    expect(suggestNextQuestionId('未知科目', existing)).toBe('MD001');
  });
});
