// The converters, behind one door: convertBytes({ name, buffer }) -> an array of leaves.
//
// A leaf is one thing that can be put into a workspace (see util.mjs for its shape). A .zip yields the leaves of everything inside it,
// recursively, with the same rules; nothing is written to disk here, so a hostile archive cannot escape its folder.
// Nothing is skipped silently: a file that cannot be read comes back as `not-read` with what to do about it.
import path from 'node:path';
import { need, notRead, plural } from './util.mjs';
import { convertDocx } from './docx.mjs';
import { convertXlsx } from './xlsx.mjs';
import { convertPdf } from './pdf.mjs';
import { htmlToMarkdown } from './html.mjs';
import { frame } from './util.mjs';
import { SKIP_ADVICE } from '../../engine/scripts/lib/folder-ingest.mjs';

export const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 1000;
const MAX_ZIP_TOTAL = 500 * 1024 * 1024;
const MAX_ZIP_DEPTH = 3;

const PASSTHROUGH = new Set(['.md', '.markdown', '.txt', '.vtt']);
const IMAGE = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.heic', '.tif', '.tiff', '.bmp', '.svg']);
const AV = new Set(['.mp4', '.mov', '.mkv', '.webm', '.m4a', '.mp3', '.wav']);
const OLD_OFFICE = { '.doc': 'docx', '.xls': 'xlsx', '.ppt': 'pptx' };

const SAVE_AS = 'In the program that made it, save it as';
const ADVICE = {
  '.pptx': 'slide decks are not read by this version of aik. Save the deck as a PDF (or copy the slides\' text into a .md file) and add that instead',
  '.ppt': 'slide decks are not read by this version of aik. Save the deck as a PDF (or copy the slides\' text into a .md file) and add that instead',
  '.odt': `OpenDocument text is not read by this version of aik. ${SAVE_AS} .docx or PDF and add that`,
  '.odp': 'slide decks are not read by this version of aik. Save the deck as a PDF and add that instead',
  '.ods': `OpenDocument spreadsheets are not read by this version of aik. ${SAVE_AS} .xlsx and add that`,
  '.rtf': `RTF is not read by this version of aik. ${SAVE_AS} .docx or PDF and add that`,
  '.csv': 'CSV is not read by this version of aik. Open it in a spreadsheet program and save it as .xlsx, or paste it into a .md file as a table',
  '.pages': `Pages files are not read. Export from Pages to Word (.docx) or PDF and add that`,
  '.numbers': `Numbers files are not read. Export from Numbers to Excel (.xlsx) and add that`,
  '.key': 'Keynote files are not read. Export the deck as PDF and add that',
};

/** The staged file name for a converted item: `report.docx` -> `report.md`; a plain text file keeps its own name. */
export function stagedName(name, status) {
  if (status === 'passthrough') return name;
  const dir = path.posix.dirname(name);
  const stem = path.posix.basename(name).replace(/\.[A-Za-z0-9]{1,8}$/, '') || 'document';
  return `${dir === '.' ? '' : `${dir}/`}${stem}.md`;
}

const kindOf = (ext) => {
  if (PASSTHROUGH.has(ext)) return 'passthrough';
  if (['.docx'].includes(ext)) return 'docx';
  if (['.xlsx', '.xlsm'].includes(ext)) return 'xlsx';
  if (['.html', '.htm', '.xhtml'].includes(ext)) return 'html';
  if (ext === '.pdf') return 'pdf';
  if (ext === '.zip') return 'zip';
  return null;
};

/** Explains a file that is not converted, in terms a person can act on. */
function adviceFor(ext) {
  if (OLD_OFFICE[ext]) return `an old-format Office file (${ext}). ${SAVE_AS} .${OLD_OFFICE[ext] === 'pptx' ? 'pdf' : OLD_OFFICE[ext]} and add that`;
  if (ADVICE[ext]) return ADVICE[ext];
  if (IMAGE.has(ext)) return 'a picture: aik does not read text inside images (no OCR). Type what matters into a .md file, or add the document the picture came from';
  if (AV.has(ext)) return SKIP_ADVICE[ext] ?? 'audio or video: aik cannot listen or watch. Add a transcript (.vtt or .txt) instead';
  return `${ext || 'this kind of'} files are not supported. aik reads .docx, .xlsx, .pdf, .html, .zip, .md, .txt and .vtt`;
}

/**
 * Convert one file's bytes. `name` is the display name (a path inside an archive uses `/`).
 * @returns {Promise<object[]>} leaves; a zip returns its contents' leaves (and a leaf for the archive itself only if it is empty or unreadable)
 */
