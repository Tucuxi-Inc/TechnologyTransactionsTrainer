import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { bundledCatalog } from '@/content/bundled';
import { CardLoadError, type Catalog } from '@/content/catalog';
import { standingLineFor } from '@/ui/own/finished-copy';
import type { Content } from '@/content/load';
import { ScenarioSchema, type Scenario } from '@/content/schema';
import type { HabitRecord } from '@/engine/progress';
import { REASON, type GeneratePlan, type Plan } from '@/engine/picker';
import type { SessionState } from '@/engine/session';
import { currentProvider, defaultSetupDeps, type SetupDeps } from '@/provider/current';
import { isDesktop } from '@/platform/desktop';
import { KEY_MAC_MISSING, KEY_MAC_READ_FAILED, STORED_KEY_STEP } from '@/ui/copy-batch-9';
import { BACK_TO_TRIAGE } from '@/ui/copy-batch-13';
import { OpenStoredKey } from '@/ui/firstrun/OpenStoredKey';
import { hasStoredKey, keyState } from '@/store/keys';
import type { Provider } from '@/provider/types';
import { agreedVersion, openStore, type Store } from '@/store/db';
import { TERMS_VERSION } from '@/legal/terms';
import { Agreement } from '@/legal/Agreement';
import { TermsPage } from '@/legal/TermsPage';
import { NoticesPage } from '@/legal/NoticesPage';
import { PrivacyPage } from '@/legal/PrivacyPage';
import { STORE_BLOCKED_LINE } from '@/ui/failures';
import { reopenCoachMarks } from '@/ui/CoachMark';
import { ProviderSetup, type AnthropicPreset } from '@/ui/firstrun/ProviderSetup';
import { SampleSession } from '@/ui/firstrun/SampleSession';
import { StartingPoint } from '@/ui/firstrun/StartingPoint';
import { Welcome } from '@/ui/firstrun/Welcome';
import { focusAfterDelete, Home, ownRows, type HomeFocus } from '@/ui/Home';
import { OwnFinished } from '@/ui/own/OwnFinished';
import { FinishedSession } from '@/ui/finished/FinishedSession';
import { sessionContent, type SessionContent } from '@/ui/session/sessionContent';
import { adoptKept, rebuildKept } from '@/ui/session/cardCopies';
import type { Vocabulary } from '@/engine/own/identify';
import type { Reading } from '@/engine/own/read';
import { OwnPaste } from '@/ui/own/OwnPaste';
import { OwnPlanning, OwnRead } from '@/ui/own/OwnRead';
import type { Confirmed } from '@/ui/own/SendNotice';
import { forgetTyped, keepTyped, typedOn } from '@/ui/own/typed';
import { forgetReflectTyped } from '@/ui/session/reflectTyped';
import { HowBuilt, showsRecords, type ExplainFrom, type ExplainReturn } from '@/ui/HowBuilt';
import { newestFirst } from '@/ui/finished/PastSessions';
import type { MapFrom } from '@/ui/map/HabitMap';
import { MapScreen } from '@/ui/map/MapScreen';
import { ReplayScreen } from '@/ui/map/Replay';
import { TeachBack } from '@/ui/teachback/TeachBack';
import { ANALYSE_COACH_IDS } from '@/ui/session/AnalyseStage';
import { CHANGE_PROVIDER_FROM_DRAFT, type DraftStart } from '@/ui/session/Drafting';
import { OneWaitingLine, SessionView, WaitingForLine } from '@/ui/session/SessionView';
import { DepthHeld } from '@/ui/DepthHeld';
import { createSession } from '@/ui/session/useSession';
import { SettingsScreen } from '@/ui/SettingsScreen';
import { Shell } from '@/ui/Shell';
import type { Stage } from '@/ui/StageRail';
import { ErrorBoundary } from '@/ui/ErrorBoundary';
import { TRIAGE_OFFLINE } from '@/ui/copy-batch-15';
import { OfflineContext } from '@/ui/OfflineLine';
import { FocusHeading } from '@/ui/FocusHeading';
import { FOCUS } from '@/ui/focus';
import { Writing } from '@/ui/Writing';
import { TRIAGE_ENABLED } from '@/config/features';

/**
 * Whether this build holds draft triage's screens at all: a build that turns it on (VITE_TTT_TRIAGE=1), and the unit tests (which turn
 * it on per test through `features`). Both are known when the app is built, so any other build drops the screens, the document reader
 * they load and the lead's placeholder wording with them (scripts/check-bundle.mjs fails a build that holds it). It does not drop the
 * feature's copy: Home and the map's panel import copy batches 13 and 14 statically, so their lines ship as unreachable text. Written out here, as
 * `currentProvider`'s VITE_E2E is, so the build can see it is false; it is `TRIAGE_ENABLED`'s own test, or the tests' mode.
 */
const TRIAGE_BUILT: boolean = import.meta.env.VITE_TTT_TRIAGE === '1' || import.meta.env.MODE === 'test';
const TriageStart = TRIAGE_BUILT ? lazy(() => import('@/ui/triage/TriageStart').then((m) => ({ default: m.TriageStart }))) : null;
const TriageScreen = TRIAGE_BUILT ? lazy(() => import('@/ui/triage/TriageFlow').then((m) => ({ default: m.TriageFlow }))) : null;
/**
 * A triage's code, asked for before its screen is shown (the learner's click), so a fetch that fails (offline after a reload: no service
 * worker holds the chunk) fails where Home can say so, as "could not be opened", not inside the screen's lazy load, which reaches the
 * error page. A chunk already fetched settles at once. Pages first loaded offline stay out of scope.
 */
const triageChunk = {
  start: TRIAGE_BUILT ? () => import('@/ui/triage/TriageStart') : null,
  flow: TRIAGE_BUILT ? () => import('@/ui/triage/TriageFlow') : null,
};
const exportTriageOf = TRIAGE_BUILT ? async (store: Store, id: string) => (await import('@/ui/triage/exportTriage')).exportTriage(store, id) : null;
/**
 * The words of a triage's delete, the lead's sentence with them (`deleteTriageLine`): reached through the triage's own chunk, as the
 * triage's reflect step reaches them, so Home says exactly what that delete says (the design session's call on A6) while the lead's
 * placeholder stays out of every build without the triage.
 */
const deleteTriageLineOf = TRIAGE_BUILT
  ? async (sessions: number) => (await import('@/ui/triage/DeleteTriage')).deleteTriageLine(sessions)
  : null;
/**
 * The depth gate every session opens through in a triage build. Its chunk is asked for when the app loads, not when a session is first
 * opened, so a session still opens with no network after the page has loaded (PRD §6.11; ruling R47): the app has no service worker or
 * precache, and a chunk fetched only at the click fails offline. What the gate decides is unchanged; only when its code arrives.
 * A page first loaded with no network at all still cannot fetch it (the error page, as for any chunk not yet loaded).
 */
const depthGateChunk = TRIAGE_BUILT ? import('@/ui/triage/DepthGate') : null;
// A failed early fetch (a network blip as the page loads) is not an unhandled rejection now, and is not final: when a session needs the
// gate, the import is tried afresh, as it was at the click before the early fetch (fix round 1 of Task 22).
depthGateChunk?.catch(() => undefined);
const DepthGate = depthGateChunk
  ? lazy(() => depthGateChunk.catch(() => import('@/ui/triage/DepthGate')).then((m) => ({ default: m.DepthGate })))
  : null;

export const SETTINGS_UNREADABLE = "The app couldn't read its saved settings. Reload the page to try again.";
export const KEY_AGAIN = 'Enter your Anthropic key again to continue. It is kept in memory only.';

/** What the learner asked for when setup had to come first: a plan (a seed to start, or a scenario to write), or a session to resume. */
type Wanted =
  | { kind: 'plan'; plan: Plan }
  | { kind: 'resume'; id: string; /** A depth session's triage, which its exit returns to. */ triage?: string }
  /** A triage opened, or (no id) a new one started, from a door that found no provider (Task 21): setup goes on to it once done. */
  | { kind: 'triage'; id?: string };

/** A reviewed scenario as a plan, its points' habits as the targets, as the picker gives a seed. */
const seedPlanOf = (s: Scenario): Plan => ({
  source: 'seed',
  scenarioId: s.id,
  targets: s.points.map((p) => ({ habit: p.habit, criterion: p.target, reason: REASON.seed })),
});

/**
 * Where the map's Back goes, from Home. From Reflect, a finished view, the replay or the explainer, `mapLeave` says otherwise;
 * this is Home for those only if that cannot be done.
 */
const mapBack = (from: MapFrom, opener?: HomeFocus): Screen => ({ name: 'home', ...(from.name === 'home' && opener ? { focusOn: opener } : {}) });

/** Whether the page's address asks for the about page (`#about`, the web version's about page, Task 11): that exact hash alone. */
export const aboutRequested = (location: Pick<Location, 'hash'>): boolean => location.hash === '#about';

/** The texts to read before any agreement: the terms, the privacy notice (M4 Task 7) and the notices (M4 Task 8). */
export type LegalDoc = 'terms' | 'privacy' | 'notices';

/**
 * Which of the legal texts the page's address asks for (`#terms`, `#privacy`, `#notices`): that exact hash alone; null for any
 * other. Read before first run as the about page is: nothing written, no terms accepted, no provider looked up.
 */
