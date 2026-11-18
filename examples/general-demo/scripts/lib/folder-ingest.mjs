// Ingest a whole folder of mixed exports in one go: the file type picks the adapter.
//
// It never guesses on something that matters. Who wrote a document and when it was written are
// usually unknowable from a file, so where the file does not say, the result is the cautious
// one (the lowest trust tier, "ai-or-undated"; the file's own date) and the report says so for
// that file. It refuses text that looks like a credential, and it names every file it left alone
// and what to do about it.
import fs from 'node:fs';
import path from 'node:path';
import { walk, sha256File } from './fs-safe.mjs';
import { loadManifest } from './workspace.mjs';
import { SECRET_PATTERNS } from './secrets.mjs';
import { hasCommand } from './git.mjs';

export const SKIP_ADVICE = {
  '.docx': 'a Word file: in Word choose File > Save as PDF (or copy the text into a .md file), then put that here',
  '.doc': 'a Word file: in Word choose File > Save as PDF (or copy the text into a .md file), then put that here',
  '.pptx': 'a slide deck: export it as PDF, then put that here',
  '.xlsx': 'a spreadsheet: export the sheet you need as PDF, or paste it into a .md file as a table',
  '.csv': 'a spreadsheet: paste it into a .md file as a table, or export it as PDF',
  '.html': 'a web page: export or print it as PDF (in Confluence: ... > Export > PDF), or copy its text into a .md file',
  '.htm': 'a web page: export or print it as PDF (in Confluence: ... > Export > PDF), or copy its text into a .md file',
  '.zip': 'an archive: unzip it and put the .md, .pdf or .vtt files here (a Confluence space export is a zip)',
  '.mp4': 'a recording: this tool cannot watch video. Get the transcript from the meeting tool (.vtt) or transcribe the recording first, then put that file here',
  '.mov': 'a recording: this tool cannot watch video. Get the transcript from the meeting tool (.vtt) or transcribe the recording first, then put that file here',
  '.mkv': 'a recording: this tool cannot watch video. Get the transcript from the meeting tool (.vtt) or transcribe the recording first, then put that file here',
  '.webm': 'a recording: this tool cannot watch video. Get the transcript from the meeting tool (.vtt) or transcribe the recording first, then put that file here',
  '.m4a': 'audio: this tool cannot listen. Transcribe it first (or get the .vtt from the meeting tool), then put that file here',
  '.mp3': 'audio: this tool cannot listen. Transcribe it first (or get the .vtt from the meeting tool), then put that file here',
  '.wav': 'audio: this tool cannot listen. Transcribe it first (or get the .vtt from the meeting tool), then put that file here',
};

const AI_MARKERS = /\b(ai[- ]generated|generated (?:by|with|using) (?:an? )?(?:ai|chatgpt|gpt|copilot|claude|gemini|llm)|(?:written|drafted|summari[sz]ed) by (?:an? )?(?:ai|chatgpt|gpt|copilot|claude|gemini)|copilot summary|chatgpt)\b/i;
const FILE_DATE = /(?<!\d)(20\d{2})[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])(?!\d)/;

