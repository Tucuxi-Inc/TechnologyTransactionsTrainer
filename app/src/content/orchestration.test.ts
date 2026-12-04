import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, expectTypeOf, test } from 'vitest';
import { catalogOf } from '@/content/catalog';
import { CONTEXT_POLES, EXPERT_NOTE_MAX, INSTEAD, ORCHESTRATION_LIMITS, OrchestrationSchema, TRIGGER_KINDS, callFrom, checkOrchestration, detailFrom, detailOf, idGrade, placementFrom, ORCHESTRATION_MAXIMA, triggerMark } from '@/content/orchestration';
import * as poles from '@/content/context-poles';
import { depthFrom } from '@/content/orchestration-index';
import { loadContent } from '@/content/load';
import { wholeSetRaw } from '@/content/whole-set';
import type { Dimension, Orchestration, OrchestrationCards, Tag, TriggerKind, TriggerMark } from '@/content/orchestration';
import { testContent } from '@/test-content';

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
type Raw = any; // eslint-disable-line @typescript-eslint/no-explicit-any

// The frozen test content: habits offer-a-yes-if, who-else-is-affected, why-now; topic liability-caps.
const A = 'offer-a-yes-if';
const B = 'who-else-is-affected';
const C = 'why-now';
const TOPIC = 'liability-caps';

function valid(): Raw {
  return {
    version: 1,
    pairs: [
      { orchestrator: A, orchestrated: B },
      { orchestrator: A, orchestrated: TOPIC },
    ],
    patterns: [
      {
        card: A,
        calls_it_in: [{ text: 'The other side has said no twice.', tags: [{ dimension: 'stakes', pole: 'high' }], from: 'expert' }],
        branches: [
          { id: 'br-1', when: 'The deal is one-off.', tags: [{ dimension: 'relationship', pole: 'one_off' }], calls_in: [B], leaves_out: [C], why: 'Time is short.', from: 'expert' },
          { id: 'br-2', when: 'The deal is ongoing.', tags: [], calls_in: [C], leaves_out: [], why: 'The relationship lasts.', from: 'model' },
        ],
        self_questions: [
          { text: 'Who else is affected?', tags: [{ dimension: 'time', pole: 'ample' }], from: 'expert' },
          { text: 'Why now?', from: 'model' },
        ],
      },
      { card: B, calls_it_in: [], branches: [], self_questions: [] },
    ],
    depth: [
      {
        card: A,
        in_full_when: [{ id: 'd-full', text: 'The stakes are high.', tags: [{ dimension: 'stakes', pole: 'high' }], from: 'expert' }],
        lightly_when: [{ id: 'd-light', text: 'The stakes are low.', tags: [{ dimension: 'stakes', pole: 'low' }], does: 'Skim it.', from: 'expert' }],
        not_at_all_when: [
          { id: 'd-not', text: 'Nothing turns on it.', tags: [], instead: 'accept', instead_says: 'Fine as it is.', gives_up: 'Nothing.', note_for_later: 'Revisit.', from: 'model' },
        ],
      },
      { card: B, in_full_when: [{ id: 'd-b', text: 'Others are affected.', tags: [], from: 'model' }], lightly_when: [], not_at_all_when: [] },
    ],
    provenance: { reviewed: false },
  };
}

const content = testContent();
const catalog = catalogOf(content);
const cards: OrchestrationCards = content;
const check = (raw: unknown) => checkOrchestration(raw, cards);

describe('a valid file', () => {
  test('has no problems against a loaded Content', () => {
    expect(checkOrchestration(valid(), content)).toEqual([]);
  });
  test('has no problems against a Catalog', () => {
    expect(checkOrchestration(valid(), catalog)).toEqual([]);
  });
});

describe('each problem names its place, one change at a time', () => {
  const rows: [string, (f: Raw) => void, RegExp][] = [
    ['1 schema: a missing version', (f) => delete f.version, /version/],
    ['1 schema: a text over the limit, with its path', (f) => (f.depth[1].in_full_when[0].text = 'x'.repeat(241)), /depth\.1\.in_full_when\.0\.text/],
    ['2 pairs[].orchestrator is not a card', (f) => (f.pairs[0].orchestrator = 'ghost'), /pairs.*ghost/],
    ['2 pairs[].orchestrator is a topic, not a habit', (f) => (f.pairs[0].orchestrator = TOPIC), new RegExp(`pairs.*${TOPIC}`)],
    ['2 pairs[].orchestrated is not a card', (f) => (f.pairs[0].orchestrated = 'ghost'), /pairs.*ghost/],
    ['2 a pattern card is not a card', (f) => (f.patterns[1].card = 'ghost'), /patterns.*ghost/],
    ['2 a pattern card is a topic', (f) => (f.patterns[1].card = TOPIC), new RegExp(`patterns.*${TOPIC}`)],
    ['2 a depth card is not a card', (f) => (f.depth[1].card = 'ghost'), /depth.*ghost/],
    ['2 a calls_in id is not a card', (f) => (f.patterns[0].branches[0].calls_in = ['ghost']), /br-1.*ghost/],
    ['2 a leaves_out id is not a card', (f) => (f.patterns[0].branches[0].leaves_out = ['ghost']), /br-1.*ghost/],
    ['3 a pair names the same card on both sides', (f) => (f.pairs[0].orchestrated = A), new RegExp(`pairs.*${A}`)],
    ['3 the same pair twice', (f) => f.pairs.push(clone(f.pairs[0])), new RegExp(`pairs.*${A}`)],
    ['4 two pattern entries for one card', (f) => f.patterns.push({ card: A, calls_it_in: [], branches: [], self_questions: [] }), new RegExp(`patterns.*${A}`)],
    [
      '4 two depth entries for one card',
      (f) => f.depth.push({ card: B, in_full_when: [{ id: 'd-b2', text: 'Again.', tags: [], from: 'model' }], lightly_when: [], not_at_all_when: [] }),
      new RegExp(`depth.*${B}`),
    ],
    ['5 a statement id used twice (branch and depth)', (f) => (f.depth[0].in_full_when[0].id = 'br-1'), /br-1/],
    ['5 a statement id used twice (two branches)', (f) => (f.patterns[0].branches[1].id = 'br-1'), /br-1/],
    ['5 an empty id', (f) => (f.patterns[0].branches[0].id = ' '), /branches.*empty id|empty id.*branch/i],
    ['6 a branch whose calls_in and leaves_out share an id', (f) => (f.patterns[0].branches[0].leaves_out = [B]), /br-1/],
    ['6 a branch naming its own pattern card', (f) => (f.patterns[0].branches[0].calls_in = [A]), /br-1/],
    ['6 a branch naming its own pattern card in leaves_out', (f) => (f.patterns[0].branches[0].leaves_out = [A]), /br-1/],
    ['5 ids compare after trimming', (f) => (f.patterns[0].branches[1].id = 'br-1 '), /br-1/],
    [
      '7 one statement with two tags of one dimension',
      (f) => (f.depth[0].lightly_when[0].tags = [{ dimension: 'time', pole: 'short' }, { dimension: 'time', pole: 'ample' }]),
      /d-light/,
    ],
    [
      '7 the same, on a self-question (no id)',
      (f) => (f.patterns[0].self_questions[0].tags = [{ dimension: 'time', pole: 'short' }, { dimension: 'time', pole: 'ample' }]),
      new RegExp(`${A}.*self_questions.*0|self_questions.*0.*${A}`),
    ],
    ['8 a self-question with no question mark', (f) => (f.patterns[0].self_questions[0].text = 'Who else is affected.'), new RegExp(`${A}.*self_questions.*0`)],
    ['8 a self-question with two question marks', (f) => (f.patterns[0].self_questions[1].text = 'Why? Now?'), new RegExp(`${A}.*self_questions.*1`)],
    ['8 a self-question whose mark is not at its end', (f) => (f.patterns[0].self_questions[1].text = 'Why? now'), new RegExp(`${A}.*self_questions.*1`)],
    ['9 "wrong" in a branch why', (f) => (f.patterns[0].branches[0].why = 'This would be Wrong.'), /br-1/],
    ['9 "incorrect" in a depth note', (f) => (f.depth[0].not_at_all_when[0].note_for_later = 'It is incorrect to skip.'), /d-not/],
    ['9 "wrong" in a calls_it_in text', (f) => (f.patterns[0].calls_it_in[0].text = 'Something is wrong here.'), new RegExp(`${A}.*calls_it_in.*0`)],
    [
      '10 a depth entry with all three lists empty',
      (f) => {
        f.depth[1].in_full_when = [];
      },
      new RegExp(`depth.*${B}`),
    ],
  ];

  test.each(rows)('%s', (_name, change, place) => {
    const f = valid();
    change(f);
    const problems = check(f);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(place);
  });

  test('words that only contain the banned ones are allowed', () => {
    const f = valid();
    f.patterns[0].branches[0].why = 'Wrongly ordered is a different word, and so is incorrectness.';
    expect(check(f)).toEqual([]);
  });
});

