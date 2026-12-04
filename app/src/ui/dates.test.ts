// The app's one day format: the device's locale and time zone, the month spelled out. The locale and the time zone are pinned
// here, so the result never depends on the machine the suite runs on.
import { formatDay } from './dates';

const realTz = process.env.TZ;
afterEach(() => {
  if (realTz === undefined) delete process.env.TZ;
  else process.env.TZ = realTz;
});

test('a day, with the month spelled out, in the locale given', () => {
  process.env.TZ = 'UTC';
  const at = Date.UTC(2026, 10, 27, 12, 0);
  expect(formatDay(at, 'en-US')).toBe('November 27, 2026');
  expect(formatDay(at, 'en-GB')).toBe('27 November 2026');
  expect(formatDay(at, 'de-DE')).toBe('27. November 2026');
});

test('the day is the one the time falls on in the device’s time zone', () => {
  // 23:30 UTC on 27 November is already 28 November fourteen hours east.
  const at = Date.UTC(2026, 10, 27, 23, 30);
  process.env.TZ = 'UTC';
  expect(formatDay(at, 'en-US')).toBe('November 27, 2026');
  process.env.TZ = 'Pacific/Kiritimati';
  expect(formatDay(at, 'en-US')).toBe('November 28, 2026');
});

test('with no locale given, the device’s own is used', () => {
  process.env.TZ = 'UTC';
  const at = Date.UTC(2026, 10, 27, 12, 0);
  // Asked of Intl with no locale at all, so the result cannot depend on which locale the machine running this has.
  const spy = vi.spyOn(Intl, 'DateTimeFormat');
  formatDay(at);
  expect(spy).toHaveBeenCalledTimes(1);
  expect(spy.mock.calls[0][0]).toBeUndefined();
  expect(spy.mock.calls[0][1]).toEqual({ dateStyle: 'long' });
  spy.mockRestore();
});
