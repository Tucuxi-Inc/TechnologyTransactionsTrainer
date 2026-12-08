// A place's panel on the habit map (M3 Task 5), and on the 3D view later (Task 17): a habit's compact card, the general moves it
// builds on, the deal knowledge it works with, the learner's evidence and the teach-back offer; a topic's compact card, the habits
// and topics it names, and why it shows no progress. The first view reads only the compact entries and the store: it fetches
// nothing. Read the whole card (M27) fetches the card's body once, from the app's own origin; the cards' alert if it cannot.
// It never shows a card's source skill, and it never invents a state: a habit with no record is "Not met yet".
//
// A dialog, after the app's one other (the own scenario's send notice, SendNotice.tsx): named by its heading, focus moved onto
// the heading when it opens, Tab kept inside it, Escape and Close (M28) answer it. Unlike the notice it is not modal: nothing
// else on the page is made inert, and focus that leaves it by a press elsewhere (another place on the map) is not brought back.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Catalog } from '@/content/catalog';
import type { MapLayout, NodeKind } from '@/content/map-layout';
import { sourceLine } from '@/content/provenance';
import type { Card } from '@/content/schema';
import { evidenceRows, type EvidenceRow } from '@/engine/evidence';
import { triageIdOf } from '@/engine/triage/evidence';
import { EVIDENCE_TRIAGE } from '@/ui/copy-batch-13';
import { ENDING_TEXT } from '@/engine/ladder';
import { teachBackOffered, type HabitRecord, type TeachBack } from '@/engine/progress';
import type { Store } from '@/store/db';
import {
  CARD_WHAT_IT_IS,
  CARD_WHAT_TO_ASK,
  CARD_WHEN_NOT_TO,
  CARD_WHEN_TO_USE,
  EVIDENCE_OWN,
  EVIDENCE_SCENARIO_GONE,
  NOT_MET_YET,
  PANEL_ADDS,
  PANEL_BUILDS_ON,
  PANEL_CLOSE,
  PANEL_EVIDENCE,
  PANEL_NO_EVIDENCE,
  PANEL_READ_CARD,
  PANEL_TOPIC_CARDS,
  TEACH_NOT_YET_OPEN,
  TEACH_OFFER,
  TOPIC_NO_PROGRESS,
  TOPIC_PANEL_HABITS,
  TOPIC_PANEL_RELATED,
} from '@/ui/copy-batch-5';
import { SCENARIO_UNREADABLE } from '@/ui/copy-batch-7';
import { NOTHING_CREDITED, PART_IN_YOUR_WORDS, TAUGHT_BACK_ROW, TEACH_PART_ANSWER_NAME } from '@/ui/copy-batch-9';
import { formatDay } from '@/ui/dates';
import { CARDS_FAILED } from '@/ui/failures';
import { FocusHeading } from '@/ui/FocusHeading';
import { FOCUS } from '@/ui/focus';
import { OfflineLine } from '@/ui/OfflineLine';
import { scenarioLabel } from '@/ui/session/sessionContent';
import { STATE_NAME } from '@/ui/state-names';
import { CardSection, WholeCard } from './WholeCard';

const QUIET = { border: '1px solid var(--line)', color: 'var(--accent)', background: 'var(--sheet)' };
const LINK = `rounded text-left font-semibold underline ${FOCUS}`;


/**
 * A place's name: the catalog's, else the layout's; null when neither has a name that is not empty. A place with none is left
 * out of the panel's lists, and no panel is opened for it (the dialog is named by it).
 */
export function placeName(id: string, layout: MapLayout, catalog: Pick<Catalog, 'name'>): string | null {
  return catalog.name(id) || layout.nodes.find((n) => n.id === id)?.name || null;
}

/** A heading and the list it names. Nothing when the list is empty. */
function Linked({ heading, children }: { heading: string; children: ReactNode[] }) {
  const id = useId();
  if (children.length === 0) return null;
  return (
    <section className="mb-4">
      <h3 id={id} className="mb-1 font-semibold">
        {heading}
      </h3>
      <ul aria-labelledby={id} className="grid gap-2">
        {children}
      </ul>
    </section>
  );
}

