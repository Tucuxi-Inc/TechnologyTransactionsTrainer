// Writes the public legal/ folder from the app's one source of legal text (M4 Task 8, PRD §9.3, §9.4):
//
//   node scripts/legal-md.mjs           writes legal/{terms,privacy,provider-notice,third-party-notices}.md
//   node scripts/legal-md.mjs --check   writes nothing; fails if a committed file is not what this would write
//
// The words are src/legal's (terms.ts, privacy.ts, provider-notice.ts, upload.ts, third-party.ts) and the Mapper's acknowledgement (M135 of
// src/ui/copy-batch-11.ts). Nothing is typed here that the app does not say, except the document titles, which are the files' names:
// "Provider notice", "Third-party notices", "npm packages" and "Rust crates in the Mac app" were marked OK by the lead, 2026-12-02
// (doc 3fe3e8f7, rev 19), as written.
// The app's own source files are read as they are: Node strips their types, and none of them imports anything but a sibling with its .ts extension (upload.ts takes provider-notice.ts).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const LEGAL_DIR = fileURLToPath(new URL('../../legal/', import.meta.url));

export const FILES = ['terms.md', 'privacy.md', 'provider-notice.md', 'third-party-notices.md'];

/** The app's legal text, loaded from src. */
export async function loadSources() {
  const at = (p) => import(new URL(p, import.meta.url).href);
  const [terms, privacy, provider, thirdParty, copy10, copy11, copy14, upload, desktop] = await Promise.all([
    at('../src/legal/terms.ts'),
    at('../src/legal/privacy.ts'),
    at('../src/legal/provider-notice.ts'),
    at('../src/legal/third-party.ts'),
    at('../src/ui/copy-batch-10.ts'),
    at('../src/ui/copy-batch-11.ts'),
    at('../src/ui/copy-batch-14.ts'),
    at('../src/legal/upload.ts'),
    at('../src/platform/desktop.ts'),
  ]);
  return { terms, privacy, provider, thirdParty, copy10, copy11, copy14, upload, desktop };
}

/** A paragraph of the source: its opening words, then the items of its list where it has one (lines starting "\n- "). */
function paragraph(text) {
  const [lead, ...items] = text.split('\n- ');
  return items.length === 0 ? lead : `${lead}\n\n${items.map((i) => `- ${i}`).join('\n')}`;
}

function sections(list) {
  return list.map((s) => `## ${s.heading}\n\n${s.paragraphs.map(paragraph).join('\n\n')}`).join('\n\n');
}

/** A licence text in a fence long enough that nothing inside it closes it. */
function fenced(text) {
  let fence = '```';
  while (text.includes(fence)) fence += '`';
  return `${fence}text\n${text}\n${fence}`;
}

function noticeGroups(groups, withBuilds) {
  return groups
    .map((g) => {
      const list = g.packages
        .map((p) => `- ${p.name} ${p.version} (${p.licence}${withBuilds && p.builds ? `; ${p.builds.join(' and ')}` : ''})`)
        .join('\n');
      return `${list}\n\n${fenced(g.text)}`;
    })
    .join('\n\n');
}

/** The standard licence texts the crates point to, under the heading third-party.ts gives, each under its SPDX id and its note. */
function standardTexts({ heading, texts }) {
  return `### ${heading}\n\n${texts.map((t) => `#### ${t.licence}\n\n${t.note}\n\n${fenced(t.text)}`).join('\n\n')}`;
}

/** TL1's closing clause in the app, where the privacy notice is on the same screen; and what the published terms.md says instead (the lead, 2026-12-08). */
export const TL1_APP_CLAUSE = 'the privacy notice follows the terms below.';
export const TL1_PUBLISHED_CLAUSE = 'the privacy notice is published separately, in privacy.md.';

