// Reflect on a triage (draft triage, Task 19; spec §6.7): the read-back, built on the device from the record alone (`readBack`): the
// calls the learner made, where the mentor pressed with the learner's answer and whether the call stood, and what moved on the habit
// map (`triageMoves`, from the records as they stand); then Finish. No model call. The issues list and the delete stand beside it.
import { useEffect, useId, useState, type ReactNode } from 'react';
import type { Catalog } from '@/content/catalog';
import type { HabitRecord, MapMove } from '@/engine/progress';
import { readBack, triageMoves } from '@/engine/triage/evidence';
import type { DraftCall, ProductCall } from '@/engine/triage/types';
import type { Store } from '@/store/db';
import { NOT_MET_YET } from '@/ui/copy-batch-5';
import {
  DRAFT_CALLS, PRESS_REPLY_LABEL, PRODUCT_CALLS, READBACK_CALLS, READBACK_CHANGED, READBACK_KEPT, READBACK_MOVED, READBACK_PRESSED, REFLECT_HEADING,
} from '@/ui/copy-batch-13';
import { FINISH_TRIAGE, READBACK_CALL_COUNT, READBACK_MOVE, READBACK_NO_PRESS, READBACK_NOTHING_MOVED, TRIAGE_FINISHED } from '@/ui/copy-batch-14';
import { FocusHeading } from '@/ui/FocusHeading';
import { PRIMARY, PRIMARY_CLASS } from '@/ui/session/parts';
import { STATE_NAME } from '@/ui/state-names';
import { DeleteTriage } from './DeleteTriage';
import type { StepProps } from './TriageScreen';

/** What reflect reads beyond a step's props: the habit map, the habits' names, and the store its delete removes the triage from. */
export interface ReflectExtras {
  habitStore: Pick<Store, 'getHabits'>;
  names: Pick<Catalog, 'name' | 'sampleOnly'>;
  deleteStore: Parameters<typeof DeleteTriage>[0]['store'];
}

const CALL_NAMES: Readonly<Record<DraftCall | ProductCall, string>> = { ...DRAFT_CALLS, ...PRODUCT_CALLS };

/** A heading and what stands under it, as a named region. */
function Part({ heading, children }: { heading: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="mb-6">
      <h3 id={id} className="mb-2 text-lg font-semibold">
        {heading}
      </h3>
      {children}
    </section>
  );
}

/**
 * Reflect (§6.7): the calls by kind, the presses in the issues' order, and each habit the triage moved, from where it stood before the
 * triage to where it stands now, by its name (a habit with no name, or one only the sample uses, is not shown). Finish this triage marks
 * it done; a finished triage says so. The triage can be deleted from here.
 */
export function TriageReflect(props: StepProps & ReflectExtras) {
  const { triage: t, update, habitStore, names, deleteStore, onExit } = props;
  const [moves, setMoves] = useState<MapMove[] | null>(null);
  const back = readBack(t);
  const titleOf = (id: string) => t.issues.find((i) => i.id === id)?.title ?? '';

  useEffect(() => {
    let live = true;
    habitStore
      .getHabits<HabitRecord>()
      .then((records) => live && setMoves(triageMoves(records, t, (h) => names.sampleOnly(h) || names.name(h) === null)))
      .catch((e: unknown) => {
        console.warn('Could not read the habit map.', e);
        if (live) setMoves([]);
      });
    return () => {
      live = false;
    };
    // The moves as they stand when reflect opens; finishing moves nothing.
  }, [t.id]);

  const finish = () => void update((cur) => ({ ...cur, step: 'done', updatedAt: Date.now() })).catch((e: unknown) => console.warn('Could not save the triage.', e));
  const stateName = (s: MapMove['before']) => (s === null ? NOT_MET_YET : STATE_NAME[s]);

  return (
    <section style={{ fontFamily: 'var(--font-ui)' }}>
      <FocusHeading className="mb-4 text-2xl">{REFLECT_HEADING}</FocusHeading>
      <Part heading={READBACK_CALLS}>
        <ul className="grid gap-1">
          {Object.entries(back.byCall).map(([call, n]) => (
            <li key={call}>{READBACK_CALL_COUNT(CALL_NAMES[call as DraftCall | ProductCall] ?? call, n)}</li>
          ))}
        </ul>
      </Part>
      <Part heading={READBACK_PRESSED}>
        {back.pressed.length === 0 ? (
          <p>{READBACK_NO_PRESS}</p>
        ) : (
          <ul className="grid gap-3">
            {back.pressed.map((x) => (
              <li key={x.issueId} className="rounded p-3" style={{ border: '1px solid var(--line)' }}>
                <p className="font-semibold">{titleOf(x.issueId)}</p>
                <p>
                  <q>{x.question}</q>
                </p>
                {x.reply !== null && x.reply !== '' && (
                  <p className="text-sm">
                    {PRESS_REPLY_LABEL}: {x.reply}
                  </p>
                )}
                <p className="text-sm">{x.kept ? READBACK_KEPT : READBACK_CHANGED}</p>
              </li>
            ))}
          </ul>
        )}
      </Part>
      <Part heading={READBACK_MOVED}>
        {moves === null ? null : moves.length === 0 ? (
          <p>{READBACK_NOTHING_MOVED}</p>
        ) : (
          <ul className="grid gap-1">
            {moves.map((m) => (
              <li key={m.habit}>{READBACK_MOVE(names.name(m.habit) ?? m.habit, stateName(m.before), STATE_NAME[m.after])}</li>
            ))}
          </ul>
        )}
      </Part>
      {t.step === 'done' ? (
        <p role="status">{TRIAGE_FINISHED}</p>
      ) : (
        <button type="button" onClick={finish} className={PRIMARY_CLASS} style={PRIMARY}>
          {FINISH_TRIAGE}
        </button>
      )}
      <DeleteTriage triageId={t.id} store={deleteStore} onDeleted={onExit} />
    </section>
  );
}
