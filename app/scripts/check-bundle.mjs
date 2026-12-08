// Run after `npm run build`. Fails if the production bundle carries test code (the scripted
// provider's error text, its page hook, any reply from an e2e script file, or the tests' frozen content) or an API key: anything shaped
// like an Anthropic key, or the developer's own key from .env.local or the shell. Fails too if a card's
// body is in the entry chunk (bodies are fetched when a session uses them; only the sample's are held
// from the start) or if the tests' whole-set reader (src/content/whole-set.ts) is in the build at all.
// Of the orchestration file's statements (cards/orchestration.json): a pattern statement's text is nowhere in the build (the
// app takes its trigger marks, which hold no text), and a depth statement's text is only in a chunk of its own habit's
// statements: never in the entry chunk, never beside another habit's. The tests' made-up depth statements (their text and the
// app's ids for them) are nowhere in a normal build.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { valueFromText } from './env-value.mjs';
import { mapChunkProblems } from './map-chunk.mjs';
import { threeChunkProblems } from './three-chunk.mjs';

const app = fileURLToPath(new URL('..', import.meta.url));
// The folder to check: dist by default; pass another (for example dist-e2e) to see the check fail.
const dist = resolve(app, process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'dist');
// --desktop: the Mac app's build (dist-desktop, `npm run build:desktop`), whose page carries tauri.conf.json's policy, not index.html's
// (vite-desktop.ts). Every other check is the same.
const DESKTOP = process.argv.includes('--desktop');

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else yield p;
  }
}

// A file in a message: its path inside the build being checked, the same wherever the checkout and the build lie.
const nameOf = (f) => relative(dist, f);

// Every end-to-end script's replies: each string in a reply, at any depth, of 25 characters or more (shorter ones, such
// as a fact id or a failure reason, could be ordinary words of the app). A script folder with nothing to look for fails.
const scriptDir = join(app, 'e2e/scripts');
const scriptFiles = readdirSync(scriptDir).filter((n) => n.endsWith('.json')).sort();
const leaves = (v) => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(leaves) : []);
const scriptPhrases = scriptFiles.flatMap((n) => JSON.parse(readFileSync(join(scriptDir, n), 'utf8')).flatMap((e) => leaves(e.reply)).filter((t) => t.length >= 25));
// The scripted provider's error text, and the name of the end-to-end build's page hook (src/provider/e2e-harness.ts).
// 'dev:attempts:' is the key prefix of the development-only attempt record (src/store/attempt-record.ts), and 'dev:calls:' that of
// the development-only record of a played session's calls (src/dev/call-record.ts).
// 'data-e2e-nodes' is the 3D graph's list of its places' screen positions, written only in the end-to-end build (src/ui/map/Map3D.tsx,
// Task 18); 'data-e2e-places' was Task 17's, and stays forbidden.
// The Mac self-test drive (src/platform/mac-selftest.ts, compiled in only by VITE_MAC_SELFTEST=1): its marker, and the names of the
// native self-test commands it calls (desktop/src-tauri/src/selftest.rs). A build holding any of them could drive itself.
const MAC_SELFTEST = ['ttt-mac-selftest-9b4e', 'selftest_mode', 'selftest_say', 'selftest_quit', 'selftest_step', 'TTT_MAC_SELFTEST'];
const phrases = ['script exhausted for', '__tttE2E', 'dev:attempts:', 'dev:calls:', 'data-e2e-places', 'data-e2e-nodes', ...MAC_SELFTEST, ...new Set(scriptPhrases)];

