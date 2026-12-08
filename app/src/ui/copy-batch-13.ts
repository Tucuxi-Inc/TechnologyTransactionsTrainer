/**
 * Copy batch 13: every line "Work through my draft or question" shows (draft triage, Task 15): M142 to M261. Home's third door, the
 * start, the read and correct step, the context, the sweep and its gaps, the sort with the draft and product calls, depth, reflect, the
 * issues list and its export, and the delete. Where the spec words a line (§6.1, §6.3, §6.4, §6.5, §6.10), the line is the spec's words.
 * One constant per line, each with its number; a keyed line (a record) is one number, its keys its parts. The engine writes some text into
 * its prompts and seeds (M239, M240, M247), so that text sits in the engine (the engine takes nothing from ui/); this file re-exports it,
 * and the lead's edit is made at those constants. The upload notice, the export line and the legal delete line are the lead's legal text
 * (src/legal/upload.ts), not this batch.
 * Final: marked by the lead, 2026-12-07 (doc 65dc1564, rev 103; his words, "Yes, mark them all Final").
 */
import type { ExportLabels } from '@/doc/export-md';
import type { DocRefusal } from '@/doc/types';
import type { Sector } from '@/engine/triage/topics';
import type { ContextNeeded, Needed } from '@/engine/triage/product';
import type { Audience, DealContext, DraftCall, ProductCall, ProductContext, Triage, TriageStep } from '@/engine/triage/types';

// ---- Home and the start ----

/** M142. Home's third door, beside "Give me a scenario" and "Bring my own" (spec §6.1, its words). */
export const TRIAGE_DOOR = 'Work through my draft or question';

/** M143. Home, the line on the third door. */
export const TRIAGE_DOOR_LINE =
  'Your own draft agreement, product document or question. You make the calls, and the mentor coaches each one. About 30 to 60 minutes, saved as you go.';

/** M144. Home, the heading over the learner's triages. */
export const YOUR_TRIAGES = 'Your triages';

/** M145. Home, a triage's row: pick it up where the learner left it. */
export const TRIAGE_CONTINUE = 'Continue';

/** M146. Home, a triage's row: export its issues list. */
export const TRIAGE_EXPORT = 'Export the issues list';

/** M147. Home and the issues list: the button that starts the delete. */
export const TRIAGE_DELETE = 'Delete this triage';

/** M148. A resumed triage whose provider or model changed in Settings: shown above the notice, before the next call. */
export const RESUME_NOTICE_LINE =
  'The provider or model has changed since you last worked on this triage, so the notice shows again before anything more is sent.';

/** M149. The start screen's heading. */
export const START_HEADING = 'What are you bringing?';

/** M150. The start screen: the way in by a document. */
export const START_UPLOAD = 'Upload a document';

/** M151. The start screen, under M150. */
export const START_UPLOAD_LINE =
  'A draft agreement, or a product document such as a PRD, a product spec, or a project or launch plan, as a PDF or a Word file. The file is read on this device. Nothing is sent until you confirm where it is going.';

/** M152. The start screen: the way in by a typed question. */
export const START_QUESTION = 'Type a product question';

/** M153. The start screen, under M152. */
export const START_QUESTION_LINE = 'A real question about a product, a feature, data or a launch, in your own words.';

/** M154. The start screen: the question box's label. */
export const QUESTION_LABEL = 'Your question';

/** M155. The start screen: a question over the limit, refused on the device before anything is sent. */
export const QUESTION_TOO_LONG = (count: number | string, max: number | string): string =>
  `That is ${count} characters; the most is ${max}. Shorten it to go on.`;

/** M156. The start screen, while the file is read on the device. */
export const READING_FILE = 'Reading the file on this device…';

/** M157. The start screen: a file the app cannot read, one line for each reason. Nothing is stored and nothing is sent. */
export const DOC_REFUSALS: Readonly<Record<DocRefusal, string>> = {
  scanned: 'This PDF has no text to read: its pages look like scanned images, and the app cannot read scanned pages. Nothing was stored or sent.',
  encrypted: 'This file is locked with a password, so the app cannot read it. Nothing was stored or sent.',
  unreadable: 'This file could not be read. It may be damaged. Nothing was stored or sent.',
  not_supported: 'The app reads PDF and Word (.docx) files only. An older Word file (.doc) can be saved as .docx first. Nothing was stored or sent.',
  empty: 'This file holds no text to read. Nothing was stored or sent.',
  too_long: 'This document is longer than the app can work through: up to 300,000 characters, or 100 standard pages. Nothing was stored or sent.',
};

