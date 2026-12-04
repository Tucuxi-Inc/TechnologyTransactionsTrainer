// What the learner has typed on the paste step of their own scenario and not yet sent, held in memory only (never stored) so a change of provider from that step comes back to it. Held here, not in
// the App's screen state: with the App's state updated on every key, fast typing in Chromium raised React's "Maximum
// update depth exceeded" (11 times in 8 runs of 278 keys) and keys were lost; with no App update per key it did not
// appear. Which chain of updates reached React's limit was not identified (App.typing.test.tsx). Forgotten as soon as
// the own flow ends (App.tsx setScreen).

/** `key`: the paste step's screen it was typed on. */
export interface Typed {
  key: number;
  raw: string;
}

let typed: Typed | null = null;

export function keepTyped(t: Typed): void {
  typed = t;
}

/** What was typed on the paste step with this screen key, or null. */
export function typedOn(key: number): Typed | null {
  return typed?.key === key ? typed : null;
}

export function forgetTyped(): void {
  typed = null;
}

/** For tests: whatever is held now. */
export function typedNow(): Typed | null {
  return typed;
}
