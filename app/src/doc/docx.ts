// A .docx's text, paragraph by paragraph (draft triage, Task 2): fflate unzips word/document.xml, word/numbering.xml and
// word/styles.xml, and the page's DOMParser reads them. Each paragraph is one line. The clause number Word shows for a paragraph in an
// automatically numbered list (w:numPr, on the paragraph or its style) is computed the way Word counts it, for decimal levels only:
// a bullet, a letter or a roman numeral gives no number, never a guessed one.
import { unzipSync } from 'fflate';
import { finish, tidy, type DocLine, type DocRead } from './types';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const PARTS = { document: 'word/document.xml', numbering: 'word/numbering.xml', styles: 'word/styles.xml' } as const;
/** An XML part larger than this, unzipped, is not read: far more markup than a 100-page agreement's text needs. */
const PART_MAX_BYTES = 64 * 1024 * 1024;

class TooLarge extends Error {}

const children = (el: Element, local: string): Element[] => Array.from(el.children).filter((c) => c.namespaceURI === W && c.localName === local);
const child = (el: Element | null | undefined, local: string): Element | null => (el ? (children(el, local)[0] ?? null) : null);
const val = (el: Element | null | undefined): string | null => el?.getAttributeNS(W, 'val') ?? el?.getAttribute('w:val') ?? null;
const attr = (el: Element, local: string): string | null => el.getAttributeNS(W, local) ?? el.getAttribute(`w:${local}`);
/** A w:b (or similar on/off property) that is present and not switched off. */
const on = (el: Element | null): boolean => el !== null && !['0', 'false', 'off'].includes((val(el) ?? 'true').toLowerCase());

function parse(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) throw new Error('not well-formed XML');
  return doc;
}

// ------------------------------------------------------------------------------------------------------------------------ styles

interface Style {
  name: string;
  basedOn: string | null;
  numId: string | null;
  ilvl: string | null;
  outline: boolean;
}

function readStyles(doc: Document | null): Map<string, Style> {
  const styles = new Map<string, Style>();
  if (!doc) return styles;
  for (const s of Array.from(doc.getElementsByTagNameNS(W, 'style'))) {
    const id = attr(s, 'styleId');
    if (!id) continue;
    const ppr = child(s, 'pPr');
    const numPr = child(ppr, 'numPr');
    styles.set(id, {
      name: val(child(s, 'name')) ?? id,
      basedOn: val(child(s, 'basedOn')),
      numId: val(child(numPr, 'numId')),
      ilvl: val(child(numPr, 'ilvl')),
      outline: child(ppr, 'outlineLvl') !== null && Number(val(child(ppr, 'outlineLvl'))) < 9,
    });
  }
  return styles;
}

/** A style and the styles it is based on, nearest first (a loop is stopped). */
function chain(styles: Map<string, Style>, id: string | null): Style[] {
  const out: Style[] = [];
  const seen = new Set<string>();
  while (id && !seen.has(id) && styles.has(id)) {
    seen.add(id);
    const s = styles.get(id)!;
    out.push(s);
    id = s.basedOn;
  }
  return out;
}

const HEADING_NAME = /^(heading \d|title)$/i;
const HEADING_ID = /^(heading\d|title)$/i;

// ------------------------------------------------------------------------------------------------------------------------ numbering

interface Level {
  start: number;
  fmt: string;
  text: string;
  isLgl: boolean;
}
interface Numbering {
  /** numId: its abstract list and the levels whose start it overrides. */
  nums: Map<string, { abstractId: string; overrides: Map<number, number> }>;
  /** abstractNumId: its levels by ilvl, and the style it links to when it holds none itself. */
  abstracts: Map<string, { levels: Map<number, Level>; styleLink: string | null }>;
}

