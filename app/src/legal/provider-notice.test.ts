// The provider notice's words are one source (M4 Task 8): src/legal/provider-notice.ts holds them, and every screen that shows them
// imports them from there. Nothing else in src/ (tests aside) writes a notice's words out again.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import * as notice from './provider-notice';

const SRC = join(import.meta.dirname, '..');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p) ? [p] : [];
  });
}

/** Each notice, by name, with a stretch of its own words that no other text in the app has. */
const WORDS: Array<[name: string, words: string]> = [
  ['YOU_CHOOSE_NOTICE', 'Nothing is sent until you pick a provider'],
  ['ANTHROPIC_NOTICE', 'What you type is sent to Anthropic.'],
  ['OLLAMA_CHOICE_NOTICE', 'Ollama can run a model on this computer or in'],
  ['OLLAMA_LOCAL_NOTICE', 'This model runs in Ollama on this computer.'],
  ['OLLAMA_CLOUD_NOTICE', "This model runs in Ollama's cloud."],
  ['RECOMMENDATION_NOTE', 'Our recommendation is about capability only.'],
  ['CHECK_THEIR_TERMS', 'check their terms and decide'],
  ['OWN_SEND_HEADING', 'Before you send this'],
  ['OWN_SEND_BODY', 'Everything you enter here will be sent to'],
];

test("each notice's words are written once in the whole of src/, in legal/provider-notice.ts", () => {
  for (const [name, words] of WORDS) {
    const holding = sources(SRC)
      .map((p) => [relative(SRC, p), readFileSync(p, 'utf8').split(words).length - 1] as const)
      .filter(([, n]) => n > 0)
      .map(([p, n]) => `${p}: ${n}`);
    expect(holding, `${name} is written out outside the one source`).toEqual(['legal/provider-notice.ts: 1']);
  }
});

test('the words are the lead\'s, character for character', () => {
  expect(notice.YOU_CHOOSE_NOTICE).toBe(
    'You choose where your words go. Nothing is sent until you pick a provider, and then it goes only to that provider, under your own terms with them.',
  );
  expect(notice.ANTHROPIC_NOTICE).toBe(
    'What you type is sent to Anthropic. It is handled under your own agreement with them, including how long they keep it and whether they use it. If you bring a real matter, confidentiality and privilege are yours to protect. It is your responsibility to check their terms and decide whether they meet your requirements.',
  );
  expect(notice.OLLAMA_CHOICE_NOTICE).toBe("Ollama can run a model on this computer or in Ollama's cloud. Each model in the list says which, and you choose.");
  expect(notice.OLLAMA_LOCAL_NOTICE).toBe('This model runs in Ollama on this computer. What you type is sent to Ollama here.');
  expect(notice.OLLAMA_CLOUD_NOTICE).toBe(
    "This model runs in Ollama's cloud. What you type is sent to Ollama, under your own agreement with them. If you bring a real matter, confidentiality and privilege are yours to protect. It is your responsibility to check their terms and decide whether they meet your requirements.",
  );
  expect(notice.RECOMMENDATION_NOTE).toBe(
    'Our recommendation is about capability only. It is not a statement about privacy, confidentiality or legal privilege.',
  );
  // The own-scenario notice: the lead's own words, approved 2026-11-23.
  expect(notice.OWN_SEND_HEADING).toBe('Before you send this');
  expect(notice.OWN_SEND_BODY('Anthropic')).toBe(
    'Everything you enter here will be sent to Anthropic, under the terms you have in place with them. It is your responsibility to check their terms and decide whether they meet your requirements.',
  );
});

/** The screens that show these words, each with the names it takes from the one source. */
const SCREENS: Array<[file: string, names: string[]]> = [
  ['ui/firstrun/ProviderSetup.tsx', ['ANTHROPIC_NOTICE', 'OLLAMA_CHOICE_NOTICE', 'OLLAMA_CLOUD_NOTICE', 'OLLAMA_LOCAL_NOTICE', 'RECOMMENDATION_NOTE', 'YOU_CHOOSE_NOTICE']],
  ['ui/own/OwnPaste.tsx', ['ANTHROPIC_NOTICE', 'OLLAMA_CHOICE_NOTICE', 'OLLAMA_CLOUD_NOTICE', 'OLLAMA_LOCAL_NOTICE']],
  ['ui/own/SendNotice.tsx', ['OWN_SEND_BODY', 'OWN_SEND_HEADING']],
  ['ui/SettingsScreen.tsx', ['ANTHROPIC_NOTICE', 'OLLAMA_CHOICE_NOTICE', 'OLLAMA_CLOUD_NOTICE', 'OLLAMA_LOCAL_NOTICE']],
  ['ui/session/parts.tsx', ['RECOMMENDATION_NOTE']],
];

test('every screen that shows the words imports them from the one source', () => {
  for (const [file, names] of SCREENS) {
    const src = readFileSync(join(SRC, file), 'utf8');
    const imports = [...src.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*'([^']+)'/g)].flatMap((m) =>
      m[1].split(',').map((n) => [n.trim().replace(/^type\s+/, ''), m[2]] as const),
    );
    for (const name of names) {
      const from = imports.find(([n]) => n === name)?.[1];
      expect(from, `${file} takes ${name} from the one source`).toBe('@/legal/provider-notice');
    }
  }
});

test('the one source imports nothing, so the legal generator can read it as it is', () => {
  expect(readFileSync(join(SRC, 'legal/provider-notice.ts'), 'utf8')).not.toMatch(/^\s*import\s/m);
});

test('PROVIDER_NOTICE_PARAGRAPHS lists every notice once, in the order the setup screen shows them', () => {
  expect(notice.PROVIDER_NOTICE_PARAGRAPHS).toEqual([
    notice.YOU_CHOOSE_NOTICE,
    notice.ANTHROPIC_NOTICE,
    notice.OLLAMA_CHOICE_NOTICE,
    notice.OLLAMA_LOCAL_NOTICE,
    notice.OLLAMA_CLOUD_NOTICE,
    notice.RECOMMENDATION_NOTE,
    notice.OWN_SEND_HEADING,
    notice.OWN_SEND_BODY('Anthropic'),
    notice.OWN_SEND_BODY('Ollama'),
  ]);
});
