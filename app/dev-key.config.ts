// Build-time rule for the developer key. Used by vite.config.ts only; nothing here ships.

/** The name read from `.env.local` (or the shell). It has no `VITE_` prefix, so Vite never exposes it by itself. */
export const DEV_KEY_VAR = 'TTT_DEV_ANTHROPIC_KEY';

/**
 * The Anthropic key compiled into this run, or ''. Only the dev server (`npm run dev`) is given
 * one. Every build, every test run and a preview of a build get '', so a key in a developer's
 * `.env.local` cannot reach a bundle.
 */
export function devAnthropicKey(command: 'serve' | 'build', mode: string, env: Record<string, string | undefined>): string {
  if (command !== 'serve' || mode !== 'development') return '';
  return (env[DEV_KEY_VAR] ?? '').trim();
}
