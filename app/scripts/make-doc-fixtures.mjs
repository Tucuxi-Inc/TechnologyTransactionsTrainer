// Writes the draft-triage reader's test documents into src/doc/fixtures/ (draft triage, Task 2):
//
//   node scripts/make-doc-fixtures.mjs
//
// Every document is an invented agreement between two generic companies, Northwind Analytics, Inc. and Harbor Retail LLC. The PDFs
// are written here in PDF syntax by hand and the .docx files are zipped with fflate, so they can be made again and checked: the
// output carries no time and no random id (the PDFs have no /CreationDate and a fixed /ID; every zip entry has the same fixed time),
// so a second run writes the same bytes (`git diff --exit-code src/doc/fixtures`).
//
//   msa-numbered.pdf     a text layer, numbered sections over three pages, 9.2 on page 3
//   msa-footer.pdf       a text layer that repeats "CONFIDENTIAL" and "Page N of 4" on every page (page furniture, for Task 3)
//   product-brief.pdf    an unnumbered product document: short bold headings, regular body lines, one long bold line (R5)
//   scan.pdf             three pages of image and a stamp of a few characters: under the scan threshold
//   encrypted.pdf        the standard security handler (RC4, 40-bit) with a user password, so it cannot be opened without one
//   msa-autonumber.docx  clause numbers that come from Word's automatic numbering (w:numPr), not from the text runs
//   letter.docx          a letter agreement with no headings and no numbers (for Task 3)
//   empty.docx           a valid .docx with no text
//   old-word.doc         the header of an old Word (OLE compound) file, not a zip
//   prd-silent.docx      a product document (Task 6): Harbor Retail LLC adds order-status texts to its app, in heading-styled sections
//                        with no numbers (Overview, Users, Experience, Data, Launch plan). Its Experience section sends texts and
//                        never mentions permission; its Data section names the data collected and says nothing of storage, sharing
//                        or notice.
//   prd-photos.docx      a held-out product document for the silences measurement (not used by any app test): Ridgeline Fleet
//                        Software, Inc. adds repair estimates from damage photos to its fleet maintenance app, in the same heading
//                        style as prd-silent. Its gaps are built in, each a subject named and never answered: it saves every photo
//                        and never says where or for how long; it relies on an outside service and never says whether photos go to
//                        it or on what terms; and its sales team will tell customers what the estimates can do, never saying what.
//                        It plainly answers what is collected, how it is used, what drivers are told and agree to, and what
//                        protects the photos. The lists are scripts/ttt-suite/fixtures/triage-docs/prd-photos.silences.json.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { strToU8, zipSync } from 'fflate';

const OUT = fileURLToPath(new URL('../src/doc/fixtures/', import.meta.url));
const A = 'Northwind Analytics, Inc.';
const B = 'Harbor Retail LLC';

// ---------------------------------------------------------------------------------------------------------------- PDF, by hand

const latin1 = (s) => Buffer.from(s, 'latin1');
const pdfString = (s) => `(${s.replace(/[\\()]/g, (c) => `\\${c}`)})`;
const md5 = (...parts) => createHash('md5').update(Buffer.concat(parts)).digest();
// RC4 by hand: Node's OpenSSL may not offer it, and it is a dozen lines.
function rc4(key, data) {
  const s = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
  }
  const out = Buffer.alloc(data.length);
  for (let n = 0, i = 0, j = 0; n < data.length; n++) {
    i = (i + 1) & 255;
    j = (j + s[i]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
    out[n] = data[n] ^ s[(s[i] + s[j]) & 255];
  }
  return out;
}

/**
 * One page's content stream: lines of text from the top, each { text, bold?, size? }, plus an optional header and footer line, and an
 * optional grey image filling the page (a scan).
 */