describe('the schema', () => {
  test('every dimension and pole is accepted', () => {
    for (const [dimension, poles] of Object.entries(CONTEXT_POLES)) {
      for (const pole of poles) {
        const f = valid();
        f.depth[1].in_full_when[0].tags = [{ dimension, pole }];
        expect(OrchestrationSchema.safeParse(f).success, `${dimension}/${pole}`).toBe(true);
        expect(check(f)).toEqual([]);
      }
    }
  });

  test('a pole from another dimension is refused', () => {
    for (const dimension of Object.keys(CONTEXT_POLES) as Dimension[]) {
      const others = Object.entries(CONTEXT_POLES).filter(([d]) => d !== dimension).flatMap(([, poles]) => poles as readonly string[]);
      for (const pole of others.filter((p) => !(CONTEXT_POLES[dimension] as readonly string[]).includes(p))) {
        const f = valid();
        f.depth[1].in_full_when[0].tags = [{ dimension, pole }];
        expect(OrchestrationSchema.safeParse(f).success, `${dimension}/${pole}`).toBe(false);
        expect(check(f).length).toBeGreaterThan(0);
      }
    }
  });

  test('every INSTEAD value is accepted and another is refused', () => {
    for (const instead of INSTEAD) {
      const f = valid();
      f.depth[0].not_at_all_when[0].instead = instead;
      expect(check(f)).toEqual([]);
    }
    const f = valid();
    f.depth[0].not_at_all_when[0].instead = 'shrug';
    expect(check(f)).toHaveLength(1);
  });

  const unknownKeyRows: [string, (f: Raw) => Raw][] = [
    ['top level', (f) => f],
    ['a pair', (f) => f.pairs[0]],
    ['a pattern', (f) => f.patterns[0]],
    ['a calls_it_in statement', (f) => f.patterns[0].calls_it_in[0]],
    ['a branch', (f) => f.patterns[0].branches[0]],
    ['a self-question', (f) => f.patterns[0].self_questions[0]],
    ['a depth entry', (f) => f.depth[0]],
    ['an in_full_when statement', (f) => f.depth[0].in_full_when[0]],
    ['a lightly_when statement', (f) => f.depth[0].lightly_when[0]],
    ['a not_at_all_when statement', (f) => f.depth[0].not_at_all_when[0]],
    ['a tag', (f) => f.patterns[0].calls_it_in[0].tags[0]],
    ['provenance', (f) => f.provenance],
  ];
  test.each(unknownKeyRows)('an unknown key is refused: %s', (_name, at) => {
    const f = valid();
    at(f).surprise = 1;
    const problems = check(f);
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.join('\n')).toMatch(/surprise/);
    expect(OrchestrationSchema.safeParse(f).success).toBe(false);
  });

  const L = ORCHESTRATION_LIMITS;
  const M = ORCHESTRATION_MAXIMA;
  test('limits are exact: each accepted at its value and refused one above', () => {
    const calls = (n: number) => Array.from({ length: n }, () => ({ text: 't', tags: [], from: 'model' }));
    const branches = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `lim-br-${i}`, when: 'w', tags: [], calls_in: [B], leaves_out: [], why: 'y', from: 'model' }));
    const questions = (n: number) => Array.from({ length: n }, () => ({ text: 'Q?', from: 'model' }));
    const inFull = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `lim-f-${i}`, text: 't', tags: [], from: 'model' }));
    const lightly = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `lim-l-${i}`, text: 't', tags: [], does: 'd', from: 'model' }));
    const notAtAll = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ id: `lim-n-${i}`, text: 't', tags: [], instead: 'defer', instead_says: 's', gives_up: 'g', note_for_later: 'n', from: 'model' }));
    const set = (f: Raw, key: string, value: Raw) => {
      if (key === 'calls_it_in' || key === 'branches' || key === 'self_questions') f.patterns[0][key] = value;
      else f.depth[0][key] = value;
    };
    const lists: [string, number, (n: number) => Raw][] = [
      ['calls_it_in', M.callsItIn, calls],
      ['branches', M.branches, branches],
      ['self_questions', M.selfQuestions, questions],
      ['in_full_when', M.depthList, inFull],
      ['lightly_when', M.depthList, lightly],
      ['not_at_all_when', M.depthList, notAtAll],
    ];
    for (const [key, max, make] of lists) {
      const at = valid();
      set(at, key, make(max));
      expect(check(at), `${key} at ${max}`).toEqual([]);
      const over = valid();
      set(over, key, make(max + 1));
      expect(check(over).length, `${key} at ${max + 1}`).toBeGreaterThan(0);
    }
  });

  test('text fields: 1 to 240 characters after trimming; instead_says 1 to 80', () => {
    const fields: [string, (f: Raw) => Raw, string, number][] = [
      ['calls_it_in.text', (f) => f.patterns[0].calls_it_in[0], 'text', L.text],
      ['branch.when', (f) => f.patterns[0].branches[0], 'when', L.text],
      ['branch.why', (f) => f.patterns[0].branches[0], 'why', L.text],
      ['lightly.does', (f) => f.depth[0].lightly_when[0], 'does', L.text],
      ['not.gives_up', (f) => f.depth[0].not_at_all_when[0], 'gives_up', L.text],
      ['not.note_for_later', (f) => f.depth[0].not_at_all_when[0], 'note_for_later', L.text],
      ['not.instead_says', (f) => f.depth[0].not_at_all_when[0], 'instead_says', L.insteadSays],
    ];
    for (const [name, at, key, max] of fields) {
      const ok = valid();
      at(ok)[key] = `  ${'x'.repeat(max)}  `;
      expect(check(ok), `${name} at ${max}, padded`).toEqual([]);
      const over = valid();
      at(over)[key] = 'x'.repeat(max + 1);
      expect(check(over), `${name} at ${max + 1}`).toHaveLength(1);
      const empty = valid();
      at(empty)[key] = '   ';
      expect(check(empty), `${name} empty`).toHaveLength(1);
    }
  });

  test('tags are required on every statement but a self-question, and may be empty', () => {
    const f = valid();
    delete f.patterns[0].calls_it_in[0].tags;
    expect(check(f)).toHaveLength(1);
    const g = valid();
    delete g.patterns[0].self_questions[1].tags;
    expect(check(g)).toEqual([]);
    const h = valid();
    h.depth[1].in_full_when[0].tags = [];
    expect(check(h)).toEqual([]);
  });

  test('provenance.reviewed accepts true and false and nothing else', () => {
    for (const reviewed of [true, false]) {
      const f = valid();
      f.provenance.reviewed = reviewed;
      expect(check(f)).toEqual([]);
    }
    for (const reviewed of ['true', 1, 0, null, undefined]) {
      const f = valid();
      f.provenance.reviewed = reviewed;
      expect(check(f), String(reviewed)).toHaveLength(1);
    }
  });
});

