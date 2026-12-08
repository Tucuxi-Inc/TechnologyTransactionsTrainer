// Writes src/legal/third-party.ts: the licences of everything the two builds are made of (M4 Task 8, PRD §9.3).
//
//   node scripts/third-party.mjs
//
// npm: both builds (the web build, and the Mac app's, `--mode desktop`) are made into a scratch folder with source maps, and the
// packages their maps name are the packages in the bundles; the fonts the app ships (@fontsource*) are checked to be in both. Their
// licence texts come from the licence files in node_modules. A package the runtime dependencies pull in that neither map names is
// listed, by name, as not in a bundle.
// Mac: the crates `cargo tree` says the Mac app links (normal dependencies for both Apple targets, offline and locked: nothing is
// fetched, no tool is installed), with the licence files in the cargo registry cache. Crates in Cargo.lock that neither target links
// (Windows and Linux ones) are listed as not linked.
// A package or crate with no licence file stops the run and is named. Nothing is written until every one has its licence.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  bundleProblems,
  cargoField,
  crateDir,
  crateOfTreeLine,
  dependencyClosure,
  fontPackages,
  licenceOf,
  licenceTextOf,
  lockedCrates,
  ownCrateName,
  readBundle,
  siblingProblems,
  spdxIds,
  standardTextOf,
} from './third-party-lib.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url));
const TAURI = fileURLToPath(new URL('../../desktop/src-tauri/', import.meta.url));
const OUT = join(APP, 'src/legal/third-party.ts');
const TARGETS = ['aarch64-apple-darwin', 'x86_64-apple-darwin'];

/** The package.json script each mode's release build runs. The generator builds with what these scripts set, so it cannot drift. */
export const RELEASE_SCRIPTS = { web: 'build', desktop: 'build:desktop' };

/**
 * The environment a release script gives its `vite build`: the `NAME=value` words directly before it, in the script text `scripts`
 * (package.json's `scripts`). A script with no `vite build` fails, so a renamed script cannot pass quietly.
 */
export function releaseBuildEnv(scripts, name) {
  const script = scripts[name];
  if (typeof script !== 'string') throw new Error(`package.json has no script ${name}`);
  const step = script.split('&&').map((s) => s.trim()).find((s) => /(^|\s)vite build(\s|$)/.test(s));
  if (!step) throw new Error(`The ${name} script runs no vite build`);
  const env = {};
  for (const word of step.slice(0, step.indexOf('vite build')).trim().split(/\s+/).filter(Boolean)) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(word);
    if (!m) throw new Error(`The ${name} script puts "${word}" before vite build: not a NAME=value`);
    env[m[1]] = m[2];
  }
  return env;
}

/** The environment mode's release build gets: that of its own package.json script (RELEASE_SCRIPTS), from the package.json `scripts` given. */
export function modeBuildEnv(mode, scripts) {
  if (!RELEASE_SCRIPTS[mode]) throw new Error(`No release script is known for the ${mode} build`);
  return releaseBuildEnv(scripts, RELEASE_SCRIPTS[mode]);
}

/** Build `mode` into `outDir`, as the release does (the environment its package.json script sets), with source maps, and read what it holds (see readBundle). */
function bundled(mode, outDir) {
  const scripts = JSON.parse(readFileSync(join(APP, 'package.json'), 'utf8')).scripts;
  const env = { ...process.env, ...modeBuildEnv(mode, scripts) };
  const vite = join(APP, 'node_modules/vite/bin/vite.js');
  const args = [vite, 'build', '--sourcemap', '--outDir', outDir, '--emptyOutDir', ...(mode === 'desktop' ? ['--mode', 'desktop'] : [])];
  execFileSync(process.execPath, args, { cwd: APP, env, stdio: ['ignore', 'ignore', 'inherit'] });
  return readBundle(outDir);
}