// The developer's key, if this machine has one. It is compared, never printed.
const DEV_KEY_VAR = 'TTT_DEV_ANTHROPIC_KEY';
// The measuring runner's token for Ollama's cloud API (scripts/ttt-suite/src/cloud.ts): neither its name nor its value may be in a
// build. Found the same way as the developer key above, from this process's environment and from the same .env files; never printed.
const CLOUD_KEY_VAR = 'TTT_DEV_OLLAMA_CLOUD_KEY';
// The values of one variable: from this process's environment and from the app's .env files. Compared, never printed.
function valuesOf(variable) {
  const values = new Set();
  if (process.env[variable]?.trim()) values.add(process.env[variable].trim());
  for (const name of ['.env', '.env.local', '.env.development', '.env.development.local', '.env.production', '.env.production.local']) {
    const file = join(app, name);
    if (!existsSync(file)) continue;
    // The runner's own rule (env-value.mjs), so the text looked for is the text the runner sends.
    const value = valueFromText(readFileSync(file, 'utf8'), variable);
    if (value) values.add(value);
  }
  return values;
}
const devKeys = valuesOf(DEV_KEY_VAR);
const cloudKeys = valuesOf(CLOUD_KEY_VAR);
const KEY_SHAPED = /sk-ant-[A-Za-z0-9_-]{20,}/;
// The tests' frozen content (src/test-content) belongs only in the end-to-end build.
const TEST_CONTENT_MARKER = 'ttt-test-content-7f3a';
// The frozen JSON itself, whether or not the marker came with it: src/test-content/raw.ts globs
// ./cards/*.json and ./scenarios/*.json, and the bundler keeps those keys as quoted strings. The public
// content's glob in content/bundled.ts emits "../../../cards/..." keys, which this does not match.
const TEST_CONTENT_PATH = /["'`]\.\/(?:cards|scenarios)\/[^"'`]*\.json["'`]/;
// src/content/whole-set.ts: the tests' eager read of every card. Never in a build.
const WHOLE_SET_MARKER = 'ttt-whole-set-5c19';

// The development switch that asks Home for a "do less" point (src/dev/force-less.ts, reached only through a dynamic import behind
// import.meta.env.DEV): a string of that module alone. A build that holds it shipped the module.
const FORCE_LESS_MARKER = 'ttt-force-less-dev-6e1b';
// The development record of a played session's model calls (src/dev/call-record.ts, reached only through a dynamic import behind
// import.meta.env.DEV): a string of that module alone. A build that holds it shipped the module.
const CALL_RECORD_MARKER = 'ttt-call-record-dev-4d27';
// The draft-triage PDF library (pdfjs-dist, src/doc/pdf.ts, reached only through loadReader's dynamic import): a string of its core
// (the fake-worker message) and one of its worker module (a parser error). Neither may be in the entry chunk: a learner who never reads
// a PDF never loads them.
const PDF_LIBRARY_MARKERS = ['Setting up fake worker', 'Invalid PDF structure'];

// A card's body text that must not be in the entry chunk: a run of plain words from one criterion's
// reasoning of a habit card the sample scenario does not name (the sample's cards are held from the
// start by design). Plain words survive the bundler's JSON escaping unchanged.
// The folder holding cards/ and scenarios/: beside the app, unless TTT_CONTENT_ROOT names another (the check's own tests).
const content = process.env.TTT_CONTENT_ROOT ? resolve(process.env.TTT_CONTENT_ROOT) : join(app, '..');
const ORCHESTRATION_FILE = 'orchestration.json';
// Neither the order file nor the orchestration file is a card.
const readJson = (dir) =>
  readdirSync(join(content, dir))
    .filter((n) => n.endsWith('.json') && n !== '_order.json' && n !== ORCHESTRATION_FILE)
    .sort()
    .map((n) => JSON.parse(readFileSync(join(content, dir, n), 'utf8')));
const allCards = readJson('cards');
const sample = readJson('scenarios').find((s) => s.sample);
const sampleIds = new Set(sample ? [...sample.points.map((p) => p.habit), ...sample.topics] : []);
const bodyProbe = (() => {
  for (const card of allCards) {
    if (card.kind !== 'habit' || sampleIds.has(card.id)) continue;
    for (const c of card.criteria ?? []) {
      const runs = (c.reasoning ?? '').match(/[A-Za-z0-9 ]{24,}/g) ?? [];
      const longest = runs.sort((a, b) => b.length - a.length)[0]?.trim();
      if (longest && longest.length >= 24) return { card: card.id, text: longest };
    }
  }
  return null;
})();

// The orchestration file's statements: from each text, its longest run of plain words (24 characters or more), unless a card's
// own text holds it too (a card's text is in the build by design). Patterns: at most 200, spread evenly over the file, looked
// for everywhere. Depth: one per statement, each with the habits whose statement holds it, looked for chunk by chunk. No file:
// nothing to look for, and the pass line says so. A file that cannot be read as JSON is the build's warning, not this check's
// failure.
const orchestrationPath = join(content, 'cards', ORCHESTRATION_FILE);
const STATEMENT_FIELDS = ['text', 'when', 'why', 'does', 'gives_up', 'note_for_later', 'instead_says'];
const DEPTH_LISTS = ['in_full_when', 'lightly_when', 'not_at_all_when'];
const longestRun = (t) => (t.match(/[A-Za-z0-9 ]{24,}/g) ?? []).map((r) => r.trim()).sort((a, b) => b.length - a.length)[0] ?? '';
const statementsOf = (list) => (Array.isArray(list) ? list : []).filter((st) => st && typeof st === 'object');
// With the lead's own notes on a statement (`expert_note`, a list): a depth statement's go in its habit's chunk, a pattern statement's nowhere.
const textsOf = (st) => [
  ...STATEMENT_FIELDS.flatMap((k) => (typeof st[k] === 'string' ? [st[k]] : [])),
  ...(Array.isArray(st.expert_note) ? st.expert_note.filter((n) => typeof n === 'string') : []),
];
const cardText = JSON.stringify(allCards);
const orchestration = (() => {
  if (!existsSync(orchestrationPath)) return { state: 'absent', phrases: [], depth: new Map() };
  let file;
  try {
    file = JSON.parse(readFileSync(orchestrationPath, 'utf8'));
  } catch {
    return { state: 'unreadable', phrases: [], depth: new Map() };
  }
  // Each habit's depth text, whole. A phrase's owners are every habit whose depth text holds it (one text can sit on several
  // cards, and one statement can quote another's words), never only the habit it was taken from.
  const habitText = new Map();
  for (const d of Array.isArray(file?.depth) ? file.depth : []) {
    const card = String(d?.card);
    habitText.set(card, `${habitText.get(card) ?? ''}${JSON.stringify(DEPTH_LISTS.flatMap((part) => statementsOf(d?.[part]).flatMap(textsOf)))}`);
  }
  const ownersOf = (phrase) => new Set([...habitText].filter(([, t]) => t.includes(phrase)).map(([card]) => card));
  // Depth: phrase -> its owners. One phrase per statement: the longest run of plain words among its fields.
  const depth = new Map();
  for (const d of Array.isArray(file?.depth) ? file.depth : []) {
    for (const part of DEPTH_LISTS) {
      for (const st of statementsOf(d?.[part])) {
        const run = textsOf(st).map(longestRun).sort((a, b) => b.length - a.length)[0] ?? '';
        if (run.length < 24 || cardText.includes(run) || depth.has(run)) continue;
        depth.set(run, ownersOf(run));
      }
    }
  }
  // Patterns: at most 200 runs, spread evenly. A run that also stands in some habit's depth text is in that habit's chunk by
  // right, so it is held to the depth rule with those habits as its owners; every other run is allowed nowhere. No sampled
  // run is left unlooked for.
  const texts = [];
  for (const p of Array.isArray(file?.patterns) ? file.patterns : []) for (const part of ['calls_it_in', 'branches', 'self_questions']) statementsOf(p?.[part]).forEach((st) => texts.push(...textsOf(st)));
  const runs = [...new Set(texts.map(longestRun).filter((r) => r.length >= 24))];
  const picked = [];
  const step = Math.max(1, Math.floor(runs.length / 200));
  for (let i = 0; i < runs.length && picked.length < 200; i += step) {
    if (cardText.includes(runs[i])) continue;
    const owners = ownersOf(runs[i]);
    if (owners.size === 0) picked.push(runs[i]);
    else if (!depth.has(runs[i])) depth.set(runs[i], owners);
  }
  return { state: 'present', phrases: picked, depth };
})();

// The tests' made-up depth statements (src/test-content/orchestration.json): their texts' plain-word runs and the app's ids for
// them (the text after the last "." of the file's id) belong only in the end-to-end build.
const testOrchestrationPath = join(app, 'src', 'test-content', ORCHESTRATION_FILE);
const testDepthPhrases = (() => {
  if (!existsSync(testOrchestrationPath)) return [];
  const file = JSON.parse(readFileSync(testOrchestrationPath, 'utf8'));
  const out = [];
  for (const d of file.depth ?? []) {
    for (const part of DEPTH_LISTS) {
      for (const st of statementsOf(d[part])) {
        out.push(...textsOf(st).map(longestRun).filter((r) => r.length >= 24));
        if (typeof st.id === 'string') out.push(st.id.slice(st.id.lastIndexOf('.') + 1));
      }
    }
  }
  return [...new Set(out.filter((x) => x.length >= 6))];
})();
// The orchestration schema's own words (src/content/orchestration.ts): field names and its message for an empty mark. The
// schema and its check are the build's; a dist/ that holds them ships the module, whatever the file says.
const SCHEMA_WORDS = ['calls_it_in', 'self_questions', 'in_full_when', 'not_at_all_when', 'note_for_later', 'reworded_at_review', 'detail_confirmed', 'detail_reworded_at_review', 'expert_note_from', 'a mark holds kind or mixed; an unmarked line is null'];

let found = 0;
const fail = (msg) => {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
};
if (testDepthPhrases.length === 0) fail(`${testOrchestrationPath} holds no test depth statement to look for: the test-content check would look at nothing`);
if (orchestration.state === 'present' && orchestration.phrases.length === 0 && orchestration.depth.size === 0) fail(`${orchestrationPath} holds no statement text to look for: the orchestration check would look at nothing`);
if (scriptFiles.length === 0 || scriptPhrases.length === 0) fail(`no end-to-end script text to look for in ${scriptDir}: the script check would look at nothing`);
// Never pass by looking at nothing: there must be a built page and built scripts to look at.
let all = [];
try {
  all = [...files(dist)];
} catch (e) {
  fail(`could not read ${dist} (run "npm run build" first): ${e.message}`);
}
if (!all.includes(join(dist, 'index.html'))) fail(`${dist}/index.html is missing`);
if (!all.some((f) => f.startsWith(join(dist, 'assets')) && f.endsWith('.js'))) fail(`no .js file under ${dist}/assets`);
// The entry chunk: the module script index.html loads.
const entrySrc = readFileSync(join(dist, 'index.html'), 'utf8').match(/<script[^>]*type="module"[^>]*src="\/?([^"]+\.js)"/)?.[1];
if (!entrySrc) fail(`${dist}/index.html names no module script`);
const entry = join(dist, entrySrc);
if (!all.includes(entry)) fail(`the entry chunk ${entrySrc} named in index.html is missing`);

// What the build that made this dist/ did with the orchestration file (vite-card-index.ts writes it, outside dist/, one record
// per output folder). With a file on disk the record must be there, for this build (its entry chunk) and this version of the
// file (its sha-256): never pass by not knowing. Taken (accepted, habits > 0): its depth text is held to the depth rule, and
// as many chunks must hold it as the build made. Refused, or no habit: no depth text anywhere.
const recordDir = process.env.TTT_BUILD_RECORD_DIR ? resolve(process.env.TTT_BUILD_RECORD_DIR) : join(app, 'node_modules', '.ttt', 'depth-build');
const recordPath = join(recordDir, `${createHash('sha256').update(resolve(dist)).digest('hex').slice(0, 16)}.json`);
let depthTaken = false;
let depthHabits = 0;
if (orchestration.state !== 'absent') {
  let record;
  try {
    record = JSON.parse(readFileSync(recordPath, 'utf8'));
  } catch {
    fail(`the build did not say what it did with ${orchestrationPath}: no readable record at ${recordPath} (run "npm run build")`);
  }
  if (typeof record?.accepted !== 'boolean' || !Number.isInteger(record?.habits) || record.habits < 0) fail(`the build's record at ${recordPath} is not one this check can read`);
  if (record.entry !== entrySrc) fail(`the build's record at ${recordPath} describes another build (entry chunk ${record.entry}, not ${entrySrc}) (run "npm run build")`);
  const onDisk = createHash('sha256').update(readFileSync(orchestrationPath)).digest('hex');
  if (record.file !== onDisk) fail(`the build's record at ${recordPath} describes another version of ${orchestrationPath} (run "npm run build")`);
  depthTaken = record.accepted && record.habits > 0;
  depthHabits = record.habits;
}
if (!bodyProbe) fail('no criterion reasoning of a card outside the sample to look for: the entry-chunk check would look at nothing');
let probeSeen = false;
const depthChunks = new Set();

