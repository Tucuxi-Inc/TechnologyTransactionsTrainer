import { ollamaHelp } from '@/provider/current';
import { COULD_NOT_READ } from '@/engine/own/read';
import { COULD_NOT_WRITE, COULD_NOT_WRITE_NO_SEED } from './Writing';
import type { FailReason } from '@/provider/types';
import { failFact, failMessage, KEY_REJECTED_IN_SESSION, LOCAL_MODEL_FACT, REFUSED_IN_SETUP, STRUGGLING, TIMED_OUT, TRUNCATED, type FailWhere } from './failures';

const IN_SESSION: FailWhere[] = ['frame', 'analyse', 'advise', 'reflect'];
const KEY_NOT_ACCEPTED =
  'Anthropic did not accept the key. Use Change provider at the top of the page to enter it again.';

test.each(IN_SESSION)('in %s, a rejected Anthropic key points to Change provider, where the key is entered', (where) => {
  expect(failMessage('anthropic', 'auth', where)).toBe(KEY_NOT_ACCEPTED);
});

test('in setup, where the key field is on screen, a rejected Anthropic key says to check it', () => {
  expect(failMessage('anthropic', 'auth', 'setup')).toBe('That key was rejected by Anthropic. Check it and try again.');
});

test('a sign-in failure from Ollama keeps its own sentence everywhere', () => {
  for (const where of ['setup', ...IN_SESSION] as const) {
    expect(failMessage('ollama', 'auth', where)).toBe('Ollama needs to be signed in to use its cloud models.');
  }
});

test('where the mentor reads an own scenario, a rejected key says what a session says, since Change provider is above these screens; a refusal names only Try again and cancelling', () => {
  expect(failMessage('anthropic', 'auth', 'own')).toBe(KEY_REJECTED_IN_SESSION);
  expect(failMessage('ollama', 'auth', 'own')).toBe('Ollama needs to be signed in to use its cloud models.');
  expect(failMessage('anthropic', 'refused', 'own')).toBe('The provider declined to read that. Try again, or cancel and change your text.');
});

test("in place of Frame while a written scenario's questions are written, a refusal names only Try the questions again and Back to Home; every other reason keeps its sentence", () => {
  expect(failMessage('anthropic', 'refused', 'draft')).toBe('The provider declined to write the questions. Try the questions again, or go back to Home.');
  for (const reason of ['auth', 'truncated', 'timeout', 'network', 'rate_limit', 'provider'] as const) {
    for (const provider of ['anthropic', 'ollama'] as const) {
      expect(failMessage(provider, reason, 'draft'), `${provider}/${reason}`).toBe(failMessage(provider, reason, 'frame'));
    }
  }
  expect(failMessage('anthropic', 'timeout', 'draft')).toBe(TIMED_OUT);
});

const WHERES: FailWhere[] = ['setup', 'frame', 'analyse', 'advise', 'reflect', 'home', 'own', 'draft'];
const OLLAMA_HELP = ollamaHelp(window.location.origin);

