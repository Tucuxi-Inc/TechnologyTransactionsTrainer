// What scripts/third-party.mjs and its test share (M4 Task 8): the packages a build is made of, their licence files, and the crates
// the Mac app is made of. Nothing here writes a file, runs a build or asks the network.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname, resolve } from 'node:path';

/** The files of a package or crate folder that hold its licence: LICENSE, LICENCE, COPYING, UNLICENSE and NOTICE, in any ending but .spdx. */
const LICENCE_FILE = /^(licen[sc]e|copying|unlicense|notice)([-._].*)?$/i;

/**
 * The licence text of the package or crate in `dir`: every licence file in it, in name order, one after another. Throws, naming
 * `label`, when it has none (a package whose licence cannot be found is never left out quietly).
 */
export function licenceTextOf(dir, label) {
  const names = existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isFile() && LICENCE_FILE.test(e.name) && !/\.spdx$/i.test(e.name) && !/\.(js|ts|mjs|cjs|json|map)$/i.test(e.name))
        .map((e) => e.name)
        .sort()
    : [];
  const texts = names.map((n) => readFileSync(join(dir, n), 'utf8').replace(/\r\n/g, '\n').trim()).filter((t) => t.length > 0);
  if (texts.length === 0) throw new Error(`No licence found for ${label}`);
  return texts.join('\n\n');
}

/** The folder of package `name` as `from` resolves it: the nearest node_modules up the tree holding it. */
function packageDir(name, from) {
  let dir = from;
  for (;;) {
    const candidate = join(dir, 'node_modules', name);
    if (existsSync(join(candidate, 'package.json'))) return candidate;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/** The licence field of a package.json, as one SPDX-like string. */
function licenceField(pkg) {
  if (typeof pkg.license === 'string') return pkg.license;
  if (pkg.license && typeof pkg.license.type === 'string') return pkg.license.type;
  if (Array.isArray(pkg.licenses)) return pkg.licenses.map((l) => l.type).join(' OR ');
  return '';
}

/**
 * Every package the app's runtime `dependencies` pull in, found as node resolves them from node_modules: `{ name, version, licence,
 * dir }`, once each, in name order (the optional ones of the lockfile have `dir: null`). devDependencies are never in it. Throws, naming the package, when one cannot be found.
 */
export function dependencyClosure(appDir) {
  const found = new Map();
  const walk = (name, from, via) => {
    const dir = packageDir(name, from);
    if (!dir) throw new Error(`${name} (needed by ${via}) is not installed`);
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    const key = `${pkg.name}@${pkg.version}`;
    if (found.has(key)) return;
    found.set(key, { name: pkg.name, version: pkg.version, licence: licenceField(pkg), dir });
    for (const dep of Object.keys(pkg.dependencies ?? {})) walk(dep, dir, key);
  };
  const top = JSON.parse(readFileSync(join(appDir, 'package.json'), 'utf8'));
  for (const name of Object.keys(top.dependencies ?? {})) walk(name, appDir, 'package.json');
  // optionalDependencies (pdfjs-dist's @napi-rs/canvas and its platform packages) are installed only where their platform matches, so
  // what is installed here would depend on the machine. They are taken from package-lock.json, which lists every platform's, and have
  // no `dir`. `via` is the package whose optionalDependencies name it (read from the lockfile or the installed host), `root` the
  // installed package that began the chain.
  const lockPath = join(appDir, 'package-lock.json');
  if (existsSync(lockPath)) {
    const locked = JSON.parse(readFileSync(lockPath, 'utf8')).packages ?? {};
    const optional = (name, version, licence, deps, via, root) => {
      const key = `${name}@${version}`;
      if (found.has(key)) return;
      found.set(key, { name, version, licence, dir: null, optional: true, via, root });
      for (const dep of Object.keys(deps ?? {})) {
        const entry = locked[`node_modules/${dep}`];
        if (entry) optional(dep, entry.version, entry.license ?? '', entry.optionalDependencies, name, root);
      }
    };
    for (const p of [...found.values()]) {
      if (!p.dir) continue;
      const deps = JSON.parse(readFileSync(join(p.dir, 'package.json'), 'utf8')).optionalDependencies;
      for (const dep of Object.keys(deps ?? {})) {
        const entry = locked[`node_modules/${dep}`];
        if (entry) optional(dep, entry.version, entry.license ?? '', entry.optionalDependencies, p.name, p.name);
      }
    }
  }
  return [...found.values()].sort((a, b) => (a.name === b.name ? a.version.localeCompare(b.version) : a.name.localeCompare(b.name)));
}

/** The names of the app's own dependencies that are fonts (@fontsource*): the build ships their files. */
export function fontPackages(appDir) {
  const top = JSON.parse(readFileSync(join(appDir, 'package.json'), 'utf8'));
  return Object.keys(top.dependencies ?? {}).filter((n) => n.startsWith('@fontsource')).sort();
}

/** The name of the crate a Cargo.toml describes: the Mac app's own, the one crate that may come from a path. */
export function ownCrateName(tomlText) {
  const name = /^\[package\][^[]*?^name\s*=\s*"([^"]+)"/ms.exec(tomlText)?.[1];
  if (!name) throw new Error('Cargo.toml names no package');
  return name;
}

/**
 * The crates in a Cargo.lock: `name@version`, sorted. Every one must come from a registry, except `ownName`, the app's own crate. A
 * crate from a git repository or a path (a source Cargo.lock gives as `git+...`, or not at all) throws, naming it: its licence cannot
 * be looked for in the registry cache, and it is never skipped.
 */
export function lockedCrates(lockText, ownName) {
  const out = [];
  for (const block of lockText.split(/\n\[\[package\]\]\n/).slice(1)) {
    const name = /^name = "([^"]+)"/m.exec(block)?.[1];
    const version = /^version = "([^"]+)"/m.exec(block)?.[1];
    if (!name || !version) continue;
    const source = /^source = "([^"]*)"/m.exec(block)?.[1];
    if (source === undefined && name === ownName) continue;
    if (source === undefined || !source.startsWith('registry+')) {
      throw new Error(`The crate ${name}@${version} comes from ${source ?? 'a path'}, not a registry: its licence cannot be taken from the registry cache`);
    }
    out.push(`${name}@${version}`);
  }
  return [...new Set(out)].sort();
}

