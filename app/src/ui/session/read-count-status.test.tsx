// What a screen reader hears of the mentor's read is the count the page shows (hands-on finding (b), 2026-12-03): on a point
// whose read counts two notices (one rests on a fact the learner has not got) as on one that counts three. Made-up content
// on the frozen test scenario only.
import 'fake-indexeddb/auto';
import { screen, waitFor } from '@testing-library/react';
import { ScenarioSchema, type Scenario } from '@/content/schema';
import type { SessionState } from '@/engine/session';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { WORTH_PRESSING } from '@/engine/less-point';
import { ScriptedProvider, ScriptGates } from '@/provider/scripted';
import { ack, at, firstWords, freshStore, mount, send, store } from './session-test-kit';

beforeEach(async () => {
  await freshStore();
});

/** The written scenario, with point 1's third notice resting on the why fact when `relies` is set. */
function scenario(relies: boolean): Scenario {
  const base = writtenScenario(relies ? 'g-two' : 'g-three');
  if (!relies) return base;
  return ScenarioSchema.parse({ ...base, points: base.points.map((p, i) => (i === 0 ? { ...p, relies: ['f-why'], notices: p.notices.map((n, j) => (j === 2 ? { ...n, relies: ['f-why'] } : n)) } : p)) });
}

const SAID = 'Support takes the first call and finance pays the credits.';
const reading = (shows: boolean[]) => ({ purpose: 'read_answer' as const, reply: { specifics: shows.map((v) => ({ shown: v, quote: v ? firstWords(SAID, 4) : '' })), gap: 'none', touched: [], placement: 'expert' } });

/** The count the page shows on the read card, and the text of the read-count status. */
function counts() {
  const card = screen.getByRole('region', { name: "The mentor's read" });
  const visible = [...card.querySelectorAll('span')].map((x) => x.textContent ?? '').find((t) => / of \d+ found$/.test(t))!;
  const heard = screen.getByRole('status', { name: "The mentor's read count" }).textContent ?? '';
  return { visible, heard };
}

describe("the read count a screen reader hears is the one on the page", () => {
  test.each([
    ['two notices counted (one rests on a fact not got)', true, [true, false], '1 of 2 found'],
    ['three notices counted', false, [true, false, false], '1 of 3 found'],
  ] as const)('%s', async (_name, relies, shows, expected) => {
    const sc = scenario(relies);
    await store.saveScenario(sc);
    const st: SessionState = { ...at('analyse', 'guided', `c-${relies}`), scenarioId: sc.id };
    // The acknowledgement is held, so the read shown while it streams (the preview) is on the page and heard first.
    const gates = new ScriptGates();
    const provider = new ScriptedProvider([reading([...shows]), { ...ack('You named who carries it.'), gate: 'ack' }], { gates });
    const { user } = await mount(st, [], provider);
    await send(user, SAID);
    const same = () => {
      const { visible, heard } = counts();
      expect(heard).not.toBe('');
      // Nothing but the press question may follow the count.
      expect(heard.split('. One more question: ')[0]).toBe(visible);
      expect(visible).toBe(expected);
    };
    await waitFor(same);
    gates.open('ack');
    await screen.findByText(/You named who carries it\./);
    same();
  });

  test('a read that asks the neutral question announces that question, from the preview on (review I4)', async () => {
    // Point 1 pressed in full and asked the neutral question: every notice shown, so its own press is not what is asked.
    const base = writtenScenario('g-asked');
    const sc = ScenarioSchema.parse({ ...base, points: base.points.map((p, i) => (i === 0 ? { ...p, ask: {} } : p)) });
    expect(sc.points[0].press?.question ?? '').not.toBe(WORTH_PRESSING);
    await store.saveScenario(sc);
    const st: SessionState = { ...at('analyse', 'guided', 'c-asked'), scenarioId: sc.id };
    const gates = new ScriptGates();
    const all = sc.points[0].notices.map(() => true);
    const provider = new ScriptedProvider([reading(all), { ...ack('You named who carries it.'), gate: 'ack' }], { gates });
    const { user } = await mount(st, [], provider);
    await send(user, SAID);
    const heardNow = () => screen.getByRole('status', { name: "The mentor's read count" }).textContent ?? '';
    await waitFor(() => expect(heardNow()).toBe(`${counts().visible}. One more question: ${WORTH_PRESSING}`));
    gates.open('ack');
    await screen.findByText(/You named who carries it\./);
    expect(heardNow()).toBe(`${counts().visible}. One more question: ${WORTH_PRESSING}`);
  });
});