export async function convertBytes({ name, buffer, depth = 0 }) {
  const ext = path.posix.extname(name).toLowerCase();
  const kind = kindOf(ext);
  if (!kind) return [notRead(name, ext.slice(1) || 'unknown', adviceFor(ext))];
  if (buffer.length > MAX_FILE_BYTES) return [notRead(name, kind, `larger than ${MAX_FILE_BYTES / 1048576} MB; split it, or add the part that matters`)];
  try {
    switch (kind) {
      case 'passthrough': return [{ name, format: ext.slice(1), status: 'passthrough', bytes: buffer, meta: {}, gaps: [], notes: [] }];
      case 'docx': return [await convertDocx({ name, buffer })];
      case 'xlsx': return [await convertXlsx({ name, buffer })];
      case 'pdf': return [await convertPdf({ name, buffer })];
      case 'html': {
        const r = await htmlToMarkdown(buffer.toString('utf8').replace(/^\uFEFF/, ''), { wholePage: true });
        if (!r.markdown.trim()) return [notRead(name, 'html', 'the page has no text that could be read', { gaps: r.gaps })];
        return [{ name, format: 'html', status: 'converted', meta: { label: 'web page file' }, gaps: r.gaps, notes: r.notes, markdown: frame({ name, label: 'HTML file', title: r.title, body: r.markdown, gaps: r.gaps }) }];
      }
      case 'zip': return await convertZip({ name, buffer, depth });
      default: return [notRead(name, kind, adviceFor(ext))];
    }
  } catch (e) {
    if (e?.name === 'DepsMissing') throw e;
    return [notRead(name, kind, `could not be read: ${String(e?.message ?? e).split('\n')[0].slice(0, 300)}`, { failed: true })];
  }
}

async function convertZip({ name, buffer, depth }) {
  if (depth >= MAX_ZIP_DEPTH) return [notRead(name, 'zip', `archives inside archives are read ${MAX_ZIP_DEPTH} levels deep; unzip this one yourself and add its contents`)];
  const { unzipSync } = await need('fflate');
  const listing = [];
  try {
    unzipSync(new Uint8Array(buffer), { filter: (f) => { listing.push({ name: f.name, size: f.originalSize }); return false; } });
  } catch (e) {
    return [notRead(name, 'zip', `could not be opened (${String(e?.message ?? e).split('\n')[0]}). A password-protected or damaged archive cannot be read; unzip it yourself and add the contents`, { failed: true })];
  }
  const ignored = [];
  const wanted = new Map();
  let total = 0;
  const tooBig = [];
  for (const f of listing) {
    if (f.name.endsWith('/')) continue; // a folder entry
    const clean = f.name.replace(/\\/g, '/').split('/').filter((s) => s && s !== '.' && s !== '..').join('/');
    if (!clean) continue;
    if (clean.startsWith('__MACOSX/') || clean.split('/').some((s) => s.startsWith('.'))) { ignored.push(clean); continue; }
    if (wanted.size >= MAX_ZIP_ENTRIES) { tooBig.push(clean); continue; }
    if (f.size > MAX_FILE_BYTES || total + f.size > MAX_ZIP_TOTAL) { tooBig.push(clean); continue; }
    total += f.size;
    wanted.set(f.name, clean);
  }
  const files = wanted.size ? unzipSync(new Uint8Array(buffer), { filter: (f) => wanted.has(f.name) }) : {};
  const leaves = [];
  for (const [raw, clean] of wanted) {
    if (!files[raw]) continue;
    leaves.push(...await convertBytes({ name: `${name}/${clean}`, buffer: Buffer.from(files[raw]), depth: depth + 1 }));
  }
  if (tooBig.length) leaves.push(notRead(`${name} (${plural(tooBig.length, 'entry', 'entries')})`, 'zip', `${plural(tooBig.length, 'entry', 'entries')} left out because the archive holds more than ${MAX_ZIP_ENTRIES} files or they are too large (${tooBig.slice(0, 3).join(', ')}${tooBig.length > 3 ? ', ...' : ''}); unzip it and add the parts that matter`));
  if (ignored.length) leaves.push({ name, format: 'zip', status: 'note', meta: {}, gaps: [], notes: [`${plural(ignored.length, 'hidden or system file')} inside the archive ignored (${ignored.slice(0, 3).join(', ')}${ignored.length > 3 ? ', ...' : ''})`] });
  if (!leaves.length) leaves.push(notRead(name, 'zip', 'the archive is empty'));
  return leaves;
}
