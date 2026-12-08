// Copy batch 13: every line the draft triage shows (M142 to M261), drafted for the lead's review. This test holds them character for
// character, with the same wording, spelling and frozen-id guards as the batches before it, and the header rule of the plan's Task 15:
// the header says Draft, or "Final: marked by the lead, <date> (doc …", and never both. When the lead marks it, only the header (and any
// line he edits, here and in the module) changes.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import * as b13 from './copy-batch-13';
import { DRAFT_KINDS, DRAFT_TOPICS, PRODUCT_KINDS, PRODUCT_TOPICS } from '@/engine/triage/topics';
import { GAP_QUESTION_MAX, SECTORS } from '@/engine/triage/types';
import { PRODUCT_CONSIDERATION_LINES, SPECIALIST_MAX, STAGE_LINES } from '@/engine/triage/product';
import { DEPTH_OFFERED, DEPTH_SEED_LABELS } from '@/engine/triage/depth';

const FILE = 'copy-batch-13.ts';
const L = b13.DEPTH_SEED_LABELS;
const X = b13.EXPORT_LABELS;

/** [number (and, for a keyed line, its key), what the module exports for it, the tabled text]. Functions are called with sample fields. */
const BATCH13: Array<[string, string, string]> = [
  ['M142', b13.TRIAGE_DOOR, 'Work through my draft or question'],
  ['M143', b13.TRIAGE_DOOR_LINE, 'Your own draft agreement, product document or question. You make the calls, and the mentor coaches each one. About 30 to 60 minutes, saved as you go.'],
  ['M144', b13.YOUR_TRIAGES, 'Your triages'],
  ['M145', b13.TRIAGE_CONTINUE, 'Continue'],
  ['M146', b13.TRIAGE_EXPORT, 'Export the issues list'],
  ['M147', b13.TRIAGE_DELETE, 'Delete this triage'],
  ['M148', b13.RESUME_NOTICE_LINE, 'The provider or model has changed since you last worked on this triage, so the notice shows again before anything more is sent.'],
  ['M149', b13.START_HEADING, 'What are you bringing?'],
  ['M150', b13.START_UPLOAD, 'Upload a document'],
  ['M151', b13.START_UPLOAD_LINE, 'A draft agreement, or a product document such as a PRD, a product spec, or a project or launch plan, as a PDF or a Word file. The file is read on this device. Nothing is sent until you confirm where it is going.'],
  ['M152', b13.START_QUESTION, 'Type a product question'],
  ['M153', b13.START_QUESTION_LINE, 'A real question about a product, a feature, data or a launch, in your own words.'],
  ['M154', b13.QUESTION_LABEL, 'Your question'],
  ['M155', b13.QUESTION_TOO_LONG(3412, 3000), 'That is 3412 characters; the most is 3000. Shorten it to go on.'],
  ['M156', b13.READING_FILE, 'Reading the file on this device…'],
  ['M157 scanned', b13.DOC_REFUSALS.scanned, 'This PDF has no text to read: its pages look like scanned images, and the app cannot read scanned pages. Nothing was stored or sent.'],
  ['M157 encrypted', b13.DOC_REFUSALS.encrypted, 'This file is locked with a password, so the app cannot read it. Nothing was stored or sent.'],
  ['M157 unreadable', b13.DOC_REFUSALS.unreadable, 'This file could not be read. It may be damaged. Nothing was stored or sent.'],
  ['M157 not_supported', b13.DOC_REFUSALS.not_supported, 'The app reads PDF and Word (.docx) files only. An older Word file (.doc) can be saved as .docx first. Nothing was stored or sent.'],
  ['M157 empty', b13.DOC_REFUSALS.empty, 'This file holds no text to read. Nothing was stored or sent.'],
  ['M157 too_long', b13.DOC_REFUSALS.too_long, 'This document is longer than the app can work through: up to 300,000 characters, or 100 standard pages. Nothing was stored or sent.'],
  ['M158 read', b13.STEP_NAMES.read, 'Read'],
  ['M158 context', b13.STEP_NAMES.context, 'Context'],
  ['M158 sweep', b13.STEP_NAMES.sweep, 'Sweep'],
  ['M158 sort', b13.STEP_NAMES.sort, 'Sort'],
  ['M158 depth', b13.STEP_NAMES.depth, 'Depth'],
  ['M158 reflect', b13.STEP_NAMES.reflect, 'Reflect'],
  ['M159', b13.STEPS_LABEL, 'The steps of this triage'],
  ['M160', b13.READ_HEADING_DOCUMENT, 'Here is how the mentor reads your document'],
  ['M161', b13.READ_HEADING_QUESTION, 'Here is how the mentor reads your question'],
  ['M162', b13.READ_AI_LINE, "Written by an AI model from your document. The section numbers and quotes are the document's own words. Check the rest, and correct it, before you go on."],
  ['M163', b13.KIND_LABEL, 'This document is'],
  ['M164 draft', b13.KIND_NAMES.draft, 'A draft agreement'],
  ['M164 product', b13.KIND_NAMES.product, 'A product document'],
  ['M165', b13.KIND_SWITCH_LINE, 'If the mentor took it for the other kind, change it here. Once you set the context, the kind is fixed.'],
  ['M166', b13.AGREEMENT_KIND_LABEL, 'Kind of agreement'],
  ['M167', b13.PARTIES_LABEL, 'The parties'],
  ['M168', b13.PARTY_NAME_LABEL, 'Name'],
  ['M169', b13.PARTY_ROLE_LABEL, 'Role'],
  ['M170', b13.ADD_PARTY, 'Add a party'],
  ['M171', b13.PARTY_NEEDED, 'An agreement needs at least one party. Add one to go on.'],
  ['M172', b13.PRODUCT_LABEL, 'The product or feature it describes'],
  ['M173', b13.PARTS_LABEL, 'Its main parts, in order'],
  ['M174', b13.PART_SECTIONS('9.1, 9.2'), 'Sections 9.1, 9.2'],
  ['M175', b13.FACTS_LABEL, 'The facts, one by one'],
  ['M176', b13.TO_CONTEXT, 'Go on to the context'],
  ['M177', b13.CONTEXT_HEADING_DRAFT, 'The deal, before the clauses'],
  ['M178', b13.CONTEXT_HEADING_PRODUCT, 'The product, before the law'],
  ['M179 side', b13.DEAL_QUESTIONS.side, 'Which side are you on?'],
  ['M179 sideNote', b13.DEAL_QUESTIONS.sideNote, 'Your side, in your words'],
  ['M179 leverage', b13.DEAL_QUESTIONS.leverage, 'How much leverage do you have?'],
  ['M179 needs', b13.DEAL_QUESTIONS.needs, 'What does the business need from this deal?'],
  ['M179 value', b13.DEAL_QUESTIONS.value, 'What is the deal worth?'],
  ['M179 stakes', b13.DEAL_QUESTIONS.stakes, 'What is at stake?'],
  ['M179 term', b13.DEAL_QUESTIONS.term, 'How long will the relationship run?'],
  ['M179 walkAway', b13.DEAL_QUESTIONS.walkAway, 'How hard would it be to walk away?'],
  ['M180 customer', b13.SIDE_OPTIONS.customer, 'The customer'],
  ['M180 vendor', b13.SIDE_OPTIONS.vendor, 'The vendor'],
  ['M180 other', b13.SIDE_OPTIONS.other, 'Neither'],
  ['M181 does', b13.PRODUCT_QUESTIONS.does, 'What does the product do?'],
  ['M181 dataFlow', b13.PRODUCT_QUESTIONS.dataFlow, 'How does data move through it?'],
  ['M181 users', b13.PRODUCT_QUESTIONS.users, 'Who uses it?'],
  ['M181 aim', b13.PRODUCT_QUESTIONS.aim, 'What is the team trying to achieve?'],
  ['M181 stage', b13.PRODUCT_QUESTIONS.stage, 'How far along is it?'],
  ['M181 audience', b13.PRODUCT_QUESTIONS.audience, 'Who is it sold to?'],
  ['M181 sector', b13.PRODUCT_QUESTIONS.sector, 'What industry or sector does it serve?'],
  ['M181 sectorNote', b13.PRODUCT_QUESTIONS.sectorNote, 'The sector, in your words (optional)'],
  ['M181 regions', b13.PRODUCT_QUESTIONS.regions, 'Where will it launch? (optional)'],
  ['M182 consumer', b13.AUDIENCE_OPTIONS.consumer, 'Consumers'],
  ['M182 business', b13.AUDIENCE_OPTIONS.business, 'Businesses'],
  ['M182 both', b13.AUDIENCE_OPTIONS.both, 'Both'],
  ['M183 general', b13.SECTOR_NAMES.general, 'No sector with rules of its own'],
  ['M183 health', b13.SECTOR_NAMES.health, 'Health care'],
  ['M183 finance', b13.SECTOR_NAMES.finance, 'Financial services'],
  ['M183 employment', b13.SECTOR_NAMES.employment, 'Employment'],
  ['M183 education', b13.SECTOR_NAMES.education, 'Education'],
  ['M183 insurance', b13.SECTOR_NAMES.insurance, 'Insurance'],
  ['M183 government', b13.SECTOR_NAMES.government, 'Government'],
  ['M183 other', b13.SECTOR_NAMES.other, 'Another sector'],
  ['M184 idea', b13.STAGE_OPTIONS.idea, 'An idea'],
  ['M184 building', b13.STAGE_OPTIONS.building, 'Being built'],
  ['M184 about_to_launch', b13.STAGE_OPTIONS.about_to_launch, 'About to launch'],
  ['M185', b13.DOC_DOESNT_SAY, "The document doesn't say"],
  ['M186', b13.FROM_DOC_LABEL, "The document's words:"],
  ['M187 does', b13.CONTEXT_NEEDED.does, 'Still needed: what the product does.'],
  ['M187 dataFlow', b13.CONTEXT_NEEDED.dataFlow, 'Still needed: how data moves through it.'],
  ['M187 users', b13.CONTEXT_NEEDED.users, 'Still needed: who uses it.'],
  ['M187 aim', b13.CONTEXT_NEEDED.aim, 'Still needed: what the team is trying to achieve.'],
  ['M187 audience', b13.CONTEXT_NEEDED.audience, 'Still needed: who it is sold to.'],
  ['M187 sector', b13.CONTEXT_NEEDED.sector, 'Still needed: its industry or sector.'],
  ['M187 stage', b13.CONTEXT_NEEDED.stage, 'Still needed: how far along it is.'],
  ['M188', b13.TO_SWEEP, 'Go on to the sweep'],
  ['M189', b13.CHANGE_CONTEXT, 'Change the context'],
  ['M190', b13.SWEEP_HEADING, 'List the issues you see'],
  ['M191', b13.SWEEP_LINE_DOCUMENT, 'Go through the document and add each issue you see, and anything it leaves out. To quote it, select the words in the document. The mentor will not hand you a list.'],
  ['M192', b13.SWEEP_LINE_QUESTION, 'Add each issue you see in your question, each tied to one of its facts, and anything it leaves out. The mentor will not hand you a list.'],
  ['M193', b13.ADD_ISSUE, 'Add an issue'],
  ['M194', b13.ISSUE_TITLE_LABEL, 'The issue, in your words'],
  ['M195', b13.AREA_LABEL, 'Its area'],
  ['M196', b13.QUOTE_LABEL, 'The words it is about'],
  ['M197', b13.QUOTE_HINT, 'Select the words in the document.'],
  ['M198', b13.FACT_LABEL, 'The fact it is about'],
  ['M199 empty', b13.QUOTE_REFUSALS.empty, 'Select some words in the document first.'],
  ['M199 too_long', b13.QUOTE_REFUSALS.too_long, 'That is too long to quote. Select a shorter passage.'],
  ['M199 across_sections', b13.QUOTE_REFUSALS.across_sections, 'That runs across two sections. Select words within one.'],
  ['M200', b13.ADD_GAP, "Add something the document doesn't address"],
  ['M201', b13.GAP_TOPIC_LABEL, 'What it leaves out, in your words'],
  ['M202', b13.NOT_ADDRESSED, 'Not addressed in the document'],
  ['M203', b13.QUESTION_FOR_TEAM, 'Question for the team'],
  ['M204', b13.QUESTION_FOR_OTHER_SIDE, 'Question for the other side'],
  ['M205', b13.DOES_ADDRESS, 'The document does address this'],
  ['M206', b13.MENTOR_STILL_READING, 'The mentor is still reading the document. You can keep going.'],
  ['M207', b13.SWEEP_DONE, 'Done with the sweep'],
  ['M208 scope', b13.AREA_NAMES.scope, 'Scope'],
  ['M208 money', b13.AREA_NAMES.money, 'Money'],
  ['M208 term_and_exit', b13.AREA_NAMES.term_and_exit, 'Term and exit'],
  ['M208 liability', b13.AREA_NAMES.liability, 'Liability'],
  ['M208 warranties', b13.AREA_NAMES.warranties, 'Warranties'],
  ['M208 ip', b13.AREA_NAMES.ip, 'Intellectual property'],
  ['M208 data', b13.AREA_NAMES.data, 'Data'],
  ['M208 confidentiality', b13.AREA_NAMES.confidentiality, 'Confidentiality'],
  ['M208 people', b13.AREA_NAMES.people, 'People'],
  ['M208 disputes', b13.AREA_NAMES.disputes, 'Disputes'],
  ['M208 compliance', b13.AREA_NAMES.compliance, 'Compliance'],
  ['M208 other', b13.AREA_NAMES.other, 'Other'],
  ['M208 privacy', b13.AREA_NAMES.privacy, 'Privacy'],
  ['M208 security', b13.AREA_NAMES.security, 'Security'],
  ['M208 consumer', b13.AREA_NAMES.consumer, 'Consumer protection'],
  ['M208 content', b13.AREA_NAMES.content, 'Content'],
  ['M208 commercial', b13.AREA_NAMES.commercial, 'Commercial terms'],
  ['M208 regulatory', b13.AREA_NAMES.regulatory, 'Regulation'],
  ['M209 data_collected', b13.PRODUCT_TOPIC_LABELS.data_collected, 'What data is collected'],
  ['M209 data_stored', b13.PRODUCT_TOPIC_LABELS.data_stored, 'Where the data is stored, and for how long'],
  ['M209 data_used', b13.PRODUCT_TOPIC_LABELS.data_used, 'How the data is used'],
  ['M209 data_shared', b13.PRODUCT_TOPIC_LABELS.data_shared, 'Who the data would be given or sold to'],
  ['M209 notice_permission', b13.PRODUCT_TOPIC_LABELS.notice_permission, 'What users are told, and what permission is obtained'],
  ['M209 data_protected', b13.PRODUCT_TOPIC_LABELS.data_protected, 'What protects the data'],
  ['M209 messaging_consent', b13.PRODUCT_TOPIC_LABELS.messaging_consent, 'Whether users have given permission to receive text messages, calls or marketing messages'],
  ['M209 built_on', b13.PRODUCT_TOPIC_LABELS.built_on, "What it is built on (others' code, content, data or marks), and who owns what users create"],
  ['M209 vendors', b13.PRODUCT_TOPIC_LABELS.vendors, 'Which vendors it depends on, and on what terms'],
  ['M209 claims', b13.PRODUCT_TOPIC_LABELS.claims, 'What the product promises or claims'],
  ['M209 automated_decisions', b13.PRODUCT_TOPIC_LABELS.automated_decisions, 'Whether it makes automated decisions about people'],
  ['M209 accessibility', b13.PRODUCT_TOPIC_LABELS.accessibility, 'Whether it must be accessible'],
  ['M209 running_cost', b13.PRODUCT_TOPIC_LABELS.running_cost, 'What it costs the company to run the obligations it takes on'],
  ['M209 children', b13.PRODUCT_TOPIC_LABELS.children, 'Whether children can use it'],
  ['M209 user_content', b13.PRODUCT_TOPIC_LABELS.user_content, 'What users can post, and how it is moderated'],
  ['M209 payments_cancellation', b13.PRODUCT_TOPIC_LABELS.payments_cancellation, 'Payments, subscriptions and cancellation'],
  ['M209 customer_demands', b13.PRODUCT_TOPIC_LABELS.customer_demands, 'What business customers will demand in their contracts: data terms, security reviews, service levels, liability'],
  ['M209 existing_terms', b13.PRODUCT_TOPIC_LABELS.existing_terms, 'Whether the product fits the terms customers already signed'],
  ['M209 sector_health', b13.PRODUCT_TOPIC_LABELS.sector_health, 'The rules for health care'],
  ['M209 sector_finance', b13.PRODUCT_TOPIC_LABELS.sector_finance, 'The rules for financial services'],
  ['M209 sector_employment', b13.PRODUCT_TOPIC_LABELS.sector_employment, 'The rules for employment'],
  ['M209 sector_education', b13.PRODUCT_TOPIC_LABELS.sector_education, 'The rules for education'],
  ['M209 sector_insurance', b13.PRODUCT_TOPIC_LABELS.sector_insurance, 'The rules for insurance'],
  ['M209 sector_government', b13.PRODUCT_TOPIC_LABELS.sector_government, 'The rules for government'],
  ['M210 scope', b13.DRAFT_TOPIC_LABELS.scope, 'Scope'],
  ['M210 money', b13.DRAFT_TOPIC_LABELS.money, 'Money'],
  ['M210 term_and_exit', b13.DRAFT_TOPIC_LABELS.term_and_exit, 'Term and exit'],
  ['M210 liability', b13.DRAFT_TOPIC_LABELS.liability, 'Liability'],
  ['M210 warranties', b13.DRAFT_TOPIC_LABELS.warranties, 'Warranties'],
  ['M210 ip', b13.DRAFT_TOPIC_LABELS.ip, 'Intellectual property'],
  ['M210 data', b13.DRAFT_TOPIC_LABELS.data, 'Data'],
  ['M210 confidentiality', b13.DRAFT_TOPIC_LABELS.confidentiality, 'Confidentiality'],
  ['M210 people', b13.DRAFT_TOPIC_LABELS.people, 'People'],
  ['M210 disputes', b13.DRAFT_TOPIC_LABELS.disputes, 'Disputes'],
  ['M210 compliance', b13.DRAFT_TOPIC_LABELS.compliance, 'Compliance'],
  ['M211', b13.SORT_HEADING, 'Make a call on each issue'],
  ['M212 fight', b13.DRAFT_CALLS.fight, 'Fight'],
  ['M212 trade', b13.DRAFT_CALLS.trade, 'Trade'],
  ['M212 accept', b13.DRAFT_CALLS.accept, 'Accept'],
  ['M212 let_go', b13.DRAFT_CALLS.let_go, 'Let go'],
  ['M213 fine', b13.PRODUCT_CALLS.fine, 'Fine as is'],
  ['M213 change', b13.PRODUCT_CALLS.change, 'Change before launch'],
  ['M213 after_launch', b13.PRODUCT_CALLS.after_launch, 'Can follow after launch'],
  ['M213 hold', b13.PRODUCT_CALLS.hold, 'Hold this part'],
  ['M214', b13.CALL_LABEL, 'Your call'],
  ['M215', b13.REASON_LABEL, 'Your reason, in your own words'],
  ['M216', b13.ASK_LABEL, 'What you will ask for'],
  ['M217', b13.FALLBACK_LABEL, 'What you would settle for'],
  ['M218', b13.UNDOABLE_QUESTION, 'If this turns out to be a mistake, can it be undone?'],
  ['M219', b13.YES, 'Yes'],
  ['M220', b13.NO, 'No'],
  ['M221', b13.CHANGE_LABEL, 'The change you would require'],
  ['M222', b13.ALTERNATIVE_LABEL, "The lighter change or alternative you would accept that still meets the team's goal"],
  ['M223', b13.COST_LABEL, 'What it costs the team'],
  ['M224', b13.COST_HINT, "Time, money, ongoing work, or the effect on the product's economics."],
  ['M225', b13.SPECIALIST_FLAG, 'Bring in a specialist'],
  ['M226', b13.SPECIALIST_QUESTION_LABEL, 'What you would ask them'],
  ['M227 reason', b13.ISSUE_NEEDED.reason, 'Still needed: your reason.'],
  ['M227 ask', b13.ISSUE_NEEDED.ask, 'Still needed: the change you would ask for.'],
  ['M227 call', b13.ISSUE_NEEDED.call, 'Still needed: a call. Bringing in a specialist goes with a call, not in place of one.'],
  ['M227 specialist', b13.ISSUE_NEEDED.specialist, 'Still needed: your question for the specialist, in 300 characters or fewer.'],
  ['M227 question', b13.ISSUE_NEEDED.question, 'Still needed: your question about what is left out, in 300 characters or fewer.'],
  ['M227 cost', b13.ISSUE_NEEDED.cost, 'Still needed: what it costs the team.'],
  ['M228', b13.PRESS_REPLY_LABEL, 'Your answer to the mentor'],
  ['M229', b13.KEEP_CALL, 'Keep my call'],
  ['M230', b13.CHANGE_CALL, 'Change my call'],
  ['M231', b13.ORDER_LINE, 'Put the issues in order, with what matters most here at the top.'],
  ['M232', b13.MOVE_UP('No cap on liability'), 'Move up: No cap on liability'],
  ['M233', b13.MOVE_DOWN('No cap on liability'), 'Move down: No cap on liability'],
  ['M234', b13.DONE_SORTING, 'Done sorting'],
  ['M235', b13.OVERALL_HEADING, 'Your overall advice to the team'],
  ['M236 as_envisioned', b13.ADVICE_OPTIONS.as_envisioned, 'Launch as envisioned'],
  ['M236 with_changes', b13.ADVICE_OPTIONS.with_changes, 'Launch with these changes'],
  ['M236 not_yet', b13.ADVICE_OPTIONS.not_yet, 'Not yet'],
  ['M237', b13.ADVICE_LINE, 'Write it as you would to a business colleague, in five sentences or fewer.'],
  ['M238', b13.ADVICE_TOO_LONG(7), 'That is 7 sentences. Keep it to five or fewer.'],
  ['M239 one_way', b13.PRODUCT_CONSIDERATION_LINES.one_way, 'Data already collected, a public promise, or something users have come to rely on'],
  ['M239 no_path', b13.PRODUCT_CONSIDERATION_LINES.no_path, 'what would let the team ship'],
  ['M239 goal', b13.PRODUCT_CONSIDERATION_LINES.goal, "an alternative that still reaches the team's goal without harms that outweigh the value"],
  ['M240 idea', b13.STAGE_LINES.idea, 'The product is an idea.'],
  ['M240 building', b13.STAGE_LINES.building, 'The product is being built.'],
  ['M240 about_to_launch', b13.STAGE_LINES.about_to_launch, 'The product is about to launch.'],
  ['M241', b13.DEPTH_HEADING, 'Go deep on the few that matter'],
  ['M242', b13.DEPTH_LINE(3), 'Pick an issue to work through in an Analyze and Advise session. Up to 3 are offered at a time, and you can come back for more.'],
  ['M243', b13.GO_DEEP, 'Go deep on this issue'],
  ['M244 gone', b13.DEPTH_OUTCOME.gone, 'The session for this issue was deleted.'],
  ['M244 unfinished', b13.DEPTH_OUTCOME.unfinished, 'The session for this issue is not finished yet.'],
  ['M244 done', b13.DEPTH_OUTCOME.done, 'You worked through this issue in depth.'],
  ['M245', b13.REVISE_CALL, 'Revise my call'],
  ['M246', b13.BACK_TO_TRIAGE, 'Back to the triage'],
  ['M247 intro.draft', L['intro.draft'], 'I am working through a draft agreement and want to think one issue through in depth before I settle it.'],
  ['M247 intro.product', L['intro.product'], 'I am working through a product plan as its counsel and want to think one issue through in depth before I settle it.'],
  ['M247 intro.question', L['intro.question'], 'I am working through a product question as its counsel and want to think one issue through in depth before I settle it.'],
  ['M247 close', L['close'], 'Help me test my call: what I should weigh, what I might be missing, and what I would tell the business about it.'],
  ['M247 issue', L['issue'], 'The issue:'],
  ['M247 section', L['section'], 'Section'],
  ['M247 part', L['part'], 'The part headed'],
  ['M247 quote', L['quote'], 'The words at issue:'],
  ['M247 sectionText', L['sectionText'], 'The section reads:'],
  ['M247 question', L['question'], 'The question as I wrote it:'],
  ['M247 fact', L['fact'], 'The fact at issue:'],
  ['M247 gap', L['gap'], 'What the document leaves out:'],
  ['M247 gapQuestion', L['gapQuestion'], 'My question about it:'],
  ['M247 area', L['area'], 'The area:'],
  ['M247 side.label', L['side.label'], 'Our side:'],
  ['M247 side.customer', L['side.customer'], 'we are the customer'],
  ['M247 side.vendor', L['side.vendor'], 'we are the vendor'],
  ['M247 side.other', L['side.other'], 'neither customer nor vendor'],
  ['M247 needs', L['needs'], 'What we need from the deal:'],
  ['M247 value', L['value'], 'What the deal is worth to us:'],
  ['M247 poles', L['poles'], 'How it stands:'],
  ['M247 pole.stakes.low', L['pole.stakes.low'], 'low stakes'],
  ['M247 pole.stakes.high', L['pole.stakes.high'], 'high stakes'],
  ['M247 pole.complexity.low', L['pole.complexity.low'], 'simple'],
  ['M247 pole.complexity.high', L['pole.complexity.high'], 'complex'],
  ['M247 pole.reversibility.easy', L['pole.reversibility.easy'], 'easy to undo'],
  ['M247 pole.reversibility.hard', L['pole.reversibility.hard'], 'hard to undo'],
  ['M247 pole.time.short', L['pole.time.short'], 'little time'],
  ['M247 pole.time.ample', L['pole.time.ample'], 'time enough'],
  ['M247 pole.leverage.ours_weak', L['pole.leverage.ours_weak'], 'our leverage is weak'],
  ['M247 pole.leverage.even', L['pole.leverage.even'], 'leverage is even'],
  ['M247 pole.leverage.ours_strong', L['pole.leverage.ours_strong'], 'our leverage is strong'],
  ['M247 pole.resources.scarce', L['pole.resources.scarce'], 'few resources'],
  ['M247 pole.resources.ample', L['pole.resources.ample'], 'resources enough'],
  ['M247 pole.relationship.one_off', L['pole.relationship.one_off'], 'a one-off relationship'],
  ['M247 pole.relationship.ongoing', L['pole.relationship.ongoing'], 'an ongoing relationship'],
  ['M247 pole.watching.unwatched', L['pole.watching.unwatched'], 'no one is watching'],
  ['M247 pole.watching.in_line', L['pole.watching.in_line'], 'in line with the market'],
  ['M247 pole.watching.outlier', L['pole.watching.outlier'], 'out of line with the market'],
  ['M247 does', L['does'], 'What the product does:'],
  ['M247 dataFlow', L['dataFlow'], 'How data moves:'],
  ['M247 users', L['users'], 'Who uses it:'],
  ['M247 aim', L['aim'], 'What the team wants from it:'],
  ['M247 audience.label', L['audience.label'], 'Who it is for:'],
  ['M247 audience.consumer', L['audience.consumer'], 'consumers'],
  ['M247 audience.business', L['audience.business'], 'businesses'],
  ['M247 audience.both', L['audience.both'], 'consumers and businesses'],
  ['M247 sector.label', L['sector.label'], 'Its sector:'],
  ['M247 sector.general', L['sector.general'], 'no sector with rules of its own'],
  ['M247 sector.health', L['sector.health'], 'health care'],
  ['M247 sector.finance', L['sector.finance'], 'financial services'],
  ['M247 sector.employment', L['sector.employment'], 'employment'],
  ['M247 sector.education', L['sector.education'], 'education'],
  ['M247 sector.insurance', L['sector.insurance'], 'insurance'],
  ['M247 sector.government', L['sector.government'], 'government'],
  ['M247 sector.other', L['sector.other'], 'another sector'],
  ['M247 stage.label', L['stage.label'], 'Where it stands:'],
  ['M247 stage.idea', L['stage.idea'], 'still an idea'],
  ['M247 stage.building', L['stage.building'], 'being built'],
  ['M247 stage.about_to_launch', L['stage.about_to_launch'], 'about to launch'],
  ['M247 regions', L['regions'], 'Where it launches:'],
  ['M247 call.label', L['call.label'], 'My call:'],
  ['M247 call.fight', L['call.fight'], 'fight it'],
  ['M247 call.trade', L['call.trade'], 'trade it for something'],
  ['M247 call.accept', L['call.accept'], 'accept it'],
  ['M247 call.let_go', L['call.let_go'], 'let it go'],
  ['M247 call.fine', L['call.fine'], 'fine as it is'],
  ['M247 call.change', L['call.change'], 'it needs a change'],
  ['M247 call.after_launch', L['call.after_launch'], 'it can wait until after launch'],
  ['M247 call.hold', L['call.hold'], 'hold the launch until it is settled'],
  ['M247 reason', L['reason'], 'My reason:'],
  ['M247 ask', L['ask'], 'The change I would ask for:'],
  ['M247 fallback', L['fallback'], 'The lighter alternative that still meets the goal:'],
  ['M247 draft.ask', L['draft.ask'], 'What I would ask the other side for:'],
  ['M247 draft.fallback', L['draft.fallback'], 'What I would settle for:'],
  ['M247 cost', L['cost'], 'What it costs the team:'],
  ['M247 area.scope', L['area.scope'], 'scope'],
  ['M247 area.money', L['area.money'], 'money'],
  ['M247 area.term_and_exit', L['area.term_and_exit'], 'term and exit'],
  ['M247 area.liability', L['area.liability'], 'liability'],
  ['M247 area.warranties', L['area.warranties'], 'warranties'],
  ['M247 area.ip', L['area.ip'], 'intellectual property'],
  ['M247 area.data', L['area.data'], 'data'],
  ['M247 area.confidentiality', L['area.confidentiality'], 'confidentiality'],
  ['M247 area.people', L['area.people'], 'people'],
  ['M247 area.disputes', L['area.disputes'], 'disputes'],
  ['M247 area.compliance', L['area.compliance'], 'compliance'],
  ['M247 area.other', L['area.other'], 'other'],
  ['M247 area.privacy', L['area.privacy'], 'privacy'],
  ['M247 area.security', L['area.security'], 'security'],
  ['M247 area.consumer', L['area.consumer'], 'consumer protection'],
  ['M247 area.content', L['area.content'], 'content'],
  ['M247 area.commercial', L['area.commercial'], 'commercial terms'],
  ['M247 area.regulatory', L['area.regulatory'], 'regulation'],
  ['M248', b13.REFLECT_HEADING, 'Looking back on this triage'],
  ['M249', b13.READBACK_CALLS, 'The calls you made'],
  ['M250', b13.READBACK_PRESSED, 'Where the mentor pressed'],
  ['M251', b13.READBACK_MOVED, 'What moved on your habit map'],
  ['M252', b13.READBACK_KEPT, 'You kept your call.'],
  ['M253', b13.READBACK_CHANGED, 'You changed your call.'],
  ['M254', b13.ISSUES_LIST_HEADING, 'Your issues list'],
  ['M255', b13.EXPORT_MD, 'Export as Markdown'],
  ['M256', b13.EXPORT_DOCX, 'Export as Word'],
  ['M257', b13.EXPORT_FAILED, 'The issues list could not be saved. Try again.'],
  ['M258 heading', X.heading, 'Issues list'],
  ['M258 rank', X.rank, 'Order'],
  ['M258 clause', X.clause, 'Clause or passage'],
  ['M258 call', X.call, 'Call'],
  ['M258 reason', X.reason, 'Reason'],
  ['M258 ask', X.ask, 'Ask'],
  ['M258 fallback', X.fallback, 'Would settle for'],
  ['M258 change', X.change, 'Change required'],
  ['M258 alternative', X.alternative, 'Lighter change or alternative'],
  ['M258 undoable', X.undoable, 'Can it be undone?'],
  ['M258 cost', X.cost, 'Cost to the team'],
  ['M258 specialist', X.specialist, 'Question for a specialist'],
  ['M258 overall', X.overall, 'Overall advice'],
  ['M258 notAddressed', X.notAddressed, 'Not addressed in the document'],
  ['M258 questionForTeam', X.questionForTeam, 'Question for the team'],
  ['M258 questionForOtherSide', X.questionForOtherSide, 'Question for the other side'],
  ['M258 yes', X.yes, 'Yes'],
  ['M258 no', X.no, 'No'],
  ['M258 calls.fight', X.calls.fight, 'Fight'],
  ['M258 calls.trade', X.calls.trade, 'Trade'],
  ['M258 calls.accept', X.calls.accept, 'Accept'],
  ['M258 calls.let_go', X.calls.let_go, 'Let go'],
  ['M258 calls.fine', X.calls.fine, 'Fine as is'],
  ['M258 calls.change', X.calls.change, 'Change before launch'],
  ['M258 calls.after_launch', X.calls.after_launch, 'Can follow after launch'],
  ['M258 calls.hold', X.calls.hold, 'Hold this part'],
  ['M258 advice.as_envisioned', X.advice.as_envisioned, 'Launch as envisioned'],
  ['M258 advice.with_changes', X.advice.with_changes, 'Launch with these changes'],
  ['M258 advice.not_yet', X.advice.not_yet, 'Not yet'],
  ['M259 none', b13.DELETE_TRIAGE_LINE(0), 'This removes the document, the triage and its issues list from this device. No depth sessions were started from it. It cannot be undone.'],
  ['M259 one', b13.DELETE_TRIAGE_LINE(1), 'This removes the document, the triage, its issues list and the 1 depth session started from it, with the words you wrote in them, from this device. It cannot be undone.'],
  ['M259 some', b13.DELETE_TRIAGE_LINE(2), 'This removes the document, the triage, its issues list and the 2 depth sessions started from it, with the words you wrote in them, from this device. It cannot be undone.'],
  ['M260', b13.DELETE_TRIAGE_FAILED, 'The triage could not be deleted. Nothing was removed.'],
  ['M261', b13.EVIDENCE_TRIAGE('Reseller MSA'), 'From a triage: Reseller MSA'],
];

