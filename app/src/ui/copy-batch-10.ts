/**
 * Copy batch 10: the agreement screen before first use (M4 Task 7): M128 to M133, from FabledKindred's wording.
 * Final: marked by the lead, 2026-12-02.
 * One constant per line, each with its number. The terms and the privacy notice themselves live in src/legal/.
 */

/** M128. The agreement screen: the button that accepts the terms. */
export const AGREE = 'I agree';

/** M129. The agreement screen: the button that declines them. */
export const DISAGREE = 'I do not agree';

/** M130. The agreement screen, in its polite live region, after "I do not agree". */
export const DISAGREED = 'Then the app cannot be used. You can close this window. If you change your mind, choose "I agree".';

/** M131. The copyright line, under the agreement screen and the legal pages. */
export const COPYRIGHT = '© 2026 Tucuxi, Inc. All rights reserved.';

/** M132. The agreement screen's heading. */
export const AGREEMENT_HEADING = 'Before you begin';

/** M133. The agreement screen's footer, before M131: the version of the terms shown. */
export const TERMS_OF = (version: string) => `Terms of ${version}.`;
