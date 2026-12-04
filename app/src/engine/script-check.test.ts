import { describe, expect, test } from 'vitest';
import {
  ALLOWED_SYMBOLS, OTHER_SCRIPT_PROBLEM, otherScriptProblem, otherScriptProblems, otherScriptRuns, scriptHeldStream,
} from '@/engine/script-check';
import { REASK_REASONS } from '@/provider/types';
import { reaskWordOf } from '@/engine/own/stages';

// Each family of script a model has glued, or could glue, into an English sentence: the run as written, and a sentence holding it.
const FAMILIES: [family: string, run: string, sentence: string][] = [
  ['CJK (Han)', '诚意', 'We doubt their诚意, on a deal with no history.'],
  ['CJK (kana)', 'テスト', 'The vendor ran a テスト of the service.'],
  ['Hangul', '팀', 'Report the failure to our tech팀 today.'],
  ['Cyrillic', 'меж', 'The deliverables are межdependent across orders.'],
  ['Greek', 'Ύ', 'The data is sensitive. Before Ύ the review closes.'],
  ['Arabic', 'عقد', 'The customer signed the عقد last week.'],
  ['Hebrew', 'חוזה', 'The customer signed the חוזה last week.'],
  ['Devanagari', 'अनुबंध', 'The customer signed the अनुबंध last week.'],
];

describe('a letter from another script is refused', () => {
  test.each(FAMILIES)('%s', (_family, run, sentence) => {
    expect(otherScriptRuns(sentence)).toEqual([run]);
    expect(otherScriptProblem(sentence)).toBe(OTHER_SCRIPT_PROBLEM);
    expect(otherScriptProblems([sentence])).toEqual([OTHER_SCRIPT_PROBLEM]);
  });

  test('every run is found, each once, in the order met', () => {
    expect(otherScriptRuns('a concrete商業 (business) term, then 商業 again and a тест')).toEqual(['商業', 'тест']);
  });

  test('a run in any one of several texts refuses them all, and the problem is said once', () => {
    expect(otherScriptProblems(['A plain sentence.', 'Another one with 可控 in it.', 'And 逾期 here.'])).toEqual([OTHER_SCRIPT_PROBLEM]);
  });

  test('the problem line quotes nothing the model wrote, and is a fixed re-ask word', () => {
    expect(OTHER_SCRIPT_PROBLEM).toMatch(/^[\x20-\x7e]+$/);
    expect(REASK_REASONS).toContain('another script');
    expect(reaskWordOf(OTHER_SCRIPT_PROBLEM)).toBe('another script');
  });
});

describe('Latin passes', () => {
  test.each([
    'Zürich', 'São Paulo', 'Société Générale', 'naïve', 'Œuvre', 'Łódź', 'Ærø', 'Straße', 'Dvořák', 'İstanbul', 'Ångström', 'façade',
  ])('%s', (word) => {
    expect(otherScriptRuns(`The office in ${word} signs today.`)).toEqual([]);
    expect(otherScriptProblem(`The office in ${word} signs today.`)).toBeNull();
  });

  test('a Latin letter written with a combining mark (decomposed) passes', () => {
    expect(otherScriptProblem('naïve and Zürich')).toBeNull();
  });

  test('plain ASCII text, digits and an empty text pass', () => {
    expect(otherScriptProblem('Pay $184,500 by 1/3/2027 (net-30), or 1.5x the fees: 100% of it.')).toBeNull();
    expect(otherScriptProblem('')).toBeNull();
    expect(otherScriptProblems([])).toEqual([]);
  });
});

describe('the punctuation and symbols the app uses', () => {
  // The list is held here, character for character: a symbol dropped from it, or one added, fails this test.
  const HELD = [
    '‘', '’', '“', '”', '„', '«', '»', '′',
    '‐', '‑', '‒', '–', '—', '―',
    '…', '·', '•', '§', '？',
    '€', '£', '¥',
  ];

  test('the allow-list is exactly this', () => {
    expect([...ALLOWED_SYMBOLS]).toEqual(HELD);
  });

  test('no allow-listed character is a letter', () => {
    for (const ch of ALLOWED_SYMBOLS) expect(/\p{L}/u.test(ch)).toBe(false);
  });

  test.each(HELD.map((ch) => [ch.codePointAt(0)!.toString(16), ch]))('U+%s passes, alone and in a sentence', (_hex, ch) => {
    expect(otherScriptProblem(ch)).toBeNull();
    expect(otherScriptProblem(`The fee${ch} the cap ${ch}and the term.`)).toBeNull();
  });
});

