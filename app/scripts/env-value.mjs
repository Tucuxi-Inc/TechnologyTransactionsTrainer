// The value of one variable in a dotenv text, by the same small rule as the measuring runner's token reader
// (scripts/ttt-suite/src/cloud.ts, tokenFromText): `NAME=value`, an optional `export`, CRLF, a value with `=` in it kept whole, a value
// in single or double quotes taken up to the first closing quote (whatever follows it is ignored), an unquoted value with an inline
// ` # comment` cut before the comment; the last definition wins. The bundle check (check-bundle.mjs) uses it, so that it looks for
// the same text the runner sends. A test in the runner's suite (scripts/ttt-suite/src/env-text.test.ts) feeds both readers the same awkward lines.
export function valueFromText(text, variable) {
  let found;
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(new RegExp(`^\\s*(?:export\\s+)?${variable}\\s*=\\s*(.*)$`));
    if (!m) continue;
    let v = m[1].trim();
    const quoted = v.match(/^(['"])(.*?)\1/);
    if (quoted) v = quoted[2];
    else v = v.replace(/\s+#.*$/, '').trim();
    if (v) found = v;
  }
  return found;
}