describe('detail_from and id_grades', () => {
  test('a file with detail_from on both statement kinds and id_grades on a branch passes both card sources', () => {
    const f = valid();
    f.depth[0].lightly_when[0].detail_from = 'model';
    f.depth[0].not_at_all_when[0].detail_from = 'expert';
    f.patterns[0].branches[0].id_grades = { [B]: 'pair', [C]: 'model' };
    expect(OrchestrationSchema.safeParse(f).success).toBe(true);
    expect(checkOrchestration(f, content)).toEqual([]);
    expect(checkOrchestration(f, catalog)).toEqual([]);
  });

  test('detail_from does not accept paired', () => {
    const f = valid();
    f.depth[0].lightly_when[0].detail_from = 'paired';
    expect(check(f)).toHaveLength(1);
  });

  const gradeRows: [string, (f: Raw) => void, RegExp][] = [
    ['an id_grades key that is not an id of the branch', (f) => (f.patterns[0].branches[0].id_grades = { [A]: 'model' }), new RegExp(`br-1.*"${A}"`)],
    ['an id graded pair that is not paired with the pattern', (f) => (f.patterns[0].branches[0].id_grades = { [C]: 'pair' }), new RegExp(`br-1.*"${C}"`)],
    ['id_grades on a branch from the model', (f) => (f.patterns[0].branches[1].id_grades = { [C]: 'model' }), /br-2.*id_grades/],
    ['an empty id_grades', (f) => (f.patterns[0].branches[0].id_grades = {}), /br-1.*empty/],
    ['an unknown grade', (f) => (f.patterns[0].branches[0].id_grades = { [B]: 'expert' }), /id_grades/],
  ];
  test.each(gradeRows)('%s', (_n, change, place) => {
    const f = valid();
    change(f);
    const problems = check(f);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(place);
  });

  test('a pair grade is accepted for a paired id, in either role, and a model grade for any id of the branch', () => {
    const f = valid();
    f.patterns[0].branches[0].id_grades = { [B]: 'pair', [C]: 'model' };
    expect(check(f)).toEqual([]);
    const g = valid();
    g.pairs = [{ orchestrator: B, orchestrated: A }];
    g.patterns[0].branches[0].id_grades = { [B]: 'pair' };
    expect(check(g)).toEqual([]);
    const h = valid();
    h.pairs.push({ orchestrator: B, orchestrated: C });
    h.patterns[0].branches[0].id_grades = { [C]: 'pair' };
    expect(check(h)).toHaveLength(1);
  });

  test('id_grades is refused wherever a branch is not', () => {
    const places: ((f: Raw) => Raw)[] = [
      (f) => f.patterns[0].calls_it_in[0],
      (f) => f.patterns[0].self_questions[0],
      (f) => f.depth[0].in_full_when[0],
      (f) => f.depth[0].lightly_when[0],
      (f) => f.depth[0].not_at_all_when[0],
    ];
    for (const at of places) {
      const f = valid();
      at(f).id_grades = { [B]: 'model' };
      expect(check(f).join('\n')).toMatch(/id_grades/);
    }
  });

  test('INSTEAD holds the twelve values in order', () => {
    expect([...INSTEAD]).toEqual(['accept', 'sign', 'defer', 'do_not_raise', 'escalate', 'flag_and_proceed', 'trade', 'comply', 'proceed', 'hold_firm', 'walk_away', 'other']);
  });

  test('five statements in a depth list is above the drafter limit, under the maximum, and accepted', () => {
    const f = valid();
    f.depth[0].in_full_when = Array.from({ length: ORCHESTRATION_LIMITS.depthList + 1 }, (_, i) => ({ id: `five-${i}`, text: 't', tags: [], from: 'expert' }));
    expect(ORCHESTRATION_MAXIMA.depthList).toBeGreaterThan(ORCHESTRATION_LIMITS.depthList + 1);
    expect(check(f)).toEqual([]);
  });

  test('ORCHESTRATION_LIMITS and ORCHESTRATION_MAXIMA hold the agreed numbers', () => {
    expect({ ...ORCHESTRATION_LIMITS }).toEqual({ callsItIn: 6, branches: 8, selfQuestions: 8, depthList: 4, text: 240, insteadSays: 80 });
    expect({ ...ORCHESTRATION_MAXIMA }).toEqual({ callsItIn: 12, branches: 24, selfQuestions: 20, depthList: 12 });
  });

  test('detail_from takes only expert or model', () => {
    const f = valid();
    f.depth[0].lightly_when[0].detail_from = 'both';
    expect(check(f)).toHaveLength(1);
    const g = valid();
    g.patterns[0].branches[0].id_grades = { [B]: 'both' };
    expect(check(g)).toHaveLength(1);
  });

  const notAllowed: [string, (f: Raw) => Raw][] = [
    ['an in_full_when statement', (f) => f.depth[0].in_full_when[0]],
    ['a calls_it_in statement', (f) => f.patterns[0].calls_it_in[0]],
    ['a self-question', (f) => f.patterns[0].self_questions[0]],
    ['a branch', (f) => f.patterns[0].branches[0]],
  ];
  test.each(notAllowed)('detail_from is refused on %s', (_name, at) => {
    const f = valid();
    at(f).detail_from = 'model';
    const problems = check(f);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/detail_from/);
  });

  test('a branch with no ids passes', () => {
    const f = valid();
    f.patterns[0].branches[0].calls_in = [];
    f.patterns[0].branches[0].leaves_out = [];
    expect(check(f)).toEqual([]);
  });

  test('a repeated id is reported at every repeat after the first, each saying where the first is', () => {
    const f = valid();
    f.depth[0].in_full_when[0].id = 'br-1';
    f.depth[0].lightly_when[0].id = 'br-1';
    const problems = check(f);
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/in_full_when\[0\]/);
    expect(problems[1]).toMatch(/lightly_when\[0\]/);
    for (const p of problems) expect(p).toMatch(new RegExp(`first.*patterns\\[${A}\\] branches\\[0\\]`));
  });

  test('the first place names the part and the card of a depth statement too', () => {
    const f = valid();
    f.patterns[0].branches[0].id = 'd-light';
    const problems = check(f);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^depth\[offer-a-yes-if\] lightly_when\[0\]/);
    expect(problems[0]).toMatch(/first at patterns\[offer-a-yes-if\] branches\[0\]/);
  });

  test('ids are compared after trimming', () => {
    const f = valid();
    f.patterns[0].branches[1].id = ' br-1 ';
    const problems = check(f);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/br-1/);
  });

  test('detailFrom falls back to from; idGrade is model on a model branch, else the listed grade, else expert', () => {
    expect(detailFrom({ from: 'expert' })).toBe('expert');
    expect(detailFrom({ from: 'expert', detail_from: 'model' })).toBe('model');
    expect(detailFrom({ from: 'model', detail_from: 'expert' })).toBe('expert');
    expect(detailFrom({ from: 'model' })).toBe('model');
    expect(idGrade({ from: 'expert' }, 'x')).toBe('expert');
    expect(idGrade({ from: 'expert', id_grades: { x: 'pair', y: 'model' } }, 'x')).toBe('pair');
    expect(idGrade({ from: 'expert', id_grades: { x: 'pair', y: 'model' } }, 'y')).toBe('model');
    expect(idGrade({ from: 'expert', id_grades: { x: 'pair' } }, 'z')).toBe('expert');
    expect(idGrade({ from: 'model', id_grades: { x: 'pair' } }, 'x')).toBe('model');
    expect(idGrade({ from: 'model' }, 'x')).toBe('model');
    const f = valid() as Orchestration;
    expect(idGrade(f.patterns[0].branches[1], C)).toBe('model');
    expect(detailFrom(f.depth[0].not_at_all_when[0])).toBe('model');
  });

  test('the tags inside Orchestration are the exported Tag type', () => {
    expectTypeOf<Orchestration['depth'][number]['in_full_when'][number]['tags'][number]>().toEqualTypeOf<Tag>();
    expectTypeOf<Orchestration['patterns'][number]['branches'][number]['tags'][number]>().toEqualTypeOf<Tag>();
  });
});

describe('checkOrchestration is total', () => {
  test.each([undefined, 'x', [], {}, null, 7])('returns problems and does not throw for %j', (input) => {
    let out: string[] = [];
    expect(() => (out = check(input))).not.toThrow();
    expect(out.length).toBeGreaterThan(0);
  });

  test('a card source that throws does not escape', () => {
    const broken: OrchestrationCards = {
      teachable: () => {
        throw new Error('boom');
      },
      topics: () => [],
    };
    expect(() => checkOrchestration(valid(), broken)).not.toThrow();
    expect(checkOrchestration(valid(), broken).length).toBeGreaterThan(0);
  });

  test('schema problems are capped at 50 lines, then "and N more"', () => {
    const f = valid();
    f.patterns = Array.from({ length: 30 }, () => ({ surprise: 1 }));
    const problems = check(f);
    expect(problems).toHaveLength(51);
    expect(problems[50]).toMatch(/^and \d+ more$/);
  });

  test('a schema failure reports only the schema problems', () => {
    const f = valid();
    delete f.version;
    f.pairs[0].orchestrator = 'ghost';
    const problems = check(f);
    expect(problems.join('\n')).not.toMatch(/ghost/);
  });
});

