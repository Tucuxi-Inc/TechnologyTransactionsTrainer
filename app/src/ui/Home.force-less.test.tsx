// Home with the development switch (src/dev/force-less.ts): what the page's address changes about the pick, and what it leaves alone.
// Made-up cards and statements (none of the real set).
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { catalogOf } from '@/content/catalog';
import type { DepthEntry, DepthIndex, Tag } from '@/content/depth';
import { loadContent } from '@/content/load';
import { habitCard, stubRaw } from '@/engine/fixtures/stub-cards';
import { pickNext } from '@/engine/picker';
import type { GeneratePlan, Plan } from '@/engine/picker';
import type { HabitRecord } from '@/engine/progress';
import { openStore, type Store } from '@/store/db';
import { forcedPickOf } from '@/store/attempt-record';
import { forcedPick } from '@/dev/force-less';
import { Home } from './Home';

const tag = (dimension: string, pole: string) => ({ dimension, pole }) as Tag;
const entry = (id: string, level: DepthEntry['level'], call: DepthEntry['call'], tags: Tag[], instead?: DepthEntry['instead']): DepthEntry =>
  ({ id, level, ...(instead ? { instead } : {}), tags, call, detail: call, placed: false });
const WORDS = [['amber', 'basket', 'candle'], ['desert', 'engine', 'falcon'], ['garden', 'hammer', 'island'], ['jacket', 'kettle', 'ladder']];
const IDS = ['aa-one', 'bb-two', 'cc-three', 'dd-four'];
const DEPTH: DepthIndex = {
  'aa-one': [entry('zq1light', 'lightly', 'expert', [tag('time', 'short')])],
  'bb-two': [entry('zq2light', 'lightly', 'model', [tag('resources', 'scarce')]), entry('zq2sign', 'none', 'expert', [tag('leverage', 'ours_weak')], 'sign')],
  'cc-three': [entry('zq3proceed', 'none', 'expert', [tag('time', 'short')], 'proceed')],
};
const content = loadContent(stubRaw(IDS.map((id, i) => habitCard({ id, words: WORDS[i] }))), { depth: DEPTH });
const catalog = catalogOf(content);

let store: Store;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
  await store.saveSettings({ level: 'supported' });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
});

/** Home opened at an address, the door pressed once; the plan it passed up. */
async function press(search: string): Promise<Plan> {
  window.history.replaceState({}, '', `/${search}`);
  const onStart = vi.fn();
  render(<Home store={store} catalog={catalog} onStart={onStart} onResume={vi.fn()} />);
  await userEvent.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
  await waitFor(() => expect(onStart).toHaveBeenCalled());
  return onStart.mock.calls[0][0] as Plan;
}
const lessOf = (p: Plan) => (p as GeneratePlan).targets.find((t) => t.depth !== undefined);

describe('Give me a scenario with the address', () => {
  test('without the switch the pick is what it was: the picker\'s own plan on the browser\'s draws, and no note', async () => {
    for (const search of ['', '?less=1', '?statement=zq2light', '?less=Force&statement=zq2light']) {
      // A fixed draw (Home's load draws too, for its look-alike, so a sequence would be shared out): every call gives .37.
      const spy = vi.spyOn(Math, 'random').mockReturnValue(0.37);
      const plan = await press(search);
      spy.mockRestore();
      expect(plan, search).toEqual(pickNext({ content: catalog, level: 'supported', habits: [], finished: [], rng: () => 0.37 }));
      expect(forcedPickOf(plan), search).toBeUndefined();
      cleanup();
    }
  });

  test('with the switch the plan holds a "do less" point, and the development record is told how it came', async () => {
    // Two habits practiced in full once, as a learner's store holds them: the stored history can give a point on a companion.
    const practised = (habit: string, n: number): HabitRecord => ({ habit, state: 'practised', evidence: [{ sessionId: `s-${n}`, scenarioId: `g-${n}`, at: n, outcome: 'unaided', help: [], quote: '' }] });
    await store.saveHabits([practised('aa-one', 1), practised('cc-three', 2)]);
    const plan = await press('?less=force');
    expect(lessOf(plan)).toBeDefined();
    expect(forcedPickOf(plan)).toMatchObject({ statement: null, history: 'stored', gave: true, shape: 'companion' });
  });

  test('while the card offers the one habit practised once, the forced pick passes over it as the door does: the point goes on a companion (review 2, M-4)', async () => {
    // One habit practised once. Without the card every "do less" point the stored history gives would be on it, the anchor, and be
    // passed over (force-less.test.ts holds that case); the card offers its look-alike, so the stored draws anchor elsewhere.
    const only: HabitRecord = { habit: 'aa-one', state: 'practised', evidence: [{ sessionId: 's-1', scenarioId: 'g-1', at: 1, outcome: 'unaided', help: [], quote: '' }] };
    await store.saveHabits([only]);
    const plan = await press('?less=force');
    expect(screen.getByRole('button', { name: 'Try the look-alike' })).toBeInTheDocument();
    expect(plan.source === 'generate' ? plan.anchor : null).not.toBe('aa-one');
    expect(forcedPickOf(plan)).toMatchObject({ statement: null, history: 'stored', gave: true, shape: 'companion', passedOver: null });
  });

  test('with no statement named and a store that cannot give a point, the pick is the ordinary one and the record says so', async () => {
    const plan = await press('?less=force');
    expect(forcedPickOf(plan)).toMatchObject({ statement: null, history: null, seed: null, gave: false });
  });

  test('with a statement named the plan rests on that statement, taken from the practice history as the store is empty, and the store is left as it was', async () => {
    const plan = await press('?less=force&statement=zq2light');
    expect(lessOf(plan)?.depth?.statement).toBe('zq2light');
    expect(forcedPickOf(plan)).toMatchObject({ statement: 'zq2light', known: true, history: 'practice', gave: true });
    // The page's own inputs, given to the module directly, give this plan: what Home passes is exactly the store's habits and finished list.
    expect(plan).toEqual(forcedPick({ search: '?less=force&statement=zq2light', content: catalog, level: 'supported', habits: [], finished: [], rng: Math.random })?.plan);
    // The practice history is written nowhere.
    expect(await store.getHabits()).toEqual([]);
    expect(await store.finishedSessions()).toEqual([]);
    expect(await store.unfinishedSessions()).toEqual([]);
  });

  test('an id that is in no card\'s statements forces nothing and the record says so', async () => {
    const plan = await press('?less=force&statement=zq9nothing');
    expect(forcedPickOf(plan)).toEqual({ statement: 'zq9nothing', known: false, history: null, seed: null, tries: 0, gave: false, anchor: null, notCarried: null, passedOver: null, shape: null, caseKind: (plan as GeneratePlan).kind ?? null });
  });

  test('nothing is written to the address, and no learner-visible text mentions the switch', async () => {
    const address = '?less=force&statement=zq2light&other=1';
    await press(address);
    expect(window.location.search).toBe(address);
    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/force|practice history|zq2light|less=/i);
  });
});