try {
  for (const f of all) {
    if (/\.(woff2?|png|ico|svg)$/.test(f)) continue;
    const text = readFileSync(f, 'utf8');
    if (KEY_SHAPED.test(text)) {
      console.error(`FAIL: ${nameOf(f)} contains something shaped like an Anthropic API key`);
      found++;
    }
    for (const key of devKeys) {
      if (text.includes(key)) {
        console.error(`FAIL: ${nameOf(f)} contains the developer key from ${DEV_KEY_VAR}`);
        found++;
      }
    }
    if (text.includes(CLOUD_KEY_VAR)) {
      console.error(`FAIL: ${nameOf(f)} contains the name ${CLOUD_KEY_VAR}, the runner's cloud token's variable`);
      found++;
    }
    for (const key of cloudKeys) {
      if (text.includes(key)) {
        console.error(`FAIL: ${nameOf(f)} contains the cloud key's value (${CLOUD_KEY_VAR}); the value is not shown`);
        found++;
      }
    }
    if (text.includes(WHOLE_SET_MARKER)) {
      console.error(`FAIL: ${nameOf(f)} contains the tests' whole-set reader (marker ${WHOLE_SET_MARKER})`);
      found++;
    }
    if (text.includes(FORCE_LESS_MARKER)) {
      console.error(`FAIL: ${nameOf(f)} contains the development switch (marker ${FORCE_LESS_MARKER}); a build ships none of src/dev/`);
      found++;
    }
    if (text.includes(CALL_RECORD_MARKER)) {
      console.error(`FAIL: ${nameOf(f)} contains the development record of the session's calls (marker ${CALL_RECORD_MARKER}); a build ships none of src/dev/`);
      found++;
    }
    if (text.includes(bodyProbe.text)) {
      probeSeen = true;
      if (f === entry) {
        console.error(`FAIL: ${nameOf(f)} is the entry chunk and holds the body of card ${bodyProbe.card} ("${bodyProbe.text.slice(0, 40)}")`);
        found++;
      }
    }
    if (f === entry) {
      for (const marker of PDF_LIBRARY_MARKERS) {
        if (text.includes(marker)) {
          console.error(`FAIL: ${nameOf(f)} is the entry chunk and holds the PDF library (marker "${marker}"); it is loaded only through loadReader`);
          found++;
        }
      }
    }
    if (text.includes(TEST_CONTENT_MARKER)) {
      console.error(`FAIL: ${nameOf(f)} contains the test content (marker ${TEST_CONTENT_MARKER})`);
      found++;
    }
    const path = text.match(TEST_CONTENT_PATH);
    if (path) {
      console.error(`FAIL: ${nameOf(f)} contains the test content's glob key ${path[0]}`);
      found++;
    }
    for (const word of SCHEMA_WORDS) {
      if (text.includes(word)) {
        console.error(`FAIL: ${nameOf(f)} contains "${word}", from the orchestration file's schema; the schema stays out of the browser`);
        found++;
      }
    }
    for (const phrase of orchestration.phrases) {
      if (text.includes(phrase)) {
        console.error(`FAIL: ${nameOf(f)} contains text of the orchestration file ("${phrase.slice(0, 40)}"); of its patterns the app takes only the trigger marks`);
        found++;
      }
    }
    // Depth text: only in a chunk that is not the entry, all of whose depth text one habit's statements hold.
    let owners = null;
    let firstSeen = '';
    for (const [phrase, habits] of orchestration.depth) {
      if (!text.includes(phrase)) continue;
      if (!depthTaken) {
        console.error(`FAIL: ${nameOf(f)} contains text of the orchestration file's depth statements ("${phrase.slice(0, 40)}"), which this build did not take`);
        found++;
        break;
      }
      if (f === entry) {
        console.error(`FAIL: ${nameOf(f)} is the entry chunk and contains text of the orchestration file's depth statements ("${phrase.slice(0, 40)}"); a habit's statements are its own chunk`);
        found++;
        break;
      }
      owners = owners === null ? new Set(habits) : new Set([...owners].filter((h) => habits.has(h)));
      if (owners.size === 0) {
        console.error(`FAIL: ${nameOf(f)} contains depth statements of more than one habit ("${firstSeen.slice(0, 40)}" and "${phrase.slice(0, 40)}"); each habit's statements are their own chunk`);
        found++;
        break;
      }
      if (firstSeen === '') firstSeen = phrase;
      depthChunks.add(f);
    }
    for (const phrase of testDepthPhrases) {
      if (text.includes(phrase)) {
        console.error(`FAIL: ${nameOf(f)} contains the test content's depth statements ("${phrase.slice(0, 40)}")`);
        found++;
      }
    }
    for (const phrase of phrases) {
      if (text.includes(phrase)) {
        console.error(`FAIL: ${nameOf(f)} contains "${phrase.slice(0, 40)}"`);
        found++;
      }
    }
  }
} catch (e) {
  console.error(`FAIL: could not read dist/ (run "npm run build" first): ${e.message}`);
  process.exit(1);
}
// The habit map (virtual:ttt-map, src/content/map-layout.ts): its own chunk, never the entry, and holding nothing of a card's
// provenance but its origin (scripts/map-chunk.mjs). Whether the build reached the map is the build's own record (vite-map-layout.ts
// writes it beside the depth record, one per output folder): when it did, a build with no such chunk fails. No record, or one of
// another build, fails: never pass by not knowing.
const mapRecordPath = join(recordDir, `map-${createHash('sha256').update(resolve(dist)).digest('hex').slice(0, 16)}.json`);
let mapRequired = false;
{
  let mapRecord;
  try {
    mapRecord = JSON.parse(readFileSync(mapRecordPath, 'utf8'));
  } catch {
    fail(`the build did not say whether it reached the habit map: no readable record at ${mapRecordPath} (run "npm run build")`);
  }
  if (typeof mapRecord?.imported !== 'boolean') fail(`the build's map record at ${mapRecordPath} is not one this check can read`);
  if (mapRecord.entry !== entrySrc) fail(`the build's map record at ${mapRecordPath} describes another build (entry chunk ${mapRecord.entry}, not ${entrySrc}) (run "npm run build")`);
  mapRequired = mapRecord.imported;
}
const jsChunks = all.filter((f) => f.endsWith('.js')).map((f) => ({ name: nameOf(f), text: readFileSync(f, 'utf8') }));
const mapProblems = mapChunkProblems(jsChunks, nameOf(entry), { required: mapRequired });
for (const problem of mapProblems) {
  console.error(`FAIL: ${problem}`);
  found++;
}
// zod and its jitless setting (src/zod-config.ts) in one chunk (Task 21, from Task 20's deferred minor). vite.config.ts groups them
// by the file's name, so the setting runs as soon as zod loads, before any chunk builds a schema; renamed, the setting would land in
// another chunk and nothing would say so. A chunk holds zod's core when it reads the setting before probing (`jitless||`), and the
// configuration when it sets it (`jitless:!0`, or `jitless: true` unminified). Kept here, not in a module of its own: the bundle
// check's path tests run this script from a folder holding only the modules it already imports.
const ZOD_CORE = /jitless\s*\|\|/;
const ZOD_CONFIG = /jitless\s*:\s*(?:!0|true)\b/;
function zodChunkProblems(chunks) {
  const cores = chunks.filter((c) => ZOD_CORE.test(c.text));
  const configs = chunks.filter((c) => ZOD_CONFIG.test(c.text));
  if (cores.length === 0 && configs.length === 0) return [];
  const names = (cs) => cs.map((c) => c.name).join(', ') || 'none';
  const problems = [];
  if (cores.length !== 1) problems.push(`zod's core is in ${cores.length} chunks (${names(cores)}); it is one chunk`);
  if (configs.length !== 1) problems.push(`zod's jitless setting is in ${configs.length} chunks (${names(configs)}); it is set once, beside zod's core`);
  if (cores.length === 1 && configs.length === 1 && cores[0].name !== configs[0].name)
    problems.push(`zod's jitless setting is in ${configs[0].name}, not beside zod's core in ${cores[0].name}: a schema could be built before it is set`);
  return problems;
}
for (const problem of zodChunkProblems(jsChunks)) {
  console.error(`FAIL: ${problem}`);
  found++;
}
// The lead's placeholder wording for the upload notice (src/legal/upload.ts): no file of a build may hold it. Turning draft triage on
// in a release build before his text replaces the placeholders therefore fails here.
const AWAITING_LEAD_MARKER = 'Awaiting the lead';
const awaitingLeadProblems = (builtFiles) =>
  builtFiles
    .filter((f) => f.text.includes(AWAITING_LEAD_MARKER))
    .map((f) => `${f.name} holds the lead's placeholder wording ("${AWAITING_LEAD_MARKER}"): replace it before this build ships`);