function readNumbering(doc: Document | null): Numbering {
  const numbering: Numbering = { nums: new Map(), abstracts: new Map() };
  if (!doc) return numbering;
  for (const a of Array.from(doc.getElementsByTagNameNS(W, 'abstractNum'))) {
    const id = attr(a, 'abstractNumId');
    if (id === null) continue;
    const levels = new Map<number, Level>();
    for (const l of children(a, 'lvl')) {
      const ilvl = Number(attr(l, 'ilvl'));
      const start = Number(val(child(l, 'start')) ?? 0);
      levels.set(ilvl, {
        // The defaults are the specification's: start 0 and decimal.
        start: Number.isFinite(start) ? start : 0,
        fmt: val(child(l, 'numFmt')) ?? 'decimal',
        text: val(child(l, 'lvlText')) ?? '',
        isLgl: on(child(l, 'isLgl')),
      });
    }
    numbering.abstracts.set(id, { levels, styleLink: val(child(a, 'numStyleLink')) });
  }
  for (const n of Array.from(doc.getElementsByTagNameNS(W, 'num'))) {
    const id = attr(n, 'numId');
    const abstractId = val(child(n, 'abstractNumId'));
    if (id === null || abstractId === null) continue;
    const overrides = new Map<number, number>();
    for (const o of children(n, 'lvlOverride')) {
      const start = val(child(o, 'startOverride'));
      if (start !== null) overrides.set(Number(attr(o, 'ilvl')), Number(start));
    }
    numbering.nums.set(id, { abstractId, overrides });
  }
  return numbering;
}

/**
 * Word's counting: one set of counters per abstract list (lists that share one continue each other), a level's counter starting at its
 * start and going up by one, and every deeper level starting again after it. A list's start overrides apply when it is first used.
 */
class Counter {
  private counts = new Map<string, (number | null)[]>();
  private used = new Set<string>();

  private numbering: Numbering;
  private styles: Map<string, Style>;

  constructor(numbering: Numbering, styles: Map<string, Style>) {
    this.numbering = numbering;
    this.styles = styles;
  }

  /** The abstract list a numId counts in, following a numStyleLink to the list its style names (once). */
  private abstractOf(numId: string): { id: string; levels: Map<number, Level> } | null {
    let num = this.numbering.nums.get(numId);
    let abstract = num ? this.numbering.abstracts.get(num.abstractId) : undefined;
    if (num && abstract && abstract.levels.size === 0 && abstract.styleLink) {
      const linked = this.styles.get(abstract.styleLink)?.numId;
      num = linked ? this.numbering.nums.get(linked) : undefined;
      abstract = num ? this.numbering.abstracts.get(num.abstractId) : undefined;
    }
    return num && abstract ? { id: num.abstractId, levels: abstract.levels } : null;
  }

  /** Counts this paragraph and gives the number Word shows for it, or null when it is not a decimal clause number. */
  next(numId: string, ilvl: number): string | null {
    const abstract = this.abstractOf(numId);
    const level = abstract?.levels.get(ilvl);
    if (!abstract || !level) return null;
    const counts = this.counts.get(abstract.id) ?? Array.from({ length: 9 }, () => null);
    this.counts.set(abstract.id, counts);
    if (!this.used.has(numId)) {
      this.used.add(numId);
      for (const [l, start] of this.numbering.nums.get(numId)?.overrides ?? []) counts[l] = start - 1;
    }
    const startOf = (l: number) => abstract.levels.get(l)?.start ?? 0;
    counts[ilvl] = counts[ilvl] === null ? startOf(ilvl) : counts[ilvl]! + 1;
    for (let l = ilvl + 1; l < counts.length; l++) counts[l] = null;

    // Only decimal levels: this one, and every level its text shows (a legal-style level shows the levels above it as decimal).
    const decimalAt = (l: number) => (abstract.levels.get(l)?.fmt ?? 'decimal') === 'decimal' || (level.isLgl && l < ilvl);
    if (!decimalAt(ilvl)) return null;
    let decimal = true;
    const shown = level.text.replace(/%([1-9])/g, (_, k: string) => {
      const l = Number(k) - 1;
      if (l > ilvl || !decimalAt(l)) decimal = false;
      return String(counts[l] ?? startOf(l));
    });
    if (!decimal) return null;
    const number = tidy(shown).replace(/^\(/, '').replace(/[.)]+$/, '');
    return /\d/.test(number) ? number : null;
  }
}

