// The triage screen as the app shows it (draft triage, Tasks 17 to 19): `TriageScreen` with the screens of every step after the read, and
// from the sort on the learner's issues list under the step. The app loads it as a lazy chunk, only in a build with the triage in it
// (`TRIAGE_BUILT`, App.tsx), so no screen of it reaches a release bundle. Its words do, in part: Home and the habit map's panel import
// copy batches 13 and 14 statically, so those batches' lines ship in a release's main chunk as text no screen there can reach.
import { useMemo, useRef, type ComponentProps, type ReactNode } from 'react';
import type { Catalog } from '@/content/catalog';
import type { Store } from '@/store/db';
import { ContextStep } from './ContextStep';
import { DepthStep } from './DepthStart';
import { IssuesList } from './IssuesList';
import { SortStep } from './SortStep';
import { SweepStep } from './SweepStep';
import { TriageReflect } from './TriageReflect';
import { TriageScreen, type StepProps, type StepViews } from './TriageScreen';

/** The steps after the read that have a screen and need nothing beyond a step's props; the rest are added with the app's store and catalog. */
export const TRIAGE_STEP_VIEWS: StepViews = { context: ContextStep, sweep: SweepStep };

type FlowProps = Omit<ComponentProps<typeof TriageScreen>, 'views' | 'store' | 'catalog'> & {
  /** The app's store: the triage's own, the habit map the sort and a revised call move, and the depth sessions planned and kept. */
  store: Store;
  /** The app's catalog: the sort's habits and cards, and a depth session's planning. */
  catalog: Catalog;
  /** A depth session, kept: the app opens it, and its exit comes back to this triage. */
  onSession?: (sessionId: string) => void;
};

/** One triage, step by step, with every step's screen; from the sort on, the issues list stands under the step. */
export function TriageFlow({ store, catalog, onSession, ...rest }: FlowProps) {
  // The app's way to a session, as it stands now: read through a ref, so a new function each render never makes the step views anew
  // (which would remount the step on screen and lose what the learner typed).
  const toSession = useRef(onSession);
  toSession.current = onSession;
  const views = useMemo<StepViews>(() => {
    const go = (sessionId: string) => toSession.current?.(sessionId);
    const withList = (step: ReactNode, p: StepProps) => (
      <>
        {step}
        <IssuesList triage={p.triage} store={store} />
      </>
    );
    const Sweep = (p: StepProps) => <SweepStep {...p} habitStore={store} />;
    const Sort = (p: StepProps) => withList(<SortStep {...p} selection={catalog} habitStore={store} />, p);
    const Depth = (p: StepProps) => withList(<DepthStep {...p} store={store} fullCatalog={catalog} onSession={go} />, p);
    const Reflect = (p: StepProps) => withList(<TriageReflect {...p} habitStore={store} names={catalog} deleteStore={store} />, p);
    return { ...TRIAGE_STEP_VIEWS, sweep: Sweep, sort: Sort, depth: Depth, reflect: Reflect };
  }, [store, catalog]);
  return <TriageScreen {...rest} store={store} catalog={catalog} views={views} />;
}