/**
 * One line of `cargo tree --prefix none --format "{p}|{l}"`: the crate it names, or null for a line that is not one. The app's own
 * crate (shown with its path) is null; a proc-macro crate is a crate; any other parenthesis (a git repository, a path) throws,
 * naming the crate, so it is never skipped.
 */
export function crateOfTreeLine(line, ownName) {
  const m = /^(\S+) v(\S+)(?: \(([^)]*)\))?\|(.*?)(?: \(\*\))?$/.exec(line.trim());
  if (!m) return null;
  if (m[3] && m[3] !== 'proc-macro') {
    if (m[1] === ownName) return null;
    throw new Error(`The crate ${m[1]}@${m[2]} comes from ${m[3]}, not a registry: its licence cannot be taken from the registry cache`);
  }
  return { name: m[1], version: m[2], licence: m[4].trim() };
}

/** The licence of a package.json, as one string; throws, naming the package, when it names none. */
export function licenceOf(pkg) {
  const l = licenceField(pkg);
  if (l === '') throw new Error(`${pkg.name}@${pkg.version} names no licence in its package.json`);
  return l;
}

function* files(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* files(p);
    else yield p;
  }
}

/** The package folder a source path lies in: up to and including the package name after its last node_modules/. */
export function packageFolderOf(path) {
  const marker = path.lastIndexOf('/node_modules/');
  if (marker === -1) return null;
  const rest = path.slice(marker + '/node_modules/'.length).split('/');
  const name = rest[0].startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0];
  return path.slice(0, marker + '/node_modules/'.length) + name;
}

/**
 * What a build made in `outDir` with source maps holds: `packages`, a Map from each package folder its maps name to { name, version,
 * licence }, and `assets`, the files' names inside outDir.
 */
export function readBundle(outDir) {
  const dirs = new Set();
  const assets = [];
  for (const f of files(outDir)) {
    assets.push(f.slice(outDir.length + 1));
    if (!f.endsWith('.map')) continue;
    for (const source of JSON.parse(readFileSync(f, 'utf8')).sources ?? []) {
      if (source.includes('\0')) continue;
      const dir = packageFolderOf(resolve(dirname(f), source));
      if (dir) dirs.add(dir);
    }
  }
  const packages = new Map();
  for (const dir of dirs) {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    packages.set(dir, { name: pkg.name, version: pkg.version, licence: licenceOf(pkg) });
  }
  return { packages, assets };
}

/** The packages a build must hold if the maps were read at all: the web build's React, and the Mac build's bridge to the Mac. */
export const POSITIVE_CONTROL = { web: 'react', desktop: '@tauri-apps/api' };

/**
 * What is wrong with the source-map result, as sentences (none when it is sound): a build that yields no packages; a build missing the
 * package it cannot be without (POSITIVE_CONTROL); a top-level `dependencies` entry that no build holds and the reviewed `allowed` list
 * does not excuse (fonts are covered by their own path); an `allowed` entry that is not a dependency or is in fact bundled.
 * `builds` is { web: { packages }, desktop: { packages } }.
 */
export function bundleProblems({ builds, topDeps, fonts, allowed }) {
  const problems = [];
  const namesIn = (b) => new Set([...b.packages.values()].map((p) => p.name));
  const inBuild = {};
  for (const [build, b] of Object.entries(builds)) {
    inBuild[build] = namesIn(b);
    if (b.packages.size === 0) problems.push(`The ${build} build's source maps name no package at all`);
  }
  for (const [build, name] of Object.entries(POSITIVE_CONTROL)) {
    if (!inBuild[build]?.has(name)) problems.push(`${name} was not found in the ${build} build, which cannot be without it`);
  }
  const bundled = new Set(Object.values(inBuild).flatMap((s) => [...s]));
  for (const name of topDeps) {
    if (fonts.includes(name) || bundled.has(name) || allowed[name]) continue;
    problems.push(`${name} is a dependency that no build holds, and no reason is recorded for it`);
  }
  for (const [name, reason] of Object.entries(allowed)) {
    if (!topDeps.includes(name)) problems.push(`${name} has a reason to be left out (${reason}) but is not a dependency`);
    else if (bundled.has(name)) problems.push(`${name} has a reason to be left out (${reason}) but is in a build`);
  }
  return problems;
}