/**
 * The top-level `dependencies` that may be in neither build, by name, each with its reason (for example "type-only" or "desktop
 * only"). A dependency neither build holds and not listed here fails the run, so a source-map read that went wrong cannot pass quietly.
 * The fontsource packages are covered by the fonts path. Empty today: every top-level dependency is in a bundle.
 */
export const NOT_BUNDLED_REASONS = {
  // Empty: the builds are made as the release makes them (with the draft-triage reader, VITE_TTT_TRIAGE=1), so pdfjs-dist and fflate
  // are in them and carry their licences. A reason for a package that is in a build fails the run.
};

/**
 * Where the standard text of each licence is taken from, by SPDX id: one file of an exact crate (in the cargo registry cache) or npm
 * package (installed) at an exact version whose Cargo.toml or package.json declares the licence, checked by `sha256`: the SHA-256 of
 * the file's normalised text (CRLF made LF, trimmed) as it was reviewed (checkedText). A file whose hash differs fails the run, naming
 * it. No licence wording is typed here or kept to check against. `standardise` marks the licences whose text names a holder: they are reproduced in their
 * SPDX standard form, the file's one copyright line replaced by "Copyright (c) <year> <copyright holders>" (standardForm), so that
 * the text stands for every package that points to it and names none of their holders wrongly (ruling of 2026-12-02).
 * The Apache-2.0 text is @opentelemetry/api's LICENSE, the source (`textFrom`) the standardwebhooks notice already used.
 */
export const STANDARD_SOURCES = {
  'Apache-2.0': { npm: true, name: '@opentelemetry/api', version: '1.10.0', file: 'LICENSE', sha256: '283ea6cc2997a1a70da0049e09adf9317bb60ca1b51279b65196b83a69e1996b' },
  MIT: { name: 'cfb', version: '0.14.0', file: 'LICENSE', standardise: true, sha256: '3ce3e2561c6a4cd41b435e1358d71aab5dbfe6b91a7e9b8b57df9a605c0ab87a' },
  'MPL-2.0': { name: 'cssparser', version: '0.37.0', file: 'LICENSE', sha256: 'c76f740d1521b9bed9ca7a04ad526c310493c62621b1341d623b431736533b30' },
  Zlib: { name: 'foldhash', version: '0.2.0', file: 'LICENSE', standardise: true, sha256: 'b1181a40b2a7b25cf66fd01481713bc1005df082c53ef73e851e55071b102744' },
};

/**
 * Code vendored inside a bundled package: it is in the bundle as part of the host package's own files, so no source map names it, and
 * its licence asks for its notice with every copy (ruling of 2026-12-08). Each entry is a decision, not a default. `files` are the host's
 * files the app imports; the run fails unless every one still holds this name and version and this copyright line (vendoredProblems),
 * so an upgrade of the host cannot leave the notice stale. The text is the standard MIT text with `copyright` as its copyright line,
 * as the bundle states it.
 */
export const VENDORED = [
  {
    name: 'core-js',
    version: '3.51.0',
    licence: 'MIT',
    host: 'pdfjs-dist',
    files: ['legacy/build/pdf.min.mjs', 'legacy/build/pdf.worker.min.mjs'],
    copyright: '© 2013–2025 Denis Pushkarev (zloirock.ru), 2025–2026 CoreJS Company (core-js.io). All rights reserved.',
  },
];

/** What of `entry` its host's files no longer hold: each file (read by `readText(relativePath)`) must name the version and the copyright line. */
export function vendoredProblems(entry, readText) {
  return entry.files.flatMap((f) => {
    const text = readText(f);
    const missing = [`version:"${entry.version}"`, `${entry.name}/blob/v${entry.version}/`, entry.copyright].filter((m) => !text.includes(m));
    return missing.length === 0 ? [] : [`${entry.host}/${f} no longer holds ${entry.name} ${entry.version} (missing ${missing.map((m) => JSON.stringify(m)).join(', ')})`];
  });
}

