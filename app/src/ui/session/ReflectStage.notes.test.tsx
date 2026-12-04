// Task 67. At Reflect, the lead's own notes on the statement a session's "do less" point uses: under their heading, each its own
// paragraph in his order, his words as stored, after the session's own account (the read-back). Nothing at all, heading
// included, when the statement has none or the session has no "do less" point. Found by the statement's id in the content, so
// a finished session opened again shows them, and neither the session nor the scenario holds them. Made-up notes, test content.
import 'fake-indexeddb/auto';
import { cleanup, screen, within } from '@testing-library/react';
import { rawTestContent, testDepth } from '@/test-content';
import { loadContent, type Content } from '@/content/load';
import type { DepthProse, DepthProseByHabit } from '@/content/depth';
import type { Scenario } from '@/content/schema';
import { nextPoint, openPoint, pressHelp } from '@/engine/analyse';
import { toReflect } from '@/engine/advise';
import { depthBlockOf } from '@/engine/less-point';
import { startSession, toAnalyse, type SessionState } from '@/engine/session';
import { EXPERT_NOTES_HEADING } from './ReflectStage';
import { freshStore, mount, READ_BACK, REFLECT_HEADING, saved } from './session-test-kit';

beforeEach(async () => {
  await freshStore();
});
afterEach(() => vi.unstubAllGlobals());

const ORCHARD = 'zq42orchard';
/** Made-up notes: one with spaces round it, kept as stored. */
const NOTES = ['Zq first made-up note xqvreflectone: the orchard is weighed before the form.', '  Zq second made-up note, spaced as stored.  ', 'Zq third, "quoted" & *not* markdown.'];

/** The frozen content, the made-up notes on the statement `noted` (none when it is null). */
function contentWith(noted: string | null): Content {
  const { index, prose } = testDepth();
  const words: DepthProseByHabit = Object.fromEntries(
    Object.entries(prose).map(([habit, w]) => [habit, Object.fromEntries(Object.entries(w).map(([id, p]): [string, DepthProse] => [id, id === noted ? { ...p, expertNote: [...NOTES] } : p]))]),
  );
  return loadContent(rawTestContent(), { depth: index, depthProse: words });
}

/** Friday signature with its why-now point (the second) a conceded point on the made-up statement, built from the content's own words. */
function lessScenario(c: Content): Scenario {
  const base = c.scenario('friday-signature');
  const entry = c.depth()['why-now'].find((e) => e.id === ORCHARD)!;
  const depth = depthBlockOf({ level: 'concede', statement: entry.id, tags: entry.tags, call: entry.call, detail: entry.detail, placed: entry.placed }, c.depthProse!(ORCHARD)!);
  return { ...base, id: 'friday-less-67', points: base.points.map((p, i) => (i === 1 ? { ...p, depth } : p)) };
}

/** A session on `sc` at the start of Reflect, every point closed by Show me. */
function atReflect(sc: Scenario, content: Content, id: string): SessionState {
  const c = content.withScenarios([sc]);
  let st = openPoint(toAnalyse(startSession(sc, 'guided', 1, id), 2), c, 3);
  for (let i = 0; i < sc.points.length; i++) st = nextPoint(pressHelp(st, c, 'show', 4), c, 5);
  return toReflect({ ...st, draft: 'Hi Dana.', notes: ['A note on the draft.'] }, 6);
}

/** The mentor's narrative, already had (so no call is made), the first part of the session's own account. */
const NARRATIVE = 'Your answers were strongest on who lives with the deal after signing. Why the date matters stays open.';
const notesRegion = () => screen.queryByRole('region', { name: EXPERT_NOTES_HEADING });
const body = () => document.body.textContent ?? '';

/** Mounts Reflect on `sc` in `c`, and returns the page's text once it settles. */
async function reflectOn(sc: Scenario, c: Content, id: string): Promise<string> {
  await mount({ ...atReflect(sc, c, id), narrative: NARRATIVE }, [], undefined, c.withScenarios([sc]));
  await screen.findByText(NARRATIVE);
  return body();
}

