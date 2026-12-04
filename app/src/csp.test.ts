import { readFileSync } from 'node:fs';

/** The policy, directive by directive. Anything added, removed or widened fails. */
const EXPECTED_CSP: Record<string, string> = {
  'default-src': "'self'",
  'connect-src': "'self' https://api.anthropic.com http://localhost:11434",
  'style-src': "'self' 'unsafe-inline'",
  'font-src': "'self'",
  'img-src': "'self' data:",
  'worker-src': "'none'",
  'object-src': "'none'",
  'base-uri': "'self'",
  'form-action': "'self'",
};

function directives(csp: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of csp.split(';')) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) out[name] = values.join(' ');
  }
  return out;
}

test('the content security policy is exactly the expected directives', () => {
  const html = readFileSync('index.html', 'utf8');
  const metas = html.match(/<meta\s+http-equiv="Content-Security-Policy"[^>]*>/g) ?? [];
  expect(metas).toHaveLength(1);
  const csp = /content="([^"]+)"/.exec(metas[0] ?? '')![1]!;
  expect(directives(csp)).toEqual(EXPECTED_CSP);
  expect(html).not.toMatch(/fonts\.googleapis|fonts\.gstatic|cdn\./);
});