/** The number each export's doc comment gives it ('' when it has none): an `export const`, or a re-export of one name. */
function numbersIn(file: string): Record<string, string> {
  const src = readFileSync(join(import.meta.dirname, file), 'utf8');
  const out: Record<string, string> = {};
  for (const m of src.matchAll(/(\/\*\*(?:(?!\*\/)[\s\S])*\*\/)\s*\nexport (?:const (\w+)|\{ (\w+) \} from)/g)) {
    out[m[2] ?? m[3]] = /^\/\*\*\s*\*?\s*(M\d+)\b/.exec(m[1])?.[1] ?? '';
  }
  for (const m of src.matchAll(/^export (?:const|function|let|var)\s+(\w+)|^export \{ (\w+) \} from/gm)) {
    const name = m[1] ?? m[2];
    if (!(name in out)) out[name] = '';
  }
  for (const m of src.matchAll(/^export \{([^}]*)\}/gm)) {
    for (const n of m[1].split(',').map((s) => s.trim()).filter(Boolean)) if (!(n in out)) out[n] = '';
  }
  return out;
}

/** A keyed line's texts by key path ("calls.fight" for a nested record). */
function leaves(v: unknown, at = ''): Array<[string, unknown]> {
  if (v === null || typeof v !== 'object') return [[at, v]];
  return Object.entries(v).flatMap(([k, x]) => leaves(x, at === '' ? k : `${at}.${k}`));
}

