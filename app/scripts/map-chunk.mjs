// The bundle check's rule for the habit map's chunk (scripts/check-bundle.mjs reads it; vite-map-layout.test.ts tests it).
// The map's layout (src/content/map-layout.ts, served as `virtual:ttt-map`) is imported only dynamically, so it is a chunk
// of its own: never in the entry chunk, and holding nothing of a card's provenance but its origin and whether a model added
// to it. A chunk is the map's when it holds a node's `modelAdditions` field and a topic-band row.
const MAP_ROW = /["'`]?row["'`]?\s*:\s*["'`]t["'`]/;
// The three provenance fields, looked for as the keys of an object: a card's own words may use "reviewer" in a name or a line.
const FORBIDDEN = ['source_skill', 'reviewer', 'reviewed_on'];
const asKey = (word) => new RegExp(`[{,]\\s*["'\`]?${word}["'\`]?\\s*:`);

/**
 * The problems with the map chunk in `chunks` ([{ name, text }]), whose entry chunk is `entryName`. `required`: the app
 * imports the map somewhere, so some chunk must hold it; never pass by looking at nothing. Without it, no chunk is fine.
 */
export function mapChunkProblems(chunks, entryName, { required }) {
  const problems = [];
  const maps = chunks.filter((c) => c.text.includes('modelAdditions') && MAP_ROW.test(c.text));
  if (required && maps.length === 0) problems.push('no chunk holds the habit map, though the build reached it: the map check would look at nothing');
  for (const c of maps) {
    if (c.name === entryName) problems.push(`${c.name} is the entry chunk and holds the habit map; the map is its own chunk, imported dynamically`);
    for (const word of FORBIDDEN) if (asKey(word).test(c.text)) problems.push(`${c.name} holds the habit map and has a "${word}" field; the map carries nothing of a card's provenance but its origin`);
  }
  return problems;
}
