/**
 * Copy batch 15: lines added after the draft triage's build was marked Final (batch 14).
 * Final: marked by the lead, 2026-12-08 (relayed by the design session; his words, "Yes, mark it Final").
 */

/**
 * M326. A triage, or the start of one, could not be opened because its code could not be fetched (the device is offline, after the
 * page was reloaded). Said where the learner is; nothing was written or sent. TRIAGE_FAILED (M275) stays for a triage that could not be
 * read.
 */
export const TRIAGE_OFFLINE = "That couldn't be opened without a connection. Check you're online and try again.";