type Whole = { kind: 'closed' } | { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; card: Card };

type Titles = { titles: ReadonlyMap<string, { title: string; own: boolean }>; unreadable: ReadonlySet<string> };

/**
 * A habit's evidence titles, by scenario, and the scenarios that could not be read: from the catalog and the store, loading no
 * card. Null while they are read.
 */
function useTitles(catalog: Catalog, store: Store, record: HabitRecord | undefined, wanted: boolean) {
  const [titles, setTitles] = useState<Titles | null>(null);
  const ids = wanted && record ? [...new Set(record.evidence.map((e) => e.scenarioId))] : [];
  const key = ids.join('\0');
  useEffect(() => {
    let live = true;
    // A lookup that fails in any other way is a read that could not be made: its row says M85, and the rest of the panel is drawn.
    // A triage's evidence (draft triage) is named by the triage's own title.
    Promise.all(ids.map((id) => (triageIdOf(id) !== null ? triageLabel(store, triageIdOf(id)!) : scenarioLabel(catalog, store, id)).catch(() => 'unreadable' as const))).then((found) => {
      if (!live) return;
      const m = new Map<string, { title: string; own: boolean }>();
      const unreadable = new Set<string>();
      found.forEach((t, i) => {
        if (t === 'unreadable') unreadable.add(ids[i]);
        else if (t) m.set(ids[i], t);
      });
      setTitles({ titles: m, unreadable });
    });
    return () => {
      live = false;
    };
    // `key` is the ids
  }, [catalog, store, key]);
  return titles;
}

/** A triage's title, by its id (draft triage): null when it is gone; 'unreadable' when its record holds no title. */
async function triageLabel(store: Pick<Store, 'getTriage'>, triageId: string): Promise<{ title: string; own: boolean } | null | 'unreadable'> {
  const raw = await store.getTriage<{ title?: unknown }>(triageId);
  if (raw === undefined) return null;
  return typeof raw.title === 'string' ? { title: raw.title, own: false } : 'unreadable';
}

function EvidenceItem({
  row,
  onOpenSession,
  onOpenTriage,
}: {
  row: EvidenceRow;
  onOpenSession?: (sessionId: string) => void;
  onOpenTriage?: (triageId: string) => void;
}) {
  // A triage's call (draft triage, M261): named as from a triage, and opening it goes to the triage, never to a session.
  const triageId = triageIdOf(row.scenarioId);
  // M85 where the scenario's record could not be read; M24 where there is none to name (deleted, or imported without it).
  const title =
    row.title === null
      ? row.unreadable
        ? SCENARIO_UNREADABLE
        : EVIDENCE_SCENARIO_GONE
      : triageId !== null
        ? EVIDENCE_TRIAGE(row.title)
        : row.own
          ? EVIDENCE_OWN(row.title)
          : row.title;
  const body = (
    <>
      <span className="block text-sm" style={{ color: 'var(--muted)' }}>
        {formatDay(row.at)}
      </span>
      <span className="block font-semibold">{title}</span>
      {/* How the point ended, in the read back's words; a touch with no outcome says none. */}
      {row.outcome !== null && <span className="block">{ENDING_TEXT[row.outcome]}</span>}
      {/* A quote blanked by a delete shows nothing, and no quotation marks. */}
      {row.quote !== '' && <q className="block italic">{row.quote}</q>}
    </>
  );
  // A row whose scenario is gone (M24) or cannot be read (M85) has nothing to open, so it is no control (as in Past sessions).
  // A session's row opens its session; a triage's row opens its triage, and only when the app gives a way to.
  const open = triageId !== null ? (onOpenTriage ? () => onOpenTriage(triageId) : undefined) : onOpenSession ? () => onOpenSession(row.sessionId) : undefined;
  const openable = open !== undefined && row.title !== null && !row.unreadable;
  return (
    <li>
      {openable ? (
        <button
          type="button"
          onClick={open}
          className={`block w-full rounded px-3 py-2 text-left ${FOCUS}`}
          style={{ border: '1px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' }}
        >
          {body}
        </button>
      ) : (
        <div className="rounded px-3 py-2" style={{ border: '1px solid var(--line)' }}>
          {body}
        </div>
      )}
    </li>
  );
}

