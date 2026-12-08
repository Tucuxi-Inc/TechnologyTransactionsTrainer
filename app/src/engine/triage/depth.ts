// Depth on an issue (draft triage, Task 13; spec §6.6, §4). One issue from the sorted list seeds an ordinary own session: the seed is
// own text, made only of the document's words, the learner's words and the fixed labels below, and the UI sends it through the notice
// (`confirmForTriage`) and on through readOwn → chainFor → planOwn exactly as Bring my own does, so the session runs unchanged. The
// link lives only on the triage record. Engine code: it imports no UI and makes no model call.
import { OWN_TEXT_MAX } from '@/content/schema';
import { fit } from '@/engine/prompts';
import type { Outcome, SessionState } from '@/engine/session';
import type { Issue, Triage } from './types';
import { productLens } from './types';

/** How many issues are offered for depth at a time; the learner can come back for more. */
export const DEPTH_OFFERED = 3;

/**
 * The seed's fixed device labels, and the engine-written batch lines (M239, M240, M247).
 * Final: marked by the lead, 2026-12-07 (doc 65dc1564, rev 103; his words, "Yes, mark them all Final").
 * Ruling R25: held here until copy-batch-13 exists; Task 15 moves the text there and keeps these keys. Plain and short, with no figure,
 * name or date, so the seed brings in nothing the document or the learner did not give.
 */
export const DEPTH_SEED_LABELS: Readonly<Record<string, string>> = {
  'intro.draft': 'I am working through a draft agreement and want to think one issue through in depth before I settle it.',
  'intro.product': 'I am working through a product plan as its counsel and want to think one issue through in depth before I settle it.',
  'intro.question': 'I am working through a product question as its counsel and want to think one issue through in depth before I settle it.',
  close: 'Help me test my call: what I should weigh, what I might be missing, and what I would tell the business about it.',
  issue: 'The issue:',
  section: 'Section',
  part: 'The part headed',
  quote: 'The words at issue:',
  sectionText: 'The section reads:',
  question: 'The question as I wrote it:',
  fact: 'The fact at issue:',
  gap: 'What the document leaves out:',
  gapQuestion: 'My question about it:',
  area: 'The area:',
  'side.label': 'Our side:',
  'side.customer': 'we are the customer',
  'side.vendor': 'we are the vendor',
  'side.other': 'neither customer nor vendor',
  needs: 'What we need from the deal:',
  value: 'What the deal is worth to us:',
  poles: 'How it stands:',
  'pole.stakes.low': 'low stakes',
  'pole.stakes.high': 'high stakes',
  'pole.complexity.low': 'simple',
  'pole.complexity.high': 'complex',
  'pole.reversibility.easy': 'easy to undo',
  'pole.reversibility.hard': 'hard to undo',
  'pole.time.short': 'little time',
  'pole.time.ample': 'time enough',
  'pole.leverage.ours_weak': 'our leverage is weak',
  'pole.leverage.even': 'leverage is even',
  'pole.leverage.ours_strong': 'our leverage is strong',
  'pole.resources.scarce': 'few resources',
  'pole.resources.ample': 'resources enough',
  'pole.relationship.one_off': 'a one-off relationship',
  'pole.relationship.ongoing': 'an ongoing relationship',
  'pole.watching.unwatched': 'no one is watching',
  'pole.watching.in_line': 'in line with the market',
  'pole.watching.outlier': 'out of line with the market',
  does: 'What the product does:',
  dataFlow: 'How data moves:',
  users: 'Who uses it:',
  aim: 'What the team wants from it:',
  'audience.label': 'Who it is for:',
  'audience.consumer': 'consumers',
  'audience.business': 'businesses',
  'audience.both': 'consumers and businesses',
  'sector.label': 'Its sector:',
  'sector.general': 'no sector with rules of its own',
  'sector.health': 'health care',
  'sector.finance': 'financial services',
  'sector.employment': 'employment',
  'sector.education': 'education',
  'sector.insurance': 'insurance',
  'sector.government': 'government',
  'sector.other': 'another sector',
  'stage.label': 'Where it stands:',
  'stage.idea': 'still an idea',
  'stage.building': 'being built',
  'stage.about_to_launch': 'about to launch',
  regions: 'Where it launches:',
  'call.label': 'My call:',
  'call.fight': 'fight it',
  'call.trade': 'trade it for something',
  'call.accept': 'accept it',
  'call.let_go': 'let it go',
  'call.fine': 'fine as it is',
  'call.change': 'it needs a change',
  'call.after_launch': 'it can wait until after launch',
  'call.hold': 'hold the launch until it is settled',
  reason: 'My reason:',
  ask: 'The change I would ask for:',
  fallback: 'The lighter alternative that still meets the goal:',
  'draft.ask': 'What I would ask the other side for:',
  'draft.fallback': 'What I would settle for:',
  cost: 'What it costs the team:',
  'area.scope': 'scope',
  'area.money': 'money',
  'area.term_and_exit': 'term and exit',
  'area.liability': 'liability',
  'area.warranties': 'warranties',
  'area.ip': 'intellectual property',
  'area.data': 'data',
  'area.confidentiality': 'confidentiality',
  'area.people': 'people',
  'area.disputes': 'disputes',
  'area.compliance': 'compliance',
  'area.other': 'other',
  'area.privacy': 'privacy',
  'area.security': 'security',
  'area.consumer': 'consumer protection',
  'area.content': 'content',
  'area.commercial': 'commercial terms',
  'area.regulatory': 'regulation',
};

