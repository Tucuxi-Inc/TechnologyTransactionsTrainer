import { readFileSync } from 'node:fs';

// The web host's config (../netlify.toml, one level above the app) sends the page's policy as a header too. Read as text: the
// file is small and fixed in shape, and no TOML parser is a dependency of the app.
const toml = readFileSync('../netlify.toml', 'utf8');

/** The value of `Key = "value"` inside a [headers.values] table, or null. */
const headerValue = (name: string): string | null => {
  const m = new RegExp(`^\\s*${name}\\s*=\\s*"((?:[^"\\\\]|\\\\.)*)"\\s*$`, 'm').exec(toml);
  return m ? m[1]!.replace(/\\"/g, '"') : null;
};

const metaPolicy = (): string => {
  const html = readFileSync('index.html', 'utf8');
  const metas = html.match(/<meta\s+http-equiv="Content-Security-Policy"[^>]*>/g) ?? [];
  expect(metas).toHaveLength(1);
  return /content="([^"]+)"/.exec(metas[0] ?? '')![1]!;
};

test("netlify.toml's CSP header equals index.html's meta CSP", () => {
  const header = headerValue('Content-Security-Policy');
  expect(header, 'netlify.toml sends a Content-Security-Policy header').not.toBeNull();
  expect(header).toBe(metaPolicy());
  // Sent once.
  expect(toml.match(/^\s*Content-Security-Policy\s*=/gm)).toHaveLength(1);
});

test('the host sends the harmless headers and nothing that changes how the app runs', () => {
  expect(headerValue('X-Content-Type-Options')).toBe('nosniff');
  expect(headerValue('Referrer-Policy')).toBe('no-referrer');
  expect(headerValue('X-Frame-Options')).toBe('DENY');
  // Header names are the capitalised, hyphenated keys; the file's own keys (base, command, publish, for) are lower case.
  const names = [...toml.matchAll(/^\s*([A-Z][A-Za-z]*(?:-[A-Za-z]+)+)\s*=/gm)].map((m) => m[1]);
  // Every header the file sets is one of these four; a new one is a decision, made here.
  expect([...names].sort()).toEqual(['Content-Security-Policy', 'Referrer-Policy', 'X-Content-Type-Options', 'X-Frame-Options']);
});

test('the host config has no redirect to another host and no deploy hook', () => {
  // The app routes by hash, so no redirect or rewrite is needed; none may leave the site.
  const targets = [...toml.matchAll(/^\s*(?:to|from)\s*=\s*"([^"]*)"/gm)].map((m) => m[1]!);
  expect(targets.filter((t) => /^[a-z][a-z0-9+.-]*:|^\/\//i.test(t))).toEqual([]);
  expect(toml).not.toMatch(/^\s*\[\[?(redirects|rewrites|proxy)/m);
});

test('the host builds the app the way npm run build does, and publishes dist', () => {
  expect(toml).toMatch(/^\s*base\s*=\s*"app"\s*$/m);
  expect(toml).toMatch(/^\s*command\s*=\s*"npm run build"\s*$/m);
  expect(toml).toMatch(/^\s*publish\s*=\s*"dist"\s*$/m);
});
