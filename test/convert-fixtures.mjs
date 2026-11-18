// Fixture builders for the converter tests: real .docx, .xlsx, .pdf and .zip bytes made in memory, so no binary file is committed.
import { zipSync, strToU8 } from 'fflate';
import ExcelJS from 'exceljs';

const CT = '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
const RELS = '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

const para = (text, style) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const row = (cells) => `<w:tr>${cells.map((c) => `<w:tc><w:tcPr><w:tcW w:w="2400" w:type="dxa"/></w:tcPr>${para(c)}</w:tc>`).join('')}</w:tr>`;

/** A Word file with a heading, a paragraph and a 3x2 table; plus a comment, header text and one picture part the converter cannot read. */
export function makeDocx({ extras = true, links = [] } = {}) {
  const body = [
    para('Payment service overview', 'Heading1'),
    para('Settlement runs every night at 02:00 UTC.'),
    `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid><w:gridCol w:w="2400"/><w:gridCol w:w="2400"/></w:tblGrid>${row(['Limit', 'Amount'])}${row(['Daily cap', '5000'])}${row(['Refund window', '30 days'])}</w:tbl>`,
    para('Owner: the payments team.'),
    ...links.map((l, i) => `<w:p><w:hyperlink r:id="rIdL${i}"><w:r><w:t>${l.text}</w:t></w:r></w:hyperlink></w:p>`),
  ].join('');
  const files = {
    '[Content_Types].xml': strToU8(CT),
    '_rels/.rels': strToU8(RELS),
    'word/document.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><w:document ${W} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body}</w:body></w:document>`),
  };
  if (links.length) {
    files['word/_rels/document.xml.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${links.map((l, i) => `<Relationship Id="rIdL${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${l.href}" TargetMode="External"/>`).join('')}</Relationships>`);
  }
  if (extras) {
    files['word/comments.xml'] = strToU8(`<?xml version="1.0"?><w:comments ${W}><w:comment w:id="0" w:author="A"><w:p><w:r><w:t>check this</w:t></w:r></w:p></w:comment></w:comments>`);
    files['word/header1.xml'] = strToU8(`<?xml version="1.0"?><w:hdr ${W}><w:p><w:r><w:t>Confidential header</w:t></w:r></w:p></w:hdr>`);
    files['word/media/image1.png'] = new Uint8Array([137, 80, 78, 71]);
  }
  return Buffer.from(zipSync(files));
}

/** An Excel file with three sheets: Budget (numbers, a date, a formula, a merged range), People (text), and an empty one. */
export async function makeXlsx() {
  const wb = new ExcelJS.Workbook();
  const a = wb.addWorksheet('Budget');
  a.addRow(['Item', 'Cost', 'Due']);
  a.addRow(['Servers', 1200, new Date(Date.UTC(2026, 10, 30))]);
  a.addRow(['Licences', 300.5, new Date(Date.UTC(2026, 11, 15))]);
  const total = a.addRow(['Total']);
  total.getCell(2).value = { formula: 'SUM(B2:B3)', result: 1500.5 };
  a.mergeCells('A6:B6');
  a.getCell('A6').value = 'Merged note';
  const b = wb.addWorksheet('People');
  b.addRow(['Name', 'Role']);
  b.addRow(['Avery | Chen', 'Lead']);
  wb.addWorksheet('Empty');
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** An Excel file with conditional formatting that makes exceljs write a generated id (the one code path that uses its `uuid` dependency). */
export async function makeXlsxWithDataBar() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Bars');
  for (const n of [1, 5, 9]) ws.addRow([n]);
  ws.addConditionalFormatting({ ref: 'A1:A3', rules: [{ type: 'dataBar', gradient: false, minLength: 0, maxLength: 100, showValue: true, border: false, negativeBarColorSameAsPositive: true, negativeBarBorderColorSameAsPositive: true, axisPosition: 'auto', direction: 'context', cfvo: [{ type: 'min' }, { type: 'max' }], color: { argb: 'FF638EC6' } }] });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** A zip whose headers say each file is `declared` bytes when it really holds `real` bytes of the letter A (a lying archive). */
export function makeUnderstatedZip({ real = 1_000_000, declared = 100, name = 'big.txt' } = {}) {
  const z = Buffer.from(zipSync({ [name]: new Uint8Array(real).fill(65) }));
  for (const [sig, off] of [[Buffer.from([0x50, 0x4b, 0x01, 0x02]), 24], [Buffer.from([0x50, 0x4b, 0x03, 0x04]), 22]]) {
    for (let i = z.indexOf(sig); i !== -1; i = z.indexOf(sig, i + 4)) z.writeUInt32LE(declared, i + off);
  }
  return z;
}

/** An archive of archives: `levels` deep, each level holding `per` files of `size` zero bytes and the next level. Small on disk, large when unpacked. */
export function makeNestedBomb({ levels = 3, per = 20, size = 200_000 } = {}) {
  let inner = null;
  for (let l = levels; l >= 1; l--) {
    const files = {};
    for (let i = 0; i < per; i++) files[`l${l}/f${i}.txt`] = new Uint8Array(size);
    if (inner) files[`l${l}/inner.zip`] = new Uint8Array(inner);
    inner = zipSync(files);
  }
  return Buffer.from(inner);
}

/** A one-page-per-entry PDF. A string entry is a page with that text; null is a page that holds only a drawn rectangle (a scan). */
export function makePdf(pages) {
  const objects = [];
  const add = (body) => { objects.push(body); return objects.length; };
  const catalog = add('');
  const tree = add('');
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const kids = [];
  for (const p of pages) {
    const stream = p === null ? '0.5 g 50 50 400 600 re f' : `BT /F1 14 Tf 72 700 Td (${String(p).replace(/[\\()]/g, '\\$&')}) Tj ET`;
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${tree} 0 R >>`;
  objects[tree - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

export const HTML_PAGE = `<!doctype html><html lang="en"><head><title>Runbook: restart the queue</title><meta property="article:published_time" content="2026-10-01"><style>.x{color:red}</style><script>var token = "not-a-secret";</script></head>
<body><nav><a href="/home">Home</a> <a href="/docs">Docs</a> <a href="/about">About</a></nav>
<article><h1>Runbook: restart the queue</h1>
<p>Restart the queue worker only after draining it. See <a href="/docs/drain">the drain guide</a>.</p>
<h2>Steps</h2><ol><li>Stop intake</li><li>Wait for <strong>zero</strong> in-flight jobs</li><li>Restart the worker</li></ol>
<table><thead><tr><th>Signal</th><th>Meaning</th></tr></thead><tbody><tr><td>depth</td><td>jobs waiting</td></tr><tr><td>lag</td><td>seconds behind</td></tr></tbody></table>
<p>Architecture picture: <img src="/img/arch.png" alt="queue architecture"></p>
<p>Replay: the queue keeps jobs for seven days so that a failed batch can be replayed after a fix, and a worker restart never loses work.</p>
</article><footer>Copyright footer links</footer></body></html>`;

/** A small zip: a note, an HTML page, a nested zip with a PDF, a picture and a hidden macOS file. */
export function makeZip({ docx = makeDocx(), pdf = makePdf(['Nested pdf text for the archive test.']) } = {}) {
  const inner = zipSync({ 'deep/inner.pdf': new Uint8Array(pdf) });
  return Buffer.from(zipSync({
    'notes/readme.md': strToU8('# Archive notes\n\nThe archive holds the handover pack.\n'),
    'pages/runbook.html': strToU8(HTML_PAGE),
    'specs/overview.docx': new Uint8Array(docx),
    'inner.zip': inner,
    'images/diagram.png': new Uint8Array([137, 80, 78, 71]),
    '__MACOSX/._readme.md': strToU8('junk'),
  }));
}