/** The notice groups of VENDORED: named as included inside the host, in the builds the host is in. */
export function vendoredNotices(standard, hosts, { vendored = VENDORED, dir: hostDir = (host) => join(APP, 'node_modules', host) } = {}) {
  return vendored.map((v) => {
    const host = hosts.find((h) => h.name === v.host);
    if (!host) throw new Error(`${v.name} is vendored inside ${v.host}, which no build holds: remove it from VENDORED`);
    const dir = hostDir(v.host);
    const problems = vendoredProblems(v, (f) => readFileSync(join(dir, f), 'utf8'));
    if (problems.length > 0) throw new Error(`A vendored notice is stale: ${problems.join('; ')}`);
    const licence = spdxIds(v.licence);
    if (licence.length !== 1 || !standard[licence[0]]) throw new Error(`${v.name} is under ${v.licence}, which has no standard text recorded`);
    const lines = standard[licence[0]].text.split('\n');
    const at = lines.findIndex((l) => /^\s*Copyright\b/.test(l));
    if (at < 0) throw new Error(`The standard ${v.licence} text has no copyright line to replace`);
    lines[at] = v.copyright;
    return { text: lines.join('\n'), packages: [{ name: `${v.name} (included inside ${v.host})`, version: v.version, licence: v.licence, builds: host.builds }] };
  });
}

/** Why a package the runtime dependencies pull in is in neither build: said in the output beside its name. */
export function notBundledReason(p) {
  if (p.name.startsWith('@types/')) return 'type definitions only, no code';
  if (p.optional) return `optional dependency of ${p.via}${p.root && p.root !== p.via ? ` (itself optional for ${p.root})` : ''}, not in a browser or Mac build`;
  return 'pulled in by a runtime dependency, but no build holds it';
}

/** The heading the standard texts are reproduced under, in the notices page and in legal/third-party-notices.md. */
export const STANDARD_HEADING = 'Standard licence texts';

/** The line above each standard text, by SPDX id: what it is. Reader-facing. */
const STANDARD_NOTES = {
  'Apache-2.0': 'The Apache License, Version 2.0, in its standard text.',
  MIT: "The MIT licence in its standard form. The copyright line is the standard form's placeholder, not a particular holder's.",
  'MPL-2.0': 'The Mozilla Public License, Version 2.0, in its standard text.',
  Zlib: "The Zlib licence in its standard form. The copyright line is the standard form's placeholder, not a particular holder's.",
};

/**
 * The sources (of STANDARD_SOURCES or CRATE_TEXT_FROM_SIBLING) that are not something the app ships, as `name@version (why)`: a crate
 * source must be among `crates`, the crates the Mac app links; an npm source among `npm`, the packages a build holds (both as
 * name@version). The run fails on any, so a text is never taken from a file that is only on this machine by chance.
 */
export function sourcesNotShipped({ sources, npm, crates }) {
  return sources.flatMap((s) => {
    const key = `${s.name}@${s.version}`;
    if (s.npm) return npm.includes(key) ? [] : [`${key} (a package no build holds)`];
    return crates.includes(key) ? [] : [`${key} (a crate the Mac app does not link)`];
  });
}

/** The path of the file `source` names for licence `id`, once its crate or package is found at that exact version and declares `id`. */
export function standardSourcePath(id, source) {
  const key = `${source.name}@${source.version}`;
  let dir;
  let declared;
  if (source.npm) {
    dir = join(APP, 'node_modules', source.name);
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    if (pkg.version !== source.version) throw new Error(`The source of the ${id} text, ${source.name}, is installed at ${pkg.version}, not ${source.version}`);
    declared = licenceOf(pkg);
  } else {
    dir = crateDir(source.name, source.version);
    if (!dir) throw new Error(`The source of the ${id} text, ${key} is not in the cargo registry cache`);
    declared = cargoField(readFileSync(join(dir, 'Cargo.toml'), 'utf8'), 'license') ?? '';
  }
  if (!spdxIds(declared).includes(id)) throw new Error(`The source of the ${id} text, ${key}, declares ${declared}: it does not declare ${id}`);
  return join(dir, source.file);
}

