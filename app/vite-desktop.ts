// The Mac app's build (`vite build --mode desktop`, `npm run build:desktop`): the same app into dist-desktop/, with index.html's
// Content-Security-Policy replaced by the Mac page's, which is tauri.conf.json's `app.security.csp`, word for word. That file is the
// policy's one source; Tauri serves it as well, so the page holds one policy, not two. The web build (`npm run build`) is untouched.
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

/** tauri.conf.json, from the app folder. */
export const TAURI_CONF = '../desktop/src-tauri/tauri.conf.json';

/** The Mac page's policy, read from tauri.conf.json (a string there). */
export function desktopCsp(confPath: string | URL): string {
  const csp: unknown = JSON.parse(readFileSync(confPath, 'utf8'))?.app?.security?.csp;
  if (typeof csp !== 'string' || !csp.trim()) throw new Error(`${String(confPath)} holds no app.security.csp string`);
  return csp;
}

/** `html` with its one Content-Security-Policy tag's policy replaced by `csp`. Not exactly one such tag: an error, never a guess. */
export function withDesktopCsp(html: string, csp: string): string {
  const tags = html.match(/<meta\s+http-equiv="Content-Security-Policy"[^>]*>/gi) ?? [];
  if (tags.length !== 1) throw new Error(`index.html has ${tags.length} Content-Security-Policy tags, not one`);
  if (!/\scontent="[^"]*"/i.test(tags[0])) throw new Error('the Content-Security-Policy tag has no content="…" to replace');
  const replaced = tags[0].replace(/\scontent="[^"]*"/i, () => ` content="${csp}"`);
  return html.replace(tags[0], () => replaced);
}

/** The desktop mode's page: index.html under the Mac page's policy. Build only; the dev server keeps the web's. */
export function desktopPage(confPath: string | URL): Plugin {
  return {
    name: 'ttt-desktop-page',
    apply: 'build',
    transformIndexHtml: { order: 'post', handler: (html) => withDesktopCsp(html, desktopCsp(confPath)) },
  };
}