// ---- The steps ----

/** M158. The triage's rail: the step names (spec §3's read and correct, context, sweep, sort, depth, and reflect). */
export const STEP_NAMES: Readonly<Record<Exclude<TriageStep, 'done'>, string>> = {
  read: 'Read',
  context: 'Context',
  sweep: 'Sweep',
  sort: 'Sort',
  depth: 'Depth',
  reflect: 'Reflect',
};

/** M159. The triage's rail: its accessible name. */
export const STEPS_LABEL = 'The steps of this triage';

// ---- Read and correct ----

/** M160. Read and correct, a document: the heading. */
export const READ_HEADING_DOCUMENT = 'Here is how the mentor reads your document';

/** M161. Read and correct, a typed question: the heading. */
export const READ_HEADING_QUESTION = 'Here is how the mentor reads your question';

/** M162. Read and correct, a document: under the heading. */
export const READ_AI_LINE =
  "Written by an AI model from your document. The section numbers and quotes are the document's own words. Check the rest, and correct it, before you go on.";

/** M163. Read and correct: the label of the kind's switch. */
export const KIND_LABEL = 'This document is';

/** M164. Read and correct: the two kinds of document (spec §6.1). */
export const KIND_NAMES: Readonly<Record<Exclude<Triage['kind'], 'question'>, string>> = {
  draft: 'A draft agreement',
  product: 'A product document',
};

/** M165. Read and correct: under the switch. */
export const KIND_SWITCH_LINE = 'If the mentor took it for the other kind, change it here. Once you set the context, the kind is fixed.';

/** M166. Read and correct, an agreement: the kind of agreement. */
export const AGREEMENT_KIND_LABEL = 'Kind of agreement';

/** M167. Read and correct, an agreement: the parties' heading. */
export const PARTIES_LABEL = 'The parties';

/** M168. Read and correct, an agreement: a party's name. */
export const PARTY_NAME_LABEL = 'Name';

/** M169. Read and correct, an agreement: a party's role. */
export const PARTY_ROLE_LABEL = 'Role';

/** M170. Read and correct, an agreement: add a party. */
export const ADD_PARTY = 'Add a party';

/** M171. Read and correct: a product document switched to an agreement with no party yet. */
export const PARTY_NEEDED = 'An agreement needs at least one party. Add one to go on.';

/** M172. Read and correct, a product document: what it describes. */
export const PRODUCT_LABEL = 'The product or feature it describes';

/** M173. Read and correct, a document: the parts' heading. */
export const PARTS_LABEL = 'Its main parts, in order';

/** M174. Read and correct, a document: a part's real section numbers, as the document gives them. */
export const PART_SECTIONS = (numbers: string): string => `Sections ${numbers}`;

/** M175. Read and correct, a typed question: the facts' heading. */
export const FACTS_LABEL = 'The facts, one by one';

/** M176. Read and correct: the button on to the context. */
export const TO_CONTEXT = 'Go on to the context';

// ---- Context ----

/** M177. Context, a draft agreement: the heading. */
export const CONTEXT_HEADING_DRAFT = 'The deal, before the clauses';

/** M178. Context, a product document or a question: the heading. */
export const CONTEXT_HEADING_PRODUCT = 'The product, before the law';

/** M179. Context, a draft agreement: the questions (spec §6.3: side, leverage, business need, and what is at stake: value, term, walking away). */
export const DEAL_QUESTIONS = {
  side: 'Which side are you on?',
  sideNote: 'Your side, in your words',
  leverage: 'How much leverage do you have?',
  needs: 'What does the business need from this deal?',
  value: 'What is the deal worth?',
  stakes: 'What is at stake?',
  term: 'How long will the relationship run?',
  walkAway: 'How hard would it be to walk away?',
} as const;

/** M180. Context, a draft agreement: the sides. */
export const SIDE_OPTIONS: Readonly<Record<DealContext['side'], string>> = {
  customer: 'The customer',
  vendor: 'The vendor',
  other: 'Neither',
};