describe("the learner's own words", () => {
  const learner = ['Our client 東京精密 wants to end the deal with Müller.', 'I would ask Иван Петров first.'];

  test('a run the learner typed passes when the mentor quotes it back', () => {
    expect(otherScriptRuns('Ask 東京精密 about the notice.', learner)).toEqual([]);
    expect(otherScriptProblem('Ask 東京精密 about the notice.', learner)).toBeNull();
    expect(otherScriptProblem('Иван Петров knows the dates.', learner)).toBeNull();
  });

  test('the same run, not typed by the learner, is refused', () => {
    expect(otherScriptProblem('Ask 東京精密 about the notice.')).toBe(OTHER_SCRIPT_PROBLEM);
    expect(otherScriptProblem('Ask 東京精密 about the notice.', ['Our client wants to end the deal.'])).toBe(OTHER_SCRIPT_PROBLEM);
  });

  test('a longer run than the learner typed is refused: a run passes only where the learner wrote all of it', () => {
    expect(otherScriptRuns('Ask 東京精密的 team.', learner)).toEqual(['東京精密的']);
  });

  test('a learner run licenses that run only, not another one beside it', () => {
    expect(otherScriptRuns('Ask 東京精密 and 诚意 too.', learner)).toEqual(['诚意']);
  });

  test('a single string of learner text works as a list of one', () => {
    expect(otherScriptProblem('Ask 東京精密.', '東京精密 is the client.')).toBeNull();
  });
});

describe('a streamed text stops before a letter from another script', () => {
  /** What a page shows after each delta (adding each, or replacing all on `replace`), and after a `cutBack` when `refused`. */
  const run = (deltas: string[], refused = false) => {
    let shown = '';
    const replaced: string[] = [];
    const held = scriptHeldStream((d, how) => {
      if (how?.replace) replaced.push(d);
      shown = how?.replace ? d : shown + d;
    })!;
    const after = deltas.map((d) => {
      held.onText(d);
      return shown;
    });
    if (refused) held.cutBack();
    return { after, all: shown, replaced };
  };

  test('text with none streams whole, piece by piece', () => {
    const r = run(['The note ', 'reads well', ' in Zürich.']);
    expect(r.after).toEqual(['The note ', 'The note reads well', 'The note reads well in Zürich.']);
    expect(r.all).toBe('The note reads well in Zürich.');
  });

  test('the part before the letter is shown, and nothing after it, not even at the end', () => {
    expect(run(['Report the ', 'failure to our tech', '팀 today', ' and tomorrow.']).all).toBe('Report the failure to our tech');
  });

  test('a Common letter does not stop it', () => {
    expect(run(['The Oʻahu office ', 'signs for 5 µg.']).all).toBe('The Oʻahu office signs for 5 µg.');
  });

  describe('cut back on a refusal', () => {
    test('what was shown, up to the letter, is cut back to its last finished sentence', () => {
      const r = run(['You named support and finance. ', 'Report it to our tech', '팀 today. ', 'More.'], true);
      expect(r.after).toEqual([
        'You named support and finance. ', 'You named support and finance. Report it to our tech',
        'You named support and finance. Report it to our tech', 'You named support and finance. Report it to our tech',
      ]);
      expect(r.all).toBe('You named support and finance.');
      expect(r.replaced).toEqual(['You named support and finance.']);
    });

    test('a refused text that already ends at a sentence is not replaced; one with no finished sentence is cut to nothing', () => {
      expect(run(['You named support and finance.'], true)).toMatchObject({ all: 'You named support and finance.', replaced: [] });
      expect(run(['Report it to our tech', '팀.'], true)).toMatchObject({ all: '', replaced: [''] });
    });

    test('nothing is sent after the cut', () => {
      let shown = '';
      const held = scriptHeldStream((d, how) => void (shown = how?.replace ? d : shown + d))!;
      held.onText('One. Two and');
      held.cutBack();
      held.onText(' three.');
      expect(shown).toBe('One.');
    });
  });

  test('no callback: undefined', () => {
    expect(scriptHeldStream(undefined)).toBeUndefined();
  });
});

describe('the Common script is not another script', () => {
  test.each([
    ['ʼ U+02BC', 'The partnerʼs notice is due.'],
    ['ʻ U+02BB', 'The office in Oʻahu signs today.'],
    ['µ U+00B5', 'The sensor reads 5 µg.'],
    ['ℓ U+2113', 'The tank holds 40 ℓ.'],
  ])('%s passes', (_n, sentence) => {
    expect(otherScriptRuns(sentence)).toEqual([]);
    expect(otherScriptProblem(sentence)).toBeNull();
  });

  test('the Ohm sign, which folds to Greek Ω, is still refused', () => {
    expect(otherScriptProblem('The resistor is 40 Ω.')).toBe(OTHER_SCRIPT_PROBLEM);
  });
});

describe('a part of a run the learner typed', () => {
  test('the whole run passes', () => {
    expect(otherScriptProblem('Ask the 팀장 first.', ['Our 팀장 signs.'])).toBeNull();
  });

  test('a contiguous part of two letters or more passes', () => {
    expect(otherScriptProblem('Read the 合同 first.', ['我们的合同 is late.'])).toBeNull();
  });

  test('a lone letter taken from a longer run is refused', () => {
    expect(otherScriptRuns('The 的 clause.', ['我们的合同 is late.'])).toEqual(['的']);
  });

  test('a run longer than the one the learner typed is refused', () => {
    expect(otherScriptRuns('A 商業 term.', ['商 is the client.'])).toEqual(['商業']);
  });

  test('a lone letter the learner typed alone passes', () => {
    expect(otherScriptProblem('The 商 file.', ['商 is the client.'])).toBeNull();
  });
});