export const legalRequested = (location: Pick<Location, 'hash'>): LegalDoc | null =>
  location.hash === '#terms' ? 'terms' : location.hash === '#privacy' ? 'privacy' : location.hash === '#notices' ? 'notices' : null;

/**
 * The address without its `#about`, `#terms`, `#privacy` or `#notices`, so a reload opens the app's own route and not that page again.
 * `replaceState` only: no navigation, no history entry and no request.
 */
function forgetAboutHash() {
  if (!aboutRequested(window.location) && !legalRequested(window.location)) return;
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
}

/**
 * The screens that may be shown before the current terms are agreed (M4 Task 7): nothing to use, only to read. The two legal pages;
 * the about page opened at load (Task 11 of M3, as built: the explainer from `about`) and the map opened from inside it, which shows
 * no evidence; and the app's own empty and failed states. Every other screen waits behind the agreement.
 */
export function readableBeforeAgreeing(s: Screen): boolean {
  if (s.name === 'loading' || s.name === 'broken' || s.name === 'legal') return true;
  if (s.name === 'explain') return s.from === 'about';
  if (s.name === 'map') return s.explainBack?.from === 'about';
  return false;
}

/**
 * The explainer's Back: the screen it was opened from. Welcome; Home, with focus on its link (X31); Settings as it was (`back`, Task
 * 11's link); the about page's `back` if one is given. The about page opened at load has none: the app runs its own route then
 * (`leaveAbout`), and this Welcome is only the fallback.
 */
export function explainBack(s: Extract<Screen, { name: 'explain' }>): Screen {
  if (s.from === 'welcome') return { name: 'welcome' };
  if (s.from === 'home') return { name: 'home', focusOn: { to: 'explain' } };
  if (s.from === 'settings') return s.back ?? { name: 'home' };
  return s.back ?? { name: 'welcome' };
}

/**
 * What the map's Back does, by where the map was opened from: from Reflect it resumes that session (it is unfinished, and what was
 * typed there comes back); from a finished view it opens that finished view again, read from the store, and never resumes the
 * session (it is done; a resume would open nothing to read); otherwise it goes to `mapBack`'s screen.
 */
export function mapLeave(
  map: Pick<Extract<Screen, { name: 'map' }>, 'from' | 'finishedBack' | 'replayBack' | 'explainBack'>,
):
  | { kind: 'resume'; id: string }
  | { kind: 'finished'; id: string; back: Screen }
  | { kind: 'replay'; screen: Extract<Screen, { name: 'replay' }> }
  | { kind: 'explain'; screen: Extract<Screen, { name: 'explain' }> }
  | { kind: 'screen' } {
  const { from } = map;
  if (from.name === 'reflect') return { kind: 'resume', id: from.sessionId };
  // From the replay, back to it as it was (it holds what it shows, and its own Back); Home if it is not known.
  if (from.name === 'replay') return map.replayBack ? { kind: 'replay', screen: map.replayBack } : { kind: 'screen' };
  // From the explainer, back to it as it was (where it was opened from, and the session it shows); Home if it is not known.
  if (from.name === 'explain') return map.explainBack ? { kind: 'explain', screen: map.explainBack } : { kind: 'screen' };
  // Back always returns where the learner came from: the finished view opens again with its own Back as it was (a map, or Home).
  if (from.name === 'finished') return { kind: 'finished', id: from.sessionId, back: map.finishedBack ?? { name: 'home' } };
  return { kind: 'screen' };
}

/**
 * Why a finished view has no cards, from what `sessionContent` resolved: 'changed' where they arrived and no longer fit the scenario
 * (`missing`: the scenario's check failed on them; `cards_failed` whose CardLoadError is a 'check'), so CARDS_CHANGED is true;
 * 'unloaded' where they could not be had (a load that rejected, offline with no copy kept; or the read itself failed), so the
 * cards' alert is. Unread when the cards are ready.
 */
export function cardsGoneOf(resolved: SessionContent | null): 'changed' | 'unloaded' {
  if (resolved?.kind === 'missing') return 'changed';
  if (resolved?.kind === 'cards_failed' && resolved.error instanceof CardLoadError && resolved.error.why === 'check') return 'changed';
  return 'unloaded';
}

/**
 * The map opened from a finished view (a habit's name in its "What moved on your map", Q11), at `focus`: its Back opens that finished
 * view again, and the view keeps the Back it had, so the learner can go back the whole way they came. An own finished view opened
 * from Home's Open (no `back`) keeps that: Home, at its row's Open.
 */
export function mapFromFinished(
  f: Extract<Screen, { name: 'finished' }> | Extract<Screen, { name: 'ownFinished' }>,
  focus?: string,
): Extract<Screen, { name: 'map' }> {
  const back: Screen = f.back ?? { name: 'home', focusOn: { to: 'open', id: f.scenario.id } };
  return { name: 'map', from: { name: 'finished', sessionId: f.session.id }, focus, finishedBack: back };
}

export type Screen =
  | { name: 'loading' }
  | { name: 'broken' }
  | { name: 'welcome' }
  /**
   * The Terms of use or the Privacy notice to read (M4 Task 7). `back`: the screen it was opened from (Welcome, Settings as it was);
   * absent when the address asked for it at load (`#terms`, `#privacy`), and its Back then runs the app's own route.
   */
  | { name: 'legal'; doc: LegalDoc; back?: Screen }
  /**
   * How the mentor was built (Task 10), opened from `from`. `back`: the screen to return to where `from` alone does not say it
   * (Settings as it was; the about page's, Task 11). `session`: the newest finished session and its scenario, read as it opened,
   * where the learner's own evidence is shown (Home, Settings); absent, its replay says what it will show (M58).
   */
  | {
      name: 'explain';
      from: ExplainFrom;
      back?: Screen;
      session?: { scenario: Scenario; state: SessionState };
      /** Shown again on Back from the map opened inside it: the section and place the learner left it at. */
      returnTo?: ExplainReturn;
    }
  | { name: 'starting' }
  | { name: 'sample' }
  /** `focusOn`: where focus goes when Home first loads, coming back from the finished view. */
  | {
      name: 'home';
      focusOn?: HomeFocus;
      afterDelete?: true;
      /** A new triage was removed at its first notice: Home says what went, and that nothing was sent. */
      triageRemoved?: 'document' | 'question';
    }
  /**
   * A finished session on the learner's own scenario, read-only. Everything it shows was read when it was opened and is
   * held here as plain data; no provider is part of it. `own`: the own scenarios in Home's order at that moment.
   */
  | {
      name: 'ownFinished';
      scenario: Scenario;
      session: SessionState;
      content: Content | null;
      records: HabitRecord[];
      own: { id: string }[];
      /**
       * Where Back goes: the screen it was opened from (a Past sessions row on Home, or a map's evidence row). Absent: Home's row of
       * the scenario, Open given focus (Home's own Open).
       */
      back?: Screen;
    }
  /**
   * A finished session on a reviewed or a written scenario, read-only (FinishedSession), opened from Past sessions or a map's
   * evidence row. As with the own view, everything it shows was read when it was opened and is held here as plain data; no provider
   * is part of it. `back`: the screen it was opened from, which Back returns to. `cardsGone`: why `content` is null. `standing`: the
   * standing line, from the catalog.
   */
  | {
      name: 'finished';
      scenario: Scenario;
      session: SessionState;
      content: Content | null;
      cardsGone: 'changed' | 'unloaded';
      records: HabitRecord[];
      standing: string;
      back: Screen;
    }
  /**
   * `draft`: the session opened on a written scenario's situation (read once, when it opens). `stillDraft`: its work
   * is not kept yet (the questions are written, failed, or their save failed); false once the save has begun.
   */
  | {
      name: 'session';
      id: string;
      provider: Provider;
      key: number;
      draft?: DraftStart;
      stillDraft?: boolean;
      /** A depth session started from a triage (draft triage): its exit goes back to that triage, not Home. */
      triage?: string;
      /**
       * The session has been through the depth gate: where the triage is built (on or off), `DepthGate` on this screen's provider (a
       * depth session's triage consent names it, or the learner accepted its notice again, or no triage links to it); where it is not
       * built, `DepthHeld` (no triage links to it; a linked one is never passed). Until then the session is not drawn, so it makes no
       * call. Every way into a session makes a screen without it.
       */
      passed?: true;
    }
  /**
   * Draft triage (behind the feature flag): the start screen, on the provider a question's line names; and a triage, on `provider`.
   * A triage holds no clearance here: the screen makes one from the record (`resumeCleared`), so a triage reopened on another provider
   * or model (setup, Settings) shows its notice again before the next call. Their Back is Home.
   */
  | { name: 'triageStart'; provider: Provider }
  | {
      name: 'triage';
      id: string;
      provider: Provider;
      key: number;
      /** Made moments ago on the start screen: Go back at its first notice removes it (the lead's rulings on A7 and the typed question). */
      fresh?: true;
    }
  | { name: 'writing'; plan: GeneratePlan; provider: Provider; key: number }
  | OwnScreen
  /**
   * Settings, over the screen it was opened from (`back`). `provider`: the one in use when it was shown (null: none usable).
   * `imported`: an import replaced the store here, so Back goes Home rather than to what `back` showed; `ownDeleted`: an own
   * scenario was deleted here, and Back goes Home too (what `back` showed may have been on it).
   */
  | { name: 'settings'; back: Screen; provider: Provider | null; imported?: true; ownDeleted?: true }
  /**
   * The habit map, from `from` (its Back returns there), opened at `focus` (a habit or topic) when given. `opener`: on Home, the
   * control that opened it (M1 or a chip), which Back gives focus to.
   */
  | {
      name: 'map';
      from: MapFrom;
      focus?: string;
      opener?: HomeFocus;
      /** Opened from a finished view (`mapFromFinished`): that view's own Back, which it keeps when the map's Back opens it again. */
      finishedBack?: Screen;
      /** Opened from the replay (a habit chosen there): the replay, which the map's Back opens again as it was. */
      replayBack?: Extract<Screen, { name: 'replay' }>;
      /** Opened from the explainer (a place chosen on its map or its replay): the explainer, which the map's Back opens again as it was. */
      explainBack?: Extract<Screen, { name: 'explain' }>;
    }
  /**
   * What the mentor did (Task 9): the replay of a session's chain, from M54 on Reflect or a finished view, held as plain data (no
   * provider is part of it). `back`: the screen it was opened from, which its Back returns to (a session, through a resume).
   * `scenario` and `session` null: before any session (M58).
   */
  | { name: 'replay'; scenario: Scenario | null; session: SessionState | null; back: Screen }
  /**
   * Teach-back on `habit`, opened from its panel on the map (`back`), on `provider`. Back to the map (M48) opens `back` again at the
   * habit, with the records read afresh. Nothing is stored until a usable reading.
   */
  | {
      name: 'teachBack';
      habit: string;
      provider: Provider;
      back: Screen;
      /** The screen's key, which what is typed on it is held under (ui/own/typed.ts); `raw`: the explanation it opens with. */
      key: number;
      raw?: string;
    }
  | { name: 'setup'; back: Screen | null; note?: string; wanted?: Wanted; preset?: AnthropicPreset }
  /**
   * Web only (M4 Task 4b): a key is stored on this device and none is in memory (a new tab), so its passphrase is asked for before
   * setup. Opened, the app goes on as setup would have once done; forgotten, `setup` opens with nothing stored.
   */
  | { name: 'storedKey'; setup: { name: 'setup'; back: Screen | null; wanted?: Wanted; preset?: AnthropicPreset } };

