// @vitest-environment node
// The public legal/ folder (M4 Task 8): the four files are what scripts/legal-md.mjs writes from the app's one source of legal text
// (src/legal), and nothing else is in the folder. A file edited by hand, or a source changed without the script run, fails here.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { FILES, loadSources, renderLegal } from './legal-md.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url));
const LEGAL = join(APP, '../legal');
const NAMES = ['privacy.md', 'provider-notice.md', 'terms.md', 'third-party-notices.md'];

describe('legal/*.md equal what legal-md.mjs writes from src/legal', () => {
  test('the script writes exactly the four files', async () => {
    expect(Object.keys(renderLegal(await loadSources())).sort()).toEqual(NAMES);
    expect([...FILES].sort()).toEqual(NAMES);
  });

  test.each(NAMES)('%s is committed exactly as the script writes it', async (name) => {
    const want = renderLegal(await loadSources())[name];
    expect(existsSync(join(LEGAL, name)), `legal/${name} has not been written: run node scripts/legal-md.mjs`).toBe(true);
    const got = readFileSync(join(LEGAL, name), 'utf8');
    // Not a diff of megabytes: the first line that differs, and nothing else.
    const a = got.split('\n');
    const b = want.split('\n');
    const at = a.findIndex((line, i) => line !== b[i]);
    expect(at === -1 && a.length === b.length ? 'same' : `legal/${name} differs from what the script writes, from line ${(at === -1 ? Math.min(a.length, b.length) : at) + 1}`).toBe('same');
  });

  test('the folder holds those four files and nothing else (a README or a hand-made file is a drift too)', () => {
    expect(readdirSync(LEGAL).sort()).toEqual(NAMES);
  });

  test('the script, run with --check, passes on the committed files and writes nothing', () => {
    const out = execFileSync(process.execPath, [join(APP, 'scripts/legal-md.mjs'), '--check'], { cwd: APP, encoding: 'utf8' });
    expect(out).toContain('legal/ is up to date');
  });
});

describe('what the files say', () => {
  test("the terms and the privacy notice carry every paragraph of src/legal, T0 in bold first, and their dated footers", async () => {
    const { terms, privacy } = await loadSources();
    const files = renderLegal({ ...(await loadSources()) });
    const t = files['terms.md'];
    expect(t.startsWith('# Terms of use\n')).toBe(true);
    expect(t).toContain(`**${terms.TERMS.notice}**`);
    for (const s of terms.TERMS.sections) for (const p of [s.heading, ...s.paragraphs]) expect(t, p.slice(0, 40)).toContain(p.split('\n- ')[0]);
    expect(t).toContain(`Terms of ${terms.TERMS.version}.`);
    const v = files['privacy.md'];
    expect(v.startsWith('# Privacy notice\n')).toBe(true);
    for (const s of privacy.PRIVACY.sections) for (const p of [s.heading, ...s.paragraphs]) expect(v, p.slice(0, 40)).toContain(p.split('\n- ')[0]);
  });

  test('the provider notice carries every notice and the own-text notice for each provider, in the lead\'s words', async () => {
    const src = await loadSources();
    const f = renderLegal(src)['provider-notice.md'];
    for (const p of src.provider.PROVIDER_NOTICE_PARAGRAPHS) expect(f, p.slice(0, 40)).toContain(p);
  });

  test('the third-party notices name the Public Reasoning Mapper with its link, and every package and crate once or more', async () => {
    const src = await loadSources();
    const f = renderLegal(src)['third-party-notices.md'];
    expect(f).toContain('The method behind the habit map comes from the [Public Reasoning Mapper](https://github.com/Tucuxi-Inc/PublicReasoningMapper).');
    for (const g of [...src.thirdParty.THIRD_PARTY.npm, ...src.thirdParty.THIRD_PARTY.crates]) {
      for (const p of g.packages) expect(f, `${p.name} ${p.version}`).toContain(`${p.name} ${p.version}`);
      expect(f).toContain(g.text.split('\n')[0]);
    }
  });

  test('the third-party notices reproduce each standard licence text once, under its heading, after the crates that point to it', async () => {
    const src = await loadSources();
    const f = renderLegal(src)['third-party-notices.md'];
    const { heading, texts } = src.thirdParty.THIRD_PARTY.standardTexts;
    const at = f.indexOf(`\n### ${heading}\n`);
    expect(at).toBeGreaterThan(f.indexOf('## Rust crates in the Mac app'));
    expect(f.split(`\n### ${heading}\n`)).toHaveLength(2);
    const section = f.slice(at);
    expect(texts.length).toBeGreaterThan(0);
    for (const t of texts) {
      expect(section.split(`\n#### ${t.licence}\n`), t.licence).toHaveLength(2);
      expect(section, t.licence).toContain(`#### ${t.licence}\n\n${t.note}\n\n`);
      expect(section.split(t.text), t.licence).toHaveLength(2);
    }
  });

  test('no file holds an absolute path with a user name', async () => {
    for (const [name, text] of Object.entries(renderLegal(await loadSources()))) expect(text, name).not.toMatch(/\/Users\/|\/home\/[a-z]/);
  });
});