function pageStream({ lines = [], header = null, footer = null, image = false }) {
  const ops = [];
  if (image) ops.push('q 468 0 0 648 72 72 cm /Im1 Do Q');
  const text = (font, size, x, y, s) => ops.push(`BT /${font} ${size} Tf ${x} ${y} Td ${pdfString(s)} Tj ET`);
  if (header) text('F2', 9, 72, 760, header);
  let y = 720;
  for (const line of lines) {
    if (line.gap) {
      y -= line.gap;
      continue;
    }
    text(line.bold ? 'F2' : 'F1', line.size ?? 11, 72, y, line.text);
    y -= 16;
  }
  if (footer) text('F1', 9, 270, 40, footer);
  return ops.join('\n');
}

/** A PDF of these pages (see pageStream). With `encrypt`, every string and stream is RC4-encrypted under a user password. */
function makePdf(pages, { encrypt = null } = {}) {
  // Objects: 1 catalog, 2 pages, 3 font, 4 bold font, 5 image, 6 info, then per page a page object and its content stream.
  const objects = [];
  const id = md5(latin1(`fixture:${A}:${B}:${pages.length}`));
  let fileKey = null;
  let encryptDict = null;
  if (encrypt) {
    // The standard security handler, revision 2 (PDF 1.7, 7.6.3.3 and 7.6.3.4, algorithms 2, 3 and 4).
    const PAD = Buffer.from('28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a', 'hex');
    const pad = (pw) => Buffer.concat([latin1(pw), PAD]).subarray(0, 32);
    const P = -44; // print and copy refused; the value itself does not matter here
    const ownerKey = md5(pad(encrypt.owner)).subarray(0, 5);
    const O = rc4(ownerKey, pad(encrypt.user));
    const p = Buffer.alloc(4);
    p.writeInt32LE(P);
    fileKey = md5(pad(encrypt.user), O, p, id).subarray(0, 5);
    const U = rc4(fileKey, PAD);
    encryptDict = `<< /Filter /Standard /V 1 /R 2 /Length 40 /O <${O.toString('hex')}> /U <${U.toString('hex')}> /P ${P} >>`;
  }
  const objectKey = (num) => md5(fileKey, Buffer.from([num & 255, (num >> 8) & 255, (num >> 16) & 255, 0, 0])).subarray(0, 10);
  const str = (num, s) => (fileKey ? `<${rc4(objectKey(num), latin1(s)).toString('hex')}>` : pdfString(s));

  const pageIds = pages.map((_, i) => 7 + i * 2);
  objects[1] = () => '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = () => `<< /Type /Pages /Kids [${pageIds.map((n) => `${n} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  objects[3] = () => '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[4] = () => '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  // An 8 by 8 grey image (a stand-in for a scanned page).
  const pixels = Buffer.from(Array.from({ length: 64 }, (_, i) => 160 + ((i * 7) % 64)));
  objects[5] = { dict: '/Type /XObject /Subtype /Image /Width 8 /Height 8 /ColorSpace /DeviceGray /BitsPerComponent 8', data: pixels };
  objects[6] = (n) => `<< /Title ${str(n, `Master Services Agreement: ${A} and ${B}`)} /Producer ${str(n, 'make-doc-fixtures')} >>`;
  pages.forEach((page, i) => {
    const pageNum = pageIds[i];
    objects[pageNum] = () =>
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Im1 5 0 R >> >> /Contents ${pageNum + 1} 0 R >>`;
    objects[pageNum + 1] = { dict: '', data: latin1(pageStream(page)) };
  });

  const chunks = [latin1('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')];
  let length = chunks[0].length;
  const offsets = [];
  const push = (b) => {
    chunks.push(b);
    length += b.length;
  };
  for (let n = 1; n < objects.length; n++) {
    offsets[n] = length;
    const o = objects[n];
    if (typeof o === 'function') {
      push(latin1(`${n} 0 obj\n${o(n)}\nendobj\n`));
    } else {
      const data = fileKey ? rc4(objectKey(n), o.data) : o.data;
      push(latin1(`${n} 0 obj\n<< ${o.dict} /Length ${data.length} >>\nstream\n`));
      push(data);
      push(latin1('\nendstream\nendobj\n'));
    }
  }
  let trailerExtra = '';
  if (encryptDict) {
    const n = objects.length;
    offsets[n] = length;
    push(latin1(`${n} 0 obj\n${encryptDict}\nendobj\n`));
    trailerExtra = ` /Encrypt ${n} 0 R`;
  }
  const count = offsets.length;
  const xrefAt = length;
  const rows = ['0000000000 65535 f \n'];
  for (let n = 1; n < count; n++) rows.push(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
  push(latin1(`xref\n0 ${count}\n${rows.join('')}`));
  push(latin1(`trailer\n<< /Size ${count} /Root 1 0 R /Info 6 0 R /ID [<${id.toString('hex')}> <${id.toString('hex')}>]${trailerExtra} >>\nstartxref\n${xrefAt}\n%%EOF\n`));
  return Buffer.concat(chunks);
}

const h = (text) => ({ text, bold: true });
const t = (text) => ({ text });

// The numbered MSA: sections 1 to 12, four to a page; 9.2 opens a line on page 3.
const numberedPages = [
  [
    { text: 'MASTER SERVICES AGREEMENT', bold: true, size: 14 },
    t(`This Master Services Agreement is made between ${A} ("Provider")`),
    t(`and ${B} ("Customer").`),
    { gap: 8 },
    h('1. Definitions'),
    t('1.1 "Services" means the analytics services described in an Order Form.'),
    t('1.2 "Customer Data" means data Customer submits to the Services.'),
    h('2. Services'),
    t('2.1 Provider will provide the Services in accordance with this Agreement.'),
    t('2.2 Provider may update the Services if it does not materially reduce them.'),
    h('3. Fees and Payment'),
    t('3.1 Customer will pay the fees stated in each Order Form within thirty days of invoice.'),
    t('3.2 Late amounts bear interest at one percent per month or the lawful maximum, if less.'),
    h('4. Term and Termination'),
    t('4.1 This Agreement lasts until every Order Form under it has ended.'),
    t('4.2 Either party may terminate for a material breach not cured within thirty days of notice.'),
  ],
  [
    h('5. Confidentiality'),
    t('5.1 Each party will protect the other party\'s Confidential Information with reasonable care.'),
    t('5.2 These duties last for three years after this Agreement ends.'),
    h('6. Data Protection'),
    t('6.1 Provider will process Customer Data only to provide the Services.'),
    t('6.2 Provider will notify Customer of a security breach without undue delay.'),
    h('7. Warranties'),
    t('7.1 Provider warrants that the Services will perform materially as described.'),
    t('7.2 Except as stated in this section, the Services are provided as is.'),
    h('8. Indemnification'),
    t('8.1 Provider will defend Customer against third-party claims that the Services infringe.'),
    t('8.2 Customer will defend Provider against claims arising from Customer Data.'),
  ],
  [
    h('9. Limitation of Liability'),
    t('9.1 Neither party is liable for indirect, incidental or consequential damages.'),
    t('9.2 Each party\'s total liability is capped at the fees paid in the twelve months before the claim.'),
    t('9.3 The cap in 9.2 does not apply to breach of Section 5 or to the indemnities in Section 8.'),
    h('10. Insurance'),
    t('10.1 Provider will keep commercial general liability insurance of at least two million dollars.'),
    h('11. Governing Law'),
    t('11.1 The laws of the State of Delaware govern this Agreement.'),
    h('12. General'),
    t('12.1 Neither party may assign this Agreement without the other party\'s consent.'),
    t('12.2 This Agreement is the entire agreement of the parties on its subject.'),
  ],
].map((lines) => ({ lines }));

// The same kind of agreement on four pages, with a running header and a page footer on every page, and sections that run across
// page breaks.
const footerLines = [
  [
    { text: 'MASTER SERVICES AGREEMENT', bold: true, size: 14 },
    t(`Between ${A} and ${B}.`),
    h('1. Definitions'),
    t('1.1 "Order Form" means an ordering document both parties sign.'),
    t('1.2 "Documentation" means Provider\'s user guides for the Services.'),
    h('2. Access'),
    t('2.1 Provider grants Customer a non-exclusive right to use the Services during the term.'),
    t('2.2 Customer will not resell the Services or use them to build a competing product,'),
  ],
  [
    t('and will not reverse engineer any part of the Services.'),
    h('3. Fees'),
    t('3.1 Fees are stated in each Order Form and are due within forty-five days of invoice.'),
    t('3.2 Fees exclude taxes, which Customer pays other than taxes on Provider\'s income.'),
    h('4. Confidentiality'),
    t('4.1 Each party will use the other party\'s Confidential Information only for this Agreement'),
  ],
  [
    t('and will disclose it only to people who need to know it.'),
    h('5. Liability'),
    t('5.1 Each party\'s total liability is capped at the fees paid in the prior twelve months.'),
    t('5.2 Neither party is liable for lost profits or consequential damages.'),
    h('6. Term'),
    t('6.1 Each Order Form renews for one year unless either party gives sixty days\' notice.'),
  ],
  [
    h('7. General'),
    t('7.1 The laws of the State of New York govern this Agreement.'),
    t('7.2 Notices are given in writing to the addresses in the Order Form.'),
    t(`Signed for ${A} and for ${B}.`),
  ],
];
const footerPages = footerLines.map((lines, i) => ({ lines, header: 'CONFIDENTIAL', footer: `Page ${i + 1} of ${footerLines.length}` }));

// An unnumbered product brief: short bold headings over regular body lines, and one bold line over 120 characters (not a heading).
const briefPages = [
  [
    h('Harbor Retail Loyalty Program Brief'),
    t('This brief describes the loyalty program Harbor Retail LLC plans to launch with Northwind Analytics, Inc.'),
    { gap: 8 },
    h('Purpose'),
    t('Members earn points on purchases and redeem them for discounts.'),
    h('Data We Collect'),
    t('The program stores each member name, email address and purchase history.'),
    { text: 'Harbor Retail LLC reserves the right to change any part of this program at any time, for any reason, and without notice to members.', bold: true, size: 7 },
    t('Members may ask us to delete their data.'),
  ],
].map((lines) => ({ lines }));
// A scan: an image on each page and a stamp of a few characters, far under 200 non-space characters and 20 a page.
const scanPages = [1, 2, 3].map((n) => ({ image: true, lines: [{ text: `Scan ${n} of 3`, size: 8 }] }));

// ---------------------------------------------------------------------------------------------------------------- .docx, with fflate

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Every zip entry carries this time. Built from local components, because fflate writes the local time: the same bytes in any zone.
const MTIME = new Date(1980, 0, 1, 12, 0, 0);

/** A paragraph: { text, style?, num?: [numId, ilvl], bold?, runs?: string[] } (runs splits the text over several w:r). */
function paragraph({ text = '', style, num, bold, runs }) {
  const ppr = [];
  if (style) ppr.push(`<w:pStyle w:val="${style}"/>`);
  if (num) ppr.push(`<w:numPr><w:ilvl w:val="${num[1]}"/><w:numId w:val="${num[0]}"/></w:numPr>`);
  const rpr = bold ? '<w:rPr><w:b/></w:rPr>' : '';
  const parts = runs ?? (text ? [text] : []);
  const rs = parts.map((p) => `<w:r>${rpr}<w:t xml:space="preserve">${esc(p)}</w:t></w:r>`).join('');
  return `<w:p>${ppr.length ? `<w:pPr>${ppr.join('')}</w:pPr>` : ''}${rs}</w:p>`;
}

const documentXml = (paras) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${paras.map(paragraph).join('')}<w:sectPr/></w:body></w:document>`;

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${W}">
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/></w:style>
</w:styles>`;

const lvl = (ilvl, fmt, text, start = 1) =>
  `<w:lvl w:ilvl="${ilvl}"><w:start w:val="${start}"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${esc(text)}"/></w:lvl>`;
// 1: the agreement's sections, decimal "1." then "1.1"; 2: bullets; 3: lower-case letters "(a)".
const NUMBERING = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="${W}">
<w:abstractNum w:abstractNumId="10">${lvl(0, 'decimal', '%1.')}${lvl(1, 'decimal', '%1.%2')}${lvl(2, 'lowerLetter', '(%3)')}</w:abstractNum>
<w:abstractNum w:abstractNumId="20">${lvl(0, 'bullet', '•')}</w:abstractNum>
<w:abstractNum w:abstractNumId="30">${lvl(0, 'lowerLetter', '(%1)')}</w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="10"/></w:num>
<w:num w:numId="2"><w:abstractNumId w:val="20"/></w:num>
<w:num w:numId="3"><w:abstractNumId w:val="30"/></w:num>
</w:numbering>`;

// The product document's headings: a Heading2 style with an outline level and no numbering, so its sections carry no number. Only
// prd-silent.docx uses these styles; every other .docx keeps STYLES, byte for byte.
const PRD_STYLES = STYLES.replace(
  '</w:styles>',
  '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/></w:rPr></w:style>\n</w:styles>',
);

function makeDocx(paras, styles = STYLES) {
  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>`,
    'word/document.xml': documentXml(paras),
    'word/styles.xml': styles,
    'word/numbering.xml': NUMBERING,
  };
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])), { level: 6, mtime: MTIME }));
}