/** What every step of the learner's own scenario holds. `remote`: whether an Ollama model runs outside this computer (null: not known). */
type OwnAt = { name: 'own'; /** What the learner typed: given back to the paste step. */ raw: string; provider: Provider; remote: boolean | null; key: number };
/**
 * The learner's own scenario: the paste step, the mentor's reading, and (`restated`, after That's right) the planning of
 * its session, which then opens. A confirmed text exists only from the notice's Send on: the paste step holds none, so
 * going back to the text (Not quite, Cancel, Change provider) drops it, and the next send is confirmed again.
 */
export type OwnScreen =
  | (OwnAt & { step: 'paste'; text?: undefined; read?: undefined; vocabulary?: undefined })
  /** `text`: the text as typed, confirmed through the notice: the only text that reaches a provider. */
  | (OwnAt & { step: 'reading'; text: Confirmed; read?: undefined; vocabulary?: undefined })
  /** `read`: the reading the learner confirmed; `vocabulary`: the word list the reading screen loaded, which planning checks with. */
  | (OwnAt & { step: 'restated'; text: Confirmed; read: Reading; vocabulary: Vocabulary });

/** The coach marks each screen can reopen; on the session screen only Analyse has any. */
const SAMPLE_COACH_IDS = ['sample-help', 'sample-stage'];

type AppProps = {
  store?: Store;
  /** The cards and scenarios: the build's own catalog unless a test gives one (catalogOf(testContent())). */
  catalog?: Catalog;
  deps?: SetupDeps;
  providerFor?: (store: Store) => Promise<Provider | null>;
  /** What the error screen's Reload does; the page reload unless a test says otherwise. */
  onReload?: () => void;
  /**
   * TESTS ONLY (App.terms.test.tsx's gate walk): the screen the app opens on, in place of its own route. The agreement (M4 Task 7)
   * holds in front of it all the same: `readableBeforeAgreeing` decides, not this. main.tsx renders `<App />` without it, and no
   * other module of the app passes it (App.terms.test.tsx asserts both).
   */
  opensOn?: Screen;
  /** The features built in: draft triage only when the build turns it on (`TRIAGE_ENABLED`), unless a test says otherwise. */
  features?: { triage: boolean };
};

/** The app inside an error boundary: an unexpected rendering error never leaves a blank page. */
export default function App({ onReload, ...props }: AppProps = {}) {
  return (
    <ErrorBoundary onReload={onReload}>
      <AppScreens {...props} />
    </ErrorBoundary>
  );
}

