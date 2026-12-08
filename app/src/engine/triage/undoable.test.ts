// Can it be undone (draft triage, Task 18; the design session's ruling): on a product document or a question, an issue with a call or a
// specialist flag cannot be saved until the learner has said whether it can be undone. A draft agreement never asks it.
import { describe, expect, test } from 'vitest';
import { issueComplete } from './product';
import { PRODUCT_TRIAGE, QUESTION_TRIAGE, TRIAGE } from './triage-test-kit';

describe('issueComplete: whether it can be undone', () => {
  test('an unanswered undoable is incomplete on a product issue with a call, and is named first', () => {
    const [p1, p2] = PRODUCT_TRIAGE.issues;
    expect(issueComplete({ ...p1, undoable: null }, PRODUCT_TRIAGE)).toEqual(['undoable']);
    expect(issueComplete({ ...p2, undoable: null }, PRODUCT_TRIAGE)).toEqual(['undoable']);
    expect(issueComplete({ ...p1, undoable: null, reason: '' }, PRODUCT_TRIAGE)).toEqual(['undoable', 'reason']);
    // a question takes it as a product document does
    expect(issueComplete({ ...QUESTION_TRIAGE.issues[0], undoable: null, undoReason: 'A text sent stays sent.', cost: 'A week.' }, QUESTION_TRIAGE)).toEqual(['undoable']);
    // either answer will do
    expect(issueComplete({ ...p1, undoable: true }, PRODUCT_TRIAGE)).toEqual([]);
    expect(issueComplete({ ...p1, undoable: false }, PRODUCT_TRIAGE)).toEqual([]);
  }); // fails if issueComplete does not ask for undoable on a product-lens issue with a call, or asks it after another key

  test('a specialist flag with no call still needs it; an issue noted in the sweep with no call and no flag may stand', () => {
    const p2 = PRODUCT_TRIAGE.issues[1];
    expect(issueComplete({ ...p2, call: null, reason: '', undoable: null }, PRODUCT_TRIAGE)).toEqual(['undoable', 'call']);
    expect(issueComplete({ ...p2, call: null, reason: '', specialist: null, undoable: null }, PRODUCT_TRIAGE)).toEqual([]);
  }); // fails if an untouched sweep issue is held incomplete, or a flag skips the question

  test('an answered undoable needs the learner\'s reason as well (spec §6.10: "with the learner\'s reason")', () => {
    const p1 = PRODUCT_TRIAGE.issues[0];
    expect(issueComplete({ ...p1, undoReason: '  ' }, PRODUCT_TRIAGE)).toEqual(['undoReason']);
    expect(issueComplete({ ...p1, undoable: true, undoReason: '' }, PRODUCT_TRIAGE)).toEqual(['undoReason']);
    // unanswered, the yes or no is named, and the reason after it
    expect(issueComplete({ ...p1, undoable: null, undoReason: '' }, PRODUCT_TRIAGE)).toEqual(['undoable', 'undoReason']);
    // an issue the sweep noted, with no call and no flag, still stands
    const p2 = PRODUCT_TRIAGE.issues[1];
    expect(issueComplete({ ...p2, call: null, reason: '', specialist: null, undoable: null, undoReason: '' }, PRODUCT_TRIAGE)).toEqual([]);
    // a draft never asks it
    expect(issueComplete({ ...TRIAGE.issues[0], undoReason: '' }, TRIAGE)).toEqual([]);
  }); // fails if a product-lens call is saved with a yes or no but no reason for it

  test('a draft agreement never asks it', () => {
    expect(issueComplete({ ...TRIAGE.issues[0], undoable: null }, TRIAGE)).toEqual([]);
  }); // fails if the draft lens asks whether a call can be undone
});