/** Every text the module exports, whatever its form: a function is called with sample fields (and the delete line with 0, 1 and 2). */
function everyExportedText(): Array<{ label: string; text: string }> {
  const out: Array<{ label: string; text: string }> = [];
  for (const [name, v] of Object.entries(b13 as Record<string, unknown>)) {
    if (typeof v === 'function') {
      const f = v as (...a: unknown[]) => unknown;
      const samples: unknown[][] = name === 'DELETE_TRIAGE_LINE' ? [[0], [1], [2]] : [['placeholder', 'placeholder'], [2, 3]];
      for (const args of samples) {
        const text = f(...args);
        expect(typeof text, name).toBe('string');
        out.push({ label: name, text: text as string });
      }
    } else {
      for (const [key, text] of leaves(v)) {
        expect(typeof text, `${name} ${key}`).toBe('string');
        out.push({ label: `${name} ${key}`, text: text as string });
      }
    }
  }
  return out;
}

/** The frozen test content's card ids, statement ids and their tails. */
function frozenIds(): string[] {
  const root = join(import.meta.dirname, '..', 'test-content');
  const cards = readdirSync(join(root, 'cards')).filter((n) => n.endsWith('.json'))
    .map((n) => (JSON.parse(readFileSync(join(root, 'cards', n), 'utf8')) as { id: string }).id);
  const statements: string[] = [];
  const walk = (x: unknown) => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x !== null && typeof x === 'object') {
      const id = (x as { id?: unknown }).id;
      if (typeof id === 'string') statements.push(id);
      Object.values(x).forEach(walk);
    }
  };
  walk(JSON.parse(readFileSync(join(root, 'orchestration.json'), 'utf8')));
  return [...new Set([...cards, ...statements, ...statements.map((s) => s.slice(s.lastIndexOf('.') + 1))])];
}

