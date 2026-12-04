/**
 * Copy batch 1: the fourteen lines written for Settings and for the failed save of "Yes, less help" on Home, kept together
 * so the lead's edits land as one change to this file. Final: the lead marked all fourteen "ok" as written (2026-11-25).
 * Line 13 changed 2026-12-03: the licence covers the source code, the terms govern using the app; the lead approved it as written.
 * One constant per line, each
 * with its number and where it shows.
 */

/** 1. Settings, Mentor: the provider and model in use. */
export const MENTOR_IN_USE = (provider: string, model: string) => `Your mentor: ${provider}, model ${model}.`;

/** 2. Settings, Mentor: no provider is set up (or none is usable now). */
export const NO_MENTOR = 'No mentor is set up yet. Use Change provider to choose one.';

/** 3. Settings, Learning: the name of the level radio group. */
export const LEVEL_GROUP = 'How much help you get';

/** 4. Settings, Learning: the name of the glossary radio group. */
export const GLOSSARY_GROUP = 'Explain legal terms';

/** 5. Settings, Your data: the confirm button of Import's second step. */
export const IMPORT_CONFIRM = 'Replace everything';

/** 6. Settings, Your data: the confirm button of Erase's second step. */
export const ERASE_CONFIRM = 'Erase everything';

/** 7. Settings, Your data: a chosen file that is not this app's export. */
export const NOT_AN_EXPORT = 'That file is not an export from this app. Nothing was replaced.';

/** 8. Settings, Your data: the import is done. */
export const IMPORTED = 'Imported. This browser now holds what was in the file.';

/** 9. Settings, Your data: the import could not be saved. */
export const IMPORT_FAILED = 'The file could not be imported. Nothing was replaced.';

/** 10. Settings, Your data: the erase could not finish. */
export const ERASE_FAILED = 'Not everything could be erased. Try again.';

/** 11. Settings, Your data: the export file could not be built. */
export const EXPORT_FAILED = 'The export file could not be made. Try again.';

/** 12. Settings, Your data: the export link's text is the file name itself. */
export const exportFileName = (now: Date): string => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `technology-transactions-trainer-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
};

/** 13. Settings, Legal and about: the licence line. */
export const LICENCE_LINE =
  "The app's source code is published under the Creative Commons Attribution-NonCommercial 4.0 International licence (CC BY-NC 4.0). Your use of this app is governed by the terms you accepted.";

/** 14. Home (and a choice in Settings' Learning section): a choice that could not be saved. */
export const CHOICE_NOT_SAVED = 'Your choice could not be saved. Try again.';