// Sections 1 and 2 take their number from the Heading1 style (its numPr); 1.1, 1.2 and 2.1 from the paragraph's own numPr. A lettered
// level of the same list, a bullet and a lettered list in between carry no clause number, and a bold whole line ("Schedule A") is a
// heading with no number.
const autonumber = [
  { text: 'Master Services Agreement', style: 'Title' },
  { text: `This Master Services Agreement is made between ${A} ("Provider") and ${B} ("Customer").` },
  { text: 'Definitions', style: 'Heading1' },
  { runs: ['"Services" means the analytics ', 'services described in an Order Form.'], num: [1, 1] },
  { text: '"Customer Data" means data Customer submits to the Services.', num: [1, 1] },
  { text: 'Customer Data includes weekly sales files.', num: [1, 2] },
  { text: 'Services include dashboards.', num: [2, 0], style: 'ListParagraph' },
  { text: 'Services include scheduled reports.', num: [3, 0], style: 'ListParagraph' },
  { text: 'Fees', style: 'Heading1' },
  { text: 'Customer will pay the fees in each Order Form within thirty days of invoice.', num: [1, 1] },
  { text: 'Schedule A', bold: true },
  { text: 'Service levels are set out in the Order Form.' },
];

const letter = [
  { text: `${B}` },
  { text: 'Attention: Head of Merchandising' },
  { text: 'Re: Pilot of the Northwind demand dashboard' },
  { text: 'Dear Ms. Alvarez,' },
  {
    text: `This letter sets out the terms on which ${A} will run a ninety-day pilot of its demand dashboard for ${B}. During the pilot Northwind will host the dashboard and load Harbor's weekly sales files.`,
  },
  { text: 'Harbor will pay a flat pilot fee of fifteen thousand dollars, invoiced at the start of the pilot and due within thirty days.' },
  { text: 'Either of us may end the pilot on ten days\' written notice. Northwind will delete Harbor\'s sales files within thirty days after the pilot ends.' },
  { text: 'Northwind\'s total liability under this letter will not exceed the pilot fee.' },
  { text: 'If this reflects our understanding, please sign below.' },
  { text: 'Sincerely,' },
  { text: `${A}` },
  { text: `Agreed: ${B}` },
];

