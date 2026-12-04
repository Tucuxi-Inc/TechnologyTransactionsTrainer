// The end-to-end build's script choice and page hook: a spec names its script, and reads what was sent.
import { z } from 'zod';
import { DEFAULT_SCRIPT, e2eHook, e2eProvider, loadScript } from './e2e-harness';

const scripts = {
  '../../e2e/scripts/friday-signature.json': async () => [{ purpose: 'variant', reply: { note: 'friday' } }],
  '../../e2e/scripts/own-session.json': async () => [{ purpose: 'variant', reply: { note: 'own' }, gate: 'g' }],
  '../../e2e/scripts/broken.json': async () => ({ purpose: 'variant' }),
};
const ask = (p: { structured: (r: never) => Promise<unknown> }, user = 'u') =>
  p.structured({ purpose: 'variant', system: 's', user, schema: z.object({ note: z.string() }), maxTokens: 10 } as never);

test('with no script named, the first end-to-end script is used', async () => {
  expect(DEFAULT_SCRIPT).toBe('friday-signature');
  expect(await ask(await e2eProvider({}, scripts))).toEqual({ ok: true, value: { note: 'friday' } });
});

test('the script named on the page is used, read each time a provider is made', async () => {
  const w: Record<string, unknown> = { __tttE2EScript: 'friday-signature' };
  const first = await e2eProvider(w, scripts);
  w.__tttE2EScript = 'own-session';
  const second = await e2eProvider(w, scripts);
  e2eHook(w).open('g');
  expect(await ask(first)).toEqual({ ok: true, value: { note: 'friday' } });
  expect(await ask(second)).toEqual({ ok: true, value: { note: 'own' } });
});

test('a name with no script, or a script that is not a list, fails loudly', async () => {
  await expect(loadScript('friday', scripts)).rejects.toThrow('There is no end-to-end script named "friday".');
  await expect(loadScript('broken', scripts)).rejects.toThrow('is not a list of entries');
});

test("the hook holds every call of every provider of the page, in order, and opens the providers' gates", async () => {
  const w: Record<string, unknown> = { __tttE2EScript: 'own-session' };
  const a = await e2eProvider(w, scripts);
  const b = await e2eProvider(w, scripts);
  const held = ask(a, 'first');
  const alsoHeld = ask(b, 'second');
  expect(e2eHook(w).calls.map((c) => c.user)).toEqual(['first', 'second']);
  e2eHook(w).open('g');
  expect(await held).toMatchObject({ ok: true });
  expect(await alsoHeld).toMatchObject({ ok: true });
  expect(e2eHook(w)).toBe(e2eHook(w));
});

test('every script in e2e/scripts is a list of entries with a purpose', async () => {
  const real = import.meta.glob('../../e2e/scripts/*.json', { eager: true, import: 'default' });
  expect(Object.keys(real).length).toBeGreaterThanOrEqual(3);
  for (const [path, entries] of Object.entries(real)) {
    expect(Array.isArray(entries), path).toBe(true);
    for (const e of entries as { purpose?: unknown }[]) expect(typeof e.purpose, path).toBe('string');
  }
});