/** M181. Context, a product document or a question: the questions (spec §6.3, §6.10). The last two may stay blank. */
export const PRODUCT_QUESTIONS = {
  does: 'What does the product do?',
  dataFlow: 'How does data move through it?',
  users: 'Who uses it?',
  aim: 'What is the team trying to achieve?',
  stage: 'How far along is it?',
  audience: 'Who is it sold to?',
  sector: 'What industry or sector does it serve?',
  sectorNote: 'The sector, in your words (optional)',
  regions: 'Where will it launch? (optional)',
} as const;

/** M182. Context, a product: who it is sold to (spec §6.3). */
export const AUDIENCE_OPTIONS: Readonly<Record<Audience, string>> = {
  consumer: 'Consumers',
  business: 'Businesses',
  both: 'Both',
};

/** M183. Context, a product: the sectors (spec §6.4's named sectors, with "general" and "other"). */
export const SECTOR_NAMES: Readonly<Record<Sector, string>> = {
  general: 'No sector with rules of its own',
  health: 'Health care',
  finance: 'Financial services',
  employment: 'Employment',
  education: 'Education',
  insurance: 'Insurance',
  government: 'Government',
  other: 'Another sector',
};

/** M184. Context, a product: how far along it is (spec §6.10, its words: "an idea, being built, about to launch"). */
export const STAGE_OPTIONS: Readonly<Record<NonNullable<ProductContext['stage']>, string>> = {
  idea: 'An idea',
  building: 'Being built',
  about_to_launch: 'About to launch',
};

/** M185. Context, a product document: a question the document does not answer (spec §6.3, its words). */
export const DOC_DOESNT_SAY = "The document doesn't say";

/** M186. Context, a product document: beside the document's own words that answer a question. */
export const FROM_DOC_LABEL = "The document's words:";

/** M187. Context, a product: what is still needed before the sweep, one line per field the device finds blank. */
export const CONTEXT_NEEDED: Readonly<Record<ContextNeeded, string>> = {
  does: 'Still needed: what the product does.',
  dataFlow: 'Still needed: how data moves through it.',
  users: 'Still needed: who uses it.',
  aim: 'Still needed: what the team is trying to achieve.',
  audience: 'Still needed: who it is sold to.',
  sector: 'Still needed: its industry or sector.',
  stage: 'Still needed: how far along it is.',
};

/** M188. Context: the button on to the sweep. */
export const TO_SWEEP = 'Go on to the sweep';

/** M189. The rail, from the sweep on: go back and change the context. */
export const CHANGE_CONTEXT = 'Change the context';

// ---- Sweep ----

/** M190. The sweep: the heading. */
export const SWEEP_HEADING = 'List the issues you see';

/** M191. The sweep, a document: under the heading. */
export const SWEEP_LINE_DOCUMENT =
  'Go through the document and add each issue you see, and anything it leaves out. To quote it, select the words in the document. The mentor will not hand you a list.';

/** M192. The sweep, a typed question: under the heading. */
export const SWEEP_LINE_QUESTION =
  'Add each issue you see in your question, each tied to one of its facts, and anything it leaves out. The mentor will not hand you a list.';

/** M193. The sweep: add an issue. */
export const ADD_ISSUE = 'Add an issue';

/** M194. The sweep: the issue's title. */
export const ISSUE_TITLE_LABEL = 'The issue, in your words';

/** M195. The sweep: an issue's or a gap's area, from M208. */
export const AREA_LABEL = 'Its area';

/** M196. The sweep, a document: the quote an issue is tied to. */
export const QUOTE_LABEL = 'The words it is about';

/** M197. The sweep, a document: how to quote. */
export const QUOTE_HINT = 'Select the words in the document.';

/** M198. The sweep, a typed question: the fact an issue is tied to. */
export const FACT_LABEL = 'The fact it is about';

/** M199. The sweep, a document: a selection that cannot be quoted, one line for each reason. */
export const QUOTE_REFUSALS: Readonly<Record<'empty' | 'too_long' | 'across_sections', string>> = {
  empty: 'Select some words in the document first.',
  too_long: 'That is too long to quote. Select a shorter passage.',
  across_sections: 'That runs across two sections. Select words within one.',
};

/** M200. The sweep: add a gap, something the document leaves out (spec §6.4). */
export const ADD_GAP = "Add something the document doesn't address";

/** M201. The sweep: a gap's topic. */
export const GAP_TOPIC_LABEL = 'What it leaves out, in your words';

/** M202. A gap's row, on the list and in the export: in place of a quote. */
export const NOT_ADDRESSED = 'Not addressed in the document';

/** M203. A gap's question, a product document or a question: its label, on screen and in the export. */
export const QUESTION_FOR_TEAM = 'Question for the team';