// A product requirements document for a feature of the retailer's own app. It is silent on permission to text and on what happens to
// the data it collects: the gaps a learner should find.
const prdSilent = [
  { text: 'Order Status Texts', style: 'Title' },
  { text: `${B} plans to add order-status texts to its shopping app.` },
  { text: 'Overview', style: 'Heading2' },
  { text: 'Order Status Texts sends shoppers a text message when an online order ships, when it is out for delivery and when it arrives.' },
  { text: 'Users', style: 'Heading2' },
  { text: 'Shoppers who place an online order in the Harbor Retail app. Store staff see the same status on the order screen.' },
  { text: 'Experience', style: 'Heading2' },
  { text: "After checkout, the app sends a text to the phone number on the shopper's account at each step of the delivery." },
  { text: 'Each text links back to the order page in the app.' },
  { text: 'Data', style: 'Heading2' },
  { text: "The feature collects the shopper's phone number, order number, delivery address and delivery times." },
  { text: 'Launch plan', style: 'Heading2' },
  { text: 'A pilot runs for app orders in two regions in the spring, then for every online order.' },
];

// A second product document, held out from every prompt change: a different sector and feature from prd-silent (a business fleet
// app, not retail texting). Each gap is a subject the text names and never answers; each answered topic is one plain sentence.
const F = 'Ridgeline Fleet Software, Inc.';
const prdPhotos = [
  { text: 'Damage Photo Estimates', style: 'Title' },
  { text: `${F} plans to add repair estimates from damage photos to its fleet maintenance app.` },
  { text: 'Overview', style: 'Heading2' },
  { text: "When a driver reports damage to a vehicle, Damage Photo Estimates turns the driver's photos into a repair estimate on the vehicle's work order." },
  { text: 'Users', style: 'Heading2' },
  { text: 'Fleet managers at the businesses that use the app, and the drivers who report damage from the mobile app.' },
  { text: 'Experience', style: 'Heading2' },
  { text: 'The driver takes up to six photos of the damage in the mobile app.' },
  { text: 'Before the first photo, the app shows the driver a notice saying what the feature collects and why, and the driver taps Agree to go on.' },
  { text: 'An estimate appears on the work order within a minute, and the fleet manager approves or edits it.' },
  { text: 'Data', style: 'Heading2' },
  { text: "The feature collects each photo, the vehicle's unit number, the driver's name, and the time and place each photo was taken." },
  { text: "The photos and the driver's details are used only to price the repair and to keep the vehicle's repair history." },
  { text: 'Photos are encrypted in transit and at rest.' },
  { text: 'The app saves every photo and estimate.' },
  { text: 'Technology', style: 'Heading2' },
  { text: 'Estimates come from an outside image-recognition service that the team trialed last quarter.' },
  { text: 'Launch plan', style: 'Heading2' },
  { text: 'The sales team will tell customers what the estimates can do when the feature launches in the fall.' },
];

