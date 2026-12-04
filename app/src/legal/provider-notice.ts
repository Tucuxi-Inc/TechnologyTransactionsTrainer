// The provider notice (M4 Task 8): where what a learner types goes, in the lead's words, written once. The first run's setup, the
// notice before a learner's own text is sent, and the session's capability note all take these words from here, and
// scripts/legal-md.mjs renders them to legal/provider-notice.md. It imports nothing, so that script can read it as it is.
// The words are as they were when they lived in provider/current.ts and ui/own/SendNotice.tsx; only their home has changed.

/**
 * The lead's sentence, written once: the last of the two provider notices below and the second of the notice shown before
 * a learner's own text is sent (`OWN_SEND_BODY`), so the three cannot drift apart.
 */
export const CHECK_THEIR_TERMS = 'It is your responsibility to check their terms and decide whether they meet your requirements.';

export const ANTHROPIC_NOTICE = `What you type is sent to Anthropic. It is handled under your own agreement with them, including how long they keep it and whether they use it. If you bring a real matter, confidentiality and privilege are yours to protect. ${CHECK_THEIR_TERMS}`;

export const RECOMMENDATION_NOTE =
  'Our recommendation is about capability only. It is not a statement about privacy, confidentiality or legal privilege.';

export const YOU_CHOOSE_NOTICE =
  'You choose where your words go. Nothing is sent until you pick a provider, and then it goes only to that provider, under your own terms with them.';

export const OLLAMA_CHOICE_NOTICE =
  "Ollama can run a model on this computer or in Ollama's cloud. Each model in the list says which, and you choose.";

export const OLLAMA_LOCAL_NOTICE = 'This model runs in Ollama on this computer. What you type is sent to Ollama here.';

export const OLLAMA_CLOUD_NOTICE = `This model runs in Ollama's cloud. What you type is sent to Ollama, under your own agreement with them. If you bring a real matter, confidentiality and privilege are yours to protect. ${CHECK_THEIR_TERMS}`;

// The notice before a learner's own text is sent: the lead's words, approved 2026-11-23, character for character. The body's second
// sentence is the provider notices' own.
export const OWN_SEND_HEADING = 'Before you send this';
export const OWN_SEND_BODY = (provider: string): string =>
  `Everything you enter here will be sent to ${provider}, under the terms you have in place with them. ${CHECK_THEIR_TERMS}`;

/** The providers a learner's own text can go to, by the name the notices give them (legal/provider-notice.md shows the body for each). */
export const OWN_SEND_PROVIDERS = ['Anthropic', 'Ollama'] as const;

/** Every notice once, in the order the setup screen shows them, then the own-text notice for each provider. */
export const PROVIDER_NOTICE_PARAGRAPHS: readonly string[] = [
  YOU_CHOOSE_NOTICE,
  ANTHROPIC_NOTICE,
  OLLAMA_CHOICE_NOTICE,
  OLLAMA_LOCAL_NOTICE,
  OLLAMA_CLOUD_NOTICE,
  RECOMMENDATION_NOTE,
  OWN_SEND_HEADING,
  ...OWN_SEND_PROVIDERS.map(OWN_SEND_BODY),
];