/** A date in a file name (2026-11-10, 20261110, 2026_11_10), or null. */
export function dateFromName(name) {
  const m = FILE_DATE.exec(name);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** Does a .txt look like a meeting transcript (timestamps or "Name: text" turns) rather than a document? */
export function looksLikeTranscript(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length < 4) return false;
  const stamped = lines.filter((l) => /^[[(]?\d{1,2}:\d{2}(:\d{2})?[\])]?\s/.test(l) || /-->/.test(l)).length;
  const turns = lines.filter((l) => /^[A-Z][\w .'-]{0,40}:\s+\S/.test(l)).length;
  return stamped >= 3 || turns / lines.length >= 0.5;
}

function secretIn(text) {
  for (const [re, label] of SECRET_PATTERNS) if (re.test(text)) return label;
  return null;
}

/**
 * @param ingestSource the function from ingest.mjs (passed in so this file has no import cycle)
 * @returns {Promise<{rows: object[], counts: object}>} one row per file, with what happened and why
 */
export async function ingestFolder(ws, dir, { ingestSource, trust, date, note, maxFiles = 200 } = {}) {
  const root = path.resolve(dir);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error(`${dir} is not a folder`);
  const manifest = loadManifest(ws);
  const taken = new Map(manifest.sources.map((s) => [s.id, s]));
  const files = walk(root).filter((rel) => !rel.split('/').some((seg) => seg.startsWith('.')));
  if (files.length > maxFiles) throw new Error(`${files.length} files is more than the ${maxFiles} this command takes in one go. Split the folder, or ingest the important ones one by one.`);
  const slugify = (s) => s.toLowerCase().replace(/\.[a-z0-9]{1,5}$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 56) || 'doc';
  const usedInRun = new Set();
  const havePdftotext = hasCommand('pdftotext', ['-v']);
  const rows = [];

  for (const rel of files) {
    const abs = path.join(root, rel);
    const ext = path.extname(rel).toLowerCase();
    const row = { file: rel, notes: [] };
    rows.push(row);
    try {
      let type;
      let text = null;
      if (ext === '.md' || ext === '.markdown') type = 'markdown';
      else if (ext === '.pdf') type = 'pdf';
      else if (ext === '.vtt') type = 'transcript';
      else if (ext === '.txt') {
        if (fs.statSync(abs).size > 20 * 1024 * 1024) { Object.assign(row, { result: 'skipped', why: 'a text file over 20 MB' }); continue; }
        text = fs.readFileSync(abs, 'utf8');
        type = looksLikeTranscript(text) ? 'transcript' : 'markdown';
        row.notes.push(type === 'transcript' ? 'read as a transcript (it has timestamps or "Name: text" turns)' : 'read as a plain document (no timestamps or speaker turns found)');
      } else {
        Object.assign(row, { result: 'skipped', why: SKIP_ADVICE[ext] ?? `${ext || 'this kind of'} files are not supported; use .md, .pdf, .vtt or .txt` });
        continue;
      }
      if (type === 'pdf' && !havePdftotext) { Object.assign(row, { result: 'skipped', why: 'reading PDFs needs pdftotext (install poppler: brew install poppler, or apt install poppler-utils), then run this again' }); continue; }
      row.type = type;

      // id: from the file name; never reuse an id that belongs to a different file
      let id = slugify(path.basename(rel));
      const sameFile = (cand) => taken.get(cand)?.type === type && taken.get(cand)?.location === path.basename(rel);
      for (let n = 2; (taken.has(id) && !sameFile(id)) || usedInRun.has(id); n++) id = `${slugify(path.basename(rel))}-${n}`.slice(0, 63);
      usedInRun.add(id);
      row.id = id;

      const opts = { id };
      if (note) opts.note = note;
      if (type === 'transcript') {
        const named = dateFromName(path.basename(rel));
        if (named) { opts.date = named; row.notes.push(`meeting date ${named} taken from the file name`); }
        else if (date) { opts.date = date; row.notes.push(`no date in the file name; used --date ${date}`); }
        else row.notes.push("no meeting date known (none in the file name): the file's own date is recorded, which may be when it was downloaded. Rename it like 2026-11-10-sync.vtt or pass --date YYYY-MM-DD");
      } else {
        row.notes.push("date unknown: the file's own date is recorded, which may be when it was downloaded");
      }
      if (type !== 'transcript') {
        const head = (text ?? (type === 'markdown' ? fs.readFileSync(abs, 'utf8') : '')).slice(0, 8192);
        if (AI_MARKERS.test(head)) {
          opts['ai-generated'] = true;
          row.notes.push('says it was written or summarised by an AI, so trust is ai-or-undated');
        } else if (trust) {
          opts.trust = trust;
        } else {
          opts.trust = 'ai-or-undated';
          row.notes.push('cannot tell whether a person wrote it, so trust is ai-or-undated (the lowest). If people wrote it, run the folder again with --trust human-docs');
        }
      }
      opts.guard = (md) => {
        const hit = secretIn(md);
        if (hit) throw new Error(`looks like it contains a credential (${hit}); delete it from this file (and change it, if it is real) and run this again. Nothing was written for this file`);
      };

      const wantTrust = type === 'transcript' ? 'transcript' : opts['ai-generated'] ? 'ai-or-undated' : opts.trust;
      const known = taken.get(id);
      if (known && sameFile(id) && known.content_hash === sha256File(abs) && known.trust === wantTrust) {
        row.trust = known.trust;
        row.result = 'unchanged';
        row.notes = []; // reported before; nothing new to say
        continue;
      }
      const r = await ingestSource(ws, type, abs, opts);
      taken.set(id, r.entry);
      row.trust = r.entry.trust;
      row.result = r.created ? 'added' : r.changed || known?.trust !== r.entry.trust ? 'updated' : 'unchanged';
      for (const n of r.notes) row.notes.push(n);
    } catch (e) {
      row.result = 'skipped';
      row.why = e.message;
    }
  }
  const counts = { added: 0, updated: 0, unchanged: 0, skipped: 0 };
  for (const r of rows) counts[r.result] = (counts[r.result] ?? 0) + 1;
  return { rows, counts };
}

export function renderFolderReport(rows, counts) {
  const out = [];
  for (const r of rows) {
    if (r.result === 'skipped') { out.push(`  skipped    ${r.file}\n             ${r.why}`); continue; }
    out.push(`  ${r.result.padEnd(10)} ${r.file}  ->  ${r.id} (${r.type}, trust: ${r.trust})`);
    for (const n of r.notes) out.push(`             - ${n}`);
  }
  out.push('');
  out.push(`${counts.added} added, ${counts.updated} updated, ${counts.unchanged} unchanged, ${counts.skipped} skipped.`);
  return out.join('\n');
}