describe('placement_from', () => {
  const lists = ['in_full_when', 'lightly_when', 'not_at_all_when'] as const;
  test.each(lists)('is accepted on a %s statement from the expert', (list) => {
    const f = valid();
    f.depth[0][list][0].from = 'expert';
    f.depth[0][list][0].placement_from = 'model';
    expect(OrchestrationSchema.safeParse(f).success).toBe(true);
    expect(check(f)).toEqual([]);
  });

  const refused: [string, (f: Raw) => Raw][] = [
    ['calls_it_in', (f) => f.patterns[0].calls_it_in[0]],
    ['self_questions', (f) => f.patterns[0].self_questions[0]],
    ['a branch', (f) => f.patterns[0].branches[0]],
  ];
  test.each(refused)('is refused on %s', (_n, pick) => {
    const f = valid();
    pick(f).placement_from = 'model';
    expect(OrchestrationSchema.safeParse(f).success).toBe(false);
    expect(check(f).length).toBeGreaterThan(0);
  });

  test.each(['expert', 'paired', '', 1, null])('refuses the value %j', (value) => {
    const f = valid();
    f.depth[0].in_full_when[0].placement_from = value;
    expect(OrchestrationSchema.safeParse(f).success).toBe(false);
  });

  test.each(lists)('is reported, naming the card and the id, on a %s statement from the model', (list) => {
    const f = valid();
    const s = f.depth[0][list][0];
    s.from = 'model';
    s.placement_from = 'model';
    const problems = check(f);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(A);
    expect(problems[0]).toContain(s.id);
    expect(problems[0]).toMatch(/placement_from/);
  });

  test('is independent of detail_from', () => {
    const f = valid();
    f.depth[0].lightly_when[0].detail_from = 'model';
    f.depth[0].lightly_when[0].placement_from = 'model';
    f.depth[0].not_at_all_when[0].from = 'expert';
    f.depth[0].not_at_all_when[0].detail_from = 'expert';
    f.depth[0].not_at_all_when[0].placement_from = 'model';
    expect(check(f)).toEqual([]);
  });

  test('placementFrom answers model when the field is present, else expert', () => {
    expect(placementFrom({ from: 'expert' })).toBe('expert');
    expect(placementFrom({ from: 'expert', placement_from: 'model' })).toBe('model');
    expect(placementFrom({ from: 'model' })).toBe('expert');
  });
});

describe('placement_confirmed', () => {
  const lists = ['in_full_when', 'lightly_when', 'not_at_all_when'] as const;
  test.each(lists)('is accepted on a %s statement whose placement_from is model', (list) => {
    const f = valid();
    const s = f.depth[0][list][0];
    s.from = 'expert';
    s.placement_from = 'model';
    s.placement_confirmed = true;
    expect(OrchestrationSchema.safeParse(f).success).toBe(true);
    expect(check(f)).toEqual([]);
  });

  test.each(lists)('is reported, naming the card and the id, on a %s statement without placement_from', (list) => {
    const f = valid();
    const s = f.depth[0][list][0];
    s.from = 'expert';
    s.placement_confirmed = true;
    const problems = check(f);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(A);
    expect(problems[0]).toContain(s.id);
    expect(problems[0]).toMatch(/placement_confirmed is allowed only where placement_from is model/);
  });

  test.each(lists)('is refused on a %s statement from the model', (list) => {
    const f = valid();
    const s = f.depth[0][list][0];
    s.from = 'model';
    s.placement_confirmed = true;
    expect(check(f).join('\n')).toMatch(/placement_confirmed is allowed only where placement_from is model/);
    s.placement_from = 'model';
    expect(check(f).join('\n')).toMatch(/placement_from is allowed only on a statement from the expert/);
  });

  test.each([false, 'true', 1, null])('refuses the value %j', (value) => {
    const f = valid();
    const s = f.depth[0].in_full_when[0];
    s.from = 'expert';
    s.placement_from = 'model';
    s.placement_confirmed = value;
    expect(OrchestrationSchema.safeParse(f).success).toBe(false);
  });

  const refused: [string, (f: Raw) => Raw][] = [
    ['calls_it_in', (f) => f.patterns[0].calls_it_in[0]],
    ['self_questions', (f) => f.patterns[0].self_questions[0]],
    ['a branch', (f) => f.patterns[0].branches[0]],
  ];
  test.each(refused)('is refused on %s', (_n, pick) => {
    const f = valid();
    pick(f).placement_confirmed = true;
    expect(OrchestrationSchema.safeParse(f).success).toBe(false);
    expect(check(f).length).toBeGreaterThan(0);
  });

  test.skipIf(!existsSync(`${__dirname}/../../../cards/orchestration.json`))('the real orchestration.json passes, and every placement_confirmed in it sits on a placement a model made', () => {
    const text = readFileSync(`${__dirname}/../../../cards/orchestration.json`, 'utf8');
    const data = JSON.parse(text);
    expect(checkOrchestration(data, loadContent(wholeSetRaw()))).toEqual([]);
    // The property, not a count the next export moves: each confirmed placement is on a statement whose placement_from is model.
    const marked = (data.depth as { [k: string]: unknown }[]).flatMap((d) =>
      Object.values(d).filter(Array.isArray).flat().filter((s: { placement_confirmed?: true }) => s && s.placement_confirmed === true),
    ) as { placement_from?: string }[];
    for (const s of marked) expect(s.placement_from).toBe('model');
  });
});

describe('idGrade reads only a branch\'s own ids', () => {
  test.each(['constructor', 'toString', '__proto__'])('answers expert for the inherited name %s', (name) => {
    expect(idGrade({ from: 'expert', id_grades: { x: 'pair' } }, name)).toBe('expert');
  });
  test('still answers a listed id', () => {
    expect(idGrade({ from: 'expert', id_grades: { x: 'pair' } }, 'x')).toBe('pair');
  });
});

describe('a malformed id_grades never throws and is reported', () => {
  test.each([[[]], ['pair'], [{ x: 1 }], [{ x: 'expert' }], [null]])('%j', (value) => {
    const f = valid();
    f.patterns[0].branches[0].id_grades = value;
    let out: string[] = [];
    expect(() => (out = check(f))).not.toThrow();
    expect(out.length).toBeGreaterThan(0);
  });
});