export function NodePanel({
  id,
  kind,
  layout,
  catalog,
  store,
  records,
  onClose,
  onGoTo,
  onTeachBack,
  onOpenSession,
  onOpenTriage,
}: {
  id: string;
  kind: NodeKind;
  layout: MapLayout;
  catalog: Catalog;
  store: Store;
  /** The learner's records; null is Q7's no-evidence mode: no state, no evidence and no teach-back are drawn. */
  records: HabitRecord[] | null;
  onClose: () => void;
  onGoTo: (id: string, kind: NodeKind) => void;
  /**
   * A Repeated (or taught back) habit's Teach it back (M31): the map gives it, and the app opens the teach-back screen. Where it is
   * not given (a view with no way to teach back), the offer is not drawn; the line before Repeated (M32) still is.
   */
  onTeachBack?: (habit: string) => void;
  /** An evidence row opens its finished session to read (Task 8; the map gives it). Until it is given, an evidence row is plain text. */
  onOpenSession?: (sessionId: string) => void;
  /** A triage's evidence row opens its triage, at its issues list (draft triage; the app gives it when the triage is built in). */
  onOpenTriage?: (triageId: string) => void;
}) {
  const headingId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const wholeRef = useRef<HTMLDivElement>(null);
  const [whole, setWhole] = useState<Whole>({ kind: 'closed' });
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const node = layout.nodes.find((n) => n.id === id);
  /** A card's name: the catalog's, else the layout's; null when neither has one, and the place is then left out of a list. */
  const nameOf = (x: string) => placeName(x, layout, catalog);
  // MapScreen never opens a panel for a place with no name (placeName), so the dialog is always named.
  const name = nameOf(id) ?? '';
  const provenance = catalog.provenance(id);
  const habit = kind === 'habit';
  const record = habit && records !== null ? records.find((r) => r.habit === id) : undefined;
  const evidence = habit && records !== null;
  const titles = useTitles(catalog, store, record, evidence);

  // Once the whole card is drawn in the button's place, focus moves onto it: it never rests on nothing.
  useEffect(() => {
    if (whole.kind === 'ready') wholeRef.current?.focus({ preventScroll: false });
  }, [whole.kind]);

  const readWhole = () => {
    if (whole.kind === 'loading') return;
    setWhole({ kind: 'loading' });
    catalog
      .load([id])
      .then((content) => content.card(id))
      .then(
        (card) => live.current && setWhole({ kind: 'ready', card }),
        (e: unknown) => {
          console.warn('Could not load this card in full.', e);
          if (live.current) setWhole({ kind: 'failed' });
        },
      );
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== 'Tab') return;
    // Focus stays in the panel: on from its last control to its first, and back from its first (or its heading) to its last.
    const list = [...(dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [tabindex="0"]') ?? [])];
    if (list.length === 0) return e.preventDefault();
    const at = document.activeElement;
    if (!at) return;
    const after = (el: Element) => (at.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    if (!e.shiftKey && !list.some(after)) {
      e.preventDefault();
      list[0].focus();
    } else if (e.shiftKey && !list.some((el) => el !== at && !after(el) && !el.contains(at))) {
      e.preventDefault();
      list[list.length - 1].focus();
    }
  };

  const goButton = (to: string, toKind: NodeKind, named: string) => (
    <button type="button" onClick={() => onGoTo(to, toKind)} className={LINK} style={{ color: 'var(--accent)' }}>
      {named}
    </button>
  );
  /** One list item per id that has a name; an id with none is left out (its id is never shown in its place). */
  const goItems = (ids: readonly string[], toKind: NodeKind) =>
    ids.flatMap((to) => {
      const named = nameOf(to);
      return named === null ? [] : [<li key={to}>{goButton(to, toKind, named)}</li>];
    });

  const readCard = (
    <div className="mb-4">
      {whole.kind === 'ready' ? (
        <div ref={wholeRef} tabIndex={-1} className={`rounded ${FOCUS}`}>
          <WholeCard card={whole.card} />
        </div>
      ) : (
        <>
          <button type="button" onClick={readWhole} aria-busy={whole.kind === 'loading'} className={`rounded px-4 py-2 ${FOCUS}`} style={QUIET}>
            {PANEL_READ_CARD}
          </button>
          {whole.kind === 'failed' && (
            <p role="alert" className="mt-2">
              {CARDS_FAILED}
            </p>
          )}
        </>
      )}
    </div>
  );

  let body: ReactNode;
  if (habit) {
    const summary = catalog.summary(id);
    const links = layout.links.filter((k) => k.from === id);
    const rows = !record || record.evidence.length === 0 ? [] : titles === null ? null : evidenceRows(record, titles.titles, titles.unreadable);
    body = (
      <>
        {summary && (
          <>
            <p className="mb-2">{summary.one_line}</p>
            <p className="mb-2">{summary.when_to_use}</p>
          </>
        )}
        {provenance && (
          <p className="mb-2 text-sm" style={{ color: 'var(--muted)' }}>
            {sourceLine({ kind: 'habit', name, provenance })}
          </p>
        )}
        {records !== null && (
          <p className="mb-4">
            <span className="inline-block rounded px-2 text-sm" style={{ border: '1px solid var(--ink)', color: 'var(--ink)' }}>
              {record ? STATE_NAME[record.state] : NOT_MET_YET}
            </span>
          </p>
        )}
        <Linked heading={PANEL_BUILDS_ON}>
          {links.flatMap((k) => {
            const named = nameOf(k.to);
            return named === null
              ? []
              : [
                  <li key={k.to}>
                    {goButton(k.to, 'habit', named)}
                    <p className="text-sm">{PANEL_ADDS(k.adds)}</p>
                  </li>,
                ];
          })}
        </Linked>
        <Linked heading={PANEL_TOPIC_CARDS}>{goItems(node?.topics ?? [], 'topic')}</Linked>
        {readCard}
        {evidence && <Evidence rows={rows} tries={record?.teachBacks ?? []} onOpenSession={onOpenSession} onOpenTriage={onOpenTriage} />}
        {records !== null &&
          (teachBackOffered(record) ? (
            onTeachBack && (
              <button type="button" onClick={() => onTeachBack(id)} className={`rounded px-4 py-2 font-semibold ${FOCUS}`} style={{ background: 'var(--accent)', color: 'var(--sheet)' }}>
                {TEACH_OFFER}
              </button>
            )
          ) : (
            <p>{TEACH_NOT_YET_OPEN}</p>
          ))}
      </>
    );
  } else {
    // A topic: deal knowledge, never read from answers. Whatever the records hold, none of it is drawn here (Q6).
    const entry = catalog.topics().find((t) => t.id === id);
    body = (
      <>
        {provenance && (
          <p className="mb-3 text-sm" style={{ color: 'var(--muted)' }}>
            {sourceLine({ kind: 'topic', name, provenance })}
          </p>
        )}
        {/* The compact pair, until the whole card is shown: then the card's own sections stand in its place, and no two regions share a name. */}
        {entry && whole.kind !== 'ready' && (
          <>
            <CardSection heading={CARD_WHAT_IT_IS}>
              <p>{entry.what_it_is}</p>
            </CardSection>
            {entry.what_to_ask.length > 0 && (
              <CardSection heading={CARD_WHAT_TO_ASK}>
                <ul className="list-disc pl-5">
                  {entry.what_to_ask.map((q, i) => (
                    <li key={i}>{q}</li>
                  ))}
                </ul>
              </CardSection>
            )}
          </>
        )}
        <Linked heading={TOPIC_PANEL_HABITS}>{goItems(node?.habits ?? [], 'habit')}</Linked>
        <Linked heading={TOPIC_PANEL_RELATED}>{goItems(node?.related ?? [], 'topic')}</Linked>
        {readCard}
        <p>{TOPIC_NO_PROGRESS}</p>
      </>
    );
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-labelledby={headingId}
      onKeyDown={onKey}
      data-node-panel={id}
      // A side sheet from md; below md the whole viewport (beside a narrower map, the map's list would be columns too thin to read).
      className="fixed inset-0 z-20 overflow-y-auto px-4 py-6 md:inset-y-0 md:right-0 md:left-auto md:w-[30rem] md:px-6"
      style={{ background: 'var(--sheet)', color: 'var(--ink)', borderLeft: '2px solid var(--line)', fontFamily: 'var(--font-ui)', overscrollBehavior: 'contain' }}
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <FocusHeading id={headingId} className="rounded text-xl font-semibold">
          {name}
        </FocusHeading>
        <button type="button" onClick={onClose} className={`shrink-0 rounded px-3 py-1 ${FOCUS}`} style={QUIET}>
          {PANEL_CLOSE}
        </button>
      </div>
      {body}
    </div>
  );
}

/**
 * The text pairs a teach-back row draws: its date and part names in --muted on --sheet, the learner's quoted words and the heading
 * in --ink on --sheet. Each is a checked pair (src/theme/tokens.test.ts).
 */
export const TEACH_ROW_TEXT_PAIRS: [fg: string, bg: string][] = [
  ['--ink', '--sheet'],
  ['--muted', '--sheet'],
];

/** The three parts of a teach-back's reading, in the screen's order, with the names the app already gives them. */
const PARTS = [
  { key: 'when', name: CARD_WHEN_TO_USE },
  { key: 'whenNot', name: CARD_WHEN_NOT_TO },
  { key: 'answered', name: TEACH_PART_ANSWER_NAME },
] as const;

/**
 * One teach-back try (M112 to M114): its day, then each part: a credited part says M113 and quotes the learner's own words, which the
 * reading stored as `quote` (never the mentor's note, which is not shown here); an uncredited part shows its name only. No part
 * credited says M114. A try is no control: it opens nothing.
 */
function TeachBackItem({ t }: { t: TeachBack }) {
  const credited = PARTS.filter((p) => t.read[p.key].shown && t.read[p.key].quote.trim() !== '');
  return (
    <li>
      <div className="rounded px-3 py-2" style={{ border: '1px solid var(--line)', color: 'var(--ink)' }}>
        <span className="block font-semibold">{TAUGHT_BACK_ROW(formatDay(t.at))}</span>
        {credited.length === 0 && <span className="block">{NOTHING_CREDITED}</span>}
        {PARTS.map((p) =>
          credited.includes(p) ? (
            <span key={p.key} className="block">
              <span className="block text-sm" style={{ color: 'var(--muted)' }}>
                {PART_IN_YOUR_WORDS(p.name)}
              </span>
              <q className="block italic">{t.read[p.key].quote}</q>
            </span>
          ) : (
            <span key={p.key} className="block text-sm" style={{ color: 'var(--muted)' }}>
              {p.name}
            </span>
          ),
        )}
      </div>
    </li>
  );
}

/**
 * M22 and its rows, newest first, the teach-back tries among them by their day; M23 when there are none of either. Nothing but the
 * tries is drawn in the list while the titles are read.
 */
function Evidence({
  rows,
  tries,
  onOpenSession,
  onOpenTriage,
}: {
  rows: EvidenceRow[] | null;
  tries: TeachBack[];
  onOpenSession?: (sessionId: string) => void;
  onOpenTriage?: (triageId: string) => void;
}) {
  const id = useId();
  // Merged by day, newest first; on a tie the evidence row comes first.
  const items = [
    ...(rows ?? []).map((r) => ({ at: r.at, node: <EvidenceItem key={`${r.sessionId}\0${r.scenarioId}\0${r.at}`} row={r} onOpenSession={onOpenSession} onOpenTriage={onOpenTriage} /> })),
    ...tries.map((t) => ({ at: t.at, node: <TeachBackItem key={`teach\0${t.id}`} t={t} /> })),
  ].sort((a, b) => b.at - a.at);
  return (
    <section className="mb-4">
      <h3 id={id} className="mb-1 font-semibold">
        {PANEL_EVIDENCE}
      </h3>
      {/* Said here, beside the row just pressed, when that row's triage could not be opened offline. */}
      <OfflineLine className="mb-2 text-sm" />
      {rows !== null && rows.length === 0 && tries.length === 0 ? (
        <p>{PANEL_NO_EVIDENCE}</p>
      ) : (
        <ul aria-labelledby={id} className="grid gap-2">
          {items.map((i) => i.node)}
        </ul>
      )}
    </section>
  );
}