// ------------------------------------------------------------------------------------------------------------------------ paragraphs

/** The paragraph's text: its w:t, a tab or break as a space, leaving out paragraphs nested in it (a text box's). */
function paragraphText(p: Element): string {
  const parts: string[] = [];
  const walk = (el: Element) => {
    for (const c of Array.from(el.children)) {
      if (c.namespaceURI !== W) continue;
      if (c.localName === 'p') continue;
      if (c.localName === 't') parts.push(c.textContent ?? '');
      else if (c.localName === 'tab' || c.localName === 'br' || c.localName === 'cr') parts.push(' ');
      else if (c.localName !== 'delText' && c.localName !== 'instrText') walk(c);
    }
  };
  walk(p);
  return tidy(parts.join(''));
}

/** Every run that carries text is bold (w:b on the run). */
function wholeLineBold(p: Element): boolean {
  const runs = Array.from(p.getElementsByTagNameNS(W, 'r')).filter((r) => children(r, 't').some((t) => (t.textContent ?? '').trim() !== ''));
  return runs.length > 0 && runs.every((r) => on(child(child(r, 'rPr'), 'b')));
}

/** The text of a .docx, or why it cannot be read ('unreadable' for a zip that is not a Word document, or a part that is not XML). */
export async function readDocx(bytes: ArrayBuffer, name = 'document.docx'): Promise<DocRead> {
  let parts: Record<string, Uint8Array>;
  try {
    const wanted = new Set<string>(Object.values(PARTS));
    parts = unzipSync(new Uint8Array(bytes), {
      filter: (f) => {
        if (!wanted.has(f.name)) return false;
        if (f.originalSize > PART_MAX_BYTES) throw new TooLarge();
        return true;
      },
    });
  } catch (e) {
    return { ok: false, why: e instanceof TooLarge ? 'too_long' : 'unreadable' };
  }
  if (!parts[PARTS.document]) return { ok: false, why: 'unreadable' };

  let doc: Document;
  let styles: Map<string, Style>;
  let numbering: Numbering;
  try {
    const decode = (b: Uint8Array | undefined) => (b ? parse(new TextDecoder().decode(b)) : null);
    doc = decode(parts[PARTS.document])!;
    styles = readStyles(decode(parts[PARTS.styles]));
    numbering = readNumbering(decode(parts[PARTS.numbering]));
  } catch {
    return { ok: false, why: 'unreadable' };
  }
  const body = doc.getElementsByTagNameNS(W, 'body')[0];
  if (!body) return { ok: false, why: 'unreadable' };

  const counter = new Counter(numbering, styles);
  const lines: DocLine[] = [];
  for (const p of Array.from(body.getElementsByTagNameNS(W, 'p'))) {
    const ppr = child(p, 'pPr');
    const styleId = val(child(ppr, 'pStyle'));
    const styleChain = chain(styles, styleId);
    // The list: the paragraph's own numPr, else its style's (nearest first). numId 0 means no list.
    const numPr = child(ppr, 'numPr');
    const numId = val(child(numPr, 'numId')) ?? styleChain.find((s) => s.numId !== null)?.numId ?? null;
    const ilvl = Number(val(child(numPr, 'ilvl')) ?? styleChain.find((s) => s.ilvl !== null)?.ilvl ?? 0);
    const text = paragraphText(p);
    // Counted even when it holds no text, as Word counts an empty numbered paragraph.
    const number = numId !== null && numId !== '0' ? counter.next(numId, ilvl) : null;
    if (!text) continue;
    const heading =
      (styleId !== null && HEADING_ID.test(styleId)) ||
      styleChain.some((s) => HEADING_NAME.test(s.name) || s.outline) ||
      (child(ppr, 'outlineLvl') !== null && Number(val(child(ppr, 'outlineLvl'))) < 9) ||
      wholeLineBold(p);
    lines.push({ text, page: null, number, heading });
  }
  return finish('docx', name, lines, null);
}