/** M204. A gap's question, a draft agreement: its label, on screen and in the export. */
export const QUESTION_FOR_OTHER_SIDE = 'Question for the other side';

/** M205. The sweep: on a coach line raised from a silence, the learner's answer that the document does address it. No call is made. */
export const DOES_ADDRESS = 'The document does address this';

/** M206. The sweep, while the mentor's own reading of the document is still running. */
export const MENTOR_STILL_READING = 'The mentor is still reading the document. You can keep going.';

/** M207. The sweep: the learner says they are done. */
export const SWEEP_DONE = 'Done with the sweep';

/**
 * M208. The area picker for an issue or a gap, the sort and the export: one name per area. A draft agreement's areas (spec §6.4) first,
 * then a product's. The depth seed's own lowercase names are M247's "area." keys.
 */
export const AREA_NAMES: Readonly<Record<string, string>> = {
  scope: 'Scope',
  money: 'Money',
  term_and_exit: 'Term and exit',
  liability: 'Liability',
  warranties: 'Warranties',
  ip: 'Intellectual property',
  data: 'Data',
  confidentiality: 'Confidentiality',
  people: 'People',
  disputes: 'Disputes',
  compliance: 'Compliance',
  other: 'Other',
  privacy: 'Privacy',
  security: 'Security',
  consumer: 'Consumer protection',
  content: 'Content',
  commercial: 'Commercial terms',
  regulatory: 'Regulation',
};

/**
 * M209. The counsel's questions for a product document or a question, one label each (spec §6.4). Shown only where the mentor names
 * one; the screen never lists them.
 */
export const PRODUCT_TOPIC_LABELS: Readonly<Record<string, string>> = {
  // The lead's own examples (spec §6.4), with "the data" for "it" so each stands alone, and "marketing messages" for his "marketing
  // email" (the batch tests ban the word).
  data_collected: 'What data is collected',
  data_stored: 'Where the data is stored, and for how long',
  data_used: 'How the data is used',
  data_shared: 'Who the data would be given or sold to',
  notice_permission: 'What users are told, and what permission is obtained',
  data_protected: 'What protects the data',
  messaging_consent: 'Whether users have given permission to receive text messages, calls or marketing messages',
  // The design session's proposals, for the lead to keep, edit or cut (spec §6.4): every product's, then consumer, business, and each
  // named sector's.
  built_on: "What it is built on (others' code, content, data or marks), and who owns what users create",
  vendors: 'Which vendors it depends on, and on what terms',
  claims: 'What the product promises or claims',
  automated_decisions: 'Whether it makes automated decisions about people',
  accessibility: 'Whether it must be accessible',
  running_cost: 'What it costs the company to run the obligations it takes on',
  children: 'Whether children can use it',
  user_content: 'What users can post, and how it is moderated',
  payments_cancellation: 'Payments, subscriptions and cancellation',
  customer_demands: 'What business customers will demand in their contracts: data terms, security reviews, service levels, liability',
  existing_terms: 'Whether the product fits the terms customers already signed',
  sector_health: 'The rules for health care',
  sector_finance: 'The rules for financial services',
  sector_employment: 'The rules for employment',
  sector_education: 'The rules for education',
  sector_insurance: 'The rules for insurance',
  sector_government: 'The rules for government',
};

/** M210. A draft agreement's areas as the things a draft can leave out, one label each (spec §6.4; the design session's proposal). */
export const DRAFT_TOPIC_LABELS: Readonly<Record<string, string>> = {
  scope: 'Scope',
  money: 'Money',
  term_and_exit: 'Term and exit',
  liability: 'Liability',
  warranties: 'Warranties',
  ip: 'Intellectual property',
  data: 'Data',
  confidentiality: 'Confidentiality',
  people: 'People',
  disputes: 'Disputes',
  compliance: 'Compliance',
};

// ---- Sort ----

/** M211. The sort: the heading. */
export const SORT_HEADING = 'Make a call on each issue';

/** M212. The sort, a draft agreement: the four calls (spec §6.5, its words). */
export const DRAFT_CALLS: Readonly<Record<DraftCall, string>> = {
  fight: 'Fight',
  trade: 'Trade',
  accept: 'Accept',
  let_go: 'Let go',
};

