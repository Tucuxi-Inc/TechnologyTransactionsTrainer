// The depth gate's code is asked for when the app loads, in a build that holds the triage (ruling R47). Every session opens through
// that gate; a chunk fetched only at the click fails when the network has gone since the page loaded, and the session would not open
// (PRD §6.11, e2e-prod/offline.spec.ts). Here the gate's module is replaced by one that records when it is first evaluated, and the app
// is imported but nothing is rendered: no session has been opened, and the module must already have been asked for.
const loaded = vi.hoisted(() => ({ at: [] as string[] }));
vi.mock('@/ui/triage/DepthGate', () => {
  loaded.at.push('DepthGate');
  return { DepthGate: () => null };
});

test('importing the app, before anything is rendered or any session opened, asks for the depth gate', async () => {
  expect(loaded.at).toEqual([]);
  await import('./App');
  // The dynamic import settles on a later turn; nothing in between renders or opens a session.
  await vi.waitFor(() => expect(loaded.at).toEqual(['DepthGate']));
});
