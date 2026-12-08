// The issues list as a Word document (draft triage, Task 14): the same table as the Markdown (issuesTable, export-md.ts), written
// as a minimal OOXML package with fflate: [Content_Types].xml, _rels/.rels and word/document.xml, which holds a heading, the overall
// advice (product lens), one table and the export line as the body's last paragraph. No styles part: formatting is direct. Opened
// in Word and LibreOffice by hand (Task 22).
import { strToU8, zipSync } from 'fflate';
import type { Triage } from '@/engine/triage/types';
import { issuesTable, type ExportLabels } from './export-md';

const CONTENT_TYPES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
  '</Types>';

const RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
  '</Relationships>';

/** US Letter, landscape, one-inch margins, in twentieths of a point: the text width the table's columns share. */
const PAGE = { w: 15840, h: 12240, margin: 1440 };
const TEXT_WIDTH = PAGE.w - 2 * PAGE.margin;

/** Characters XML 1.0 does not allow (C0 controls other than tab, line feed and return; U+FFFE, U+FFFF), dropped. */
const NOT_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;
/** A UTF-16 surrogate with no partner (XML 1.0 allows neither half alone; Word refuses the file), dropped (Task 14 minor). */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

const esc = (s: string): string =>
  s.replace(NOT_XML, '').replace(LONE_SURROGATE, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A run of `text` in the given run properties, its line breaks as w:br. */
function runs(text: string, rPr: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line, i) => `<w:r>${rPr}${i > 0 ? '<w:br/>' : ''}<w:t xml:space="preserve">${esc(line)}</w:t></w:r>`)
    .join('');
}

const paragraph = (text: string, rPr = ''): string => `<w:p>${runs(text, rPr)}</w:p>`;

function cell(text: string, width: number, header: boolean): string {
  const rPr = `<w:rPr>${header ? '<w:b/>' : ''}<w:sz w:val="18"/></w:rPr>`;
  return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>${paragraph(text, rPr)}</w:tc>`;
}

/** The issues list as a .docx: the bytes of a zip Word and LibreOffice open. */
export function issuesDocx(t: Triage, labels: ExportLabels, exportLine: string): Uint8Array {
  const table = issuesTable(t, labels, exportLine);
  const n = table.header.length;
  // The rank column narrow, the rest sharing what is left.
  const rankWidth = 500;
  const width = Math.floor((TEXT_WIDTH - rankWidth) / (n - 1));
  const widths = table.header.map((_, i) => (i === 0 ? rankWidth : width));
  const border = (side: string) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="808080"/>`;
  const tbl =
    '<w:tbl>' +
    // CT_TblPr's order: tblW, then tblBorders, then tblLayout (Word refuses another order).
    `<w:tblPr><w:tblW w:w="${TEXT_WIDTH}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr>` +
    `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>` +
    `<w:tr><w:trPr><w:tblHeader/></w:trPr>${table.header.map((h, i) => cell(h, widths[i], true)).join('')}</w:tr>` +
    table.rows.map((r) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${r.map((c, i) => cell(c, widths[i], false)).join('')}</w:tr>`).join('') +
    '</w:tbl>';
  const body = [
    paragraph(table.heading, '<w:rPr><w:b/><w:sz w:val="32"/></w:rPr>'),
    ...(table.advice === null ? [] : [paragraph(table.advice)]),
    tbl,
    paragraph(table.exportLine),
    `<w:sectPr><w:pgSz w:w="${PAGE.w}" w:h="${PAGE.h}" w:orient="landscape"/><w:pgMar w:top="${PAGE.margin}" w:right="${PAGE.margin}" w:bottom="${PAGE.margin}" w:left="${PAGE.margin}" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>`,
  ].join('');
  const document =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;
  return zipSync({
    '[Content_Types].xml': strToU8(CONTENT_TYPES),
    '_rels/.rels': strToU8(RELS),
    'word/document.xml': strToU8(document),
  });
}
