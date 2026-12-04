// A test helper, imported by tests only: a written scenario whose first point is a "do less" point that turns on one of
// the scenario's facts, made from the frozen test content (made-up statements only). It takes nothing from the generator.
import { ScenarioSchema, type Scenario } from '@/content/schema';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { startSession, toAnalyse, type SessionState } from '@/engine/session';

const CTX = { stakes: 'low', complexity: 'low', reversibility: 'easy', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'one_off', watching: 'unwatched' } as const;
const NOTICES = [
  { label: 'Made the call to sign as it stands', text: 'Sign the order form as it stands and leave the breach term alone.' },
  { label: 'Gave the reason in this deal', text: 'This buyer is the only one this quarter, so pressing the term would cost the deal.' },
  { label: 'Said what the company gives up', text: 'The company gives up any say over breach costs, to raise at renewal.' },
];

/** Friday signature, written, with point 0 a "do less" point whose statement turns on `fact`, and the colleague called `colleague`. */
export function lessScenario(fact = 'f-who', colleague?: string, id = 'g-less-kit'): Scenario {
  const base = writtenScenario(id);
  return ScenarioSchema.parse({
    ...base,
    ask: colleague === undefined ? base.ask : { ...base.ask, name: colleague },
    context: CTX,
    points: [
      {
        ...base.points[0],
        notices: NOTICES,
        reveal: 'This buyer is the only one this quarter, so pressing the breach term would cost the order.',
        depth: {
          level: 'concede', statement: 'zq90test', when: 'The made-up buyer is the only one this quarter', call: 'expert', detail: 'expert', placed: false,
          tags: [{ dimension: 'leverage', pole: 'ours_weak' }], instead: 'sign', insteadSays: 'Signs the form as it stands', givesUp: 'Any say over breach costs', noteForLater: 'Raise the breach term at renewal', fact,
        },
      },
      base.points[1],
      base.points[2],
    ],
  });
}

/** The session in Analyze on that scenario, with the colleague's fact already given at the first point (as a stored session holds it). */
export function givenAtFirstPoint(sc: Scenario, asked: SessionState['asked'] = []): SessionState {
  const st = toAnalyse({ ...startSession(sc, 'guided', 1, 'sess'), asked }, 2);
  return { ...st, points: st.points.map((p, i) => (i === 0 ? { ...p, factGiven: true as const } : p)) };
}
