// The Mac self-test drive's own steps (mac-selftest.ts), run here with the Mac's side mocked: nothing is built or launched, and no
// network or model is called. drive-ollama's first step must fail unless Ollama's model list really came back (final review I4),
// and the drive modes stay open after their line so the privacy check's lsof samples them more often (M6).
import { mockIPC } from '@tauri-apps/api/mocks';
import { GATE_NOT_SHOWN, HOLD_OPEN_MS, ollamaStep, runMacSelftest } from './mac-selftest';

const enc = new TextEncoder();
const TAGS = JSON.stringify({ models: [{ name: 'gemma:2b' }, { name: 'qwen3:14b' }] });

/** The Mac's side for one run: the mode, the steps reported, the lines said, the exit code, and native_fetch failing as the native side words it. */
function onMac(mode: string) {
  const run = { said: [] as string[], steps: [] as string[], quit: undefined as number | undefined, fetched: [] as string[] };
  mockIPC((cmd, raw) => {
    const args = raw as Record<string, unknown>;
    if (cmd === 'selftest_mode') return mode;
    if (cmd === 'selftest_say') return void run.said.push(args.line as string);
    if (cmd === 'selftest_step') return void run.steps.push(args.name as string);
    if (cmd === 'selftest_quit') return void (run.quit = args.code as number);
    if (cmd === 'native_fetch') {
      run.fetched.push((args.req as { url: string }).url);
      throw 'the request failed';
    }
    throw new Error(`unexpected command ${cmd}`);
  });
  return run;
}

/** Runs the drive until the app has quit, moving the fake clock on in steps (the IPC module loads for real on the first call). */
async function untilQuit(run: { quit: number | undefined }) {
  const done = runMacSelftest();
  for (let i = 0; run.quit === undefined && i < 400; i++) await vi.advanceTimersByTimeAsync(100);
  await done;
}

const WELCOME = 'Practice thinking through a deal, with a mentor beside you.';

/** jsdom lays nothing out, so every element is made to count as shown, as it is in the app's window. */
function laidOut() {
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
}

/** The shell's title with the terms gate in front, as App.tsx draws first run; "I agree" takes the gate away and draws Welcome. */
function firstRunWithGate() {
  document.body.innerHTML = `
    <header><h1>Technology Transactions Trainer</h1></header>
    <div data-agreement=""><div role="dialog" aria-modal="true" aria-labelledby="g1">
      <h2 id="g1">Before you begin</h2>
      <div tabindex="0">The terms.</div>
      <button type="button" id="yes">I agree</button>
      <button type="button" id="no">I do not agree</button>
    </div></div>`;
  const pressed: string[] = [];
  document.getElementById('no')!.addEventListener('click', () => pressed.push('I do not agree'));
  document.getElementById('yes')!.addEventListener('click', () => {
    pressed.push('I agree');
    document.querySelector('[data-agreement]')!.remove();
    document.body.insertAdjacentHTML('beforeend', `<main><h1>${WELCOME}</h1></main>`);
  });
  return pressed;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  const w = window as unknown as Record<string, unknown>;
  delete w.__TAURI_INTERNALS__;
  delete w.__TAURI_EVENT_PLUGIN_INTERNALS__;
});

describe("drive-ollama's model list", () => {
  test('passes only with the list back and at least one model, and says the reply size in bytes', async () => {
    await expect(ollamaStep(async () => new Response(TAGS, { status: 200 }))).resolves.toBe(`ok, 2 models, ${enc.encode(TAGS).length} bytes`);
  });

  test.each([
    ['the call fails', async () => Promise.reject(new TypeError('nativeFetch: the request failed'))],
    ['Ollama answers an error', async () => new Response('no', { status: 500 })],
    ['the reply is not a list', async () => new Response('<html></html>', { status: 200 })],
    ['the list is empty', async () => new Response(JSON.stringify({ models: [] }), { status: 200 })],
  ] as const)('fails when %s', async (_why, fetchImpl) => {
    await expect(ollamaStep(fetchImpl as unknown as typeof fetch)).rejects.toThrow(/Ollama's model list/);
  });

  test('the drive prints fail and exits 1 when the list does not come back, and goes no further', async () => {
    vi.useFakeTimers();
    const run = onMac('drive-ollama');
    const done = runMacSelftest();
    // The IPC module loads for real on the first call, so the clock is moved on in steps until the app has quit.
    for (let i = 0; run.quit === undefined && i < 100; i++) await vi.advanceTimersByTimeAsync(100);
    await done;
    expect(run.fetched).toEqual(['http://localhost:11434/api/tags']);
    expect(run.said).toHaveLength(1);
    expect(run.said[0]).toMatch(/^fail Ollama's model list did not come back/);
    expect(run.quit).toBe(1);
  });
});

describe('the terms gate on first run', () => {
  test('a build whose gate is not shown fails the drive with the named line, and the drive presses nothing', async () => {
    vi.useFakeTimers();
    laidOut();
    document.body.innerHTML = `<main><h1>${WELCOME}</h1><button type="button">Start</button></main>`;
    let started = 0;
    document.querySelector('button')!.addEventListener('click', () => started++);
    const run = onMac('drive');
    await untilQuit(run);
    expect(run.said).toEqual([`fail ${GATE_NOT_SHOWN} (screen: ${WELCOME})`]);
    expect(GATE_NOT_SHOWN).toBe('the terms gate was not shown on first run');
    expect(run.steps).toEqual(['the terms gate']);
    expect(started).toBe(0);
    expect(run.quit).toBe(1);
  });

  test('a build that draws nothing fails with the same line once the wait runs out', async () => {
    vi.useFakeTimers();
    laidOut();
    const run = onMac('drive');
    await untilQuit(run);
    expect(run.said).toEqual([`fail ${GATE_NOT_SHOWN} (screen: )`]);
    expect(run.quit).toBe(1);
  });

  test('the drive agrees through the gate\'s own "I agree", then goes on to Welcome, reporting each step', async () => {
    vi.useFakeTimers();
    laidOut();
    const pressed = firstRunWithGate();
    const run = onMac('drive');
    await untilQuit(run);
    expect(pressed).toEqual(['I agree']);
    // Welcome is reached; this page has no Start, so the drive stops there, by its own wait.
    expect(run.steps).toEqual(['the terms gate', 'press I agree', `heading ${WELCOME}`, 'press Start']);
    expect(run.said).toEqual(['fail waited 30 s for the button Start (screen: Technology Transactions Trainer)']);
  });
});

describe('how long the app stays open', () => {
  test(`a drive mode stays open ${HOLD_OPEN_MS / 1000} s after its line before it quits`, async () => {
    expect(HOLD_OPEN_MS).toBeGreaterThanOrEqual(3000);
    vi.useFakeTimers();
    const run = onMac('drive-ollama');
    const done = runMacSelftest();
    await vi.waitFor(() => expect(run.said).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(HOLD_OPEN_MS - 150);
    expect(run.quit).toBeUndefined();
    await vi.advanceTimersByTimeAsync(200);
    await done;
    expect(run.quit).toBe(1);
  });

  test('count is not held open: it quits as soon as it has said its line', async () => {
    vi.useFakeTimers();
    const run = onMac('count');
    const done = runMacSelftest();
    // No first screen here, so count fails once its wait runs out (30 s); then it quits at once.
    await vi.advanceTimersByTimeAsync(30_200);
    await done;
    expect(run.said[0]).toMatch(/^fail waited 30 s for the first screen/);
    expect(run.quit).toBe(1);
  });
});