describe('trigger marks: kind and mixed on calls_it_in, and the triggers list', () => {
  const withTriggers = (): Raw => ({
    ...valid(),
    triggers: [
      { card: A, when_to_use: [{ kind: 'observable', mixed: false }, null] },
      { card: B, when_to_use: [{ mixed: true }, { kind: 'diagnostic' }] },
    ],
  });

  test('a file with no triggers and no kind or mixed parses to exactly what it was', () => {
    const f = valid();
    const parsed = OrchestrationSchema.parse(clone(f));
    expect(parsed).toStrictEqual(f);
    expect('triggers' in parsed).toBe(false);
    expect(Object.keys(parsed.patterns[0].calls_it_in[0]).sort()).toEqual(['from', 'tags', 'text']);
  });

  test.each([
    [{ kind: 'observable' }],
    [{ kind: 'diagnostic' }],
    [{ mixed: true }],
    [{ mixed: false }],
    [{ kind: 'observable', mixed: true }],
    [{ kind: 'diagnostic', mixed: false }],
  ])('calls_it_in accepts %j', (fields) => {
    const f = valid();
    Object.assign(f.patterns[0].calls_it_in[0], fields);
    expect(OrchestrationSchema.parse(f).patterns[0].calls_it_in[0]).toMatchObject(fields);
    expect(check(f)).toEqual([]);
  });

  test.each([
    ['kind', 'reading'],
    ['kind', ''],
    ['kind', null],
    ['mixed', 'yes'],
    ['mixed', 1],
    ['mixed', null],
  ])('calls_it_in refuses %s = %j', (field, value) => {
    const f = valid();
    f.patterns[0].calls_it_in[0][field] = value;
    expect(OrchestrationSchema.safeParse(f).success).toBe(false);
    expect(check(f).some((p) => p.includes(`calls_it_in.0.${field}`))).toBe(true);
  });

  const elsewhere: [string, (f: Raw) => Raw][] = [
    ['a branch', (f) => f.patterns[0].branches[0]],
    ['a self-question', (f) => f.patterns[0].self_questions[0]],
    ['an in_full_when statement', (f) => f.depth[0].in_full_when[0]],
    ['a lightly_when statement', (f) => f.depth[0].lightly_when[0]],
    ['a not_at_all_when statement', (f) => f.depth[0].not_at_all_when[0]],
    ['a pair', (f) => f.pairs[0]],
  ];
  test.each(elsewhere)('kind is refused on %s', (_n, pick) => {
    const f = valid();
    pick(f).kind = 'observable';
    expect(OrchestrationSchema.safeParse(f).success).toBe(false);
  });
  test.each(elsewhere)('mixed is refused on %s', (_n, pick) => {
    const f = valid();
    pick(f).mixed = false;
    expect(OrchestrationSchema.safeParse(f).success).toBe(false);
  });

  test('a triggers list with marks and nulls is accepted and kept as written', () => {
    const f = withTriggers();
    expect(OrchestrationSchema.parse(clone(f)).triggers).toStrictEqual(f.triggers);
    expect(check(f)).toEqual([]);
    expect(checkOrchestration(f, catalog)).toEqual([]);
  });

  test('an empty triggers list is accepted', () => {
    expect(check({ ...valid(), triggers: [] })).toEqual([]);
  });

  test.each([
    ['an empty mark: null is the unmarked line', (f: Raw) => (f.triggers[0].when_to_use[1] = {}), /triggers\.0\.when_to_use\.1/],
    ['an unknown key in a mark', (f: Raw) => (f.triggers[0].when_to_use[0].why = 'x'), /triggers\.0\.when_to_use\.0/],
    ['an unknown kind', (f: Raw) => (f.triggers[0].when_to_use[0].kind = 'reading'), /triggers\.0\.when_to_use\.0/],
    ['a mixed that is not a boolean', (f: Raw) => (f.triggers[0].when_to_use[0].mixed = 'no'), /triggers\.0\.when_to_use\.0/],
    ['a line that is a string', (f: Raw) => (f.triggers[0].when_to_use[1] = 'observable'), /triggers\.0\.when_to_use\.1/],
    ['an unknown key on an entry', (f: Raw) => (f.triggers[0].text = 'x'), /triggers\.0/],
    ['an entry with no card', (f: Raw) => delete f.triggers[0].card, /triggers\.0\.card/],
    ['an entry with no list', (f: Raw) => delete f.triggers[0].when_to_use, /triggers\.0\.when_to_use/],
    ['triggers that is not a list', (f: Raw) => (f.triggers = {}), /triggers/],
  ])('the schema refuses %s', (_n, change, where) => {
    const f = withTriggers();
    change(f);
    expect(OrchestrationSchema.safeParse(f).success).toBe(false);
    expect(check(f).some((p) => where.test(p))).toBe(true);
  });

  test.each([
    ['a card that is not a card', (f: Raw) => (f.triggers[1].card = 'ghost'), /^triggers\[1\]: card "ghost" is not a teaching habit card/],
    ['a topic card', (f: Raw) => (f.triggers[1].card = TOPIC), new RegExp(`^triggers\\[1\\]: card "${TOPIC}" is not a teaching habit card`)],
    ['a card named twice', (f: Raw) => (f.triggers[1].card = A), new RegExp(`^triggers\\[1\\]: a second entry for card "${A}"`)],
    ['a list one line short', (f: Raw) => f.triggers[0].when_to_use.pop(), new RegExp(`^triggers\\[0\\]: card "${A}" has 2 when_to_use lines; the list has 1`)],
    ['a list one line long', (f: Raw) => f.triggers[0].when_to_use.push(null), new RegExp(`^triggers\\[0\\]: card "${A}" has 2 when_to_use lines; the list has 3`)],
  ])('the check reports %s', (_n, change, problem) => {
    const f = withTriggers();
    change(f);
    const problems = check(f);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(problem);
  });

  test('a sample-only card is not a card a trigger list may name', () => {
    const cards: OrchestrationCards = {
      teachable: () => content.teachable().filter((c) => c.id !== B),
      topics: () => content.topics(),
    };
    const f = withTriggers();
    f.patterns = f.patterns.filter((p: { card: string }) => p.card !== B);
    f.depth = f.depth.filter((d: { card: string }) => d.card !== B);
    f.pairs = [];
    f.patterns[0].branches[0].calls_in = [];
    expect(checkOrchestration(f, cards)).toEqual([`triggers[1]: card "${B}" is not a teaching habit card that may be taught`]);
  });

  test('the length is checked only where the cards give their lines', () => {
    const f = withTriggers();
    f.triggers[0].when_to_use.push(null);
    expect(check(f)).toHaveLength(1);
    // A source whose teachable() carries no lines (a Catalog built from the index): nothing to count against.
    const bare: OrchestrationCards = { teachable: () => content.teachable().map((c) => ({ id: c.id })), topics: () => content.topics() };
    expect(checkOrchestration(f, bare)).toEqual([]);
  });

  test('triggerMark answers the mark, null for an unmarked line, and null for a card or line not listed', () => {
    const f = OrchestrationSchema.parse(withTriggers());
    expect(triggerMark(f, A, 0)).toStrictEqual({ kind: 'observable', mixed: false });
    expect(triggerMark(f, A, 1)).toBeNull();
    expect(triggerMark(f, B, 0)).toStrictEqual({ mixed: true });
    expect(triggerMark(f, B, 1)).toStrictEqual({ kind: 'diagnostic' });
    expect(triggerMark(f, B, 2)).toBeNull();
    expect(triggerMark(f, B, -1)).toBeNull();
    expect(triggerMark(f, C, 0)).toBeNull();
    expect(triggerMark(OrchestrationSchema.parse(valid()), A, 0)).toBeNull();
    for (const name of ['constructor', '__proto__', 'toString']) expect(triggerMark(f, name, 0)).toBeNull();
  });

  test('the mark types are the exported ones', () => {
    expectTypeOf<NonNullable<Orchestration['triggers']>[number]['when_to_use'][number]>().toEqualTypeOf<TriggerMark | null>();
    expectTypeOf<Orchestration['patterns'][number]['calls_it_in'][number]['kind']>().toEqualTypeOf<TriggerKind | undefined>();
    expect(TRIGGER_KINDS).toEqual(['observable', 'diagnostic']);
  });
});

// The real file, found from this file's own place; absent from a checkout of the app alone.
const REAL_FILE = `${__dirname}/../../../cards/orchestration.json`;