/** The standard text of each licence in STANDARD_SOURCES, by SPDX id, each read and checked. */
function standardTexts() {
  return Object.fromEntries(
    Object.entries(STANDARD_SOURCES).map(([id, source]) => {
      const label = `The ${source.file} of ${source.name}@${source.version}, taken for the ${id} text`;
      return [id, { licence: id, note: STANDARD_NOTES[id], text: standardTextOf({ path: standardSourcePath(id, source), sha256: source.sha256, standardise: source.standardise, label }) }];
    }),
  );
}

/**
 * The packages in a bundle that ship no licence file, by exact name@version. Each is a ruling by counsel, not a default: a new
 * version of the package fails the run again. `texts` are the standard texts reproduced in its notice, by SPDX id, after `note`.
 * standardwebhooks: ruling L1 of 2026-12-02, both the MIT and the Apache-2.0 texts, and the note says the package declares MIT while
 * its repository carries Apache-2.0.
 */
const NO_LICENCE_FILE = {
  'standardwebhooks@1.3.0': {
    licence: 'MIT (as its package.json declares); Apache-2.0 (as its repository carries)',
    note: "standardwebhooks 1.3.0 ships no licence file. The package declares MIT, while its repository, https://github.com/standard-webhooks/standard-webhooks, carries Apache-2.0. Both texts are reproduced here: the MIT licence in its standard form, whose copyright line is the standard form's placeholder rather than a particular holder's, and then the Apache License 2.0.",
    texts: ['MIT', 'Apache-2.0'],
  },
};

/**
 * The crates the Mac app links whose published package carries no licence file, by exact name@version. Each is a ruling for counsel,
 * not a default: a version not listed here fails the run. Their notice says what the crate's own Cargo.toml declares and where its
 * repository is, and (ruling L2 of 2026-12-02) points to the standard text of each licence it declares, reproduced once under
 * STANDARD_HEADING; a crate declaring a licence with no standard text recorded fails the run. A crate in CRATE_TEXT_FROM_SIBLING
 * reproduces its sibling's licence file instead.
 */
export const CRATE_NO_LICENCE_FILE = [
  'alloc-stdlib@0.3.0',
  'block2@0.6.2',
  'dispatch2@0.3.1',
  'objc2@0.6.5',
  'objc2-app-kit@0.3.2',
  'objc2-core-foundation@0.3.2',
  'objc2-encode@4.1.0',
  'objc2-exception-helper@0.1.1',
  'objc2-foundation@0.3.2',
  'objc2-quartz-core@0.3.2',
  'objc2-web-kit@0.3.2',
  'selectors@0.38.0',
];

/**
 * The crates of CRATE_NO_LICENCE_FILE whose notice reproduces a sibling crate's licence file verbatim (ruling of 2026-12-02): the
 * sibling is published from the same repository, with the same authors, and both Cargo.tomls declare `licence` (siblingProblems);
 * the run fails if either differs. The file is checked by `sha256`, as STANDARD_SOURCES are.
 */
export const CRATE_TEXT_FROM_SIBLING = {
  'alloc-stdlib@0.3.0': { name: 'alloc-no-stdlib', version: '3.0.0', file: 'LICENSE', licence: 'BSD-3-Clause', sha256: '6c91ec82929f91ffa341a9928e5c98b44767c6a1bb8d7789edad88d3fa5681af' },
};

/**
 * The notice of a crate published without a licence file that points to the standard texts: what its Cargo.toml declares, its
 * repository, and the pointer to the standard text of each licence it declares (each must be in `standard`, by SPDX id). A crate
 * under MPL-2.0 also says where its source is, as MPL-2.0 asks that recipients be told: the app takes it unmodified from the registry
 * (lockedCrates and crateOfTreeLine fail on a crate from git or a path).
 */