/** TL1 for the published terms.md only: the app's TL1 with exactly that clause replaced. Throws if the clause is not found once, so a changed wording cannot skip it. */
export function publishedLead(lead) {
  const parts = lead.split(TL1_APP_CLAUSE);
  if (parts.length !== 2) throw new Error(`TL1 no longer holds "${TL1_APP_CLAUSE}" exactly once; the published variant cannot be derived`);
  return parts.join(TL1_PUBLISHED_CLAUSE);
}

/** The four files, by name, from what loadSources returns. Pure: the same sources give the same text. */
export function renderLegal({ terms, privacy, provider, thirdParty, copy10, copy11, copy14, upload, desktop }) {
  const { TERMS, TERMS_LEAD, TERMS_TITLE, PRIVACY_TITLE } = terms;
  const mapperUrl = desktop.OUTSIDE_URLS.find((u) => u.endsWith('/PublicReasoningMapper'));
  if (!mapperUrl) throw new Error("The Public Reasoning Mapper's address is not among the addresses the app opens");
  const link = copy11.MAPPER_ACK_LINK;
  const ack = copy11.MAPPER_ACK.replace(link, `[${link}](${mapperUrl})`);

  const files = {
    'terms.md': `# ${TERMS_TITLE}\n\n**${TERMS.notice}**\n\n${publishedLead(TERMS_LEAD)}\n\n${sections(TERMS.sections)}\n\n${copy10.TERMS_OF(TERMS.version)} ${copy10.COPYRIGHT}\n`,
    'privacy.md': `# ${PRIVACY_TITLE}\n\n${sections(privacy.PRIVACY.sections)}\n\n${copy10.COPYRIGHT}\n`,
    'provider-notice.md': `# Provider notice\n\n${[
      provider.YOU_CHOOSE_NOTICE,
      provider.ANTHROPIC_NOTICE,
      provider.OLLAMA_CHOICE_NOTICE,
      provider.OLLAMA_LOCAL_NOTICE,
      provider.OLLAMA_CLOUD_NOTICE,
      provider.RECOMMENDATION_NOTE,
    ].join('\n\n')}\n\n## ${provider.OWN_SEND_HEADING}\n\n${provider.OWN_SEND_PROVIDERS.map(provider.OWN_SEND_BODY).join('\n\n')}\n\n## ${copy14.NOTICE_HEADING}\n\n${provider.OWN_SEND_PROVIDERS.map((name) => upload.UPLOAD_LEGAL.notice(name, '')).join('\n\n')}\n\n${copy10.COPYRIGHT}\n`,
    'third-party-notices.md': `# Third-party notices\n\n${ack}\n\n## npm packages\n\n${noticeGroups([...thirdParty.THIRD_PARTY.npm, ...thirdParty.THIRD_PARTY.npmVendored], true)}\n\n### Named, in no build\n\n${Object.entries(thirdParty.THIRD_PARTY.npmNotBundledReasons).map(([k, why]) => `- ${k}: ${why}`).join('\n')}\n\n## Rust crates in the Mac app\n\n${noticeGroups(thirdParty.THIRD_PARTY.crates, false)}\n\n${standardTexts(thirdParty.THIRD_PARTY.standardTexts)}\n`,
  };
  if (Object.keys(files).sort().join() !== [...FILES].sort().join()) throw new Error('renderLegal and FILES disagree');
  return files;
}

async function main() {
  const check = process.argv.includes('--check');
  const files = renderLegal(await loadSources());
  const stale = [];
  for (const [name, text] of Object.entries(files)) {
    const path = join(LEGAL_DIR, name);
    if (check) {
      if (!existsSync(path) || readFileSync(path, 'utf8') !== text) stale.push(name);
    } else {
      mkdirSync(LEGAL_DIR, { recursive: true });
      writeFileSync(path, text);
    }
  }
  if (check) {
    if (stale.length > 0) {
      console.error(`legal/ is out of date: ${stale.join(', ')}. Run node scripts/legal-md.mjs.`);
      process.exit(1);
    }
    console.log('legal/ is up to date');
  } else {
    console.log(`legal/: wrote ${Object.keys(files).join(', ')}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
