// The mentor's hidden reading, run in the background while the learner sweeps (draft triage, Task 17; spec §6.4). The reading is the
// model's and is never shown: it is kept on the triage only to coach.
import type { Vocabulary } from '@/engine/own/identify';
import type { Cleared } from '@/engine/triage/consent';
import { issueChunks, nextChunk, readIssuesChunk } from '@/engine/triage/issues';
import { TriageSchema, type Triage } from '@/engine/triage/types';
import type { CallResult, FailReason, Provider, Purpose } from '@/provider/types';
import type { Store } from '@/store/db';
import { added, counting } from './countCalls';

/**
 * The failures after which a chunk is passed over and recorded as skipped: the reply could not be used, was cut short or was refused,
 * which asking again later would not change. Any other failure (the network, the key, the provider, a time-out) stops the reading
 * where it is, to go on at the next arrival.
 */
const SKIPS: ReadonlySet<FailReason> = new Set(['unusable', 'truncated', 'refused']);

type ChunkResult = Awaited<ReturnType<typeof readIssuesChunk>>;

/**
 * One chunk's result folded into the triage as kept (ruling R12), in one save: its areas appended; its answers merged, the first answer
 * for a topic kept; `chunksRead` past it; the chunk recorded as skipped when it could not be read; `chunksTotal` the triage's chunks.
 */
function landed(t: Triage, index: number, r: ChunkResult & { ok: true } | null, tally: Partial<Record<Purpose, number>>): Triage {
  const h = t.hidden;
  return {
    ...t,
    hidden: {
      ...h,
      areas: r ? [...h.areas, ...r.value.areas] : h.areas,
      answered: r ? { ...r.value.answered, ...h.answered } : h.answered,
      skipped: r ? h.skipped : [...h.skipped, index],
      chunksRead: index + 1,
      chunksTotal: issueChunks(t).length,
    },
    calls: added(t.calls, tally),
    updatedAt: Date.now(),
  };
}

/**
 * The hidden reading, one chunk at a time from where it stopped (`nextChunk`), each chunk saved as soon as it is read, until every
 * chunk is past. Each chunk is read from the triage as kept and its result merged into the triage as kept after the call, so what the
 * learner saved meanwhile stays. It stops, saving nothing more and making no further call, once `signal` aborts (the learner left the
 * screen or went back to Home), and on a failure that is not the chunk's own (`SKIPS`), with the call counted. It gives how it ended:
 * 'failed' on such a failure (Task 18: the screen then says the reading stopped, with Try again), 'ended' otherwise.
 */
export async function runHidden(
  store: Pick<Store, 'getTriage' | 'saveTriage'>, provider: Provider, cleared: Cleared, triageId: string, v: Vocabulary, signal: AbortSignal,
): Promise<'ended' | 'failed'> {
  const load = async (): Promise<Triage | null> => {
    const parsed = TriageSchema.safeParse(await store.getTriage<unknown>(triageId));
    return parsed.success ? parsed.data : null;
  };
  for (;;) {
    if (signal.aborted) return 'ended';
    const t = await load();
    if (t === null || signal.aborted) return 'ended';
    const index = nextChunk(t);
    if (index === null) return 'ended';
    const tally: Partial<Record<Purpose, number>> = {};
    const r: CallResult<unknown> = await readIssuesChunk(counting(provider, tally), cleared, t, index, v, signal);
    if (signal.aborted || (!r.ok && r.reason === 'cancelled')) return 'ended';
    const now = await load();
    if (now === null || signal.aborted) return 'ended';
    // Another reading moved on meanwhile: this one stops rather than fold a chunk in twice.
    if (now.hidden.chunksRead !== index) return 'ended';
    if (r.ok) await store.saveTriage(landed(now, index, r as ChunkResult & { ok: true }, tally));
    else if (SKIPS.has(r.reason)) await store.saveTriage(landed(now, index, null, tally));
    else {
      const counted: Triage = { ...now, calls: added(now.calls, tally), updatedAt: Date.now() };
      await store.saveTriage(counted);
      return 'failed';
    }
  }
}
