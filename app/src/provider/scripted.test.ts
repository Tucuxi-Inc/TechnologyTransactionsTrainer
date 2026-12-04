// The scripted provider's own behaviour, which every test and the end-to-end build rely on: replies by purpose in
// order, gated replies held until their gate opens, and each call told as it arrives.
import { z } from 'zod';
import { ScriptedProvider, ScriptGates, type ScriptedCall } from './scripted';

const req = (signal?: AbortSignal) => ({ purpose: 'variant' as const, system: 's', user: 'u', schema: z.object({ note: z.string() }), maxTokens: 10, signal });
const settled = async <T,>(p: Promise<T>) => {
  let done = false;
  void p.then(() => (done = true));
  await new Promise((r) => setTimeout(r, 20));
  return done;
};

test('a gated reply is held until its gate opens, then given as scripted', async () => {
  const gates = new ScriptGates();
  const p = new ScriptedProvider([{ purpose: 'variant', reply: { note: 'held' }, gate: 'g' }], { gates });
  const out = p.structured(req());
  expect(await settled(out)).toBe(false);
  gates.open('g');
  expect(await out).toEqual({ ok: true, value: { note: 'held' } });
});

test('a gate opened before the call holds nothing', async () => {
  const gates = new ScriptGates();
  gates.open('g');
  const p = new ScriptedProvider([{ purpose: 'variant', reply: { note: 'free' }, gate: 'g' }], { gates });
  expect(await p.structured(req())).toEqual({ ok: true, value: { note: 'free' } });
});

test('an aborted request held at a gate is cancelled, and opening the gate later changes nothing', async () => {
  const gates = new ScriptGates();
  const p = new ScriptedProvider([{ purpose: 'variant', reply: { note: 'held' }, gate: 'g' }], { gates });
  const ctrl = new AbortController();
  const out = p.structured(req(ctrl.signal));
  ctrl.abort();
  expect(await out).toMatchObject({ ok: false, reason: 'cancelled' });
  gates.open('g');
});

test('a gated reply with no gates given is held until its request aborts', async () => {
  const p = new ScriptedProvider([{ purpose: 'variant', reply: { note: 'held' }, gate: 'g' }]);
  const ctrl = new AbortController();
  const out = p.structured(req(ctrl.signal));
  expect(await settled(out)).toBe(false);
  ctrl.abort();
  expect(await out).toMatchObject({ ok: false, reason: 'cancelled' });
});

test("a teach-back's two purposes are answered from the script, each in its own order", async () => {
  const shape = z.object({ k: z.string() });
  const p = new ScriptedProvider([
    { purpose: 'teachback_read', reply: { k: 'read 1' } },
    { purpose: 'teachback_question', reply: { k: 'question 1' } },
    { purpose: 'teachback_question', reply: { k: 'question 2' } },
  ]);
  const ask = (purpose: 'teachback_question' | 'teachback_read') => p.structured({ purpose, system: 's', user: 'u', schema: shape, maxTokens: 10 });
  expect(await ask('teachback_question')).toEqual({ ok: true, value: { k: 'question 1' } });
  expect(await ask('teachback_read')).toEqual({ ok: true, value: { k: 'read 1' } });
  expect(await ask('teachback_question')).toEqual({ ok: true, value: { k: 'question 2' } });
  expect(await ask('teachback_read')).toMatchObject({ ok: false, reason: 'provider' });
  expect(p.calls.map((c) => c.purpose)).toEqual(['teachback_question', 'teachback_read', 'teachback_question', 'teachback_read']);
});

test('every call is told as it arrives, before its reply, with what was sent', async () => {
  const told: ScriptedCall[] = [];
  const gates = new ScriptGates();
  const p = new ScriptedProvider([{ purpose: 'variant', reply: { note: 'n' }, gate: 'g' }], { gates, onCall: (c) => told.push(c) });
  const out = p.structured({ ...req(), user: 'the text as sent' });
  await settled(out);
  expect(told).toEqual([{ purpose: 'variant', system: 's', user: 'the text as sent' }]);
  gates.open('g');
  await out;
  expect(told).toHaveLength(1);
});