export function crateNoticeText({ name, version, licence, repository, standard }) {
  const ids = spdxIds(licence);
  for (const id of ids) if (!standard[id]) throw new Error(`${name}@${version} declares ${id}, which has no standard text recorded in STANDARD_SOURCES`);
  const list = ids.length === 1 ? ids[0] : `${ids.slice(0, -1).join(', ')} and ${ids.at(-1)}`;
  const pointer =
    ids.length === 1
      ? `The standard text of ${list} is reproduced once, under "${STANDARD_HEADING}", below.`
      : `The standard texts of ${list} are reproduced once each, under "${STANDARD_HEADING}", below.`;
  const source = ids.includes('MPL-2.0') ? ` Its source is available at its public repository, ${repository}. The app does not modify it.` : '';
  return `${name} ${version} is published without a licence file. Its Cargo.toml declares the licence ${licence}. Its repository is ${repository}. ${pointer}${source}`;
}

/** One group per distinct licence text, its packages sorted; the groups sorted by their first package. */
function grouped(entries) {
  const byText = new Map();
  for (const e of entries) {
    const { text, ...pkg } = e;
    if (!byText.has(text)) byText.set(text, []);
    byText.get(text).push(pkg);
  }
  const cmp = (a, b) => (a.name === b.name ? a.version.localeCompare(b.version) : a.name.localeCompare(b.name));
  return [...byText.entries()]
    .map(([text, packages]) => ({ text, packages: packages.sort(cmp) }))
    .sort((a, b) => cmp(a.packages[0], b.packages[0]));
}

