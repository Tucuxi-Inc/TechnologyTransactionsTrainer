// What the learner had typed in Reflect's box (the changed fact, or an own session's hypothetical) and not yet sent when they opened
// the replay (M54), held in memory only (never stored), by session, so that Back to the session brings it back. Kept only at that press
// and read once, then forgotten, when Reflect opens again; App.tsx forgets it when the app goes anywhere but the map or the
// session. Held here, not in the App's state, as ui/own/typed.ts holds the own paste step's text.

let typed: { sessionId: string; raw: string } | null = null;

export function keepReflectTyped(sessionId: string, raw: string): void {
  typed = { sessionId, raw };
}

/** What was held for this session, or ''. Reflect reads it as it opens and then forgets it (in an effect, so a second render reads it too). */
export function reflectTypedOn(sessionId: string): string {
  return typed?.sessionId === sessionId ? typed.raw : '';
}

export function forgetReflectTyped(): void {
  typed = null;
}