/** M213. The sort, a product document or a question: the four calls (spec §6.10, its words). */
export const PRODUCT_CALLS: Readonly<Record<ProductCall, string>> = {
  fine: 'Fine as is',
  change: 'Change before launch',
  after_launch: 'Can follow after launch',
  hold: 'Hold this part',
};

/** M214. The sort: the call's label. */
export const CALL_LABEL = 'Your call';

/** M215. The sort: the reason's label. */
export const REASON_LABEL = 'Your reason, in your own words';

/** M216. The sort, a draft's fight or trade: the ask (spec §2). */
export const ASK_LABEL = 'What you will ask for';

/** M217. The sort, a draft's fight or trade: the fallback (spec §2). */
export const FALLBACK_LABEL = 'What you would settle for';

/**
 * M218. The sort, a product: whether it can be undone. The spec's words are "Can it be undone if we get it wrong?" (§6.10); the batch
 * tests ban "wrong", so this says it another way.
 */
export const UNDOABLE_QUESTION = 'If this turns out to be a mistake, can it be undone?';

/** M219. Yes, to M218; also in the export. */
export const YES = 'Yes';

/** M220. No, to M218; also in the export. */
export const NO = 'No';

/** M221. The sort, a product's change or hold: the change required (spec §6.10). */
export const CHANGE_LABEL = 'The change you would require';

/** M222. The sort, a product's change or hold: the alternative (spec §6.10). */
export const ALTERNATIVE_LABEL = "The lighter change or alternative you would accept that still meets the team's goal";

/** M223. The sort, a product's change or hold: the cost (spec §6.10). */
export const COST_LABEL = 'What it costs the team';

/** M224. The sort, under M223. */
export const COST_HINT = "Time, money, ongoing work, or the effect on the product's economics.";

/** M225. The sort, a product: the flag (spec §6.10). */
export const SPECIALIST_FLAG = 'Bring in a specialist';

/** M226. The sort, with M225 set: the question for the specialist. */
export const SPECIALIST_QUESTION_LABEL = 'What you would ask them';

/** M227. The sort: what an issue still needs before it is saved, one line per thing the device finds missing. */
export const ISSUE_NEEDED: Readonly<Record<Exclude<Needed, 'undoable' | 'undoReason'>, string>> = {
  reason: 'Still needed: your reason.',
  ask: 'Still needed: the change you would ask for.',
  call: 'Still needed: a call. Bringing in a specialist goes with a call, not in place of one.',
  specialist: 'Still needed: your question for the specialist, in 300 characters or fewer.',
  question: 'Still needed: your question about what is left out, in 300 characters or fewer.',
  cost: 'Still needed: what it costs the team.',
};

/** M228. The sort, under the mentor's press: the reply box. */
export const PRESS_REPLY_LABEL = 'Your answer to the mentor';

/** M229. The sort, after a press. */
export const KEEP_CALL = 'Keep my call';

/** M230. The sort, after a press. */
export const CHANGE_CALL = 'Change my call';

/** M231. The sort: the order instruction. */
export const ORDER_LINE = 'Put the issues in order, with what matters most here at the top.';

/** M232. The sort: a row's move-up button, named for its issue. */
export const MOVE_UP = (title: string): string => `Move up: ${title}`;

/** M233. The sort: a row's move-down button, named for its issue. */
export const MOVE_DOWN = (title: string): string => `Move down: ${title}`;

/** M234. The sort: the learner is done. */
export const DONE_SORTING = 'Done sorting';

/** M235. The sort, a product: the heading of the overall advice, at the top of the list (spec §6.10). */
export const OVERALL_HEADING = 'Your overall advice to the team';

/** M236. The overall advice: its three choices (spec §6.10, its words). */
export const ADVICE_OPTIONS: Readonly<Record<NonNullable<Triage['advice']>['overall'], string>> = {
  as_envisioned: 'Launch as envisioned',
  with_changes: 'Launch with these changes',
  not_yet: 'Not yet',
};

/** M237. The overall advice: under the choices (spec §6.10). */
export const ADVICE_LINE = 'Write it as you would to a business colleague, in five sentences or fewer.';

/** M238. The overall advice: over the limit. */
export const ADVICE_TOO_LONG = (sentences: number | string): string => `That is ${sentences} sentences. Keep it to five or fewer.`;

/** M239. A product press: the considerations it is framed by (spec §6.10's words). The engine puts them in the press's prompt. */
export { PRODUCT_CONSIDERATION_LINES } from '@/engine/triage/product';