/** A licence file's text as it is compared and reproduced: CRLF made LF, and trimmed. */
export function normalisedText(path) {
  return readFileSync(path, 'utf8').replace(/\r\n/g, '\n').trim();
}

/** The SHA-256, in hex, of a text (as normalisedText gives it). */
export function sha256Of(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * The normalised text of the file at `path`, once its SHA-256 is `sha256`: the hash recorded next to the file's pinned name@version,
 * taken from the file as reviewed. Any other file, or any change to it, fails, naming the file. No licence wording is kept in the
 * scripts to check against: the hash is stricter than any clause check, and the scripts carry none of the text.
 */
export function checkedText({ path, sha256, label }) {
  if (!/^[0-9a-f]{64}$/.test(sha256 ?? '')) throw new Error(`${label}: no SHA-256 is recorded for ${path}`);
  const text = normalisedText(path);
  const got = sha256Of(text);
  if (got !== sha256) throw new Error(`${label}: ${path} is not the file recorded (its SHA-256 is ${got}, not ${sha256})`);
  return text;
}

/** The copyright line of a licence's standard form, as SPDX gives it for MIT and Zlib: it names no particular holder. */
export const STANDARD_COPYRIGHT_LINE = 'Copyright (c) <year> <copyright holders>';

/**
 * `text` in its standard form: its one copyright line (a line starting "Copyright") replaced by STANDARD_COPYRIGHT_LINE, and nothing
 * else changed. Throws, naming `label`, when it has no such line or more than one.
 */
export function standardForm(text, label) {
  const lines = text.split('\n');
  const at = lines.flatMap((l, i) => (/^\s*Copyright\b/.test(l) ? [i] : []));
  if (at.length !== 1) throw new Error(`${label} has ${at.length} copyright lines, not one: its standard form cannot be made`);
  lines[at[0]] = STANDARD_COPYRIGHT_LINE;
  return lines.join('\n');
}

/**
 * The text read from the file at `path`, checked by its recorded SHA-256 (checkedText); in its standard form when `standardise`.
 * Throws, naming `label` and the file, otherwise.
 */
export function standardTextOf({ path, sha256, standardise, label }) {
  const text = checkedText({ path, sha256, label });
  return standardise ? standardForm(text, label) : text;
}

/** The SPDX ids of a licence expression, in the order declared: "Zlib OR Apache-2.0 OR MIT", "MIT/Apache-2.0", "(MPL-2.0 OR Apache-2.0)". */
export function spdxIds(expression) {
  return expression
    .split(/\s+(?:OR|AND|WITH)\s+|\/|[()]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** A top-level string or string-array field of a Cargo.toml's [package] (as published, one line each), or undefined. */
export function cargoField(toml, field) {
  return new RegExp(`^${field}\\s*=\\s*(".*"|\\[.*\\])\\s*$`, 'm').exec(toml)?.[1]?.replace(/^"(.*)"$/, '$1');
}

/** The cargo registry cache's source folders (CARGO_HOME, or ~/.cargo). */
export function registryRoots() {
  const registry = join(process.env.CARGO_HOME ?? join(homedir(), '.cargo'), 'registry/src');
  return existsSync(registry) ? readdirSync(registry).map((d) => join(registry, d)) : [];
}

/** The folder of crate `name` at exactly `version` in the cargo registry cache, or null. */
export function crateDir(name, version) {
  return registryRoots().map((r) => join(r, `${name}-${version}`)).find((d) => existsSync(d)) ?? null;
}

/**
 * Why a sibling crate's licence file may not stand for a crate's (none when it may): both Cargo.tomls must declare `licence`, and
 * the sibling must name the same repository and the same authors.
 */
export function siblingProblems({ licence, crateToml, siblingToml }) {
  const problems = [];
  const own = cargoField(crateToml, 'license');
  const sib = cargoField(siblingToml, 'license');
  if (own !== licence) problems.push(`the crate declares ${own}, not ${licence}`);
  if (sib !== licence) problems.push(`the sibling declares ${sib}, not ${licence}`);
  const repo = cargoField(crateToml, 'repository');
  const sibRepo = cargoField(siblingToml, 'repository');
  if (!repo || sibRepo !== repo) problems.push(`the sibling names the repository ${sibRepo}, not ${repo}`);
  // The notice says "by the same authors": both must name some (an absent or empty list is none), and the same.
  const none = (a) => a === undefined || /^\[\s*\]$/.test(a);
  const authors = cargoField(crateToml, 'authors');
  const sibAuthors = cargoField(siblingToml, 'authors');
  if (none(authors) || none(sibAuthors)) problems.push('the crate or the sibling names no authors');
  else if (sibAuthors !== authors) problems.push('the sibling names other authors');
  return problems;
}
