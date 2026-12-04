// The one way the app shows a day: an evidence row on the map's panel (Task 5), and a past session's line (M52, Task 8).

/**
 * The day `at` falls on, in the device's time zone and locale, with the month spelled out (`dateStyle: 'long'`, the design
 * session's ruling). `locale` is for tests, which pin one; the app passes none, so the device's own is used.
 */
export function formatDay(at: number, locale?: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(new Date(at));
}
