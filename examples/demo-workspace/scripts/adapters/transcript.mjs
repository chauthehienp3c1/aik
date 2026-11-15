// Adapter: meeting transcript (.vtt or .txt) -> normalized Markdown. Script only.
// WebVTT: cue numbers, NOTE blocks and markup are dropped; consecutive cues from the same
// speaker (<v Name> tags or "Name: text") are merged, with the start time kept.
// Plain text: whitespace is tidied and the text is otherwise kept as-is, since .txt exports
// differ too much between tools to parse safely.
import fs from 'node:fs';
import path from 'node:path';
import { sha256, dateOf } from '../lib/fs-safe.mjs';

const MAX_BYTES = 20 * 1024 * 1024;
const TS = /^((?:\d{1,2}:)?\d{2}:\d{2})\.\d{3}\s+-->\s+(?:\d{1,2}:)?\d{2}:\d{2}\.\d{3}/;

const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ');

export function parseVtt(text) {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const cues = [];
  let i = 0;
  while (i < lines.length) {
    const m = TS.exec(lines[i].trim());
    if (!m) { i++; continue; }
    const start = m[1].length === 5 ? `00:${m[1]}` : m[1];
    i++;
    const buf = [];
    while (i < lines.length && lines[i].trim() !== '') buf.push(lines[i++]);
    let speaker = null;
    const joined = buf
      .map((l) => {
        const v = /<v(?:\.[^ >]+)?\s+([^>]+)>/.exec(l);
        if (v && !speaker) speaker = decode(v[1]).trim();
        return l.replace(/<[^>]+>/g, '');
      })
      .join(' ')
      .trim();
    let line = decode(joined);
    if (!speaker) {
      const s = /^([A-Z][^:]{0,40}):\s+(.*)$/.exec(line);
      if (s) { speaker = s[1].trim(); line = s[2]; }
    }
    if (line) cues.push({ start, speaker, text: line });
  }
  const merged = [];
  for (const c of cues) {
    const last = merged[merged.length - 1];
    if (last && last.speaker === c.speaker) last.text += ` ${c.text}`;
    else merged.push({ ...c });
  }
  return merged;
}

export async function ingest({ input, date }) {
  if (!input) throw new Error('transcript adapter needs a file: ingest.mjs transcript <file.vtt|file.txt> --id <id> [--date YYYY-MM-DD]');
  const abs = path.resolve(input);
  const ext = path.extname(abs).toLowerCase();
  if (!['.vtt', '.txt'].includes(ext)) throw new Error('transcript adapter accepts .vtt or .txt files');
  const st = fs.statSync(abs);
  if (!st.isFile()) throw new Error(`${abs} is not a file`);
  if (st.size > MAX_BYTES) throw new Error(`${path.basename(abs)} is larger than 20 MB`);
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('--date must be YYYY-MM-DD');
  const raw = fs.readFileSync(abs);
  const text = raw.toString('utf8');
  const notes = [];
  let body;
  if (ext === '.vtt') {
    const cues = parseVtt(text);
    if (!cues.length) throw new Error('no cues found: is this a WebVTT file?');
    body = cues.map((c) => `**${c.speaker ?? 'Unknown speaker'}** [${c.start}]: ${c.text}`).join('\n\n');
    if (cues.every((c) => !c.speaker)) notes.push('no speaker names found in this transcript');
  } else {
    body = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
  }
  const preface =
    '> **Reading note:** this is a record of one discussion, not of what was built. Treat it as evidence for *why* something was decided and *who knows about it*; confirm outcomes against code, PRs or tickets before stating them as fact.\n\n';
  return {
    markdown: preface + body,
    metadata: { location: path.basename(abs), modified: date ?? dateOf(st.mtimeMs), contentHash: sha256(raw), meeting_date: date ?? null },
    notes,
  };
}