// An old Word file: the OLE compound-file signature and the rest of a 512-byte header (minor version, byte order, sector shifts).
function oleHeader() {
  const b = Buffer.alloc(512);
  Buffer.from('d0cf11e0a1b11ae1', 'hex').copy(b, 0);
  b.writeUInt16LE(0x3e, 24);
  b.writeUInt16LE(0x03, 26);
  b.writeUInt16LE(0xfffe, 28);
  b.writeUInt16LE(9, 30);
  b.writeUInt16LE(6, 32);
  return b;
}

mkdirSync(OUT, { recursive: true });
const write = (name, bytes) => {
  writeFileSync(`${OUT}${name}`, bytes);
  console.log(`${name}: ${bytes.length} bytes`);
};
write('msa-numbered.pdf', makePdf(numberedPages));
write('msa-footer.pdf', makePdf(footerPages));
write('product-brief.pdf', makePdf(briefPages));
write('scan.pdf', makePdf(scanPages));
write('encrypted.pdf', makePdf(numberedPages, { encrypt: { user: 'harbor-pilot', owner: 'northwind-owner' } }));
write('msa-autonumber.docx', makeDocx(autonumber));
write('letter.docx', makeDocx(letter));
write('empty.docx', makeDocx([{ text: '' }, { text: '   ' }]));
write('old-word.doc', oleHeader());
write('prd-silent.docx', makeDocx(prdSilent, PRD_STYLES));
write('prd-photos.docx', makeDocx(prdPhotos, PRD_STYLES));