describe('the eighth factor, confirmed statements and features', () => {
  test.skipIf(!existsSync(REAL_FILE))('the file exported before the eighth factor still passes', () => {
    const raw = JSON.parse(readFileSync(REAL_FILE, 'utf8'));
    expect(raw.version).toBe(1);
    expect(checkOrchestration(raw, loadContent(wholeSetRaw()))).toEqual([]);
  });

  test('a tag on who is watching is accepted and one with an unknown pole is not', () => {
    for (const pole of ['unwatched', 'in_line', 'outlier']) {
      const f = valid();
      f.depth[1].in_full_when[0].tags = [{ dimension: 'watching', pole }];
      expect(OrchestrationSchema.safeParse(f).success, pole).toBe(true);
      expect(check(f)).toEqual([]);
    }
    expect(CONTEXT_POLES.watching).toEqual(['unwatched', 'in_line', 'outlier']);
    const bad = valid();
    bad.depth[1].in_full_when[0].tags = [{ dimension: 'watching', pole: 'high' }];
    expect(OrchestrationSchema.safeParse(bad).success).toBe(false);
    expect(check(bad).length).toBeGreaterThan(0);
  });

  test('a tag with the old pole name is refused', () => {
    const f = valid();
    f.depth[1].in_full_when[0].tags = [{ dimension: 'watching', pole: 'unremarked' }];
    expect(OrchestrationSchema.safeParse(f).success).toBe(false);
    expect(check(f).length).toBeGreaterThan(0);
    expect(CONTEXT_POLES.watching as readonly string[]).not.toContain('unremarked');
  });

  test('two tags on who is watching cannot both hold', () => {
    const f = valid();
    f.depth[1].in_full_when[0].tags = [
      { dimension: 'watching', pole: 'in_line' },
      { dimension: 'watching', pole: 'outlier' },
    ];
    expect(check(f)).toEqual([`depth[${B}] in_full_when "d-b": two tags of the dimension "watching", which cannot both hold`]);
  });

  test('a model\'s statement marked confirmed reads as confirmed, the expert\'s as the expert\'s, an unmarked model\'s as a model\'s', () => {
    expect(callFrom({ from: 'model', confirmed: true })).toBe('confirmed');
    expect(callFrom({ from: 'expert' })).toBe('expert');
    expect(callFrom({ from: 'model' })).toBe('model');
    const f = valid();
    f.depth[0].not_at_all_when[0].confirmed = true; // from: 'model'
    f.depth[0].lightly_when[0].confirmed = true; // from: 'expert'
    expect(OrchestrationSchema.safeParse(f).success).toBe(true);
    const bad = valid();
    bad.depth[0].not_at_all_when[0].confirmed = false;
    expect(OrchestrationSchema.safeParse(bad).success).toBe(false);
  });

  test('confirmed on the expert\'s own statement is a problem', () => {
    const f = valid();
    f.depth[0].lightly_when[0].confirmed = true;
    expect(check(f)).toEqual([`depth[${A}] lightly_when "d-light": confirmed is allowed only on a statement from the model`]);
    const g = valid();
    g.patterns[0].calls_it_in[0].confirmed = true;
    expect(check(g)).toEqual([`patterns[${A}] calls_it_in[0]: confirmed is allowed only on a statement from the model`]);
    const h = valid();
    h.patterns[0].branches[0].confirmed = true; // from: 'expert'
    expect(check(h)).toEqual([`patterns[${A}] branch "br-1": confirmed is allowed only on a statement from the model`]);
    const q = valid();
    q.patterns[0].self_questions[0].confirmed = true;
    expect(check(q)).toEqual([`patterns[${A}] self_questions[0]: confirmed is allowed only on a statement from the model`]);
    const full = valid();
    full.depth[0].in_full_when[0].confirmed = true;
    expect(check(full)).toEqual([`depth[${A}] in_full_when "d-full": confirmed is allowed only on a statement from the model`]);
    const none = valid();
    none.depth[0].not_at_all_when[0].from = 'expert';
    none.depth[0].not_at_all_when[0].confirmed = true;
    expect(check(none)).toEqual([`depth[${A}] not_at_all_when "d-not": confirmed is allowed only on a statement from the model`]);
    const ok = valid();
    ok.depth[0].not_at_all_when[0].confirmed = true;
    ok.patterns[0].branches[1].confirmed = true;
    ok.patterns[0].self_questions[1].confirmed = true;
    expect(check(ok)).toEqual([]);
  });

  test('a feature outside the list is refused and one named twice is a problem', () => {
    const f = valid();
    f.patterns[0].calls_it_in[0].features = ['intent_unread', 'timing_or_sequence'];
    f.patterns[0].branches[0].features = ['regulator_or_rule'];
    f.patterns[0].self_questions[0].features = ['authority_boundary'];
    expect(check(f)).toEqual([]);
    for (const [part, at] of [['calls_it_in', 0], ['branches', 0], ['self_questions', 0]] as const) {
      const bad = valid();
      bad.patterns[0][part][at].features = ['not_a_feature'];
      expect(OrchestrationSchema.safeParse(bad).success, part).toBe(false);
      const four = valid();
      four.patterns[0][part][at].features = ['intent_unread', 'timing_or_sequence', 'regulator_or_rule', 'authority_boundary'];
      expect(OrchestrationSchema.safeParse(four).success, part).toBe(false);
    }
    const twice = valid();
    twice.patterns[0].branches[0].features = ['intent_unread', 'intent_unread'];
    expect(check(twice)).toEqual([`patterns[${A}] branch "br-1": the feature "intent_unread" is named twice`]);
    const t2 = valid();
    t2.patterns[0].calls_it_in[0].features = ['intent_unread', 'intent_unread'];
    expect(check(t2)).toEqual([`patterns[${A}] calls_it_in[0]: the feature "intent_unread" is named twice`]);
    const t3 = valid();
    t3.patterns[0].self_questions[0].features = ['authority_boundary', 'authority_boundary'];
    expect(check(t3)).toEqual([`patterns[${A}] self_questions[0]: the feature "authority_boundary" is named twice`]);
    // features exist on no other statement
    const depthF = valid();
    depthF.depth[0].in_full_when[0].features = ['intent_unread'];
    expect(OrchestrationSchema.safeParse(depthF).success).toBe(false);
  });

  test('the three lists are the same objects through either module', () => {
    expect(CONTEXT_POLES).toBe(poles.CONTEXT_POLES);
    expect(INSTEAD).toBe(poles.INSTEAD);
    expect(poles.FEATURES).toHaveLength(12);
    expect(Object.keys(poles.CONTEXT_POLES)).toHaveLength(8);
  });
});

