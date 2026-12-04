// @vitest-environment node
// The Playwright projects (playwright.config.ts, M4 Task 9): Firefox runs the production build's every-browser specs, as WebKit does,
// and the end-to-end build's accessibility pass and unusable-reply spec run in Chromium, WebKit and Firefox. Read from the config as
// Playwright reads it, against the specs' real file names and titles.
import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const config = (await import('../playwright.config.ts')).default;
const project = (name) => {
  const p = config.projects.find((x) => x.name === name);
  if (!p) throw new Error(`no project named ${name}`);
  return p;
};
const list = (v) => (v === undefined ? [] : [v].flat());
/** Whether a project's grep selects a test (Playwright matches it against the file's path and the test's title). */
const greps = (p, file, title) => list(p.grep).length === 0 || list(p.grep).some((g) => new RegExp(g.source, g.flags).test(`${file} ${title}`));
/** Whether a project's testMatch takes a file. */
const takes = (p, file) => list(p.testMatch).some((m) => new RegExp(m.source, m.flags).test(file));

/** Every test title in a spec file (a test( call's first string). */
const titles = (path) =>
  [...readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').matchAll(/^test\((['"`])(.+?)\1,/gm)].map((m) => m[2].replace(/\\'/g, "'"));
const prodSpecs = readdirSync(new URL('../e2e-prod', import.meta.url))
  .filter((f) => f.endsWith('.spec.ts'))
  .flatMap((f) => titles(`e2e-prod/${f}`).map((t) => ({ file: `e2e-prod/${f}`, title: t })));

test('prod-firefox runs the every-browser specs: the same ones as prod-webkit, the failed fetch and every map spec among them', () => {
  expect(prodSpecs.length).toBeGreaterThan(20);
  const ran = (name) => prodSpecs.filter((s) => greps(project(name), s.file, s.title)).map((s) => `${s.file}: ${s.title}`);
  const firefox = ran('prod-firefox');
  expect(firefox).toEqual(ran('prod-webkit'));
  expect(firefox).toContain('e2e-prod/cards.spec.ts: a failed fetch is recovered by Try again');
  const maps = prodSpecs.filter((s) => s.file === 'e2e-prod/map.spec.ts');
  expect(maps.length).toBeGreaterThan(5);
  for (const s of maps) expect(firefox).toContain(`${s.file}: ${s.title}`);
  // Not every spec: the rest are Chromium's.
  expect(firefox.length).toBeLessThan(prodSpecs.length);
  expect(ran('prod-chromium')).toHaveLength(prodSpecs.length);
});

test('the accessibility pass and the unusable-reply spec run in Chromium, WebKit and Firefox on the end-to-end build', () => {
  for (const file of ['e2e/a11y.spec.ts', 'e2e/unusable.spec.ts']) {
    expect(readdirSync(new URL('../e2e', import.meta.url))).toContain(file.slice(4));
    // Chromium's project has no testMatch: it takes every spec in e2e/.
    expect(list(project('chromium').testMatch)).toEqual([]);
    expect(takes(project('webkit'), file), `webkit: ${file}`).toBe(true);
    expect(takes(project('firefox'), file), `firefox: ${file}`).toBe(true);
    for (const name of ['chromium', 'webkit', 'firefox']) expect(project(name).testDir).toBe('./e2e');
  }
  // Firefox's e2e project runs those two and nothing else of e2e/.
  const others = readdirSync(new URL('../e2e', import.meta.url)).filter((f) => f.endsWith('.spec.ts') && !['a11y.spec.ts', 'unusable.spec.ts'].includes(f));
  expect(others.length).toBeGreaterThan(5);
  for (const f of others) expect(takes(project('firefox'), `e2e/${f}`), f).toBe(false);
});
