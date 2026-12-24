import { describe, expect, it } from 'vitest';
import {
  evaluatePanelInput,
  generatePanelsForIndex,
  splitQuestionWithTrigger,
} from '../panelGenerator';
import { detectCharType, parseQuestionsCsv, stripUtf8Bom } from '../questionParser';

describe('questionParser', () => {
  it('UTF-8 BOMを除去できる', () => {
    expect(stripUtf8Bom('\uFEFFid,category')).toBe('id,category');
    expect(stripUtf8Bom('id,category')).toBe('id,category');
  });

  it('answer_readingから文字種を自動判定できる', () => {
    expect(detectCharType('きゅうせいすいえん')).toBe('hiragana');
    expect(detectCharType('アシドーシス')).toBe('katakana');
    expect(detectCharType('HLA-B27')).toBe('alphanumeric');
    expect(detectCharType('混合ABC')).toBeNull();
  });

  it('RFC 4180準拠でカンマ・エスケープ引用符・改行を含み、不正行を安全にスキップする', () => {
    const csv = [
      '\uFEFFid,category,exam_type,question,trigger_word,display_answer,answer_reading,char_type,trap_answers,aliases,confirm_prefix_length,explanation,author',
      'T001,消化器,CBT,"激しい痛みがあり, 背部放散を認める疾患は？",背部放散,急性膵炎,きゅうせいすいえん,,まんせいすいえん|きゅうせいたんのうえん,AP,,"説明に, ""引用"" を含む\n2行目の解説",admin',
      'BAD1,消化器,CBT,問題文にワードがない,存在しない語,膵炎,すいえん,hiragana,たんのうえん,,,スキップされるべき,admin',
      'BAD2,消化器,CBT,文字種が一致しない,文字種,IPMN,IPMN,hiragana,MCN,,,スキップされるべき,admin',
      'T001,消化器,CBT,ID重複行背部放散,背部放散,急性膵炎,きゅうせいすいえん,hiragana,まんせいすいえん,,,重複スキップ,admin',
      'T002,免疫,国試,強直性脊椎炎と関連するHLA型は？,強直性脊椎炎,HLA-B27,hla-b27,alphanumeric,hla-b51|hla-dr4,,,大文字正規化テスト,admin',
    ].join('\n');

    const result = parseQuestionsCsv(csv);
    expect(result.questions).toHaveLength(2);
    expect(result.skippedCount).toBe(3);

    expect(result.questions[0].charType).toBe('hiragana');
    expect(result.questions[0].explanation).toBe('説明に, "引用" を含む\n2行目の解説');
    expect(result.questions[1].answerReading).toBe('HLA-B27');
    expect(result.questions[1].trapAnswers).toEqual(['HLA-B51', 'HLA-DR4']);
  });
});

describe('panelGenerator', () => {
  it('正解文字とtrap_answersの同一位置文字がパネルに必ず含まれ、重複がない', () => {
    const question = {
      answerReading: 'きゅうせいすいえん',
      charType: 'hiragana' as const,
      trapAnswers: ['まんせいすいえん', 'きゅうせいたんのうえん', 'いせんこう'],
    };

    // index 4: 正解='い', まんせい='す', たんのうえん='い'(重複), いせんこう='う'
    const panelsAt4 = generatePanelsForIndex(question, 4, 8, () => 0.42);
    expect(panelsAt4).toHaveLength(8);
    expect(new Set(panelsAt4).size).toBe(8);
    expect(panelsAt4).toContain('い');
    expect(panelsAt4).toContain('す');
    expect(panelsAt4).toContain('う');

    // index 5: 正解='す', まんせい='い', たんのうえん='た'（いせんこうは範囲外）
    const panelsAt5 = generatePanelsForIndex(question, 5, 8, () => 0.42);
    expect(panelsAt5).toHaveLength(8);
    expect(new Set(panelsAt5).size).toBe(8);
    expect(panelsAt5).toContain('す');
    expect(panelsAt5).toContain('い');
    expect(panelsAt5).toContain('た');
  });

  it('パネル枚数定数を4〜12の間で変更できる', () => {
    const question = {
      answerReading: 'アシドーシス',
      charType: 'katakana' as const,
      trapAnswers: ['アルカローシス', 'アポトーシス'],
    };

    expect(generatePanelsForIndex(question, 1, 4, () => 0.1)).toHaveLength(4);
    const twelve = generatePanelsForIndex(question, 1, 12, () => 0.7);
    expect(twelve).toHaveLength(12);
    expect(new Set(twelve).size).toBe(12);
  });

  it('ハイフンはanswer_readingに含まれる場合のみ候補に出す', () => {
    const withHyphen = {
      answerReading: 'HLA-B27',
      charType: 'alphanumeric' as const,
      trapAnswers: ['HLA-B51', 'HLA-DR4'],
    };
    const panelsAtHyphen = generatePanelsForIndex(withHyphen, 3, 8, () => 0.5);
    expect(panelsAtHyphen).toContain('-');

    const withoutHyphen = {
      answerReading: 'IPMN',
      charType: 'alphanumeric' as const,
      trapAnswers: ['MCN', 'SCN', 'PD-L1'],
    };
    for (let i = 0; i < 4; i += 1) {
      const panels = generatePanelsForIndex(withoutHyphen, i, 12, () => 0.3);
      expect(panels).not.toContain('-');
    }
  });

  it('1文字目のミスでも即座にwrongを返す', () => {
    const question = {
      answerReading: 'IPMN',
      charType: 'alphanumeric' as const,
      confirmPrefixLength: null,
    };

    const res = evaluatePanelInput(question, '', 'm');
    expect(res).toEqual({
      status: 'wrong',
      wrongAnswer: 'M',
      expectedChar: 'I',
      tappedChar: 'M',
      charIndex: 0,
    });
  });

  it('confirmPrefixLength到達で早期正解確定する（小文字・長音含む）', () => {
    const question = {
      answerReading: 'きゅうせいこうまくがいけっしゅ',
      charType: 'hiragana' as const,
      confirmPrefixLength: 11,
    };

    const mid = evaluatePanelInput(question, 'きゅうせいこうまくが', 'く');
    expect(mid.status).toBe('wrong');
    if (mid.status === 'wrong') {
      expect(mid.wrongAnswer).toBe('きゅうせいこうまくがく');
    }

    const done = evaluatePanelInput(question, 'きゅうせいこうまくが', 'い');
    expect(done).toEqual({
      status: 'correct',
      finalPrefix: 'きゅうせいこうまくがい',
      completedLength: 11,
    });
  });

  it('英数字の小文字入力を大文字へ正規化して正解判定できる', () => {
    const question = {
      answerReading: 'HLA-B27',
      charType: 'alphanumeric' as const,
      confirmPrefixLength: null,
    };

    const next = evaluatePanelInput(question, '', 'h');
    expect(next).toEqual({
      status: 'continue',
      nextPrefix: 'H',
      nextCharIndex: 1,
    });
  });

  it('splitQuestionWithTriggerでtrigger_wordを正確に3分割する', () => {
    const seg = splitQuestionWithTrigger(
      '動脈血pHが7.35未満に低下した病態をカタカナで何という？',
      '7.35未満',
    );
    expect(seg).toEqual({
      before: '動脈血pHが',
      trigger: '7.35未満',
      after: 'に低下した病態をカタカナで何という？',
      found: true,
    });
  });
});