function npmNotices(standard) {
  const scratch = mkdtempSync(join(tmpdir(), 'ttt-third-party-'));
  try {
    const builds = { web: bundled('web', join(scratch, 'web')), desktop: bundled('desktop', join(scratch, 'desktop')) };
    const fonts = fontPackages(APP);
    // A source-map read that came back empty or partial must not pass: each build holds packages, react and the bridge to the Mac are
    // found where they must be, and every top-level dependency is in a build or has a reason recorded.
    const topDeps = Object.keys(JSON.parse(readFileSync(join(APP, 'package.json'), 'utf8')).dependencies);
    const problems = bundleProblems({ builds, topDeps, fonts, allowed: NOT_BUNDLED_REASONS });
    if (problems.length > 0) throw new Error(`The builds' source maps do not hold up: ${problems.join('; ')}`);
    // The fonts' files are in both builds: a woff2 named for each family.
    for (const [build, { assets }] of Object.entries(builds)) {
      for (const font of fonts) {
        const family = font.split('/')[1];
        if (!assets.some((a) => a.endsWith('.woff2') && a.includes(family))) throw new Error(`The ${build} build holds no file of the font ${font}`);
      }
    }
    // Every package either build names, by its folder, with the builds it is in. The fonts are CSS only, so no map names them.
    const byDir = new Map();
    for (const [build, { packages }] of Object.entries(builds)) {
      for (const [dir, p] of packages) {
        if (!byDir.has(dir)) byDir.set(dir, { ...p, builds: [] });
        byDir.get(dir).builds.push(build);
      }
    }
    for (const font of fonts) {
      const dir = join(APP, 'node_modules', font);
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      byDir.set(dir, { name: pkg.name, version: pkg.version, licence: licenceOf(pkg), builds: ['web', 'desktop'] });
    }
    const entries = [...byDir.entries()].map(([dir, p]) => {
      const key = `${p.name}@${p.version}`;
      const supplement = NO_LICENCE_FILE[key];
      if (!supplement) return { ...p, text: licenceTextOf(dir, key) };
      // Only this exact version, and only when the package still ships no licence file of its own.
      let own = null;
      try {
        own = licenceTextOf(dir, key);
      } catch {
        // none, as recorded
      }
      if (own !== null) throw new Error(`${key} now ships a licence file: remove its entry from NO_LICENCE_FILE`);
      // Each text was checked by its file's recorded SHA-256 when it was read (standardTexts).
      const texts = supplement.texts.map((id) => standard[id].text);
      return { ...p, licence: supplement.licence, text: [supplement.note, ...texts].join('\n\n') };
    });
    const noticed = new Set(entries.map((e) => `${e.name}@${e.version}`));
    const unbundled = dependencyClosure(APP).filter((p) => !noticed.has(`${p.name}@${p.version}`));
    const notBundled = unbundled.map((p) => `${p.name}@${p.version}`).sort();
    const reasons = Object.fromEntries(notBundled.map((k) => [k, notBundledReason(unbundled.find((p) => `${p.name}@${p.version}` === k))]));
    return { npm: grouped(entries), npmVendored: vendoredNotices(standard, entries), npmNotBundled: notBundled, npmNotBundledReasons: reasons, fonts };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

const OWN_CRATE = ownCrateName(readFileSync(join(TAURI, 'Cargo.toml'), 'utf8'));

function crateNotices(standard) {
  const linked = new Map();
  for (const target of TARGETS) {
    const out = execFileSync('cargo', ['tree', '--locked', '--offline', '-e', 'normal', '--target', target, '--prefix', 'none', '--format', '{p}|{l}'], {
      cwd: TAURI,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    for (const line of out.split('\n')) {
      // The app's own crate is skipped; a crate from git or a path throws, naming it.
      const c = crateOfTreeLine(line, OWN_CRATE);
      if (c) linked.set(`${c.name}@${c.version}`, c);
    }
  }
  const missing = [];
  const pointed = new Set();
  const entries = [...linked.values()].flatMap((c) => {
    const key = `${c.name}@${c.version}`;
    const dir = crateDir(c.name, c.version);
    if (!dir) {
      missing.push(`${key} (not in the cargo registry cache)`);
      return [];
    }
    if (!c.licence) {
      missing.push(`${key} (names no licence)`);
      return [];
    }
    try {
      return [{ ...c, text: licenceTextOf(dir, `crate ${key}`) }];
    } catch {
      if (!CRATE_NO_LICENCE_FILE.includes(key)) {
        missing.push(`${key} (no licence file)`);
        return [];
      }
      // A reviewed crate: published without a licence file. The notice says so, with what its own Cargo.toml declares.
      const crateToml = readFileSync(join(dir, 'Cargo.toml'), 'utf8');
      const repository = /^repository\s*=\s*"([^"]+)"/m.exec(crateToml)?.[1];
      if (!repository) {
        missing.push(`${key} (no licence file, and no repository named in its Cargo.toml)`);
        return [];
      }
      const sibling = CRATE_TEXT_FROM_SIBLING[key];
      if (sibling) {
        const sibKey = `${sibling.name}@${sibling.version}`;
        const sibDir = crateDir(sibling.name, sibling.version);
        if (!sibDir) throw new Error(`${key}'s licence text is to come from ${sibKey}, which is not in the cargo registry cache`);
        const problems = siblingProblems({ licence: sibling.licence, crateToml, siblingToml: readFileSync(join(sibDir, 'Cargo.toml'), 'utf8') });
        if (problems.length > 0) throw new Error(`${sibKey} cannot stand for ${key}: ${problems.join('; ')}`);
        const text = standardTextOf({ path: join(sibDir, sibling.file), sha256: sibling.sha256, label: `The ${sibling.file} of ${sibKey}, taken for ${key}` });
        const note = `${c.name} ${c.version} is published without a licence file. Its Cargo.toml declares the licence ${c.licence}. Its repository is ${repository}. The text below is the ${sibling.file} of its sibling crate ${sibling.name} ${sibling.version}, which declares the same licence and is published from the same repository by the same authors.`;
        return [{ ...c, text: `${note}\n\n${text}` }];
      }
      for (const id of spdxIds(c.licence)) pointed.add(id);
      return [{ ...c, text: crateNoticeText({ ...c, repository, standard }) }];
    }
  });
  if (missing.length > 0) throw new Error(`No licence found for: ${missing.join('; ')}`);
  // Each standard text a crate points to, once, in SPDX id order; none that no crate points to.
  const reproduced = { heading: STANDARD_HEADING, texts: [...pointed].sort().map((id) => standard[id]) };
  const locked = lockedCrates(readFileSync(join(TAURI, 'Cargo.lock'), 'utf8'), OWN_CRATE);
  const notLinked = locked.filter((k) => !linked.has(k));
  return { crates: grouped(entries), cratesNotLinked: notLinked, standardTexts: reproduced };
}

const count = (groups) => groups.reduce((n, g) => n + g.packages.length, 0);
const header = `// Generated by scripts/third-party.mjs: do not edit by hand. The licences of what the web build and the Mac app are made of
// (M4 Task 8, PRD §9.3): the npm packages in either build's bundles and the fonts the app ships, and the crates the Mac app links.
// A group is one licence text and the packages it covers. \`npmNotBundled\` names the packages the runtime dependencies pull in that
// neither build holds; \`cratesNotLinked\`, the crates in Cargo.lock that the Mac builds do not link. \`standardTexts\` holds the standard
// text of each licence that a crate published without a licence file points to, once each.

export interface NoticePackage {
  name: string;
  version: string;
  licence: string;
  /** The builds that hold it; npm packages only. */
  builds?: ('web' | 'desktop')[];
}

export interface NoticeGroup {
  text: string;
  packages: NoticePackage[];
}

export interface StandardText {
  /** The SPDX id. */
  licence: string;
  /** What the text is, in a line above it. */
  note: string;
  text: string;
}

export interface ThirdParty {
  npm: (Omit<NoticeGroup, 'packages'> & { packages: (NoticePackage & { builds: ('web' | 'desktop')[] })[] })[];
  /** Code vendored inside a bundled package, named with its host. */
  npmVendored: NoticeGroup[];
  npmNotBundled: string[];
  /** Why each of npmNotBundled is in neither build, by its name@version. */
  npmNotBundledReasons: Record<string, string>;
  fonts: string[];
  crates: NoticeGroup[];
  cratesNotLinked: string[];
  standardTexts: { heading: string; texts: StandardText[] };
}

export const THIRD_PARTY: ThirdParty = `;

/**
 * Makes both builds and reads the crates, and returns src/legal/third-party.ts as it would be written. Writes nothing.
 *   node scripts/third-party.mjs           writes it
 *   node scripts/third-party.mjs --check   writes nothing; exits 1 if the committed file is not what this makes
 */
export function generate() {
  const standard = standardTexts();
  const data = { ...npmNotices(standard), ...crateNotices(standard) };
  const keysOf = (groups) => groups.flatMap((g) => g.packages.map((p) => `${p.name}@${p.version}`));
  const outside = sourcesNotShipped({ sources: [...Object.values(STANDARD_SOURCES), ...Object.values(CRATE_TEXT_FROM_SIBLING)], npm: keysOf(data.npm), crates: keysOf(data.crates) });
  if (outside.length > 0) throw new Error(`A licence text is taken from something the app does not ship: ${outside.join('; ')}`);
  return { data, text: `${header}${JSON.stringify(data, null, 2)};\n` };
}

function main() {
  const { data, text } = generate();
  if (process.argv.includes('--check')) {
    if (!existsSync(OUT) || readFileSync(OUT, 'utf8') !== text) {
      console.error('src/legal/third-party.ts is out of date: run node scripts/third-party.mjs.');
      process.exit(1);
    }
    console.log('third-party.ts is up to date');
    return;
  }
  writeFileSync(OUT, text);
  console.log(`third-party.ts: ${count(data.npm)} npm packages in ${data.npm.length} licence texts (${data.npmNotBundled.length} not bundled), ${count(data.crates)} crates in ${data.crates.length} licence texts (${data.cratesNotLinked.length} not linked)`);
  const byLicence = new Map();
  for (const p of [...data.npm, ...data.crates].flatMap((g) => g.packages)) byLicence.set(p.licence, (byLicence.get(p.licence) ?? 0) + 1);
  console.log([...byLicence.entries()].sort((a, b) => b[1] - a[1]).map(([l, n]) => `${n} ${l}`).join('\n'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
