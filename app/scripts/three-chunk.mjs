// The bundle check's rule for the 3D view's library (scripts/check-bundle.mjs reads it; three-chunk.test.mjs tests it). The 3D view
// (src/ui/map/Map3D.tsx, with `three`, the graph library and its sprite text: Task 18) is imported only dynamically, when the
// learner's map opens in 3D, so the library is a chunk of its own: never in the entry chunk, never in the habit map's layout chunk,
// one copy of it, with the graph library and the sprite text beside it. A chunk holds the library when it holds `__THREE__`, the
// global the library sets on load (a property name, which minifying keeps).
import { gzipSync } from 'node:zlib';

const THREE_MARK = '__THREE__';
/**
 * The stop gate the design session set for the 3D view's chunk: at most this many bytes gzipped. A dependency update that pushes it
 * past fails the build, never silently.
 */
export const THREE_GZIP_CAP = 450_000;
// The warning each copy of the library carries against a second copy: counted, one copy is one warning.
const THREE_COPY = 'Multiple instances of Three.js';
// The 3D view's graph library (3d-force-graph, its particles' property name, which minifying keeps) and its sprite text
// (three-spritetext, its canvas method's name).
const COMPANIONS = [
  ['the graph library', 'linkDirectionalParticles'],
  ['the sprite text', '_genCanvas'],
];
// The map's layout chunk, as scripts/map-chunk.mjs finds it.
const MAP_ROW = /["'`]?row["'`]?\s*:\s*["'`]t["'`]/;
const isMap = (c) => c.text.includes('modelAdditions') && MAP_ROW.test(c.text);

/**
 * The problems with the 3D library's chunk in `chunks` ([{ name, text }]), whose entry chunk is `entryName`, and the chunk's size.
 * `required`: the app reaches the map, whose view switch imports the 3D view, so some chunk must hold the library; never pass by
 * looking at nothing. `companions` (the app's build: yes): the graph library and the sprite text must be in the library's chunk too.
 */
export function threeChunkProblems(chunks, entryName, { required, companions = required }) {
  const problems = [];
  const held = chunks.filter((c) => c.text.includes(THREE_MARK));
  if (required && held.length === 0) problems.push('no chunk holds the 3D library, though the build reached the map: the 3D check would look at nothing');
  if (held.length > 1) problems.push(`the 3D library is in ${held.length} chunks (${held.map((c) => c.name).join(', ')}), not one`);
  for (const c of held) {
    if (c.name === entryName) problems.push(`${c.name} is the entry chunk and holds the 3D library; it is a chunk of its own, imported only when the 3D view opens`);
    if (isMap(c)) problems.push(`${c.name} holds the habit map's layout and the 3D library; the library is a chunk of its own`);
    // One copy of the library: each copy carries its own warning against a second.
    const copies = c.text.split(THREE_COPY).length - 1;
    if (copies > 1) problems.push(`${c.name} holds ${copies} copies of the 3D library, not one`);
  }
  // The graph library and its sprite text (Task 18) travel with the 3D library, in its chunk, and in no other.
  for (const [what, mark] of COMPANIONS) {
    const with_ = chunks.filter((c) => c.text.includes(mark));
    if (held.length === 1 && companions && !held[0].text.includes(mark)) problems.push(`the 3D library's chunk ${held[0].name} does not hold ${what}`);
    for (const c of with_) if (!held.includes(c)) problems.push(`${c.name} holds ${what} without the 3D library; they are one chunk`);
  }
  const size = held.length === 1 ? { name: held[0].name, bytes: Buffer.byteLength(held[0].text), gzip: gzipSync(held[0].text).length } : null;
  if (size && size.gzip > THREE_GZIP_CAP) problems.push(`${size.name} is ${size.gzip} bytes gzipped, over the 3D chunk's cap of ${THREE_GZIP_CAP}`);
  return { problems, size };
}