describe('the marks of the lead\'s review', () => {
  // A model's statement of each of the six places, made confirmed, then reworded at review.
  const modelPlaces: [string, (f: Raw) => Raw][] = [
    ['calls_it_in', (f) => { f.patterns[0].calls_it_in[0].from = 'model'; return f.patterns[0].calls_it_in[0]; }],
    ['branches', (f) => f.patterns[0].branches[1]],
    ['self_questions', (f) => f.patterns[0].self_questions[1]],
    ['in_full_when', (f) => f.depth[1].in_full_when[0]],
    ['lightly_when', (f) => { f.depth[0].lightly_when[0].from = 'model'; return f.depth[0].lightly_when[0]; }],
    ['not_at_all_when', (f) => f.depth[0].not_at_all_when[0]],
  ];
  const placeOf = (part: string): string =>
    ({
      calls_it_in: `patterns[${A}] calls_it_in[0]`,
      branches: `patterns[${A}] branch "br-2"`,
      self_questions: `patterns[${A}] self_questions[1]`,
      in_full_when: `depth[${B}] in_full_when "d-b"`,
      lightly_when: `depth[${A}] lightly_when "d-light"`,
      not_at_all_when: `depth[${A}] not_at_all_when "d-not"`,
    })[part]!;

  test('reworded_at_review beside confirmed is accepted at each of the six places', () => {
    for (const [part, at] of modelPlaces) {
      const f = valid();
      Object.assign(at(f), { confirmed: true, reworded_at_review: true });
      expect(OrchestrationSchema.safeParse(f).success, part).toBe(true);
      expect(check(f), part).toEqual([]);
    }
  });

  test('reworded_at_review without confirmed is a problem naming its place, at each of the six places', () => {
    for (const [part, at] of modelPlaces) {
      const f = valid();
      at(f).reworded_at_review = true;
      expect(check(f), part).toEqual([`${placeOf(part)}: reworded_at_review is allowed only beside confirmed`]);
    }
  });

  test('reworded_at_review takes only true', () => {
    for (const [part, at] of modelPlaces) {
      for (const v of [false, 'yes', 1]) {
        const f = valid();
        Object.assign(at(f), { confirmed: true, reworded_at_review: v });
        expect(OrchestrationSchema.safeParse(f).success, `${part} ${String(v)}`).toBe(false);
      }
    }
  });

  test('detail_confirmed and detail_reworded_at_review are accepted on the expert\'s lightly and not-at-all statements whose detail a model wrote', () => {
    const f = valid();
    Object.assign(f.depth[0].lightly_when[0], { detail_from: 'model', detail_confirmed: true, detail_reworded_at_review: true });
    f.depth[0].not_at_all_when[0].from = 'expert';
    Object.assign(f.depth[0].not_at_all_when[0], { detail_from: 'model', detail_confirmed: true });
    expect(OrchestrationSchema.safeParse(f).success).toBe(true);
    expect(check(f)).toEqual([]);
  });

  test('the two detail marks are refused wherever a statement has no detail', () => {
    const places: [string, (f: Raw) => Raw][] = [
      ['calls_it_in', (f) => f.patterns[0].calls_it_in[0]],
      ['branches', (f) => f.patterns[0].branches[0]],
      ['self_questions', (f) => f.patterns[0].self_questions[0]],
      ['in_full_when', (f) => f.depth[0].in_full_when[0]],
    ];
    for (const [part, at] of places) {
      for (const key of ['detail_confirmed', 'detail_reworded_at_review']) {
        const f = valid();
        at(f)[key] = true;
        expect(OrchestrationSchema.safeParse(f).success, `${part} ${key}`).toBe(false);
      }
    }
    for (const key of ['detail_confirmed', 'detail_reworded_at_review']) {
      const f = valid();
      f.depth[0].lightly_when[0][key] = false;
      expect(OrchestrationSchema.safeParse(f).success, key).toBe(false);
    }
  });

  test('detail_confirmed on a statement from the model is a problem naming its place', () => {
    const f = valid();
    f.depth[0].not_at_all_when[0].detail_confirmed = true; // from: 'model'
    expect(check(f)).toEqual([`depth[${A}] not_at_all_when "d-not": detail_confirmed is allowed only on a statement from the expert`]);
    const g = valid();
    Object.assign(g.depth[0].lightly_when[0], { from: 'model', detail_from: 'model', detail_confirmed: true });
    expect(check(g)).toEqual([`depth[${A}] lightly_when "d-light": detail_confirmed is allowed only on a statement from the expert`]);
  });

  test('detail_confirmed on a statement of his whose detail is his own is a problem, whether detail_from is absent or says expert', () => {
    const f = valid();
    f.depth[0].lightly_when[0].detail_confirmed = true; // from: 'expert', no detail_from
    expect(check(f)).toEqual([`depth[${A}] lightly_when "d-light": detail_confirmed is allowed only where detail_from is model`]);
    const g = valid();
    Object.assign(g.depth[0].lightly_when[0], { detail_from: 'expert', detail_confirmed: true });
    expect(check(g)).toEqual([`depth[${A}] lightly_when "d-light": detail_confirmed is allowed only where detail_from is model`]);
  });

  test('a model\'s statement carrying both confirmed and detail_confirmed: one problem naming its place, and depthFrom refuses the file', () => {
    const f = valid();
    Object.assign(f.depth[0].not_at_all_when[0], { confirmed: true, detail_confirmed: true }); // from: 'model'
    const line = `depth[${A}] not_at_all_when "d-not": detail_confirmed is allowed only on a statement from the expert`;
    expect(check(f)).toEqual([line]);
    expect(depthFrom(f, cards).problems).toEqual([line]);
    expect(depthFrom(f, cards).index).toStrictEqual({});
  });

  test('detail_reworded_at_review without detail_confirmed is a problem naming its place', () => {
    const f = valid();
    Object.assign(f.depth[0].lightly_when[0], { detail_from: 'model', detail_reworded_at_review: true });
    expect(check(f)).toEqual([`depth[${A}] lightly_when "d-light": detail_reworded_at_review is allowed only beside detail_confirmed`]);
    const g = valid();
    g.depth[0].not_at_all_when[0].detail_reworded_at_review = true;
    expect(check(g)).toEqual([`depth[${A}] not_at_all_when "d-not": detail_reworded_at_review is allowed only beside detail_confirmed`]);
  });

  test('the file as exported today, with no such mark anywhere, still passes', () => {
    const f = valid();
    expect(JSON.stringify(f)).not.toMatch(/reworded|detail_confirmed/);
    expect(f.version).toBe(1);
    expect(check(f)).toEqual([]);
    expect(checkOrchestration(clone(f), cards)).toEqual([]);
  });

  test('detailOf: a confirmed call has a confirmed detail, his confirmed detail is confirmed, else detailFrom', () => {
    expect(detailOf({ from: 'model', confirmed: true })).toBe('confirmed');
    expect(detailOf({ from: 'model', confirmed: true, detail_from: 'model' })).toBe('confirmed');
    expect(detailOf({ from: 'expert', detail_from: 'model', detail_confirmed: true })).toBe('confirmed');
    expect(detailOf({ from: 'expert', detail_from: 'model' })).toBe('model');
    expect(detailOf({ from: 'expert' })).toBe('expert');
    expect(detailOf({ from: 'model' })).toBe('model');
    // his statement with detail_confirmed but no model-written detail reads as his own, without relying on the check
    expect(detailOf({ from: 'expert', detail_confirmed: true })).toBe('expert');
    expect(detailOf({ from: 'expert', detail_from: 'expert', detail_confirmed: true })).toBe('expert');
    // callFrom and detailFrom are unchanged
    expect(callFrom({ from: 'expert', detail_from: 'model' } as never)).toBe('expert');
    expect(detailFrom({ from: 'expert', detail_from: 'model' })).toBe('model');
  });
});

describe('the mark that an accepting statement keeps something (keeps_an_ask)', () => {
  const place = `depth[${A}] not_at_all_when "d-not"`;
  const marked = (f: Raw, from: 'model' | 'expert' = 'model') => {
    f.depth[0].not_at_all_when[0].keeps_an_ask = true;
    f.depth[0].not_at_all_when[0].keeps_an_ask_from = from;
    return f;
  };

  test('both fields on a not-at-all statement whose instead is accept are accepted, whoever made the reading, and whatever the statement\'s origin', () => {
    expect(check(marked(valid(), 'model'))).toEqual([]);
    expect(check(marked(valid(), 'expert'))).toEqual([]);
    const confirmed = marked(valid());
    confirmed.depth[0].not_at_all_when[0].confirmed = true;
    expect(check(confirmed)).toEqual([]);
    const his = marked(valid());
    his.depth[0].not_at_all_when[0].from = 'expert';
    expect(check(his)).toEqual([]);
    // The mark is read into the app's own types.
    const parsed = OrchestrationSchema.parse(marked(valid()));
    expect(parsed.depth[0].not_at_all_when[0]).toMatchObject({ keeps_an_ask: true, keeps_an_ask_from: 'model' });
  });

  test('either field on a statement that is not a not-at-all statement with instead accept is refused, naming its place', () => {
    for (const instead of INSTEAD.filter((x) => x !== 'accept')) {
      for (const field of ['keeps_an_ask', 'keeps_an_ask_from'] as const) {
        const f = marked(valid());
        f.depth[0].not_at_all_when[0].instead = instead;
        if (field === 'keeps_an_ask') delete f.depth[0].not_at_all_when[0].keeps_an_ask_from;
        else delete f.depth[0].not_at_all_when[0].keeps_an_ask;
        expect(check(f), `${instead} ${field}`).toContainEqual(expect.stringContaining(place));
        expect(check(f).join('\n'), `${instead} ${field}`).toContain(field);
      }
      const both = marked(valid());
      both.depth[0].not_at_all_when[0].instead = instead;
      expect(check(both), instead).toEqual([`${place}: keeps_an_ask and keeps_an_ask_from are allowed only on a statement whose instead is accept`]);
    }
    // On the two other lists the schema, which is strict, refuses the key.
    for (const [part, at] of [['lightly_when', 0], ['in_full_when', 0]] as const) {
      for (const field of ['keeps_an_ask', 'keeps_an_ask_from'] as const) {
        const f = valid();
        f.depth[at][part][0][field] = field === 'keeps_an_ask' ? true : 'model';
        expect(check(f), `${part} ${field}`).not.toEqual([]);
        expect(check(f).join('\n')).toContain(field);
      }
    }
  });

  test('one field without the other is refused', () => {
    const onlyFirst = valid();
    onlyFirst.depth[0].not_at_all_when[0].keeps_an_ask = true;
    expect(check(onlyFirst)).toEqual([`${place}: keeps_an_ask needs keeps_an_ask_from, and the other way round`]);
    const onlySecond = valid();
    onlySecond.depth[0].not_at_all_when[0].keeps_an_ask_from = 'expert';
    expect(check(onlySecond)).toEqual([`${place}: keeps_an_ask needs keeps_an_ask_from, and the other way round`]);
  });

  test('keeps_an_ask false is refused, and a source other than model or expert', () => {
    const no = marked(valid());
    no.depth[0].not_at_all_when[0].keeps_an_ask = false;
    expect(check(no).join('\n')).toContain('keeps_an_ask');
    expect(check(no)).not.toEqual([]);
    const other = marked(valid());
    other.depth[0].not_at_all_when[0].keeps_an_ask_from = 'drafter';
    expect(check(other).join('\n')).toContain('keeps_an_ask_from');
  });

  test('the file as exported today, which carries no mark, passes unedited, and an absent mark means the statement takes it as offered', () => {
    const f = valid();
    expect(JSON.stringify(f)).not.toContain('keeps_an_ask');
    expect(check(f)).toEqual([]);
    expect(depthFrom(f, cards).index[A].find((e) => e.id === 'd-not')).not.toHaveProperty('keepsAnAsk');
  });

  test('the mark reaches the index on the statement that carries it, and on no other; it changes nothing else of the entry', () => {
    const plain = depthFrom(valid(), cards);
    const withMark = depthFrom(marked(valid()), cards);
    expect(withMark.problems).toEqual([]);
    expect(withMark.index[A].find((e) => e.id === 'd-not')).toMatchObject({ keepsAnAsk: true });
    expect(withMark.index[A].filter((e) => e.id !== 'd-not').every((e) => !('keepsAnAsk' in e))).toBe(true);
    const strip = (e: object) => Object.fromEntries(Object.entries(e).filter(([k]) => k !== 'keepsAnAsk'));
    expect(withMark.index[A].map(strip)).toEqual(plain.index[A].map(strip));
    expect(withMark.prose).toEqual(plain.prose);
  });
});

