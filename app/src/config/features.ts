/** Draft triage is built in only when the build sets VITE_TTT_TRIAGE=1: the dist-e2e build, and since Task 22 (the lead's text in) `build` and `build:desktop`. */
export const TRIAGE_ENABLED: boolean = import.meta.env.VITE_TTT_TRIAGE === '1';
