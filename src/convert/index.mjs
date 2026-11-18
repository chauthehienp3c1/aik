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
const SLICE = 64 * 1024;

/**
 * One budget for a whole archive tree: files read, bytes actually decompressed (counted as they come out, never trusted from the
 * archive's own headers) and nesting depth are shared by every level, so an archive inside an archive cannot start again from zero.
 */
export function makeBudget({ maxEntries = 1000, maxBytes = 300 * 1024 * 1024, maxDepth = 3 } = {}) {
  return { entries: 0, bytes: 0, maxEntries, maxBytes, maxDepth };
}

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
export async function convertBytes({ name, buffer, depth = 0, budget = makeBudget() }) {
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
      case 'zip': return await convertZip({ name, buffer, depth, budget });
      default: return [notRead(name, kind, adviceFor(ext))];
    }
  } catch (e) {
    if (e?.name === 'DepsMissing') throw e;
    return [notRead(name, kind, `could not be read: ${String(e?.message ?? e).split('\n')[0].slice(0, 300)}`, { failed: true })];
  }
}

const NOT_READ_LIMIT = 20; // entries named one by one; any more are counted in one line

/** `a/../../b.md` -> `b.md`: no empty, `.` or `..` segments, forward slashes only. */
const cleanEntryName = (raw) => raw.replace(/\\/g, '/').split('/').filter((s) => s && s !== '.' && s !== '..').join('/');

/** `b.md` -> `b-2.md`, `b-3.md`, ... for the second and later entries that clean to the same name. */
function uniqueName(clean, seen) {
  if (!seen.has(clean.toLowerCase())) { seen.add(clean.toLowerCase()); return clean; }
  const dot = path.posix.extname(clean);
  const stem = clean.slice(0, clean.length - dot.length);
  for (let n = 2; ; n++) {
    const cand = `${stem}-${n}${dot}`;
    if (!seen.has(cand.toLowerCase())) { seen.add(cand.toLowerCase()); return cand; }
  }
}

/**
 * Reads the archive as a stream, one file at a time, converting each as soon as it is complete, so only one decompressed file (and the
 * archive itself) is alive at once. Sizes are counted from the bytes that really come out. Every file that is not read is named, with why.
 */
async function convertZip({ name, buffer, depth, budget }) {
  if (depth >= budget.maxDepth) return [notRead(name, 'zip', `archives inside archives are read ${budget.maxDepth} levels deep; unzip this one yourself and add its contents`)];
  const { Unzip, UnzipInflate, UnzipPassThrough } = await need('fflate');
  const leaves = [];
  const left = []; // { name, why }
  const ignored = [];
  const seen = new Set();
  const done = [];
  let halted = null;
  let filesSeen = 0;
  const unzip = new Unzip();
  unzip.register(UnzipInflate);
  unzip.register(UnzipPassThrough);
  unzip.onfile = (file) => {
    filesSeen += 1;
    // every entry is charged to the entry budget, folders and hidden or system files too, so an archive of nothing but those cannot run on
    if (!halted && budget.entries >= budget.maxEntries) halted = `the archive limit of ${budget.maxEntries} files was reached`;
    if (!halted) budget.entries += 1;
    if (file.name.endsWith('/')) return; // a folder entry
    const clean = cleanEntryName(file.name);
    if (!clean) return;
    if (clean.startsWith('__MACOSX/') || clean.split('/').some((s) => s.startsWith('.'))) { if (!halted) ignored.push(clean); return; }
    const shown = uniqueName(clean, seen);
    if (halted) { left.push({ name: shown, why: halted }); return; }
    const chunks = [];
    let size = 0;
    let dropped = false;
    file.ondata = (err, chunk, final) => {
      if (dropped) return;
      if (err) { dropped = true; left.push({ name: shown, why: `could not be unpacked (${String(err.message ?? err).split('\n')[0]})`, failed: true }); return; }
      if (size + chunk.length > MAX_FILE_BYTES) { dropped = true; file.terminate(); chunks.length = 0; left.push({ name: shown, why: `larger than ${MAX_FILE_BYTES / 1048576} MB once unpacked (the archive's own size figure may be wrong)` }); return; }
      if (budget.bytes + chunk.length > budget.maxBytes) {
        dropped = true; file.terminate(); chunks.length = 0;
        halted = `the archive limit of ${Math.round(budget.maxBytes / 1048576)} MB unpacked was reached`;
        left.push({ name: shown, why: halted });
        return;
      }
      size += chunk.length;
      budget.bytes += chunk.length;
      chunks.push(chunk);
      if (final) done.push({ shown, data: Buffer.concat(chunks) });
    };
    try { file.start(); } catch (e) { dropped = true; left.push({ name: shown, why: `uses a compression method aik cannot unpack (${String(e.message ?? e).split('\n')[0]})`, failed: true }); }
  };
  const drain = async () => {
    while (done.length) {
      const { shown, data } = done.shift();
      leaves.push(...await convertBytes({ name: `${name}/${shown}`, buffer: data, depth: depth + 1, budget }));
    }
  };
  try {
    const bytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.length);
    for (let at = 0; at < bytes.length && !halted; at += SLICE) {
      unzip.push(bytes.subarray(at, Math.min(at + SLICE, bytes.length)), at + SLICE >= bytes.length);
      await drain();
    }
    if (halted) await drain();
  } catch (e) {
    return [...leaves, notRead(name, 'zip', `could not be opened (${String(e?.message ?? e).split('\n')[0]}). A password-protected or damaged archive cannot be read; unzip it yourself and add the contents`, { failed: true })];
  }
  await drain();
  for (const l of left.slice(0, NOT_READ_LIMIT)) leaves.push(notRead(`${name}/${l.name}`, 'zip', l.why, l.failed ? { failed: true } : {}));
  if (left.length > NOT_READ_LIMIT) leaves.push(notRead(`${name} (${plural(left.length - NOT_READ_LIMIT, 'more file')})`, 'zip', `${plural(left.length - NOT_READ_LIMIT, 'more file')} not read for the same reasons; unzip the archive and add the parts that matter`));
  if (ignored.length) leaves.push({ name, format: 'zip', status: 'note', meta: {}, gaps: [], notes: [`${plural(ignored.length, 'hidden or system file')} inside the archive ignored (${ignored.slice(0, 3).join(', ')}${ignored.length > 3 ? ', ...' : ''})`] });
  if (!filesSeen && !(buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x05 && buffer[3] === 0x06)) {
    return [notRead(name, 'zip', 'could not be opened (no zip entries were found). A password-protected or damaged archive cannot be read; unzip it yourself and add the contents', { failed: true })];
  }
  if (!leaves.length) leaves.push(notRead(name, 'zip', 'the archive is empty'));
  return leaves;
}