const L = DEPTH_SEED_LABELS;
/** The shortest a cut part of the seed is left; the cut takes the longest part first, so this binds only in the worst case. */
export const DEPTH_PART_MIN = 40;
const PART_MIN = DEPTH_PART_MIN;

/**
 * One line of the seed: a label and its words. Only a part marked `cut` may be shortened; the quote never is. A part marked `first`
 * (the section's text) is cut before any other.
 */
interface Part { label: string; words: string; cut: boolean; first?: true }

const issueOf = (t: Triage, issueId: string): Issue => {
  const issue = t.issues.find((i) => i.id === issueId);
  if (!issue) throw new Error(`The triage holds no issue ${issueId}.`);
  return issue;
};

const said = (s: string) => s.trim() !== '';
const line = (label: string, words: string, cut = true): Part => ({ label, words: words.trim(), cut });

/** The context's lines: the side and the deal's, or the product's. */
function contextParts(t: Triage): Part[] {
  const c = t.context;
  if (c === null) return [];
  const out: Part[] = [];
  if ('side' in c) {
    out.push(line(L['side.label'], c.side === 'other' && said(c.sideNote) ? c.sideNote : L[`side.${c.side}`]));
    if (said(c.needs)) out.push(line(L.needs, c.needs));
    if (said(c.value)) out.push(line(L.value, c.value));
  } else {
    if (said(c.does)) out.push(line(L.does, c.does));
    if (said(c.dataFlow)) out.push(line(L.dataFlow, c.dataFlow));
    if (said(c.users)) out.push(line(L.users, c.users));
    if (said(c.aim)) out.push(line(L.aim, c.aim));
    if (c.audience !== null) out.push(line(L['audience.label'], L[`audience.${c.audience}`]));
    if (c.sector !== null) out.push(line(L['sector.label'], c.sector === 'other' && said(c.sectorNote) ? c.sectorNote : L[`sector.${c.sector}`]));
    if (c.stage !== null) out.push(line(L['stage.label'], L[`stage.${c.stage}`]));
    if (said(c.regions)) out.push(line(L.regions, c.regions));
  }
  const poles = Object.entries(c.poles).flatMap(([d, p]) => (p === undefined ? [] : [L[`pole.${d}.${p}`]])).filter((x) => x !== undefined);
  if (poles.length > 0) out.push(line(L.poles, poles.join('; '), false));
  return out;
}

/** What the issue is tied to: the clause and its section, the question's fact, or the gap with its area. */
function tiedParts(t: Triage, issue: Issue): Part[] {
  if (issue.gap !== null) {
    const out = [line(L.gap, issue.gap.topic)];
    if (said(issue.gap.question)) out.push(line(L.gapQuestion, issue.gap.question));
    const area = L[`area.${issue.area}`];
    if (area !== undefined) out.push(line(L.area, area, false));
    return out;
  }
  if (issue.quote !== null) {
    const section = 'sections' in t.source ? t.source.sections.find((s) => s.id === issue.quote!.sectionId) : undefined;
    const out: Part[] = [];
    if (section && section.number !== null) out.push(line(L.section, [section.number, section.heading].filter(said).join(', '), false));
    else if (section && said(section.heading)) out.push(line(L.part, section.heading, false));
    // The quote is the document's own words, kept whole: never cut.
    out.push(line(L.quote, `"${issue.quote.text}"`, false));
    if (section && said(section.text)) out.push({ ...line(L.sectionText, section.text), first: true });
    return out;
  }
  const out: Part[] = [];
  if ('question' in t.source) out.push(line(L.question, t.source.question));
  const facts = t.reading && 'facts' in t.reading ? t.reading.facts : [];
  if (issue.fact !== null && facts[issue.fact] !== undefined) out.push(line(L.fact, facts[issue.fact]));
  return out;
}