for (const problem of awaitingLeadProblems(all.map((f) => ({ name: nameOf(f), text: readFileSync(f, 'utf8') })))) {
  console.error(`FAIL: ${problem}`);
  found++;
}
// The 3D view's library (three, with the graph library and its sprite text, imported only by src/ui/map/Graph3D.ts through Map3D.tsx,
// which the map imports lazily): one copy, in a chunk of its own with both, in neither the entry chunk nor the map's layout chunk
// (scripts/three-chunk.mjs), at most THREE_GZIP_CAP bytes gzipped. A build that reached the map must hold it.
const three = threeChunkProblems(jsChunks, nameOf(entry), { required: mapRequired });
for (const problem of three.problems) {
  console.error(`FAIL: ${problem}`);
  found++;
}
// Never pass by looking at nothing: with depth phrases to look for, some chunk must hold one of its own habit's.
if (depthTaken && orchestration.depth.size > 0 && depthChunks.size === 0) {
  console.error(`FAIL: no chunk of ${dist} holds a phrase of ${orchestrationPath}'s depth statements: the depth rule would look at nothing`);
  found++;
} else if (depthTaken && depthChunks.size !== depthHabits) {
  console.error(`FAIL: the build made the statements of ${depthHabits} habits into chunks, and ${depthChunks.size} chunks of ${dist} hold depth text`);
  found++;
}
// Never pass by looking at nothing: the probe must be somewhere in the build (its card's own chunk).
if (!probeSeen) {
  console.error(`FAIL: the body text of card ${bodyProbe.card} is nowhere in ${dist}: the entry-chunk check cannot see card bodies`);
  found++;
}
// The built page carries exactly one Content-Security-Policy, and it is index.html's, word for word (src/csp.test.ts pins that
// one directive by directive): a build step that widened, dropped or doubled the policy fails here.
const cspOf = (html, where) => {
  const metas = html.match(/<meta\s+http-equiv="Content-Security-Policy"[^>]*>/gi) ?? [];
  if (metas.length !== 1) {
    console.error(`FAIL: ${where} has ${metas.length} Content-Security-Policy tags, not one`);
    found++;
    return null;
  }
  // Read only as index.html writes it: a double-quoted, non-empty content. A tag found whose policy cannot be read that way
  // (single-quoted, unquoted, empty or missing) fails, so it is never skipped as nothing to compare.
  const policy = /\scontent="([^"]+)"/i.exec(metas[0])?.[1];
  if (policy === undefined) {
    console.error(`FAIL: ${where} has a Content-Security-Policy tag whose policy cannot be read: ${metas[0]}`);
    found++;
    return null;
  }
  return policy;
};
const pageText = (file, where) => {
  if (existsSync(file)) return readFileSync(file, 'utf8');
  console.error(`FAIL: ${where} is missing, so its Content-Security-Policy cannot be compared`);
  found++;
  return null;
};
const sourcePage = pageText(join(app, 'index.html'), "the app's index.html");
const builtPage = pageText(join(dist, 'index.html'), nameOf(join(dist, 'index.html')));
// The Mac app's build: the policy it must carry is tauri.conf.json's, read the same way vite-desktop.ts reads it.
const TAURI_CONF = join(app, '..', 'desktop', 'src-tauri', 'tauri.conf.json');
const desktopCsp = (() => {
  if (!DESKTOP) return null;
  const csp = existsSync(TAURI_CONF) ? JSON.parse(readFileSync(TAURI_CONF, 'utf8'))?.app?.security?.csp : undefined;
  if (typeof csp === 'string' && csp.trim()) return csp;
  console.error(`FAIL: --desktop, and ${TAURI_CONF} holds no app.security.csp string to compare the built page's policy with`);
  found++;
  return null;
})();
const sourceCsp = DESKTOP ? desktopCsp : sourcePage === null ? null : cspOf(sourcePage, "the app's index.html");
const sourceName = DESKTOP ? "tauri.conf.json's" : "index.html's";
const builtCsp = builtPage === null ? null : cspOf(builtPage, nameOf(join(dist, 'index.html')));
if (sourceCsp !== null && builtCsp !== null && builtCsp !== sourceCsp) {
  console.error(`FAIL: the built page's Content-Security-Policy is not ${sourceName}:\n  built:  ${builtCsp}\n  source: ${sourceCsp}`);
  found++;
}
if (found) process.exit(1);
const orchestrationSays = {
  absent: `no ${ORCHESTRATION_FILE} beside the cards, so no orchestration text to look for`,
  unreadable: `${ORCHESTRATION_FILE} could not be read as JSON, so no orchestration text to look for`,
  present: depthTaken
    ? `none of ${orchestration.phrases.length} phrases of ${ORCHESTRATION_FILE}'s pattern statements, and ${orchestration.depth.size} phrases of its depth statements only in a chunk of their own habit's (${depthChunks.size} such chunks)`
    : `${ORCHESTRATION_FILE} was refused by the build or gave no habit, so the app ships without it: none of ${orchestration.phrases.length} phrases of its pattern statements and none of ${orchestration.depth.size} phrases of its depth statements in dist/`,
}[orchestration.state];
const orchestrationSaysUnreadable = orchestration.state === 'unreadable' ? ' (the build refused it, and the app ships without it)' : '';
console.log(`bundle check passed (${scriptFiles.length} end-to-end scripts, ${allCards.length} cards): no test code, no test content, no API key and no card body outside its own chunk in dist/ (${phrases.length + testDepthPhrases.length} phrases checked${devKeys.size ? ', and the developer key' : ''}${cloudKeys.size ? ', and the cloud key' : ''}); the built page's policy is ${sourceName}; ${mapRequired ? 'the habit map is a chunk of its own, with no source_skill, reviewer or reviewed_on' : 'this build did not reach the habit map, so there is no map chunk to check'}; ${three.size ? `the 3D library is a chunk of its own (${three.size.name}, ${three.size.bytes} bytes, ${three.size.gzip} gzipped)` : 'no chunk holds the 3D library'}; ${orchestrationSays}${orchestrationSaysUnreadable}`);