describe("the lead's own notes on a statement (expert_note, expert_note_from), Task 67", () => {
  // Made-up notes: one with spaces round it and inner punctuation, one at the limit counted in characters (an astral letter is one).
  const NOTES = ['Zq first made-up note: the quenwick is weighed before the rambold.', '  Zq second made-up note, spaced as stored.  '];
  /** Every statement of every list in the valid file, with the place its problems name. */
  const STATEMENTS: [string, (f: Raw) => Raw][] = [
    [`patterns[${A}] calls_it_in[0]`, (f) => f.patterns[0].calls_it_in[0]],
    [`patterns[${A}] branch "br-1"`, (f) => f.patterns[0].branches[0]],
    [`patterns[${A}] self_questions[0]`, (f) => f.patterns[0].self_questions[0]],
    [`depth[${A}] in_full_when "d-full"`, (f) => f.depth[0].in_full_when[0]],
    [`depth[${A}] lightly_when "d-light"`, (f) => f.depth[0].lightly_when[0]],
    [`depth[${A}] not_at_all_when "d-not"`, (f) => f.depth[0].not_at_all_when[0]],
  ];
  const noted = (f: Raw, at: (f: Raw) => Raw, notes: unknown = NOTES, by: unknown = 'expert') => {
    Object.assign(at(f), { expert_note: notes, expert_note_from: by });
    return f;
  };

  test('the pair is accepted on any statement of any list, and the parsed file carries the notes as written', () => {
    for (const [place, at] of STATEMENTS) {
      const f = noted(valid(), at);
      expect(check(f), place).toEqual([]);
      const parsed = OrchestrationSchema.parse(f);
      expect(at(parsed), place).toMatchObject({ expert_note: NOTES, expert_note_from: 'expert' });
    }
    // On every statement at once, and after the keeps_an_ask pair on an accepting statement, as the card tool writes it.
    const all = valid();
    Object.assign(all.depth[0].not_at_all_when[0], { keeps_an_ask: true, keeps_an_ask_from: 'model' });
    for (const [, at] of STATEMENTS) noted(all, at);
    expect(check(all)).toEqual([]);
    expect(Object.keys(all.depth[0].not_at_all_when[0]).slice(-4)).toEqual(['keeps_an_ask', 'keeps_an_ask_from', 'expert_note', 'expert_note_from']);
  });

  test('a note of exactly 900 characters is accepted, counted in characters, not code units', () => {
    const astral = '\u{1D4E9}'; // one character, two code units
    const f = noted(valid(), STATEMENTS[5][1], [`${astral}${'z'.repeat(899)}`]);
    expect(check(f)).toEqual([]);
    expect(EXPERT_NOTE_MAX).toBe(900);
  });

  test('each bad form is refused, naming the statement, on every list', () => {
    const bad: [string, (f: Raw, at: (f: Raw) => Raw) => void, string][] = [
      ['the notes alone', (f, at) => (at(f).expert_note = NOTES), 'expert_note needs expert_note_from, and the other way round'],
      ['the source alone', (f, at) => (at(f).expert_note_from = 'expert'), 'expert_note needs expert_note_from, and the other way round'],
      ['an empty list', (f, at) => noted(f, at, []), 'expert_note is empty; it holds at least one note'],
      ['an empty note', (f, at) => noted(f, at, [NOTES[0], '']), 'expert_note[1] is empty'],
      ['a note of white space only', (f, at) => noted(f, at, ['   ']), 'expert_note[0] is empty'],
      ['a note over 900 characters', (f, at) => noted(f, at, ['z'.repeat(901)]), 'expert_note[0] is 901 characters; the most is 900'],
      ['a source other than the expert', (f, at) => noted(f, at, NOTES, 'model'), 'expert_note_from is "model"; the only value allowed is "expert"'],
      ['a line break', (f, at) => noted(f, at, ['Zq one paragraph.\nZq another.']), 'expert_note[0] holds a line break; each note is one paragraph'],
      ['a carriage return', (f, at) => noted(f, at, ['Zq one paragraph.\r\nZq another.']), 'expert_note[0] holds a line break; each note is one paragraph'],
      ['a paragraph separator', (f, at) => noted(f, at, [NOTES[0], `Zq one.${String.fromCharCode(0x2029)}Zq two.`]), 'expert_note[1] holds a line break; each note is one paragraph'],
      ['a line separator', (f, at) => noted(f, at, [`Zq one.${String.fromCharCode(0x2028)}Zq two.`]), 'expert_note[0] holds a line break; each note is one paragraph'],    ];
    for (const [place, at] of STATEMENTS) {
      for (const [what, spoil, says] of bad) {
        const f = valid();
        spoil(f, at);
        expect(check(f), `${place}: ${what}`).toEqual([`${place}: ${says}`]);
      }
    }
  });

  test('a note that is not a string, or notes that are not a list, are refused by the schema with their place', () => {
    const f = noted(valid(), STATEMENTS[5][1], [42]);
    expect(check(f)).toEqual(['orchestration: depth.0.not_at_all_when.0.expert_note.0: Invalid input: expected string, received number']);
    const g = noted(valid(), STATEMENTS[5][1], NOTES[0]);
    expect(check(g).join('\n')).toContain('depth.0.not_at_all_when.0.expert_note');
  });

  test("a depth statement's notes reach its words exactly as written, and nothing else changes; a pattern statement's reach nothing", () => {
    const plain = depthFrom(valid(), cards);
    const f = valid();
    for (const [, at] of STATEMENTS) noted(f, at);
    // A pattern statement's notes are not a depth statement's: change them so they can be told apart.
    for (const [, at] of STATEMENTS.slice(0, 3)) at(f).expert_note = ['Zq pattern-only made-up note.'];
    const got = depthFrom(f, cards);
    expect(got.problems).toEqual([]);
    expect(got.index).toEqual(plain.index);
    for (const id of ['d-full', 'd-light', 'd-not']) {
      expect(got.prose[A][id].expertNote, id).toEqual(NOTES);
      const { expertNote: _, ...rest } = got.prose[A][id];
      expect(rest, id).toEqual(plain.prose[A][id]);
    }
    expect(got.prose[B]).toEqual(plain.prose[B]);
    expect(plain.prose[A]['d-not']).not.toHaveProperty('expertNote');
    expect(JSON.stringify(got)).not.toContain('pattern-only');
  });

  test.skipIf(!existsSync(REAL_FILE))('the real file still loads, whole, and gives its depth statements', () => {
    const raw = JSON.parse(readFileSync(REAL_FILE, 'utf8'));
    const whole = loadContent(wholeSetRaw());
    expect(checkOrchestration(raw, whole)).toEqual([]);
    const got = depthFrom(raw, whole);
    expect(got.problems).toEqual([]);
    expect(Object.keys(got.index).length).toBeGreaterThan(0);
  });
});
