/**
 * Copy batch 9: the Mac app (M4 Task 1): M101 and M102 (the key in the Keychain, used from Task 2), M103 and M104 (Settings, the
 * releases page) and M105 (a link to another site that could not be opened); M106b to M111 (M4 Task 4b, the web key remembered
 * under a passphrase); M121 to M123 (M4 Task 2, the key in setup and the Keychain's answers); M124 to M127 (Task 4b's fix round,
 * the stored key's step and the passphrase rules); M112 to M114 (M4 Task 5, a teach-back try on the map's panel); M115 (M4 Task 14,
 * the sample's opening screen).
 * Final: marked by the lead, 2026-12-02.
 * One constant per line, each with its number.
 */

/** M101. Settings on the Mac, Mentor: where the key is kept. */
export const KEY_MAC_LINE = "Your key is kept in this Mac's Keychain. The app's screens never see it.";

/** M102. Settings on the Mac, Mentor: the Keychain could not give the key back. */
export const KEY_MAC_READ_FAILED = 'The key could not be read from the Keychain. Enter it again to go on.';

/** M103. Settings on the Mac, Legal and about: the link to the releases page. */
export const RELEASES_LINK = 'Releases page';

/** M104. Settings on the Mac, Legal and about: what the releases link does, and that nothing checks for updates. */
export const RELEASES_NOTE = 'Opens the releases page in your browser. The app never checks for updates on its own.';

/** M105. The Mac app: a link to another site that could not be handed to the browser. */
export const OUTSIDE_LINK_FAILED = 'That link could not be opened.';

/** M106b. Settings on the web, Mentor: where the key is kept, and what keeps it securely (replaces M106, which was not built). */
export const KEY_WEB_LINE =
  'A browser has no Keychain. Unless you choose Remember on this device, your key is kept in memory and is gone when this tab closes. For a key kept securely, use the Mac app.';

/** M107. Settings on the web, Mentor: the choice to keep the key in this browser, sealed under a passphrase. */
export const REMEMBER_KEY = 'Remember on this device';

/** M108. Settings on the web, Mentor: under M107, what remembering protects and what it does not. */
export const REMEMBER_KEY_NOTE =
  'Your key is stored in this browser, encrypted under a passphrase you choose. Anyone who has this browser and your passphrase can read it.';

/** M109. Settings on the web, Mentor: the passphrase field, to remember the key and to open the stored key in a new tab. */
export const PASSPHRASE_LABEL = 'Passphrase';

/** M110. Settings on the web, Mentor: the passphrase did not open the stored key. */
export const PASSPHRASE_FAILED = 'That passphrase does not open the stored key. Try again, or forget the stored key and enter it again.';

/** M111. Settings on the web, Mentor: removes the stored key from this browser. */
export const FORGET_STORED_KEY = 'Forget the stored key';

/** M121. Setup on the Mac: the check passed, but the Keychain would not take the key; the saved key is as it was. */
export const KEY_MAC_SAVE_FAILED = 'The key could not be saved to the Keychain. Nothing was changed. Try again.';

/** M122. The Mac app: the Keychain has no key for Anthropic (M102 is for a read the Keychain refuses). */
export const KEY_MAC_MISSING = 'No key is saved in the Keychain yet. Enter it to go on.';

/** M123. Setup on the Mac, under the key field, in place of M101 (which stays in Settings). */
export const KEY_MAC_SETUP_LINE = "When you save it, your key is kept in this Mac's Keychain, where the app's screens cannot read it.";

/** M124. The web, a new tab with a key stored: the passphrase step before setup, its heading. */
export const STORED_KEY_STEP = 'A key is stored on this device. Enter your passphrase to use it.';

/** M125. Settings on the web, Remember on this device: the passphrase is shorter than 8 characters. */
export const PASSPHRASE_TOO_SHORT = 'Use at least 8 characters.';

/** M126. Settings on the web, Remember on this device: the field to type the passphrase a second time. */
export const PASSPHRASE_AGAIN_LABEL = 'Passphrase again';

/** M127. Settings on the web, Remember on this device: the two passphrases typed differ. */
export const PASSPHRASES_DIFFER = 'The two passphrases are not the same.';

/** M112. The map's panel, one row per teach-back try: its heading, with the day of the try. */
export const TAUGHT_BACK_ROW = (date: string) => `Taught back, ${date}`;

/** M113. The map's panel, a teach-back try: before the learner's quoted words for a credited part. */
export const PART_IN_YOUR_WORDS = (part: string) => `${part}, in your words:`;

/** M114. The map's panel, a teach-back try in which no part was credited. */
export const NOTHING_CREDITED = 'Nothing was credited in this try.';

/** M115. The sample's opening screen, before the sample starts. */
export const SAMPLE_PROVIDER_HINT = "You'll choose an AI provider after this sample. The sample is scripted and sends nothing.";

/** M134. The map's panel, a teach-back try: the name of the third part, the learner's answer to the first-year's question. */
export const TEACH_PART_ANSWER_NAME = "Your answer to the first-year's question";