/** The learner's call and reason; for a product issue, the change, its cost and the alternative too. */
function callParts(t: Triage, issue: Issue): Part[] {
  const out: Part[] = [];
  if (issue.call !== null) out.push(line(L['call.label'], L[`call.${issue.call}`], false));
  if (said(issue.reason)) out.push(line(L.reason, issue.reason));
  if (productLens(t)) {
    if (said(issue.ask)) out.push(line(L.ask, issue.ask));
    if (said(issue.cost)) out.push(line(L.cost, issue.cost));
    if (said(issue.fallback)) out.push(line(L.fallback, issue.fallback));
  } else if (issue.call === 'fight' || issue.call === 'trade') {
    // A draft's fight or trade carries what the learner would ask the other side for, and what they would settle for (Task 21, A9).
    if (said(issue.ask)) out.push(line(L['draft.ask'], issue.ask));
    if (said(issue.fallback)) out.push(line(L['draft.fallback'], issue.fallback));
  }
  return out;
}

const render = (blocks: Part[][]): string =>
  blocks.filter((b) => b.length > 0).map((b) => b.map((p) => (p.label === '' ? p.words : `${p.label} ${p.words}`)).join('\n')).join('\n\n');

/**
 * The own text one issue seeds: at most OWN_TEXT_MAX characters, never thin (the fixed opening and closing lines alone are more than
 * OWN_READ_MIN_WORDS words). Every part is the document's words (the clause's number, heading, quote and section text), the learner's
 * words (the context, the gap's topic and question, the call's reason, and for a product issue its change, cost and alternative) or a
 * label of DEPTH_SEED_LABELS. A gap holds no document text. When it runs long, the section's text is cut first (with `fit`), and only
 * then the longest of the learner's parts, so the section gives way before the learner's words; the quote is never cut. Throws for an issue it does not hold.
 */
export function depthSeed(t: Triage, issueId: string): string {
  const issue = issueOf(t, issueId);
  const intro = L[`intro.${t.kind}`];
  const blocks: Part[][] = [
    [line('', intro, false), line(L.issue, issue.title)],
    tiedParts(t, issue),
    contextParts(t),
    callParts(t, issue),
    [line('', L.close, false)],
  ];
  for (let guard = 0; guard < 200; guard++) {
    const over = render(blocks).length - OWN_TEXT_MAX;
    if (over <= 0) break;
    const cuttable = blocks.flat().filter((p) => p.cut && p.words.length > PART_MIN);
    const firsts = cuttable.filter((p) => p.first);
    const longest = (firsts.length > 0 ? firsts : cuttable).sort((a, b) => b.words.length - a.words.length)[0];
    if (!longest) break;
    longest.words = fit(longest.words, Math.max(PART_MIN, longest.words.length - over));
  }
  return render(blocks).slice(0, OWN_TEXT_MAX);
}

/** The first DEPTH_OFFERED issue ids in the learner's order with no depth yet. */
export function depthOffered(t: Triage): string[] {
  const byId = new Map(t.issues.map((i) => [i.id, i]));
  return t.order.filter((id) => byId.has(id) && byId.get(id)!.depth === null).slice(0, DEPTH_OFFERED);
}

/** How many depth sessions were started from the triage: its issues' distinct linked sessions (what its delete says goes with it). */
export const depthSessionCount = (t: Pick<Triage, 'issues'>): number => new Set(t.issues.flatMap((i) => (i.depth ? [i.depth.sessionId] : []))).size;

/** Where a depth session stands: gone when it was deleted, done once it reached its end, unfinished before; each point's outcome. */
export function depthOutcome(s: SessionState | undefined): { state: 'gone' | 'unfinished' | 'done'; outcomes: (Outcome | null)[] } {
  if (s === undefined) return { state: 'gone', outcomes: [] };
  return { state: s.stage === 'done' ? 'done' : 'unfinished', outcomes: s.points.map((p) => p.outcome) };
}

/** The triage with one issue linked to the scenario and session its depth runs in. Pure; throws for an issue it does not hold. */
export function linkDepth(t: Triage, issueId: string, link: { scenarioId: string; sessionId: string }, now: number): Triage {
  issueOf(t, issueId);
  return {
    ...t,
    issues: t.issues.map((i) => (i.id === issueId ? { ...i, depth: { scenarioId: link.scenarioId, sessionId: link.sessionId } } : i)),
    updatedAt: now,
  };
}