/** Every message the app words, as it stood before the time-out message changed (only the rows of the time-out, struggling and truncated messages have been changed since): provider, reason, where, sentence. */
const PINNED: [string, FailReason, FailWhere, string][] = [
  ['anthropic', 'refused', 'setup', "The provider declined the test request. Try again, or choose a different model."],
  ['anthropic', 'refused', 'frame', "The provider declined to answer that. Try again, or ask something else."],
  ['anthropic', 'refused', 'analyse', "The provider declined to answer that. You can rephrase it, or move on."],
  ['anthropic', 'refused', 'advise', "The provider declined to answer that. Try again, or continue without a note."],
  ['anthropic', 'refused', 'reflect', "The provider declined to answer that. Try again, or press Done for now to finish."],
  ['anthropic', 'refused', 'home', "The provider declined to write that scenario. Try again, or do a reviewed scenario again."],
  ['anthropic', 'refused', 'own', "The provider declined to read that. Try again, or cancel and change your text."],
  ['anthropic', 'refused', 'draft', "The provider declined to write the questions. Try the questions again, or go back to Home."],
  ['anthropic', 'auth', 'setup', "That key was rejected by Anthropic. Check it and try again."],
  ['anthropic', 'auth', 'frame', "Anthropic did not accept the key. Use Change provider at the top of the page to enter it again."],
  ['anthropic', 'auth', 'analyse', "Anthropic did not accept the key. Use Change provider at the top of the page to enter it again."],
  ['anthropic', 'auth', 'advise', "Anthropic did not accept the key. Use Change provider at the top of the page to enter it again."],
  ['anthropic', 'auth', 'reflect', "Anthropic did not accept the key. Use Change provider at the top of the page to enter it again."],
  ['anthropic', 'auth', 'home', "Anthropic did not accept the key. Use Change provider at the top of the page to enter it again."],
  ['anthropic', 'auth', 'own', "Anthropic did not accept the key. Use Change provider at the top of the page to enter it again."],
  ['anthropic', 'auth', 'draft', "Anthropic did not accept the key. Use Change provider at the top of the page to enter it again."],
  ['anthropic', 'unusable', 'setup', "This model is struggling with the mentor's format. Try again, or choose a different model."],
  ['anthropic', 'unusable', 'frame', "Your colleague's answer couldn't be worked out for that question. Try again, or ask something else."],
  ['anthropic', 'unusable', 'analyse', "This model is struggling with the mentor's format. Try again, or choose a different model."],
  ['anthropic', 'unusable', 'advise', "This model is struggling with the mentor's format. Try again, or choose a different model."],
  ['anthropic', 'unusable', 'reflect', "This model is struggling with the mentor's format. Try again, or choose a different model."],
  ['anthropic', 'unusable', 'home', "This model is struggling with the mentor's format. Try again, or choose a different model."],
  ['anthropic', 'unusable', 'own', "This model is struggling with the mentor's format. Try again, or choose a different model."],
  ['anthropic', 'unusable', 'draft', "This model is struggling with the mentor's format. Try again, or choose a different model."],
  ['anthropic', 'truncated', 'setup', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['anthropic', 'truncated', 'frame', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['anthropic', 'truncated', 'analyse', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['anthropic', 'truncated', 'advise', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['anthropic', 'truncated', 'reflect', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['anthropic', 'truncated', 'home', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['anthropic', 'truncated', 'own', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['anthropic', 'truncated', 'draft', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['anthropic', 'timeout', 'setup', "The model took too long to answer. Try again, or choose a different model."],
  ['anthropic', 'timeout', 'frame', "The model took too long to answer. Try again, or choose a different model."],
  ['anthropic', 'timeout', 'analyse', "The model took too long to answer. Try again, or choose a different model."],
  ['anthropic', 'timeout', 'advise', "The model took too long to answer. Try again, or choose a different model."],
  ['anthropic', 'timeout', 'reflect', "The model took too long to answer. Try again, or choose a different model."],
  ['anthropic', 'timeout', 'home', "The model took too long to answer. Try again, or choose a different model."],
  ['anthropic', 'timeout', 'own', "The model took too long to answer. Try again, or choose a different model."],
  ['anthropic', 'timeout', 'draft', "The model took too long to answer. Try again, or choose a different model."],
  ['anthropic', 'network', 'setup', "Could not reach Anthropic. Check your connection and try again."],
  ['anthropic', 'network', 'frame', "Could not reach Anthropic. Check your connection and try again."],
  ['anthropic', 'network', 'analyse', "Could not reach Anthropic. Check your connection and try again."],
  ['anthropic', 'network', 'advise', "Could not reach Anthropic. Check your connection and try again."],
  ['anthropic', 'network', 'reflect', "Could not reach Anthropic. Check your connection and try again."],
  ['anthropic', 'network', 'home', "Could not reach Anthropic. Check your connection and try again."],
  ['anthropic', 'network', 'own', "Could not reach Anthropic. Check your connection and try again."],
  ['anthropic', 'network', 'draft', "Could not reach Anthropic. Check your connection and try again."],
  ['anthropic', 'rate_limit', 'setup', "The provider is limiting requests right now. Wait a moment and try again."],
  ['anthropic', 'rate_limit', 'frame', "The provider is limiting requests right now. Wait a moment and try again."],
  ['anthropic', 'rate_limit', 'analyse', "The provider is limiting requests right now. Wait a moment and try again."],
  ['anthropic', 'rate_limit', 'advise', "The provider is limiting requests right now. Wait a moment and try again."],
  ['anthropic', 'rate_limit', 'reflect', "The provider is limiting requests right now. Wait a moment and try again."],
  ['anthropic', 'rate_limit', 'home', "The provider is limiting requests right now. Wait a moment and try again."],
  ['anthropic', 'rate_limit', 'own', "The provider is limiting requests right now. Wait a moment and try again."],
  ['anthropic', 'rate_limit', 'draft', "The provider is limiting requests right now. Wait a moment and try again."],
  ['anthropic', 'provider', 'setup', "The provider returned an error. Try again."],
  ['anthropic', 'provider', 'frame', "The provider returned an error. Try again."],
  ['anthropic', 'provider', 'analyse', "The provider returned an error. Try again."],
  ['anthropic', 'provider', 'advise', "The provider returned an error. Try again."],
  ['anthropic', 'provider', 'reflect', "The provider returned an error. Try again."],
  ['anthropic', 'provider', 'home', "The provider returned an error. Try again."],
  ['anthropic', 'provider', 'own', "The provider returned an error. Try again."],
  ['anthropic', 'provider', 'draft', "The provider returned an error. Try again."],
  ['ollama', 'refused', 'setup', "The provider declined the test request. Try again, or choose a different model."],
  ['ollama', 'refused', 'frame', "The provider declined to answer that. Try again, or ask something else."],
  ['ollama', 'refused', 'analyse', "The provider declined to answer that. You can rephrase it, or move on."],
  ['ollama', 'refused', 'advise', "The provider declined to answer that. Try again, or continue without a note."],
  ['ollama', 'refused', 'reflect', "The provider declined to answer that. Try again, or press Done for now to finish."],
  ['ollama', 'refused', 'home', "The provider declined to write that scenario. Try again, or do a reviewed scenario again."],
  ['ollama', 'refused', 'own', "The provider declined to read that. Try again, or cancel and change your text."],
  ['ollama', 'refused', 'draft', "The provider declined to write the questions. Try the questions again, or go back to Home."],
  ['ollama', 'auth', 'setup', "Ollama needs to be signed in to use its cloud models."],
  ['ollama', 'auth', 'frame', "Ollama needs to be signed in to use its cloud models."],
  ['ollama', 'auth', 'analyse', "Ollama needs to be signed in to use its cloud models."],
  ['ollama', 'auth', 'advise', "Ollama needs to be signed in to use its cloud models."],
  ['ollama', 'auth', 'reflect', "Ollama needs to be signed in to use its cloud models."],
  ['ollama', 'auth', 'home', "Ollama needs to be signed in to use its cloud models."],
  ['ollama', 'auth', 'own', "Ollama needs to be signed in to use its cloud models."],
  ['ollama', 'auth', 'draft', "Ollama needs to be signed in to use its cloud models."],
  ['ollama', 'unusable', 'setup', "This model is struggling with the mentor's format. Try again, or choose a different model."],
  ['ollama', 'unusable', 'frame', "Your colleague's answer couldn't be worked out for that question. Try again, or ask something else."],
  ['ollama', 'unusable', 'analyse', "This model is struggling with the mentor's format. Try again, or choose a different model."],
  ['ollama', 'unusable', 'advise', "This model is struggling with the mentor's format. Try again, or choose a different model."],
  ['ollama', 'unusable', 'reflect', "This model is struggling with the mentor's format. Try again, or choose a different model."],
  ['ollama', 'unusable', 'home', "This model is struggling with the mentor's format. Try again, or choose a different model."],
  ['ollama', 'unusable', 'own', "This model is struggling with the mentor's format. Try again, or choose a different model."],
  ['ollama', 'unusable', 'draft', "This model is struggling with the mentor's format. Try again, or choose a different model."],
  ['ollama', 'truncated', 'setup', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['ollama', 'truncated', 'frame', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['ollama', 'truncated', 'analyse', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['ollama', 'truncated', 'advise', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['ollama', 'truncated', 'reflect', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['ollama', 'truncated', 'home', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['ollama', 'truncated', 'own', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['ollama', 'truncated', 'draft', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['ollama', 'timeout', 'setup', "The model took too long to answer. Try again, or choose a different model."],
  ['ollama', 'timeout', 'frame', "The model took too long to answer. Try again, or choose a different model."],
  ['ollama', 'timeout', 'analyse', "The model took too long to answer. Try again, or choose a different model."],
  ['ollama', 'timeout', 'advise', "The model took too long to answer. Try again, or choose a different model."],
  ['ollama', 'timeout', 'reflect', "The model took too long to answer. Try again, or choose a different model."],
  ['ollama', 'timeout', 'home', "The model took too long to answer. Try again, or choose a different model."],
  ['ollama', 'timeout', 'own', "The model took too long to answer. Try again, or choose a different model."],
  ['ollama', 'timeout', 'draft', "The model took too long to answer. Try again, or choose a different model."],
  ['ollama', 'network', 'setup', OLLAMA_HELP],
  ['ollama', 'network', 'frame', OLLAMA_HELP],
  ['ollama', 'network', 'analyse', OLLAMA_HELP],
  ['ollama', 'network', 'advise', OLLAMA_HELP],
  ['ollama', 'network', 'reflect', OLLAMA_HELP],
  ['ollama', 'network', 'home', OLLAMA_HELP],
  ['ollama', 'network', 'own', OLLAMA_HELP],
  ['ollama', 'network', 'draft', OLLAMA_HELP],
  ['ollama', 'rate_limit', 'setup', "The provider is limiting requests right now. Wait a moment and try again."],
  ['ollama', 'rate_limit', 'frame', "The provider is limiting requests right now. Wait a moment and try again."],
  ['ollama', 'rate_limit', 'analyse', "The provider is limiting requests right now. Wait a moment and try again."],
  ['ollama', 'rate_limit', 'advise', "The provider is limiting requests right now. Wait a moment and try again."],
  ['ollama', 'rate_limit', 'reflect', "The provider is limiting requests right now. Wait a moment and try again."],
  ['ollama', 'rate_limit', 'home', "The provider is limiting requests right now. Wait a moment and try again."],
  ['ollama', 'rate_limit', 'own', "The provider is limiting requests right now. Wait a moment and try again."],
  ['ollama', 'rate_limit', 'draft', "The provider is limiting requests right now. Wait a moment and try again."],
  ['ollama', 'provider', 'setup', "The provider returned an error. Try again."],
  ['ollama', 'provider', 'frame', "The provider returned an error. Try again."],
  ['ollama', 'provider', 'analyse', "The provider returned an error. Try again."],
  ['ollama', 'provider', 'advise', "The provider returned an error. Try again."],
  ['ollama', 'provider', 'reflect', "The provider returned an error. Try again."],
  ['ollama', 'provider', 'home', "The provider returned an error. Try again."],
  ['ollama', 'provider', 'own', "The provider returned an error. Try again."],
  ['ollama', 'provider', 'draft', "The provider returned an error. Try again."],
  ['scripted', 'refused', 'setup', "The provider declined the test request. Try again, or choose a different model."],
  ['scripted', 'refused', 'frame', "The provider declined to answer that. Try again, or ask something else."],
  ['scripted', 'refused', 'analyse', "The provider declined to answer that. You can rephrase it, or move on."],
  ['scripted', 'refused', 'advise', "The provider declined to answer that. Try again, or continue without a note."],
  ['scripted', 'refused', 'reflect', "The provider declined to answer that. Try again, or press Done for now to finish."],
  ['scripted', 'refused', 'home', "The provider declined to write that scenario. Try again, or do a reviewed scenario again."],
  ['scripted', 'refused', 'own', "The provider declined to read that. Try again, or cancel and change your text."],
  ['scripted', 'refused', 'draft', "The provider declined to write the questions. Try the questions again, or go back to Home."],
  ['scripted', 'auth', 'setup', "Ollama needs to be signed in to use its cloud models."],
  ['scripted', 'auth', 'frame', "Ollama needs to be signed in to use its cloud models."],
  ['scripted', 'auth', 'analyse', "Ollama needs to be signed in to use its cloud models."],
  ['scripted', 'auth', 'advise', "Ollama needs to be signed in to use its cloud models."],
  ['scripted', 'auth', 'reflect', "Ollama needs to be signed in to use its cloud models."],
  ['scripted', 'auth', 'home', "Ollama needs to be signed in to use its cloud models."],
  ['scripted', 'auth', 'own', "Ollama needs to be signed in to use its cloud models."],
  ['scripted', 'auth', 'draft', "Ollama needs to be signed in to use its cloud models."],
  ['scripted', 'unusable', 'setup', "This model is struggling with the mentor's format. Try again, or choose a different model."],
  ['scripted', 'unusable', 'frame', "Your colleague's answer couldn't be worked out for that question. Try again, or ask something else."],
  ['scripted', 'unusable', 'analyse', "This model is struggling with the mentor's format. Try again, or choose a different model."],
  ['scripted', 'unusable', 'advise', "This model is struggling with the mentor's format. Try again, or choose a different model."],
  ['scripted', 'unusable', 'reflect', "This model is struggling with the mentor's format. Try again, or choose a different model."],
  ['scripted', 'unusable', 'home', "This model is struggling with the mentor's format. Try again, or choose a different model."],
  ['scripted', 'unusable', 'own', "This model is struggling with the mentor's format. Try again, or choose a different model."],
  ['scripted', 'unusable', 'draft', "This model is struggling with the mentor's format. Try again, or choose a different model."],
  ['scripted', 'truncated', 'setup', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['scripted', 'truncated', 'frame', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['scripted', 'truncated', 'analyse', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['scripted', 'truncated', 'advise', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['scripted', 'truncated', 'reflect', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['scripted', 'truncated', 'home', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['scripted', 'truncated', 'own', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['scripted', 'truncated', 'draft', "The model ran out of room before it finished answering. Try again, or choose a different model."],
  ['scripted', 'timeout', 'setup', "The model took too long to answer. Try again, or choose a different model."],
  ['scripted', 'timeout', 'frame', "The model took too long to answer. Try again, or choose a different model."],
  ['scripted', 'timeout', 'analyse', "The model took too long to answer. Try again, or choose a different model."],
  ['scripted', 'timeout', 'advise', "The model took too long to answer. Try again, or choose a different model."],
  ['scripted', 'timeout', 'reflect', "The model took too long to answer. Try again, or choose a different model."],
  ['scripted', 'timeout', 'home', "The model took too long to answer. Try again, or choose a different model."],
  ['scripted', 'timeout', 'own', "The model took too long to answer. Try again, or choose a different model."],
  ['scripted', 'timeout', 'draft', "The model took too long to answer. Try again, or choose a different model."],
  ['scripted', 'network', 'setup', OLLAMA_HELP],
  ['scripted', 'network', 'frame', OLLAMA_HELP],
  ['scripted', 'network', 'analyse', OLLAMA_HELP],
  ['scripted', 'network', 'advise', OLLAMA_HELP],
  ['scripted', 'network', 'reflect', OLLAMA_HELP],
  ['scripted', 'network', 'home', OLLAMA_HELP],
  ['scripted', 'network', 'own', OLLAMA_HELP],
  ['scripted', 'network', 'draft', OLLAMA_HELP],
  ['scripted', 'rate_limit', 'setup', "The provider is limiting requests right now. Wait a moment and try again."],
  ['scripted', 'rate_limit', 'frame', "The provider is limiting requests right now. Wait a moment and try again."],
  ['scripted', 'rate_limit', 'analyse', "The provider is limiting requests right now. Wait a moment and try again."],
  ['scripted', 'rate_limit', 'advise', "The provider is limiting requests right now. Wait a moment and try again."],
  ['scripted', 'rate_limit', 'reflect', "The provider is limiting requests right now. Wait a moment and try again."],
  ['scripted', 'rate_limit', 'home', "The provider is limiting requests right now. Wait a moment and try again."],
  ['scripted', 'rate_limit', 'own', "The provider is limiting requests right now. Wait a moment and try again."],
  ['scripted', 'rate_limit', 'draft', "The provider is limiting requests right now. Wait a moment and try again."],
  ['scripted', 'provider', 'setup', "The provider returned an error. Try again."],
  ['scripted', 'provider', 'frame', "The provider returned an error. Try again."],
  ['scripted', 'provider', 'analyse', "The provider returned an error. Try again."],
  ['scripted', 'provider', 'advise', "The provider returned an error. Try again."],
  ['scripted', 'provider', 'reflect', "The provider returned an error. Try again."],
  ['scripted', 'provider', 'home', "The provider returned an error. Try again."],
  ['scripted', 'provider', 'own', "The provider returned an error. Try again."],
  ['scripted', 'provider', 'draft', "The provider returned an error. Try again."],
];

test('every other failure\'s message is what it was', () => {
  expect(PINNED).toHaveLength(3 * 8 * WHERES.length);
  for (const [provider, reason, where, sentence] of PINNED) {
    const expected = sentence === 'OLLAMA_HELP' ? OLLAMA_HELP : sentence;
    expect(failMessage(provider as 'anthropic', reason, where), `${provider}/${reason}/${where}`).toBe(expected);
  }
});

test('a timed-out call says the model took too long and names no faster or more capable model', () => {
  expect(TIMED_OUT).toBe('The model took too long to answer. Try again, or choose a different model.');
  for (const provider of ['anthropic', 'ollama', 'scripted'] as const) {
    for (const where of WHERES) {
      const m = failMessage(provider, 'timeout', where);
      expect(m, `${provider}/${where}`).toBe(TIMED_OUT);
      expect(m).not.toMatch(/faster|quicker|capable|larger|bigger|recommend/i);
    }
  }
  expect(LOCAL_MODEL_FACT).toBe(
    'On a local model, generating a scenario can take a few minutes. Some local models, depending on size or architecture, may be faster.',
  );
});

test('while a scenario is being written the line of fact follows a time-out, and not on any other call or other message', () => {
  const FOLLOWS: FailWhere[] = ['home', 'draft'];
  for (const where of WHERES) {
    expect(failFact(TIMED_OUT, where), where).toBe(FOLLOWS.includes(where) ? LOCAL_MODEL_FACT : null);
  }
  // Only the time-out's message takes it, wherever a scenario is being written, whatever the provider.
  for (const [provider, reason, where] of PINNED) {
    if (reason === 'timeout') continue;
    expect(failFact(failMessage(provider as 'anthropic', reason, where), where), `${provider}/${reason}/${where}`).toBeNull();
  }
});

test("the struggling, truncated and local-model sentences are the lead's own words, character for character", () => {
  expect(STRUGGLING).toBe("This model is struggling with the mentor's format. Try again, or choose a different model.");
  expect(TRUNCATED).toBe('The model ran out of room before it finished answering. Try again, or choose a different model.');
  expect(LOCAL_MODEL_FACT).toBe(
    'On a local model, generating a scenario can take a few minutes. Some local models, depending on size or architecture, may be faster.',
  );
});

test("the four lines that said 'pick another model' or 'a more capable model' are the lead's own words, character for character", () => {
  expect(REFUSED_IN_SETUP).toBe('The provider declined the test request. Try again, or choose a different model.');
  expect(COULD_NOT_READ).toBe('The mentor could not read that in a form this app can use. Try again, or choose a different model.');
  expect(COULD_NOT_WRITE).toBe(
    "This model could not write a scenario in the mentor's format. Try again, choose a different model, or do a reviewed scenario again.",
  );
  expect(COULD_NOT_WRITE_NO_SEED).toBe("This model could not write a scenario in the mentor's format. Try again, or choose a different model.");
});

test('no recommendation note is shown with any of the six: none of them recommends a model, and the app has no list of sentences that do', async () => {
  const six = [STRUGGLING, TRUNCATED, REFUSED_IN_SETUP, COULD_NOT_READ, COULD_NOT_WRITE, COULD_NOT_WRITE_NO_SEED];
  for (const m of six) expect(m).not.toMatch(/capable|larger|bigger|another model/i);
  expect('CAPABILITY_STEERS' in (await import('./failures'))).toBe(false);
});
