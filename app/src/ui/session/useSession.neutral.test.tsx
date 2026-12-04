import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { act, renderHook, waitFor } from '@testing-library/react';
import { z } from 'zod';
import { catalogOf } from '@/content/catalog';
import { startSession } from '@/engine/session';
import { ScriptedProvider } from '@/provider/scripted';
import { openStore, type Store } from '@/store/db';
import { testContent } from '@/test-content';
import { useSession, type SessionApi } from './useSession';

// What makes a call count toward the struggling line: a request of the provider that carries the call's own signal. A request
// with any other signal (the draft's question writing beside Frame's calls, or a call cancelled before) does not mark it.

const content = testContent();
let store: Store;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
});
afterEach(() => vi.unstubAllGlobals());

/** A call that asks nothing itself and ends as could-not-assess, after `meanwhile` has run. */
const noRequest = (api: SessionApi, meanwhile: (signal: AbortSignal) => Promise<void>) =>
  act(() => api.call(async (before, _t, signal) => (await meanwhile(signal), { state: before, couldNotAssess: true as const })));

/** A session opened on the bundled scenario, through the hook, with a scripted provider that answers every request. */
async function opened() {
  const s = content.scenario('friday-signature');
  await store.saveSession(startSession(s, 'guided', 1, 'sess'));
  const provider = new ScriptedProvider(Array.from({ length: 6 }, () => ({ purpose: 'match_fact' as const, reply: {} })));
  const { result } = renderHook(() => useSession(store, catalogOf(content), provider, 'sess'));
  await waitFor(() => expect(result.current.state).not.toBeNull());
  return { result, provider };
}
const ask = (api: SessionApi, signal: AbortSignal) =>
  api.provider.structured({ purpose: 'match_fact', system: '', user: '', schema: z.object({}), maxTokens: 1, signal }).then(() => {});

test("a request made beside a call with a signal of its own, as the draft's question writing makes its requests, does not mark the call", async () => {
  // The draft's writing runs beside Frame's calls through the same provider (useSession `made`), each request with the signal
  // of the writing's own AbortController (useSession's draft effect), never the call's.
  const { result, provider } = await opened();
  const writing = new AbortController();
  for (let i = 0; i < 2; i++) await noRequest(result.current, () => ask(result.current, writing.signal));
  expect(provider.calls).toHaveLength(2);
  expect(result.current.struggling).toBe(false);
  // The same two calls, each making its request with its own signal, do count: the line is raised.
  for (let i = 0; i < 2; i++) await noRequest(result.current, (own) => ask(result.current, own));
  expect(result.current.struggling).toBe(true);
});

test('a request carrying a cancelled call’s signal does not mark the call after it', async () => {
  const { result, provider } = await opened();
  let old: AbortSignal | null = null;
  // A call that hangs, cancelled.
  act(() => {
    void result.current.call(async (before, _t, signal) => ((old = signal), await new Promise<never>(() => {}), { state: before }));
  });
  await waitFor(() => expect(old).not.toBeNull());
  act(() => result.current.cancel());
  expect(old!.aborted).toBe(true);
  // Two calls that ask nothing themselves; during each, a request still carrying the cancelled call's signal (as a re-ask
  // already under way when the cancel came might make).
  for (let i = 0; i < 2; i++) await noRequest(result.current, () => ask(result.current, old!));
  expect(provider.calls).toHaveLength(2);
  expect(result.current.struggling).toBe(false);
});