const header = (src: string): string => /^\s*\/\*([\s\S]*?)\*\//.exec(src)?.[1] ?? '';

describe('copy batch 13', () => {
  test('every line is exported, character for character', () => {
    for (const [num, got, want] of BATCH13) expect(got, num).toBe(want);
  });

  test("every export is a numbered line, and the numbers are exactly the table's", () => {
    const numbers = numbersIn(FILE);
    expect(Object.keys(b13).sort()).toEqual(Object.keys(numbers).sort());
    for (const name of Object.keys(b13)) expect(numbers[name], `${name} has no number in its doc comment`).toMatch(/^M\d+$/);
    expect(new Set(Object.values(numbers))).toEqual(new Set(BATCH13.map(([n]) => n.split(' ')[0])));
    expect(new Set(Object.values(numbers)).size, 'two exports share a number').toBe(Object.keys(numbers).length);
  });

  test('the numbers run on from batch 12 with none skipped: M142 to M261', () => {
    const nums = [...new Set(BATCH13.map(([n]) => Number(n.split(' ')[0].slice(1))))].sort((a, b) => a - b);
    expect(nums[0]).toBe(142);
    expect(nums).toEqual(nums.map((_, i) => 142 + i));
    expect(nums.at(-1)).toBe(261);
  });

  test('every text of a keyed line is in the table, and the table holds no key the line lacks', () => {
    const numbers = numbersIn(FILE);
    for (const [name, v] of Object.entries(b13 as Record<string, unknown>)) {
      if (typeof v !== 'object' || v === null) continue;
      const tabled = BATCH13.filter(([n]) => n.split(' ')[0] === numbers[name]).map(([n]) => n.slice(n.indexOf(' ') + 1));
      expect(tabled.sort(), name).toEqual(leaves(v).map(([k]) => k).sort());
    }
  });

  test('each keyed list has one line per id the engine holds, no more and no fewer', () => {
    expect(Object.keys(b13.PRODUCT_TOPIC_LABELS)).toEqual(PRODUCT_TOPICS.map((t) => t.id));
    expect(Object.keys(b13.DRAFT_TOPIC_LABELS)).toEqual(DRAFT_TOPICS.map((t) => t.id));
    expect(Object.keys(b13.AREA_NAMES).sort()).toEqual([...new Set([...DRAFT_KINDS, ...PRODUCT_KINDS])].sort());
    expect(Object.keys(b13.SECTOR_NAMES)).toEqual([...SECTORS]);
  });

  test("the lead's own examples come first among the counsel's questions, and the design session's proposals are marked for him", () => {
    const lead = ['data_collected', 'data_stored', 'data_used', 'data_shared', 'notice_permission', 'data_protected', 'messaging_consent'];
    expect(Object.keys(b13.PRODUCT_TOPIC_LABELS).slice(0, lead.length)).toEqual(lead);
    const src = readFileSync(join(import.meta.dirname, FILE), 'utf8');
    const block = src.slice(src.indexOf('export const PRODUCT_TOPIC_LABELS'), src.indexOf('export const DRAFT_TOPIC_LABELS'));
    const marker = block.indexOf("design session's proposals, for the lead to keep, edit or cut");
    expect(marker).toBeGreaterThan(block.indexOf('messaging_consent'));
    expect(marker).toBeLessThan(block.indexOf('built_on'));
  });

  test("the engine's own text has one copy, the engine's, which the batch re-exports", () => {
    expect(b13.PRODUCT_CONSIDERATION_LINES).toBe(PRODUCT_CONSIDERATION_LINES);
    expect(b13.STAGE_LINES).toBe(STAGE_LINES);
    expect(b13.DEPTH_SEED_LABELS).toBe(DEPTH_SEED_LABELS);
    const src = readFileSync(join(import.meta.dirname, FILE), 'utf8');
    for (const text of [...Object.values(PRODUCT_CONSIDERATION_LINES), ...Object.values(STAGE_LINES), DEPTH_SEED_LABELS['intro.draft'], DEPTH_SEED_LABELS.close]) {
      expect(src).not.toContain(text);
    }
  });

  test('the export labels are the screen\'s words: one text for each call, advice, gap and yes or no', () => {
    expect(X.calls).toEqual({ ...b13.DRAFT_CALLS, ...b13.PRODUCT_CALLS });
    expect(X.advice).toEqual(b13.ADVICE_OPTIONS);
    expect([X.notAddressed, X.questionForTeam, X.questionForOtherSide, X.yes, X.no])
      .toEqual([b13.NOT_ADDRESSED, b13.QUESTION_FOR_TEAM, b13.QUESTION_FOR_OTHER_SIDE, b13.YES, b13.NO]);
  });

  test('the limits a line states are the limits the device holds', () => {
    expect(b13.ISSUE_NEEDED.specialist).toContain(`${SPECIALIST_MAX} characters`);
    expect(b13.ISSUE_NEEDED.question).toContain(`${GAP_QUESTION_MAX} characters`);
    expect(b13.DEPTH_LINE(DEPTH_OFFERED)).toContain(`Up to ${DEPTH_OFFERED} are offered`);
  });

  test('the delete line says first what it removes: the document, the triage, the issues list and how many depth sessions', () => {
    for (const n of [0, 1, 2, 5]) {
      const line = b13.DELETE_TRIAGE_LINE(n);
      for (const part of ['the document', 'the triage', 'issues list', 'cannot be undone']) expect(line, `${n}: ${part}`).toContain(part);
    }
    expect(b13.DELETE_TRIAGE_LINE(0)).toContain('No depth sessions');
    expect(b13.DELETE_TRIAGE_LINE(1)).toContain('1 depth session ');
    expect(b13.DELETE_TRIAGE_LINE(5)).toContain('5 depth sessions');
  });

  test('a title or count goes in as given: a "$" in it is a character, never a replacement pattern', () => {
    expect(b13.MOVE_UP('a$&b')).toContain('a$&b');
    expect(b13.EVIDENCE_TRIAGE("c$'d")).toContain("c$'d");
    expect(b13.PART_SECTIONS('$1')).toContain('$1');
  });

  test('no exported text says wrong or incorrect, a percent, a score or a rank', () => {
    for (const { label, text } of everyExportedText()) {
      expect(text, label).not.toMatch(/\b(wrong|incorrect)\b/i);
      expect(text, label).not.toMatch(/%|\bpercent|\bscor(e|es|ed|ing)\b|\brank/i);
    }
  });

  test('no exported text uses British spelling of practice, judgment, analyze or recognize', () => {
    for (const { label, text } of everyExportedText()) expect(text, label).not.toMatch(/practis|judgement|analys|recognis/i);
  });

  test('no exported text contains a card id or a statement id of the frozen content, or its tail', () => {
    const ids = frozenIds();
    expect(ids.length).toBeGreaterThan(8);
    for (const { label, text } of everyExportedText()) {
      for (const id of ids) expect(text.toLowerCase().includes(id.toLowerCase()), `${label} names ${id}`).toBe(false);
    }
  });

  test('no exported text says "source_skill", "email" or "corpus", or has the shape of an id', () => {
    for (const { label, text } of everyExportedText()) {
      expect(text, label).not.toMatch(/source_skill|\bemails?\b|\bcorpus\b/i);
      expect(text, label).not.toMatch(/\b[a-z]+(?:[._-][a-z0-9]+){2,}\b/);
    }
  });

  test('the header says Draft, or Final as marked by the lead on a doc, and never both', () => {
    const src = readFileSync(join(import.meta.dirname, FILE), 'utf8');
    const h = header(src);
    const draft = /\bDraft:/.test(h);
    const final = /\bFinal: marked by the lead, \d{4}-\d{2}-\d{2} \(doc /.test(h);
    expect(draft !== final, `Draft ${draft}, Final ${final}`).toBe(true);
    if (draft) expect(h).toContain("Draft: for the lead's review, 2026-12-07. Not Final.");
    if (final) expect(src).not.toMatch(/\bDraft\b/);
    // Outside the header, neither word marks the batch.
    const rest = src.slice(src.indexOf('*/') + 2);
    expect(rest).not.toMatch(/\bDraft:|\bFinal:/);
  });

  test('the header says Final, marked by the lead on doc 65dc1564 rev 103, in his words, with no Draft left', () => {
    const src = readFileSync(join(import.meta.dirname, FILE), 'utf8');
    expect(header(src)).toContain('Final: marked by the lead, 2026-12-07 (doc 65dc1564, rev 103; his words, "Yes, mark them all Final").');
    expect(src).not.toMatch(/\bDraft\b/);
  });
});