/** M240. A goal press: how far along the product is, as a consideration. The engine puts it in the press's prompt. */
export { STAGE_LINES } from '@/engine/triage/product';

// ---- Depth ----

/** M241. Depth: the heading. */
export const DEPTH_HEADING = 'Go deep on the few that matter';

/** M242. Depth: under the heading, with how many are offered at a time. */
export const DEPTH_LINE = (offered: number | string): string =>
  `Pick an issue to work through in an Analyze and Advise session. Up to ${offered} are offered at a time, and you can come back for more.`;

/** M243. Depth: on an offered issue. */
export const GO_DEEP = 'Go deep on this issue';

/** M244. An issue's row after depth: where its session stands. */
export const DEPTH_OUTCOME: Readonly<Record<'gone' | 'unfinished' | 'done', string>> = {
  gone: 'The session for this issue was deleted.',
  unfinished: 'The session for this issue is not finished yet.',
  done: 'You worked through this issue in depth.',
};

/** M245. An issue's row after depth. */
export const REVISE_CALL = 'Revise my call';

/** M246. A depth session's exit, back to its triage. */
export const BACK_TO_TRIAGE = 'Back to the triage';

/** M247. Depth: the fixed labels of the seed a depth session starts from. The engine writes the seed, which the learner reads. */
export { DEPTH_SEED_LABELS } from '@/engine/triage/depth';

// ---- Reflect ----

/** M248. Reflect: the heading. */
export const REFLECT_HEADING = 'Looking back on this triage';

/** M249. Reflect: the calls' heading. */
export const READBACK_CALLS = 'The calls you made';

/** M250. Reflect: the presses' heading. */
export const READBACK_PRESSED = 'Where the mentor pressed';

/** M251. Reflect: the map's heading. */
export const READBACK_MOVED = 'What moved on your habit map';

/** M252. Reflect, under a press: the learner kept the call. */
export const READBACK_KEPT = 'You kept your call.';

/** M253. Reflect, under a press: the learner changed the call. */
export const READBACK_CHANGED = 'You changed your call.';

// ---- The issues list and its export ----

/** M254. The issues list on screen: the heading. */
export const ISSUES_LIST_HEADING = 'Your issues list';

/** M255. The issues list: export as Markdown. */
export const EXPORT_MD = 'Export as Markdown';

/** M256. The issues list: export as Word. */
export const EXPORT_DOCX = 'Export as Word';

/** M257. The issues list: the export failed. */
export const EXPORT_FAILED = 'The issues list could not be saved. Try again.';

/** M258. The exported issues list (.md and .docx): its heading, its column headings and its fixed words. The calls, the advice, the gap's words and yes or no are the screen's own lines. */
export const EXPORT_LABELS: ExportLabels = {
  heading: 'Issues list',
  rank: 'Order',
  clause: 'Clause or passage',
  call: 'Call',
  reason: 'Reason',
  ask: 'Ask',
  fallback: 'Would settle for',
  change: 'Change required',
  alternative: 'Lighter change or alternative',
  undoable: 'Can it be undone?',
  cost: 'Cost to the team',
  specialist: 'Question for a specialist',
  overall: 'Overall advice',
  notAddressed: NOT_ADDRESSED,
  questionForTeam: QUESTION_FOR_TEAM,
  questionForOtherSide: QUESTION_FOR_OTHER_SIDE,
  yes: YES,
  no: NO,
  calls: { ...DRAFT_CALLS, ...PRODUCT_CALLS },
  advice: { ...ADVICE_OPTIONS },
};

// ---- Delete and the map ----

/** M259. The delete, said first, before anything is removed: what goes, with the number of depth sessions started from the triage. */
export const DELETE_TRIAGE_LINE = (sessions: number): string =>
  sessions === 0
    ? 'This removes the document, the triage and its issues list from this device. No depth sessions were started from it. It cannot be undone.'
    : `This removes the document, the triage, its issues list and the ${sessions} depth ${sessions === 1 ? 'session' : 'sessions'} started from it, with the words you wrote in them, from this device. It cannot be undone.`;

/** M260. The delete failed, and its one transaction left everything as it was. */
export const DELETE_TRIAGE_FAILED = 'The triage could not be deleted. Nothing was removed.';

/** M261. The habit map's evidence panel: a row from a triage, named so the learner can tell it from a session's. */
export const EVIDENCE_TRIAGE = (title: string): string => `From a triage: ${title}`;