describe('the lead\'s notes at Reflect (Task 67)', () => {
  test('shown under the heading, each its own paragraph, in his order and exactly as stored, after the read-back and the route table and before the changed fact', async () => {
    const c = contentWith(ORCHARD);
    const sc = lessScenario(c);
    await reflectOn(sc, c, 'n1');
    const region = notesRegion();
    expect(region).not.toBeNull();
    expect(within(region!).getByRole('heading').textContent).toBe(EXPERT_NOTES_HEADING);
    expect(EXPERT_NOTES_HEADING).toBe('How an experienced counsel would handle this');
    const paragraphs = [...region!.querySelectorAll('p')];
    expect(paragraphs.map((p) => p.textContent)).toEqual(NOTES);
    // Nothing of a note is read as markup: no element inside a paragraph.
    expect(paragraphs.every((p) => p.children.length === 0)).toBe(true);
    // The region holds the heading and the notes and nothing else.
    expect(region!.textContent).toBe(EXPERT_NOTES_HEADING + NOTES.join(''));
    // Each paragraph keeps its spaces on screen (white space is not collapsed), its note still a plain text child.
    expect(paragraphs.every((p) => p.classList.contains('whitespace-pre-wrap') && p.childNodes.length === 1 && p.firstChild!.nodeType === Node.TEXT_NODE)).toBe(true);
    // After the session's own account (the read-back with its narrative, then the route table), before the changed fact.
    const follows = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(follows(screen.getByRole('table', { name: READ_BACK }), region!)).toBe(true);
    expect(follows(screen.getByText(NARRATIVE), region!)).toBe(true);
    expect(follows(screen.getByRole('table', { name: REFLECT_HEADING }), region!)).toBe(true);
    expect(follows(region!, screen.getByRole('heading', { name: 'Now change one fact.' }))).toBe(true);
  });

  test('no other words are added: the page with the notes is the page without them plus the heading and the notes', async () => {
    const plain = contentWith(null);
    const without = await reflectOn(lessScenario(plain), plain, 'n2');
    const noted = contentWith(ORCHARD);
    cleanup();
    await freshStore();
    const withNotes = await reflectOn(lessScenario(noted), noted, 'n2');
    expect(withNotes).not.toBe(without);
    expect(withNotes.replace(EXPERT_NOTES_HEADING + NOTES.join(''), '')).toBe(without);
  });

  test('nothing at all, heading included, when the "do less" statement has no notes', async () => {
    // Another statement carries notes; the one the point uses does not.
    const c = contentWith('zq43kiln');
    await reflectOn(lessScenario(c), c, 'n3');
    expect(notesRegion()).toBeNull();
    expect(body()).not.toContain(EXPERT_NOTES_HEADING);
    for (const note of NOTES) expect(body()).not.toContain(note.trim());
  });

  test('nothing at all when the session has no "do less" point, though the content holds notes', async () => {
    const c = contentWith(ORCHARD);
    const plain = c.scenario('friday-signature');
    expect(plain.points.some((p) => p.depth !== undefined)).toBe(false);
    await reflectOn(plain, c, 'n4');
    expect(notesRegion()).toBeNull();
    expect(body()).not.toContain(EXPERT_NOTES_HEADING);
    expect(body()).not.toContain('xqvreflectone');
  });

  test('a finished session opened again finds them by the statement id; neither the stored session nor the scenario holds them', async () => {
    const c = contentWith(ORCHARD);
    const sc = lessScenario(c);
    const done: SessionState = { ...atReflect(sc, c, 'n5'), narrative: NARRATIVE, stage: 'done' };
    await mount(done, [], undefined, c.withScenarios([sc]));
    expect([...notesRegion()!.querySelectorAll('p')].map((p) => p.textContent)).toEqual(NOTES);
    expect(JSON.stringify(await saved('n5'))).not.toContain('xqvreflectone');
    expect(JSON.stringify(sc)).not.toContain('xqvreflectone');
  });
});
