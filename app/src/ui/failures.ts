import { ollamaHelp } from '@/provider/current';
import type { FailReason, Provider } from '@/provider/types';
import { KEY_MAC_MISSING, KEY_MAC_READ_FAILED } from '@/ui/copy-batch-9';

/**
 * Where a failure is shown. Each sentence names only controls that are on that screen: every
 * session problem line has Try again; Analyse adds Move on after a refusal or could-not-assess;
 * Advise has Continue once a draft is kept; Reflect has Done for now; Frame has the own-question
 * box; setup has Try again beside the check's result; the screen where a scenario is written ('home')
 * has Try again, and Do a reviewed scenario again when there is a reviewed scenario to do; the screen
 * where the mentor reads a learner's own scenario ('own') has Try again and Cancel, which goes back to
 * the text; the screen in place of Frame where a written scenario's questions could not be written ('draft') has
 * Try the questions again and Back to Home. Change provider is in the header above every session screen, the
 * writing screen and the own-scenario screens.
 */
export type FailWhere = 'setup' | 'frame' | 'analyse' | 'advise' | 'reflect' | 'home' | 'own' | 'draft';

export const REFUSED_IN_ANALYSE = 'The provider declined to answer that. You can rephrase it, or move on.';
export const REFUSED_IN_FRAME = 'The provider declined to answer that. Try again, or ask something else.';
export const REFUSED_IN_ADVISE = 'The provider declined to answer that. Try again, or continue without a note.';
export const REFUSED_IN_REFLECT = 'The provider declined to answer that. Try again, or press Done for now to finish.';
export const REFUSED_IN_SETUP = 'The provider declined the test request. Try again, or choose a different model.';
export const REFUSED_IN_HOME = 'The provider declined to write that scenario. Try again, or do a reviewed scenario again.';
export const REFUSED_IN_OWN = 'The provider declined to read that. Try again, or cancel and change your text.';
export const REFUSED_IN_DRAFT = 'The provider declined to write the questions. Try the questions again, or go back to Home.';

/** Could not assess, in Analyse, Advise and Reflect: Move on is beside Try again. */
export const COULD_NOT_ASSESS = 'The mentor could not assess that answer. Try again, or move on.';
/** Could not assess, in Frame: there the learner asked a question, not answered one. */
export const COULD_NOT_WORK_OUT = "Your colleague's answer couldn't be worked out for that question. Try again, or ask something else.";

/** A rejected key, in setup: the key field is on that screen. */
export const KEY_REJECTED_IN_SETUP = 'That key was rejected by Anthropic. Check it and try again.';
/** A rejected key, in a session: the key is entered in setup, which Change provider opens. */
export const KEY_REJECTED_IN_SESSION =
  'Anthropic did not accept the key. Use Change provider at the top of the page to enter it again.';

export const STRUGGLING = "This model is struggling with the mentor's format. Try again, or choose a different model.";
export const TRUNCATED = 'The model ran out of room before it finished answering. Try again, or choose a different model.';
/** A time-out, in every place; it names no faster or more capable model. While a scenario is written it is followed by LOCAL_MODEL_FACT (failFact). */
export const TIMED_OUT = 'The model took too long to answer. Try again, or choose a different model.';
/** A plain fact, shown after a time-out only while a scenario is being written (see failFact). */
export const LOCAL_MODEL_FACT =
  'On a local model, generating a scenario can take a few minutes. Some local models, depending on size or architecture, may be faster.';

const REFUSED: Record<FailWhere, string> = {
  setup: REFUSED_IN_SETUP,
  frame: REFUSED_IN_FRAME,
  analyse: REFUSED_IN_ANALYSE,
  advise: REFUSED_IN_ADVISE,
  reflect: REFUSED_IN_REFLECT,
  home: REFUSED_IN_HOME,
  own: REFUSED_IN_OWN,
  draft: REFUSED_IN_DRAFT,
};

/**
 * A provider failure in a plain sentence, worded for where it is shown. A cancelled call is never
 * an error the learner sees; callers do not show it.
 */
export function failMessage(provider: Provider['id'], reason: FailReason, where: FailWhere): string {
  switch (reason) {
    case 'refused':
      return REFUSED[where];
    case 'auth':
      if (provider !== 'anthropic') return 'Ollama needs to be signed in to use its cloud models.';
      return where === 'setup' ? KEY_REJECTED_IN_SETUP : KEY_REJECTED_IN_SESSION;
    case 'unusable':
      return where === 'frame' ? COULD_NOT_WORK_OUT : STRUGGLING;
    case 'truncated':
      return TRUNCATED;
    case 'timeout':
      return TIMED_OUT;
    case 'network':
      return provider === 'anthropic'
        ? 'Could not reach Anthropic. Check your connection and try again.'
        : ollamaHelp(window.location.origin);
    case 'rate_limit':
      return 'The provider is limiting requests right now. Wait a moment and try again.';
    // The Mac app: the Keychain had no key for the call (M122), or would not give it (M102). Never the provider's network line.
    case 'key_missing':
      return KEY_MAC_MISSING;
    case 'key_unreadable':
      return KEY_MAC_READ_FAILED;
    default:
      return 'The provider returned an error. Try again.';
  }
}

/**
 * The line of fact that follows a message, or null. It follows a time-out only where the call that timed out was writing a
 * scenario: the situation and a point of one ('home' and 'draft'). It does not follow a time-out in any other call, whatever
 * the provider: the sentence itself says "on a local model", and the app does not guess.
 */
export function failFact(message: string | null, where: FailWhere): string | null {
  return message === TIMED_OUT && (where === 'home' || where === 'draft') ? LOCAL_MODEL_FACT : null;
}

/** The waiting screen's and the draft session's step lines (shared, so neither screen imports the other). */
export const WRITING_SITUATION = 'Writing the situation…';
export const writingQuestion = (n: number, of: number) => `Writing question ${n} of ${of}…`;
/** The scenario was written and passed its checks, but this browser would not keep it or its session. */
export const SAVE_FAILED = 'The new scenario could not be saved in this browser. Try again.';
/** A scenario's teaching cards could not be fetched (defined in a leaf, so the finished view can show it with no provider code). */
export { CARDS_FAILED } from './cards-failed';
/** A session's cards (or its scenario) arrived and failed their checks: a fault in the content, which trying again cannot fix. */
export const CARDS_UNUSABLE = "Part of this scenario's material could not be used.";
export const CARDS_UNUSABLE_DETAIL =
  "This is a fault in the app's content, not in your connection, and trying again will not fix it. Your progress is as you left it. You can go back and start a different scenario.";
/** The browser's store cannot open while an older copy of the app holds it in another tab (M10). New copy, for the lead. */
export const STORE_BLOCKED_LINE = 'The app is open in another tab of this browser. Close that tab to continue.';
