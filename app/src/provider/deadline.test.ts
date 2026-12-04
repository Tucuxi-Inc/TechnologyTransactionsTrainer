import { callDeadline } from './deadline';
import { MODEL_CALL_TIMEOUT_MS } from './types';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const never = new Promise<never>(() => {});

test('the clock runs out at the model call limit unless another is given', () => {
  const d = callDeadline();
  vi.advanceTimersByTime(MODEL_CALL_TIMEOUT_MS - 1);
  expect(d.signal.aborted).toBe(false);
  expect(d.ended()).toBeNull();
  vi.advanceTimersByTime(1);
  expect(d.signal.aborted).toBe(true);
  expect(d.ended()).toBe('timeout');

  const short = callDeadline(undefined, 50);
  vi.advanceTimersByTime(50);
  expect(short.ended()).toBe('timeout');
});

test('the caller leaving ends it as cancelled, whether before it starts or after', () => {
  const gone = new AbortController();
  gone.abort();
  const a = callDeadline(gone.signal);
  expect(a.signal.aborted).toBe(true);
  expect(a.ended()).toBe('cancelled');
  a.done();

  const ctrl = new AbortController();
  const b = callDeadline(ctrl.signal);
  expect(b.ended()).toBeNull();
  ctrl.abort();
  expect(b.signal.aborted).toBe(true);
  expect(b.ended()).toBe('cancelled');
  b.done();
});

test('when the caller has left and the clock has run out, the caller leaving is the reason', () => {
  const ctrl = new AbortController();
  const d = callDeadline(ctrl.signal, 50);
  vi.advanceTimersByTime(50);
  expect(d.ended()).toBe('timeout');
  ctrl.abort();
  expect(d.ended()).toBe('cancelled');
});

test('race gives the work its own result, and its own error, while the deadline has not ended', async () => {
  const d = callDeadline();
  expect(await d.race(Promise.resolve(7))).toEqual({ done: true, value: 7 });
  const boom = new Error('boom');
  await expect(d.race(Promise.reject(boom))).rejects.toBe(boom);
  d.done();
});

test('race settles with the reason at the deadline, though the work never settles', async () => {
  const d = callDeadline(undefined, 50);
  const raced = d.race(never);
  await vi.advanceTimersByTimeAsync(50);
  expect(await raced).toEqual({ done: false, why: 'timeout' });

  const ctrl = new AbortController();
  const e = callDeadline(ctrl.signal);
  const left = e.race(never);
  ctrl.abort();
  expect(await left).toEqual({ done: false, why: 'cancelled' });
  e.done();
});

test('race reports the reason, not the error, when the work fails because the deadline ended', async () => {
  const d = callDeadline(undefined, 50);
  const work = new Promise<never>((_, reject) => {
    d.signal.addEventListener('abort', () => reject(new Error('aborted by the signal')));
  });
  const raced = d.race(work);
  await vi.advanceTimersByTimeAsync(50);
  expect(await raced).toEqual({ done: false, why: 'timeout' });
});

test('done stops the clock and stops following the caller', () => {
  const ctrl = new AbortController();
  const d = callDeadline(ctrl.signal);
  expect(vi.getTimerCount()).toBe(1);
  d.done();
  expect(vi.getTimerCount()).toBe(0);
  ctrl.abort();
  expect(d.signal.aborted).toBe(false);
});