function AppScreens({
  store: given,
  catalog: givenCatalog,
  deps,
  providerFor = currentProvider,
  opensOn,
  features = { triage: TRIAGE_ENABLED },
}: Omit<AppProps, 'onReload'>) {
  const [store, setStore] = useState<Store | null>(given ?? null);
  const [catalog] = useState<Catalog>(() => givenCatalog ?? bundledCatalog());
  const sample = catalog.sampleScenario();
  // `#about` at load (Q9): the about page, before the store's first-run route, which does not run under it. Nothing is written, no
  // terms are accepted, no provider is looked up; its Back runs that route (leaveAbout).
  const [aboutAtLoad] = useState(() => aboutRequested(window.location));
  // `#terms` or `#privacy` at load (M4 Task 7): the text to read, before the route and before any agreement, as the about page is.
  const [legalAtLoad] = useState(() => (aboutAtLoad ? null : legalRequested(window.location)));
  const [screen, setScreenNow] = useState<Screen>(
    aboutAtLoad ? { name: 'explain', from: 'about' } : legalAtLoad ? { name: 'legal', doc: legalAtLoad } : (opensOn ?? { name: 'loading' }),
  );
  /**
   * Whether this device holds an agreement to the terms as they now stand (M4 Task 7); null until the store is read. Until it is
   * true, only a screen `readableBeforeAgreeing` is drawn, and the agreement stands in front of every other. A different stored
   * version asks again; nothing else stored is touched.
   */
  const [agreed, setAgreed] = useState<boolean | null>(null);
  const readAgreement = (s: Store) =>
    s
      .getSettings()
      .then((settings) => setAgreed(agreedVersion(settings.termsAccepted) === TERMS_VERSION))
      .catch((e: unknown) => {
        console.warn('Could not read which terms were agreed; asking again.', e);
        setAgreed(false);
      });
  // Bumped on every change of screen: a start is tied to the screen it was begun from (see `open`).
  const epoch = useRef(0);
  const setScreen = (next: Screen) => {
    epoch.current++;
    // Leaving the own flow (Home, a session, setup: setup's way back carries the text) forgets what was typed there.
    if (next.name !== 'own') forgetTyped();
    // Reflect's unsent reply lives through a visit to the map and the resume back only: the map, teach-back opened from it, setup on
    // the way, and the session.
    // The replay opened from Reflect (M54), and the map opened from it, are such a visit too; so is the stored key's passphrase step,
    // which the web shows in place of setup when a key is remembered on this device.
    if (
      next.name !== 'map' &&
      next.name !== 'session' &&
      next.name !== 'setup' &&
      next.name !== 'storedKey' &&
      next.name !== 'teachBack' &&
      next.name !== 'replay'
    )
      forgetReflectTyped();
    setScreenNow(next);
  };
  const opened = useRef(0);
  /**
   * The screen a triage's offline line (TRIAGE_OFFLINE, M326) is on: said where the learner is when a triage's code could not be fetched,
   * and gone once they leave that screen.
   */
  const [offlineOn, setOfflineOn] = useState<Screen['name'] | null>(null);
  useEffect(() => {
    if (offlineOn !== null && offlineOn !== screen.name) setOfflineOn(null);
  }, [offlineOn, screen.name]);
  /** A triage's chunk, fetched ahead of its screen; false (and the offline line said) when it could not be. */
  const fetchedTriage = async (chunk: (() => Promise<unknown>) | null | undefined): Promise<boolean> => {
    if (!chunk) return true;
    // A new attempt clears the last attempt's line.
    setOfflineOn(null);
    try {
      await chunk();
      return true;
    } catch (e) {
      console.warn('Could not fetch the triage.', e);
      setOfflineOn(screen.name);
      return false;
    }
  };
  // Settings reads Ollama's model list to say which provider notice applies; one function for as long as the setup calls are the same.
  const listOllamaForSettings = useCallback(() => (deps ?? defaultSetupDeps()).listOllamaModels(), [deps]);
  const [sessionStage, setSessionStage] = useState<Stage | null>(null);
  // Whether a provider is ready to use; Home offers setup when it is not.
  const [providerReady, setProviderReady] = useState<boolean | null>(null);
  // Bumped when a draft session finishes saving, so a Home the learner reached meanwhile reads it and offers it.
  const [homeRead, setHomeRead] = useState(0);
  // An older copy of the app open in another tab holds the store at its version: say so until it lets go (M10).
  const [storeBlocked, setStoreBlocked] = useState(false);
  // Bumped when an import or an erase replaced the stored settings, so the header reads its look again.
  const [shellRead, setShellRead] = useState(0);
  useEffect(() => {
    if (!store) openStore(() => setStoreBlocked(true)).then(setStore);
  }, [store]);

  /**
   * The setup screen. When Anthropic is saved but its key is gone, it says so and opens with the
   * saved model chosen, so only the key is asked for again.
   * On the web with a key stored on this device (M4 Task 4b), KEY_AGAIN ("kept in memory only") would not be true: the passphrase
   * step comes first (`askStored`), or, for Settings' Change provider, setup opens with no such line.
   */
  const setupFirst = async (s: Store, back: Screen | null, wanted?: Wanted, askStored = true): Promise<Screen> => {
    const settings = await s.getSettings().catch(() => null);
    if (settings?.provider !== 'anthropic') return { name: 'setup', back, wanted };
    const preset: AnthropicPreset | undefined = settings.model ? { provider: 'anthropic', model: settings.model } : undefined;
    if (!isDesktop() && hasStoredKey()) {
      const setup = { name: 'setup', back, wanted, preset } as const;
      return askStored ? { name: 'storedKey', setup } : setup;
    }
    // In the Mac app the key is in the Keychain: it is not there (M122), or the Keychain would not give it (M102).
    const note = !isDesktop() ? KEY_AGAIN : (await keyState('anthropic')) === 'missing' ? KEY_MAC_MISSING : KEY_MAC_READ_FAILED;
    return { name: 'setup', back, wanted, note, preset };
  };

  /** Where the app opens: the first unfinished first-run step, else Home (or setup if the provider is not usable). */
  const route = async (s: Store): Promise<Screen> => {
    try {
      const settings = await s.getSettings();
      // Welcome is passed once any agreement is stored, to this version or an earlier one: a learner asked again after a change of
      // terms (the agreement, in front of this route) goes on where they were. Before first run, Welcome follows the agreement.
      if (!settings.termsAccepted) return { name: 'welcome' };
      if (!settings.startingPoint) return { name: 'starting' };
      if (!settings.sampleDone) return { name: 'sample' };
      if (!settings.provider) return { name: 'setup', back: null };
      if (!(await providerFor(s))) return await setupFirst(s, { name: 'home' });
      return { name: 'home' };
    } catch (e) {
      console.warn('Could not read saved settings.', e);
      return { name: 'broken' };
    }
  };

  useEffect(() => {
    if (!store) return;
    void readAgreement(store);
    if (!aboutAtLoad && !legalAtLoad && !opensOn) route(store).then(setScreen);
    // route depends only on the store and the injected provider lookup
  }, [store]);

  useEffect(() => {
    if (!store || screen.name !== 'home') return;
    let live = true;
    setProviderReady(null);
    providerFor(store)
      .then((p) => live && setProviderReady(p !== null))
      .catch(() => live && setProviderReady(false));
    return () => {
      live = false;
    };
    // providerFor is injected once; a new screen is what calls for a fresh look.
  }, [store, screen]);

  if (!store && storeBlocked) {
    return (
      <section className="mx-auto max-w-xl px-4 py-12" style={{ fontFamily: 'var(--font-ui)' }}>
        <p role="alert">{STORE_BLOCKED_LINE}</p>
      </section>
    );
  }
  if (!store || screen.name === 'loading') return null;

  // The agreement (M4 Task 7): until this device holds an agreement to the terms as they now stand, no screen but one to read is
  // drawn. The agreement alone is, in the shell (for the look), with nothing in the header to press but the look, which it covers.
  if (agreed !== true && !readableBeforeAgreeing(screen)) {
    if (agreed === null) return null;
    const agree = async () => {
      try {
        await store.saveSettings({ termsAccepted: { version: TERMS_VERSION, at: new Date().toISOString() } });
      } catch (e) {
        // As FabledKindred's: the app can be used now, and it asks again next time.
        console.warn('Could not save that you agreed to the terms; you will be asked again next time.', e);
      }
      setAgreed(true);
    };
    return (
      <Shell store={store} reread={shellRead}>
        <Agreement onAgree={() => void agree()} />
      </Shell>
    );
  }

  const toSession = (id: string, provider: Provider, triage?: string) => {
    setSessionStage(null);
    setScreen({ name: 'session', id, provider, key: ++opened.current, ...(triage !== undefined ? { triage } : {}) });
  };
  /** The session, in Frame on a written scenario's situation while its questions are written. Its id is drawn here. */
  const toDraft = (start: DraftStart, provider: Provider) => {
    setSessionStage(null);
    setScreen({ name: 'session', id: crypto.randomUUID(), provider, key: ++opened.current, draft: start, stillDraft: true });
  };
  /** The draft session's save began (or failed): the same screen, so not a change of screen. */
  const draftChanged = (key: number, stillDraft: boolean) =>
    setScreenNow((s) => (s.name === 'session' && s.key === key ? { ...s, stillDraft } : s));

  /**
   * Start or resume a session, opening setup first when no provider is usable. Resolves false
   * when it could not, so Home can say so.
   */
  const open = async (wanted: Wanted): Promise<boolean> => {
    // A start belongs to the screen it began on: if the learner has left it, it stops, creates nothing and changes
    // nothing. It resolves true ("nothing to report"): false is the failure line, and the learner abandoned this one.
    // Left as it is: the session write cannot be cancelled, so if the learner leaves during it and starts the same
    // seed again from Home, the two starts overlap and leave two unfinished sessions on one scenario, both resumable
    // (the store has no delete until a later task).
    const at = epoch.current;
    const left = () => epoch.current !== at;
    try {
      const provider = await providerFor(store);
      if (left()) return true;
      if (!provider) {
        const next = await setupFirst(store, { name: 'home' }, wanted);
        if (left()) return true;
        setScreen(next);
        return true;
      }
      if (wanted.kind === 'resume') {
        toSession(wanted.id, provider, wanted.triage);
        return true;
      }
      if (wanted.kind === 'triage') {
        const fetched = await fetchedTriage(wanted.id === undefined ? triageChunk.start : triageChunk.flow);
        if (left()) return true;
        if (!fetched) return true;
        setScreen(wanted.id === undefined ? { name: 'triageStart', provider } : { name: 'triage', id: wanted.id, provider, key: ++opened.current });
        return true;
      }
      const { plan } = wanted;
      if (plan.source === 'generate') {
        setScreen({ name: 'writing', plan, provider, key: ++opened.current });
        return true;
      }
      const { level } = await store.getSettings();
      if (left()) return true;
      const id = await createSession(store, catalog.scenario(plan.scenarioId), level, plan.targets);
      if (left()) return true;
      toSession(id, provider);
      return true;
    } catch (e) {
      console.warn('Could not start the session.', e);
      // A failed start the learner already left has nothing to report either: false would pull them back.
      return left();
    }
  };

  /**
   * Do a reviewed scenario again, from the writing screen's failure: an unfinished session on it is resumed (as
   * Home's door does), else a new one starts. If neither can be done, Home is where the learner can try again.
   */
  const seedAgain = async (scenarioId: string) => {
    const at = epoch.current;
    const open_ = await store.unfinishedSessions<SessionState>().catch(() => [] as SessionState[]);
    if (epoch.current !== at) return; // the learner went back to Home meanwhile
    const resumable = open_.find((s) => s.scenarioId === scenarioId && !s.cannotOpen);
    const wanted: Wanted = resumable ? { kind: 'resume', id: resumable.id } : { kind: 'plan', plan: seedPlanOf(catalog.scenario(scenarioId)) };
    if (!(await open(wanted))) setScreen({ name: 'home' });
  };

  /**
   * The paste step for the learner's own scenario on `provider`, holding `raw` and no confirmed text, so nothing is sent
   * until the learner presses Send and confirms the notice. Whether an Ollama model is local or cloud is read from Ollama's own tag
   * list, which sends none of the learner's text.
   */
  const pasteOn = async (provider: Provider, raw = ''): Promise<Screen> => {
    let remote: boolean | null = null;
    if (provider.id === 'ollama') {
      const listed = await (deps ?? defaultSetupDeps()).listOllamaModels().catch(() => null);
      const found = listed?.ok ? listed.value.find((m) => m.id === provider.model) : undefined;
      remote = found ? found.remote === true : null;
    }
    return { name: 'own', step: 'paste', raw, provider, remote, key: ++opened.current };
  };

  /**
   * Home's second door: the paste screen, once a provider is ready. Tied to Home, as a start is (see `open`): if the
   * learner has left it meanwhile, nothing changes, and it resolves true (nothing to report).
   */
  const bringOwn = async (): Promise<boolean> => {
    const at = epoch.current;
    const left = () => epoch.current !== at;
    try {
      const provider = await providerFor(store);
      if (left()) return true;
      if (!provider) {
        const next = await setupFirst(store, { name: 'home' });
        if (left()) return true;
        setScreen(next);
        return true;
      }
      const next = await pasteOn(provider);
      if (left()) return true;
      setScreen(next);
      return true;
    } catch (e) {
      console.warn('Could not open the page for your own scenario.', e);
      return left();
    }
  };

  /**
   * Draft triage: Home's third door (the start screen) and a triage's Continue, each on the provider in use, or setup first when none
   * is usable. Tied to Home, as a start is (see `open`): if the learner has left it meanwhile, nothing changes, and it resolves true.
   */
  const toTriage = async (next: (provider: Provider) => Screen, wanted: Wanted, chunk?: (() => Promise<unknown>) | null): Promise<boolean> => {
    // A new press clears the last line at once, before anything is awaited.
    setOfflineOn(null);
    const at = epoch.current;
    const left = () => epoch.current !== at;
    try {
      const provider = await providerFor(store);
      if (left()) return true;
      if (!provider) {
        // Setup's Cancel goes Home; once done, it goes on to the triage asked for (Task 16 M4, fixed in Task 21).
        const setup = await setupFirst(store, { name: 'home' }, wanted);
        if (left()) return true;
        setScreen(setup);
        return true;
      }
      const fetched = await fetchedTriage(chunk);
      if (left()) return true;
      // Offline: the learner stays where they are, with the offline line; nothing failed that trying again online cannot mend.
      if (!fetched) return true;
      setScreen(next(provider));
      return true;
    } catch (e) {
      console.warn('Could not open the triage.', e);
      return left();
    }
  };
  const startTriage = () => toTriage((provider) => ({ name: 'triageStart', provider }), { kind: 'triage' }, triageChunk.start);
  const openTriage = (id: string) => toTriage((provider) => ({ name: 'triage', id, provider, key: ++opened.current }), { kind: 'triage', id }, triageChunk.flow);
  /** Draft triage is offered when this build holds it and the features turn it on. */
  const triageOn = features.triage && TRIAGE_BUILT;

  /**
   * Home's Open on an own scenario: the stored scenario, its newest finished session, the cards and the habit records,
   * read and held, then the read-only view. It never asks for a provider and writes nothing (sessionContent only reads).
   * Cards that cannot be loaded, or no longer fit, give `content: null` and the view says so itself. A scenario or
   * session that is gone, or cannot be read, leaves Home as it is, read again, with no row for it and no line.
   * Tied to the screen it began on, as a start is (see `open`).
   */
  const openOwn = async (scenarioId: string) => {
    const at = epoch.current;
    try {
      const [raw, done, records, all] = await Promise.all([
        store.getScenario<unknown>(scenarioId),
        store.finishedSessions<SessionState>(),
        store.getHabits<HabitRecord>(),
        store.allScenarios<{ id?: unknown; title?: unknown; source?: unknown }>(),
      ]);
      const parsed = ScenarioSchema.safeParse(raw);
      const session = done
        .filter((s) => s.scenarioId === scenarioId)
        .reduce<SessionState | undefined>((newest, s) => (!newest || s.updatedAt >= newest.updatedAt ? s : newest), undefined);
      if (!parsed.success || parsed.data.source !== 'own' || !parsed.data.own || !session) {
        if (epoch.current === at) setHomeRead((n) => n + 1);
        return;
      }
      // The cards kept beside the session, where they are this build's: the view then opens with no network.
      await adoptKept(store, catalog, session.id);
      const resolved = await sessionContent(catalog, store, scenarioId).catch(() => null);
      if (epoch.current !== at) return;
      setScreen({
        name: 'ownFinished',
        scenario: parsed.data,
        session,
        content: resolved?.kind === 'ready' ? resolved.content : null,
        records,
        own: ownRows(all),
      });
    } catch (e) {
      console.warn('Could not open the finished session.', e);
      if (epoch.current === at) setHomeRead((n) => n + 1);
    }
  };

  /**
   * A finished session opened to read, from Past sessions or a map's evidence row (`back`, which Back returns to): the stored session,
   * its scenario, the cards and the habit records, read and held, then the read-only view. On the learner's own scenario, its own view
   * (OwnFinished, unchanged); on any other, FinishedSession. It never asks for a provider and writes nothing: adoptKept and
   * sessionContent only read, and the cards kept beside the session (Q2) let it open with no network. Cards that cannot be loaded, or
   * no longer fit, give `content: null`, and the view says so itself. A session that is gone or not finished, or whose scenario cannot
   * be had at all, opens nothing: Home is read again, the map stays as it is. Resolves whether a view was opened. Tied to the screen
   * it began on, as a start is (see `open`).
   */
  const openFinished = async (sessionId: string, back: Screen): Promise<boolean> => {
    const at = epoch.current;
    // As `open`: a learner who has left the screen meanwhile is not pulled back, so that resolves true (nothing to report).
    const nothing = () => {
      if (epoch.current !== at) return true;
      if (back.name === 'home') setHomeRead((n) => n + 1);
      return false;
    };
    try {
      const session = await store.getSession<SessionState>(sessionId);
      if (!session || session.stage !== 'done') return nothing();
      const [raw, records, all] = await Promise.all([
        store.getScenario<unknown>(session.scenarioId),
        store.getHabits<HabitRecord>(),
        store.allScenarios<{ id?: unknown; title?: unknown; source?: unknown }>(),
      ]);
      let bundled: Scenario | null = null;
      try {
        bundled = catalog.scenario(session.scenarioId);
      } catch {
        bundled = null;
      }
      const parsed = ScenarioSchema.safeParse(raw);
      const stored = parsed.success ? parsed.data : null;
      // The cards kept beside the session, where they are this build's: the view then opens with no network.
      await adoptKept(store, catalog, session.id);
      const resolved = await sessionContent(catalog, store, session.scenarioId).catch(() => null);
      const content = resolved?.kind === 'ready' ? resolved.content : null;
      if (epoch.current !== at) return true;
      // Back returns where the learner came from: from Home, to the row that opened it.
      const to: Screen = back.name === 'home' && !back.focusOn ? { name: 'home', focusOn: { to: 'past', id: session.id } } : back;
      if (!bundled && stored?.source === 'own' && stored.own) {
        setScreen({ name: 'ownFinished', scenario: stored, session, content, records, own: ownRows(all), back: to });
        return true;
      }
      // The scenario as the session's content has it (each statement as the build has it now); else as stored or bundled.
      const scenario = resolved?.kind === 'ready' ? resolved.scenario : (bundled ?? stored);
      if (!scenario) return nothing();
      setScreen({
        name: 'finished',
        scenario,
        session,
        content,
        cardsGone: cardsGoneOf(resolved),
        records,
        // As OwnFinished's sessions show it: from the catalog, whether or not the cards could be had.
        standing: standingLineFor(catalog.allReviewed()),
        back: to,
      });
      return true;
    } catch (e) {
      console.warn('Could not open the finished session.', e);
      return nothing();
    }
  };

  /** Home's Choose a provider: setup, unless the learner has left Home while it was being prepared. */
  const chooseProvider = async () => {
    const at = epoch.current;
    const next = await setupFirst(store, { name: 'home' });
    if (epoch.current !== at) return;
    setScreen(next);
  };

  /**
   * A panel's Teach it back: the teach-back screen on the provider in use, or setup first when none is usable, as Home's doors do
   * (setup comes back to the map). Tied to the map, as a start is (see `open`): if the learner has left it meanwhile, nothing changes.
   */
  const teachBack = async (habit: string, back: Screen) => {
    const at = epoch.current;
    try {
      const provider = await providerFor(store);
      if (epoch.current !== at) return;
      if (!provider) {
        const next = await setupFirst(store, back);
        if (epoch.current !== at) return;
        return setScreen(next);
      }
      setScreen({ name: 'teachBack', habit, provider, back, key: ++opened.current });
    } catch (e) {
      // The provider is read from the saved settings: as when setup's return cannot read them, the app says so (SETTINGS_UNREADABLE).
      console.warn('Could not read saved settings.', e);
      if (epoch.current === at) setScreen({ name: 'broken' });
    }
  };
  /**
   * The map's Back (`mapLeave`). Opened from Reflect (no screen opens it so now: M49 there is plain text, I2), it resumes that
   * session through the resume path, read from the store
   * again; opened from a finished view, it opens that finished view again, read from the store, with the Back it had. Home if
   * either fails. Otherwise `mapBack`'s screen.
   */
  const leaveMap = async (s: Extract<Screen, { name: 'map' }>) => {
    const leave = mapLeave(s);
    if (leave.kind === 'resume') {
      if (!(await open({ kind: 'resume', id: leave.id }))) setScreen({ name: 'home' });
      return;
    }
    if (leave.kind === 'finished') {
      if (!(await openFinished(leave.id, leave.back))) setScreen({ name: 'home' });
      return;
    }
    if (leave.kind === 'replay' || leave.kind === 'explain') return setScreen(leave.screen);
    setScreen(mapBack(s.from, s.opener));
  };
  /** The replay's Back: to a session through a resume (read from the store again, as Settings' Back does); else the screen it came from. */
  const leaveReplay = async (s: Extract<Screen, { name: 'replay' }>) => {
    if (s.back.name === 'session') {
      if (!(await open({ kind: 'resume', id: s.back.id, triage: s.back.triage }))) setScreen({ name: 'home' });
      return;
    }
    setScreen(s.back);
  };
  /**
   * The explainer, opened from `from`: where the learner's own evidence is shown (Home, Settings), the newest finished session (by the
   * time it finished, two at once by id, as Past sessions orders them), written or own, with its scenario (as the build has it, else
   * as stored). None, or a scenario that cannot be read: no session, and the replay says what it will show; never an error. It reads
   * only: no card, no provider. Tied to the screen it began on, as a start is (see `open`).
   */
  const toExplain = async (from: ExplainFrom, back?: Screen) => {
    const at = epoch.current;
    const newest = async (): Promise<{ scenario: Scenario; state: SessionState } | undefined> => {
      if (!store || !showsRecords(from)) return undefined;
      const [state] = newestFirst(await store.finishedSessions<SessionState>());
      if (!state) return undefined;
      let scenario: Scenario | null = null;
      try {
        scenario = catalog.scenario(state.scenarioId) ?? null;
      } catch {
        scenario = null;
      }
      if (!scenario) {
        const parsed = ScenarioSchema.safeParse(await store.getScenario<unknown>(state.scenarioId));
        scenario = parsed.success ? parsed.data : null;
      }
      return scenario ? { scenario, state } : undefined;
    };
    const session = await newest().catch((e: unknown) => {
      console.warn('Could not read the newest finished session for the explainer.', e);
      return undefined;
    });
    if (epoch.current !== at) return;
    setScreen({ name: 'explain', from, ...(back ? { back } : {}), ...(session ? { session } : {}) });
  };
  /**
   * Back from the about page (or, M4 Task 7, the terms or the privacy notice) opened at load: the address loses its hash, then the route the app would have opened (Welcome before
   * first run, Home after, setup where the provider is not usable). Tied to the about page, as a start is (see `open`).
   */
  const leaveAbout = async () => {
    forgetAboutHash();
    const at = epoch.current;
    const next = await route(store);
    if (epoch.current !== at) return;
    setScreen(next);
  };
  /** M54 on a screen: the replay of its session, with Back to that screen. */
  const toReplay = (scenario: Scenario, session: SessionState, back: Screen) => setScreen({ name: 'replay', scenario, session, back });
  /** Teach-back's way back: the map it came from, at the habit, read again; any other screen as it was. */
  const fromTeachBack = (s: Extract<Screen, { name: 'teachBack' }>): Screen => (s.back.name === 'map' ? { ...s.back, focus: s.habit } : s.back);

  const afterSetup = async (s: Extract<Screen, { name: 'setup' }>) => {
    // Tied to the setup screen, as a start is (see `open`): if the learner left it meanwhile (Cancel), nothing changes.
    const at = epoch.current;
    let provider: Provider | null;
    try {
      provider = await providerFor(store);
    } catch (e) {
      console.warn('Could not read saved settings.', e);
      if (epoch.current !== at) return;
      return setScreen({ name: 'broken' });
    }
    if (epoch.current !== at) return;
    // Back to Settings, naming the provider now in use.
    if (s.back?.name === 'settings') return setScreen({ ...s.back, provider });
    if (provider && s.wanted) {
      // If the start fails, Home is where the learner can try again.
      if (!(await open(s.wanted))) setScreen({ name: 'home' });
      return;
    }
    if (provider && s.back?.name === 'session') return toSession(s.back.id, provider, s.back.triage);
    // Back to the triage, or its start, on the provider just saved: a triage opens afresh, and shows its notice again if it changed.
    if (s.back?.name === 'triage') return setScreen(provider ? { ...s.back, provider, key: ++opened.current } : { name: 'home' });
    if (s.back?.name === 'triageStart') return setScreen(provider ? { ...s.back, provider } : { name: 'home' });
    // Back to teach-back on the provider just saved (it opens afresh: nothing of it was stored); with none, to the map.
    if (s.back?.name === 'teachBack') return setScreen(provider ? { ...s.back, provider, key: ++opened.current } : fromTeachBack(s.back));
    if (s.back?.name === 'own') {
      // Back to the learner's text, on the provider just saved, with its own notice and destination line.
      if (!provider) return setScreen({ name: 'home' });
      const next = await pasteOn(provider, s.back.raw);
      if (epoch.current !== at) return;
      return setScreen(next);
    }
    setScreen(s.back && s.back.name !== 'session' ? s.back : { name: 'home' });
  };

  /** The own screen with what was last typed on its paste step, if that is the step showing; otherwise as it is. */
  const withTyped = (s: OwnScreen): OwnScreen => {
    const typed = s.step === 'paste' ? typedOn(s.key) : null;
    return typed ? { ...s, raw: typed.raw } : s;
  };
  /** Back to the paste step with the learner's text, and nothing confirmed, read or loaded kept. */
  const toPaste = ({ name, raw, provider, remote, key }: OwnScreen): OwnScreen => ({ name, step: 'paste', raw, provider, remote, key });
  const inApp =
    screen.name === 'home' ||
    screen.name === 'session' ||
    screen.name === 'writing' ||
    screen.name === 'own' ||
    screen.name === 'settings' ||
    screen.name === 'teachBack' ||
    screen.name === 'triageStart' ||
    screen.name === 'triage';

  /**
   * Settings, over the screen it is opened from, naming the provider in use now. Tied to that screen, as a start is (see
   * `open`). Offered where leaving loses nothing: Home, the finished view, and a session whose work is kept.
   */
  const openSettings = async () => {
    if (settingsWaits) return;
    const at = epoch.current;
    const back = screen;
    const provider = await providerFor(store).catch(() => null);
    if (epoch.current !== at) return;
    setScreen({ name: 'settings', back, provider });
  };
  const settingsOffered =
    screen.name === 'home' || screen.name === 'ownFinished' || screen.name === 'finished' || screen.name === 'session' || screen.name === 'triage';
  // A session still on its draft: leaving it would drop the scenario being written, so Settings waits (shown, not usable).
  const settingsWaits = screen.name === 'session' && screen.draft !== undefined && screen.stillDraft === true;
  /**
   * Back from Settings: to a session through a resume, so it is read from the store again and its next call uses the
   * provider now chosen (it keeps the level it began at); after an import, Home; otherwise the screen it was opened from.
   */
  const leaveSettings = async (s: Extract<Screen, { name: 'settings' }>) => {
    if (s.imported || s.ownDeleted || s.back.name === 'home') return setScreen({ name: 'home' });
    if (s.back.name === 'session') {
      if (!(await open({ kind: 'resume', id: s.back.id, triage: s.back.triage }))) setScreen({ name: 'home' });
      return;
    }
    // A triage opens afresh on the provider now chosen (a change of model there shows its notice again); none usable, setup first.
    if (s.back.name === 'triage') {
      if (!(await openTriage(s.back.id))) setScreen({ name: 'home' });
      return;
    }
    setScreen(s.back);
  };
  /**
   * Settings as the way back from a screen it opened (setup, the legal pages, the explainer). "Imported." was said where the import
   * was done and is not said again on return; Back from Settings still goes Home, as after any import, because its own back is Home.
   */
  const settingsAsBack = (s: Extract<Screen, { name: 'settings' }>): Screen => {
    if (!s.imported) return s;
    const { imported: _said, ...rest } = s;
    return { ...rest, back: { name: 'home' } };
  };
  /** Settings' Change provider: setup, with the key asked for again when only it is missing, and back to Settings after. */
  const changeFromSettings = async (s: Extract<Screen, { name: 'settings' }>) => {
    const at = epoch.current;
    // A stored key is not asked for here: the learner chose to change the provider, and Settings has its own way in to that key.
    const next = await setupFirst(store, settingsAsBack(s), undefined, false);
    if (epoch.current !== at) return;
    setScreen(next);
  };
  /** After an import: the header reads its look again, and Settings names the provider the imported settings give. */
  const afterImport = async () => {
    setShellRead((n) => n + 1);
    // The file's settings hold its own agreement: one to another version is asked for again.
    void readAgreement(store);
    // The file holds no kept cards: each unfinished session's are rebuilt from this build's cards where they load (best effort).
    void rebuildKept(store, catalog);
    const provider = await providerFor(store).catch(() => null);
    setScreenNow((s) => (s.name === 'settings' ? { ...s, provider, imported: true } : s));
  };
  /** The stored key was opened with its passphrase (web): Settings names the provider in use now. */
  const afterKeyOpened = async () => {
    const provider = await providerFor(store).catch(() => null);
    setScreenNow((s) => (s.name === 'settings' ? { ...s, provider } : s));
  };
  // From the writing screen, setup comes back to the same plan once a provider is saved; cancelling it goes Home.
  // From the own screens, setup comes back to the paste step with the learner's text and no confirmed text,
  // so nothing is sent again until they press Send and confirm the notice (a reading in flight is aborted as its screen goes).
  // From a session still on its draft, the same as from the writing screen: leaving it stores nothing. From the
  // moment its save begins it is an ordinary session: setup comes back to it, read from the store.
  const changeProvider = () =>
    setScreen(
      screen.name === 'writing'
        ? { name: 'setup', back: { name: 'home' }, wanted: { kind: 'plan', plan: screen.plan } }
        : screen.name === 'session' && screen.draft && screen.stillDraft
          ? { name: 'setup', back: { name: 'home' }, wanted: { kind: 'plan', plan: screen.draft.plan } }
        : screen.name === 'session'
          ? { name: 'setup', back: { name: 'session', id: screen.id, provider: screen.provider, key: screen.key, triage: screen.triage } }
        : screen.name === 'own'
          ? { name: 'setup', back: toPaste(withTyped(screen)) }
        : screen.name === 'teachBack'
          ? // The explanation as typed comes back with it (held in memory, never stored); nothing else of the screen was kept.
            { name: 'setup', back: { ...screen, raw: typedOn(screen.key)?.raw ?? screen.raw } }
        : screen.name === 'triage' || screen.name === 'triageStart'
          ? // Back to it on the provider saved (afterSetup): the triage is kept as it goes, and its notice shows again if it changed.
            { name: 'setup', back: screen }
          : // Home comes back as an ordinary visit: not still the one shown straight after a delete (afterDelete), and with no
            // focus target from then.
            { name: 'setup', back: screen.name === 'home' ? { name: 'home' } : screen },
    );
  const coachIds =
    screen.name === 'sample' ? SAMPLE_COACH_IDS : screen.name === 'session' && sessionStage === 'analyse' ? ANALYSE_COACH_IDS : null;
  const onHelp = coachIds
    ? () => reopenCoachMarks(store, coachIds).catch((e: unknown) => console.warn('Could not bring the hints back.', e))
    : undefined;

  return (
    <OfflineContext.Provider value={offlineOn === screen.name ? TRIAGE_OFFLINE : ''}>
    <Shell
      store={store}
      onHelp={onHelp}
      // On Settings the header's Change provider is the Mentor section's: one path, with the key asked for again when only it is missing.
      onChangeProvider={screen.name === 'settings' ? () => void changeFromSettings(screen) : inApp ? changeProvider : undefined}
      onSettings={settingsOffered ? () => void openSettings() : undefined}
      settingsDisabled={settingsWaits}
      reread={shellRead}
      confirmChange={screen.name === 'session' && screen.draft && screen.stillDraft ? CHANGE_PROVIDER_FROM_DRAFT : undefined}
    >
      {screen.name === 'settings' && (
        <>
        <SettingsScreen
          store={store}
          provider={screen.provider}
          onChangeProvider={() => void changeFromSettings(screen)}
          onErased={() => {
            setShellRead((n) => n + 1);
            // The agreement went with everything else: it is asked for again, in front of Welcome.
            setAgreed(false);
            setScreen({ name: 'welcome' });
          }}
          onLegal={(doc) => setScreen({ name: 'legal', doc, back: settingsAsBack(screen) })}
          onBack={() => void leaveSettings(screen)}
          onImported={() => void afterImport()}
          // An import whose file holds no agreement to these terms puts the agreement in front (M4 Task 7); agreed, Settings opens
          // afresh and still says the import was done.
          imported={screen.imported === true}
          onOwnDeleted={() => setScreenNow((s) => (s.name === 'settings' ? { ...s, ownDeleted: true } : s))}
          // Web: the stored key was opened in this tab (M4 Task 4b), so Settings names the provider that key makes usable.
          onKeyOpened={() => void afterKeyOpened()}
          // X31: the explainer, whose Back is Settings as it is now.
          onExplain={() => void toExplain('settings', settingsAsBack(screen))}
          listOllamaModels={listOllamaForSettings}
          // Where the triage is on, the export holds uploaded documents and their triages, and Settings says so (the lead's ruling on A8).
          exportHoldsTriages={triageOn}
        />
        </>
      )}
      {screen.name === 'broken' && (
        <section className="mx-auto max-w-xl px-4 py-12" style={{ fontFamily: 'var(--font-ui)' }}>
          <FocusHeading className="mb-3 text-2xl">The app could not start</FocusHeading>
          <p role="alert" className="mb-4">
            {SETTINGS_UNREADABLE}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className={`rounded px-4 py-2 ${FOCUS}`}
            style={{ border: '1px solid var(--line)', color: 'var(--accent)', background: 'var(--sheet)' }}
          >
            Reload
          </button>
        </section>
      )}
      {screen.name === 'welcome' && (
        <Welcome
          onStart={() => setScreen({ name: 'starting' })}
          onExplain={() => void toExplain('welcome')}
          onLegal={(doc) => setScreen({ name: 'legal', doc, back: { name: 'welcome' } })}
        />
      )}
      {screen.name === 'legal' &&
        (() => {
          // Back: the screen it was opened from; opened by the address at load, the app's own route (as the about page's Back).
          const back = () => (screen.back ? setScreen(screen.back) : void leaveAbout());
          return screen.doc === 'terms' ? <TermsPage onBack={back} /> : screen.doc === 'privacy' ? <PrivacyPage onBack={back} /> : <NoticesPage onBack={back} />;
        })()}
      {screen.name === 'explain' && (
        <HowBuilt
          store={store}
          catalog={catalog}
          from={screen.from}
          session={screen.session}
          // The about page opened at load has no screen behind it: its Back is the app's own route.
          onBack={() => (screen.from === 'about' && !screen.back ? void leaveAbout() : setScreen(explainBack(screen)))}
          // A place chosen on its map or its replay opens the map screen at it; the map's Back comes back here, as it was.
          returnTo={screen.returnTo}
          onOpenHabit={(id, section, via) =>
            setScreen({ name: 'map', from: { name: 'explain' }, focus: id, explainBack: { ...screen, returnTo: { section, id, via } } })
          }
        />
      )}
      {screen.name === 'starting' && <StartingPoint store={store} onDone={() => setScreen({ name: 'sample' })} />}
      {screen.name === 'sample' && (
        <SampleSession
          store={store}
          scenario={sample}
          card={catalog.sampleContent().habit(sample.points[sample.sample!.point].habit)}
          onDone={() => route(store).then(setScreen)}
        />
      )}
      {screen.name === 'setup' && (
        <>
          {screen.note && (
            <p role="status" className="mx-auto max-w-xl px-4 pt-8" style={{ fontFamily: 'var(--font-ui)' }}>
              {screen.note}
            </p>
          )}
          <ProviderSetup
            store={store}
            deps={deps}
            preset={screen.preset}
            onDone={() => afterSetup(screen)}
            onCancel={screen.back ? () => setScreen(screen.back!) : undefined}
            onLater={screen.back ? undefined : () => setScreen({ name: 'home' })}
          />
        </>
      )}
      {screen.name === 'storedKey' && (
        // Web only: a new tab with a key stored. Opened, the app goes on as setup would once done; forgotten, setup asks for the key,
        // whose line is true now nothing is stored. Cancel, where setup would offer it, goes where setup's Cancel goes.
        <section className="mx-auto max-w-xl px-4 py-12" style={{ fontFamily: 'var(--font-ui)' }}>
          <FocusHeading className="mb-4 text-2xl">{STORED_KEY_STEP}</FocusHeading>
          <OpenStoredKey onOpened={() => void afterSetup(screen.setup)} onForgotten={() => setScreen({ ...screen.setup, note: KEY_AGAIN })}>
            {screen.setup.back && (
              <button
                type="button"
                onClick={() => setScreen(screen.setup.back!)}
                className={`rounded px-4 py-2 ${FOCUS}`}
                style={{ border: '1px solid var(--line)', color: 'var(--accent)', background: 'var(--sheet)' }}
              >
                Cancel
              </button>
            )}
          </OpenStoredKey>
        </section>
      )}
      {screen.name === 'home' && (
        <Home
          store={store}
          catalog={catalog}
          onStart={(plan) => open({ kind: 'plan', plan })}
          onResume={(id) => open({ kind: 'resume', id })}
          onBringOwn={bringOwn}
          needsProvider={providerReady === false}
          onChooseProvider={chooseProvider}
          reread={homeRead}
          onOpenOwn={(id) => void openOwn(id)}
          focusOn={screen.focusOn}
          afterDelete={screen.afterDelete === true}
          onOpenMap={(focus) =>
            setScreen({ name: 'map', from: { name: 'home' }, focus, opener: focus === undefined ? { to: 'map' } : { to: 'chip', id: focus } })
          }
          onOpenSession={(id) => void openFinished(id, { name: 'home' })}
          onExplain={() => void toExplain('home')}
          {...(triageOn && exportTriageOf && deleteTriageLineOf
            ? {
                onTriage: startTriage,
                onOpenTriage: (id: string) => openTriage(id),
                onExportTriage: (id: string) => exportTriageOf(store, id),
                triageDeleteLine: deleteTriageLineOf,
                triageRemoved: screen.triageRemoved,
              }
            : {})}
        />
      )}
      {screen.name === 'triageStart' && TriageStart && (
        <>
        <Suspense fallback={null}>
          <TriageStart
            store={store}
            provider={screen.provider}
            onStarted={async (id) => {
              const at = epoch.current;
              const fetched = await fetchedTriage(triageChunk.flow);
              if (epoch.current !== at || !fetched) return;
              setScreen({ name: 'triage', id, provider: screen.provider, key: ++opened.current, fresh: true });
            }}
            onCancel={() => setScreen({ name: 'home' })}
          />
        </Suspense>
        </>
      )}
      {screen.name === 'triage' && TriageScreen && (
        <Suspense fallback={null}>
          <TriageScreen
            key={screen.key}
            store={store}
            catalog={catalog}
            provider={screen.provider}
            triageId={screen.id}
            fresh={screen.fresh === true}
            onExit={() => {
              setHomeRead((n) => n + 1);
              setScreen({ name: 'home' });
            }}
            onRemoved={(what) => {
              setHomeRead((n) => n + 1);
              setScreen({ name: 'home', triageRemoved: what });
            }}
            // A depth session, kept: it opens as any session does, on the triage's provider, and its exit comes back here.
            onSession={(sessionId) => toSession(sessionId, screen.provider, screen.id)}
          />
        </Suspense>
      )}
      {screen.name === 'map' && (
        <MapScreen
          store={store}
          catalog={catalog}
          focus={screen.focus}
          // Opened from an explainer reached from Welcome or the about page: no evidence there, so none here (Q7).
          noEvidence={screen.explainBack !== undefined && !showsRecords(screen.explainBack.from)}
          // The screen hosts the panel; the place opened is kept as the screen's focus, so the map opens there again.
          onOpen={(id) => setScreenNow((s) => (s.name === 'map' ? { ...s, focus: id } : s))}
          // The panel opening or closing takes the offline line with it, so it is never said again in the other region.
          onPanel={() => setOfflineOn(null)}
          onBack={() => void leaveMap(screen)}
          onTeachBack={(habit) => void teachBack(habit, screen)}
          // An evidence row opens its finished session to read; its Back comes back to the map, at the place it was opened from.
          onOpenSession={(id) => void openFinished(id, screen)}
          // A triage's evidence row opens the triage (its issues list), where the triage is built in and turned on.
          onOpenTriage={triageOn ? (id) => void openTriage(id) : undefined}
        />
      )}
      {screen.name === 'finished' && (
        <FinishedSession
          scenario={screen.scenario}
          session={screen.session}
          content={screen.content}
          cardsGone={screen.cardsGone}
          records={screen.records}
          standing={screen.standing}
          onBack={() => setScreen(screen.back)}
          onReplay={() => toReplay(screen.scenario, screen.session, screen)}
          onOpenHabit={(habit) => setScreen(mapFromFinished(screen, habit))}
        />
      )}
      {screen.name === 'replay' && (
        <ReplayScreen
          scenario={screen.scenario}
          session={screen.session}
          // A place chosen on the replay opens the map at it; the map's Back comes back here.
          onOpen={(id) => setScreen({ name: 'map', from: { name: 'replay' }, focus: id, replayBack: screen })}
          onBack={() => void leaveReplay(screen)}
        />
      )}
      {screen.name === 'teachBack' && (
        <TeachBack
          key={screen.key}
          habit={screen.habit}
          catalog={catalog}
          store={store}
          provider={screen.provider}
          initial={screen.raw}
          // Held in memory under the screen's key, not in the App's state (no App update per key; see ui/own/typed.ts).
          onDraft={(raw) => keepTyped({ key: screen.key, raw })}
          onDone={() => setScreen(fromTeachBack(screen))}
        />
      )}
      {screen.name === 'ownFinished' && (
        <OwnFinished
          scenario={screen.scenario}
          session={screen.session}
          content={screen.content}
          records={screen.records}
          store={store}
          // Back returns where the learner came from; Home's own Open, when that is where it was opened.
          backLabel={screen.back && screen.back.name !== 'home' ? 'Back' : undefined}
          onBack={() => setScreen(screen.back ?? { name: 'home', focusOn: { to: 'open', id: screen.scenario.id } })}
          onDeleted={() => setScreen({ name: 'home', focusOn: focusAfterDelete(screen.own, screen.scenario.id), afterDelete: true })}
          onReplay={() => toReplay(screen.scenario, screen.session, screen)}
          onOpenHabit={(habit) => setScreen(mapFromFinished(screen, habit))}
        />
      )}
      {screen.name === 'own' && screen.step === 'paste' && (
        <OwnPaste
          key={screen.key}
          provider={screen.provider}
          remote={screen.remote}
          initial={screen.raw}
          // Only after the notice: the text as typed, kept to come back to (Not quite, Cancel) as well as sent.
          onSend={({ text }) => setScreen({ ...screen, step: 'reading', text, raw: text, read: undefined, vocabulary: undefined })}
          // What is typed but not sent is kept in memory (never stored), so a change of provider from this step comes back
          // to it (`changeProvider`). Not in the screen's state: the app is not drawn again per key.
          onDraft={({ raw }) => keepTyped({ key: screen.key, raw })}
          onCancel={() => setScreen({ name: 'home' })}
        />
      )}
      {screen.name === 'own' && screen.step === 'reading' && screen.text !== undefined && (
        // Only the confirmed text is sent, to the provider the notice named. Cancel and Not quite both go back to the paste
        // step with the learner's own text.
        <OwnRead
          provider={screen.provider}
          catalog={catalog}
          text={screen.text}
          onRight={(read, vocabulary) => setScreen({ ...screen, step: 'restated', read, vocabulary })}
          onFix={() => setScreen(toPaste(screen))}
          onCancel={() => setScreen(toPaste(screen))}
        />
      )}
      {screen.name === 'own' && screen.step === 'restated' && screen.text !== undefined && screen.read && screen.vocabulary && (
        // The session is planned from the reading and the text as sent (as typed, confirmed). Leaving before the save
        // begins aborts the call and stores nothing (the screen unmounts); from the save on, the session is kept and
        // Home is told to read again. Cancel goes back to the paste step, as the reading's does.
        <OwnPlanning
          store={store}
          catalog={catalog}
          provider={screen.provider}
          text={screen.text}
          read={screen.read}
          vocabulary={screen.vocabulary}
          onReady={(id) => toSession(id, screen.provider)}
          onCancel={() => setScreen(toPaste(screen))}
          onStored={() => setHomeRead((n) => n + 1)}
        />
      )}
      {screen.name === 'writing' && (
        <Writing
          key={screen.key}
          catalog={catalog}
          provider={screen.provider}
          plan={screen.plan}
          store={store}
          onCancel={() => setScreen({ name: 'home' })}
          onSeedAgain={seedAgain}
          onDraft={(start) => toDraft(start, screen.provider)}
        />
      )}
      {screen.name === 'session' && (
        // One waiting line from the click until the session, a notice or a refusal is drawn (Task 21, ruling R43): the gate's chunk, its
        // check and the session's first read all wait on this one line, which holds focus throughout. A session opened on a written
        // draft has its own hand-over from the writing screen, and keeps it.
        <OneWaitingLine on={screen.draft === undefined}>
          {screen.name === 'session' && DepthGate && screen.passed !== true && screen.draft === undefined && (
            // A depth session carries its triage's document text on every call: it opens only once its triage's consent names this provider
            // and model, or the learner accepts the triage's notice again (spec §4). A depth session reached any way (Home, Settings, the
            // replay, the map) is found by its triage's link, and its exit goes back to that triage. Wherever the triage is built, whether
            // or not it is turned on (ruling R37): a depth session can arrive in an imported file.
            <Suspense fallback={<WaitingForLine />}>
              <DepthGate
                key={screen.key}
                store={store}
                provider={screen.provider}
                sessionId={screen.id}
                onPass={(triage) =>
                  setScreenNow((s) =>
                    s.name === 'session' && s.key === screen.key ? { ...s, passed: true, ...(triage !== undefined ? { triage } : {}) } : s,
                  )
                }
                onBack={() => {
                  setHomeRead((n) => n + 1);
                  setScreen({ name: 'home' });
                }}
              />
            </Suspense>
          )}
          {screen.name === 'session' && !DepthGate && screen.passed !== true && screen.draft === undefined && (
            // A build without the triage (ruling R37): a session a triage links to (one that came in an imported file) is not continued,
            // since this build has neither the triage's notice nor its screens; it says so, makes no call, and goes back to Home.
            <DepthHeld
              key={screen.key}
              store={store}
              sessionId={screen.id}
              onPass={() => setScreenNow((s) => (s.name === 'session' && s.key === screen.key ? { ...s, passed: true } : s))}
              onBack={() => {
                setHomeRead((n) => n + 1);
                setScreen({ name: 'home' });
              }}
            />
          )}
          {screen.name === 'session' && (screen.passed === true || screen.draft !== undefined) && (
            <SessionView
              key={screen.key}
              store={store}
              catalog={catalog}
              provider={screen.provider}
              sessionId={screen.id}
              // A depth session goes back to its triage, opened afresh (its row reads where the session stands); any other, Home.
              onExit={() => {
                if (screen.triage === undefined) return setScreen({ name: 'home' });
                setHomeRead((n) => n + 1);
                setScreen({ name: 'triage', id: screen.triage, provider: screen.provider, key: ++opened.current });
              }}
              exitLabel={screen.triage === undefined ? undefined : BACK_TO_TRIAGE}
              onStage={setSessionStage}
              draft={screen.draft}
              onDraftChange={(still) => draftChanged(screen.key, still)}
              onStored={() => setHomeRead((n) => n + 1)}
              // Reflect's M54: the replay of this session as it stands; its Back resumes the session.
              onReplay={(scenario, state) =>
                toReplay(scenario, state, { name: 'session', id: screen.id, provider: screen.provider, key: screen.key, triage: screen.triage })
              }
            />
          )}
        </OneWaitingLine>
      )}
    </Shell>
    </OfflineContext.Provider>
  );
}
