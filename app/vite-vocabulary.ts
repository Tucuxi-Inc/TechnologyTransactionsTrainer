// The cards' vocabulary, built by the app's own build: a Vite plugin serving `virtual:ttt-vocabulary`, read from the
// same cards/*.json the card index reads (never _order.json or orchestration.json) when Vite starts (dev, build and Vitest alike) and again
// when a card changes in dev. The app imports it only dynamically, so it is a chunk of its own, loaded only through the
// loader `loadBundledVocabulary` (in OwnPaste.tsx, which the paste screen itself does not call): the reading screen and
// the session hook call it, to check what the model writes in an own session. It holds single words, never a sentence.
import { readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import type { Plugin } from 'vite';
import { isCardFile } from './src/content/compact.ts';
import { vocabularyData } from './src/content/vocabulary.ts';

export const VOCABULARY_ID = 'virtual:ttt-vocabulary';
const RESOLVED = `\0${VOCABULARY_ID}`;

/** The virtual module's source for the cards under `root` (the folder holding cards/). */
export function vocabularySource(root: string): string {
  const cardsDir = join(root, 'cards');
  const cards = readdirSync(cardsDir)
    .filter(isCardFile)
    .sort()
    .map((name) => {
      try {
        return JSON.parse(readFileSync(join(cardsDir, name), 'utf8'));
      } catch (e) {
        throw new Error(`cards/${name} could not be read as JSON: ${(e as Error).message}`);
      }
    });
  const { words, acronyms } = vocabularyData(cards);
  return `export const words = ${JSON.stringify(words)};\nexport const acronyms = ${JSON.stringify(acronyms)};\n`;
}

export function vocabulary(root: string): Plugin {
  const dir = join(root, 'cards');
  return {
    name: 'ttt-vocabulary',
    resolveId: (id) => (id === VOCABULARY_ID ? RESOLVED : null),
    load: (id) => (id === RESOLVED ? vocabularySource(root) : null),
    configureServer(server) {
      server.watcher.add(dir);
      const changed = (file: string) => {
        if (!file.startsWith(dir + sep)) return;
        const mod = server.moduleGraph.getModuleById(RESOLVED);
        if (!mod) return;
        server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: 'full-reload' });
      };
      for (const event of ['add', 'change', 'unlink'] as const) server.watcher.on(event, changed);
    },
  };
}
