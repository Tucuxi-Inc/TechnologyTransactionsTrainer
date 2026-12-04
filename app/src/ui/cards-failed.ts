// The cards' alert, in a leaf that imports nothing, so a screen that must reach no provider code (the finished view) can show it.
// ui/failures.ts re-exports it, where the rest of the app has always found it.

/** A scenario's teaching cards could not be fetched: the session screen, the waiting screen, the own planning screen and the finished view. */
export const CARDS_FAILED = "This scenario's teaching cards could not be loaded. Check your connection, then try again.";
