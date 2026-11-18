// Adapter: PDF -> normalized Markdown. Script; relies on `pdftotext` (poppler) being installed.
// It extracts the text layer only: scanned PDFs without a text layer produce nothing (no OCR),
// and tables and multi-column layouts come out as plain text and may need a manual look.
import fs from 'node:fs';
import path from 'node:path';
import { run } from '../lib/git.mjs';
import { sha256, dateOf } from '../lib/fs-safe.mjs';

const MAX_BYTES = 100 * 1024 * 1024;

export async function ingest({ input }) {
  if (!input) throw new Error('pdf adapter needs a file path: ingest.mjs pdf <file.pdf> --id <id>');
  const abs = path.resolve(input);
  const st = fs.statSync(abs);
  if (!st.isFile()) throw new Error(`${abs} is not a file`);
  if (st.size > MAX_BYTES) throw new Error(`${path.basename(abs)} is larger than 100 MB`);
  const raw = fs.readFileSync(abs);
  if (raw.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error(`${path.basename(abs)} does not look like a PDF (missing %PDF- header)`);
  let text;
  try {
    // Argument array, absolute path (so a name starting with "-" cannot be read as an option).
    text = run('pdftotext', ['-layout', '-enc', 'UTF-8', abs, '-'], { timeout: 180000 });
  } catch (e) {
    if (e.code === 'ENOENT') {
      throw new Error('pdftotext is not installed. Install poppler (macOS: brew install poppler; Debian/Ubuntu: apt install poppler-utils), or export the PDF to Markdown yourself and ingest that.');
    }
    throw e;
  }
  const pages = text.split('\f').map((p) => p.replace(/[ \t]+$/gm, '').trim());
  while (pages.length && pages[pages.length - 1] === '') pages.pop();
  const notes = [];
  const body = pages.map((p, i) => `<!-- page ${i + 1} -->\n${p}`).join('\n\n');
  if (!pages.some((p) => p.length > 20)) notes.push('no text could be extracted: this PDF is probably scanned images (OCR is not supported)');
  return {
    markdown: body,
    metadata: { location: path.basename(abs), modified: dateOf(st.mtimeMs), contentHash: sha256(raw), pages: pages.length },
    notes,
  };
}
