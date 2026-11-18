// PDF text layer -> Markdown with pdfjs-dist (no poppler needed). No OCR: a page without a text layer is reported, not guessed at.
// Columns and tables come out as lines of text and may need a person's look; that is said once in the notes.
import path from 'node:path';
import { createRequire } from 'node:module';
import { need, plural, ranges, frame } from './util.mjs';

const MIN_PAGE_TEXT = 20;
const MAX_PAGES = 2000;

/** Lines of one page from pdfjs text items: new line when the baseline moves, a space when there is a gap between items. */
function pageLines(items) {
  const lines = [];
  let line = '';
  let lastY = null;
  let lastEnd = null;
  let lastHeight = 10;
  const flush = (blank = false) => {
    if (line.trim()) lines.push(line.replace(/\s+$/, ''));
    if (blank && lines.length && lines[lines.length - 1] !== '') lines.push('');
    line = '';
    lastEnd = null;
  };
  for (const it of items) {
    if (typeof it.str !== 'string') continue;
    const y = it.transform[5];
    const x = it.transform[4];
    const h = it.height || lastHeight;
    if (lastY !== null && Math.abs(y - lastY) > Math.max(2, h * 0.5)) flush(Math.abs(y - lastY) > h * 1.8);
    if (line && lastEnd !== null && x - lastEnd > h * 0.15 && !line.endsWith(' ') && !it.str.startsWith(' ')) line += ' ';
    line += it.str;
    lastY = y;
    lastEnd = x + (it.width || 0);
    lastHeight = h;
    if (it.hasEOL) { flush(); lastY = null; }
  }
  flush();
  return lines;
}

export async function convertPdf({ name, buffer }) {
  // the PDF library needs Node 20; aik itself still runs on 18.17, so say so instead of failing inside the library
  if (Number(process.versions.node.split('.')[0]) < 20) throw new Error(`reading PDFs needs Node.js 20 or newer (this is ${process.versions.node}). Update Node, or save the PDF's text as a .md file`);
  const pdfjs = await need('pdfjs-dist/legacy/build/pdf.mjs');
  const fonts = path.join(path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')), 'standard_fonts') + path.sep;
  let doc;
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, standardFontDataUrl: fonts, verbosity: 0 }).promise;
  } catch (e) {
    if (e?.name === 'PasswordException') throw new Error('the PDF is protected with a password; remove the password (or save an unprotected copy) and add it again');
    throw new Error(`not a readable PDF (${String(e?.message ?? e).split('\n')[0]})`);
  }
  try {
    const pages = [];
    const empty = [];
    const count = Math.min(doc.numPages, MAX_PAGES);
    for (let n = 1; n <= count; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const lines = pageLines(content.items);
      const body = lines.join('\n').trim();
      if (body.length < MIN_PAGE_TEXT) empty.push(n);
      pages.push(`<!-- page ${n} -->\n${body}`);
      page.cleanup();
    }
    const gaps = [];
    if (doc.numPages > MAX_PAGES) gaps.push(`only the first ${MAX_PAGES} of ${doc.numPages} pages were read`);
    const meta = { pages: doc.numPages };
    const info = (await doc.getMetadata().catch(() => null))?.info ?? {};
    if (info.Title) meta.title = String(info.Title);
    if (empty.length === count) {
      return { name, format: 'pdf', status: 'not-read', meta, gaps, notes: [], why: `no text could be read from any of its ${plural(count, 'page')}: it is probably scanned images, and aik does not do OCR. Run it through an OCR tool (for example \`ocrmypdf\`) and add the result, or type what matters into a .md file` };
    }
    if (empty.length) gaps.push(`${plural(empty.length, 'page')} without a text layer (probably scanned images): page ${ranges(empty)}. aik does not do OCR; run those through an OCR tool and add the result`);
    return {
      name, format: 'pdf', status: 'converted', meta, gaps,
      notes: [],
      markdown: frame({ name, label: `PDF, ${plural(doc.numPages, 'page')}`, title: info.Title ? String(info.Title) : null, body: pages.join('\n\n'), gaps }),
    };
  } finally {
    await doc.destroy();
  }
}
