// Adapter: Markdown file -> normalized Markdown. Script only; no external tools.
import fs from 'node:fs';
import path from 'node:path';
import { sha256, dateOf } from '../lib/fs-safe.mjs';

const MAX_BYTES = 5 * 1024 * 1024;

export async function ingest({ input }) {
  if (!input) throw new Error('markdown adapter needs a file path: ingest.mjs markdown <file.md> --id <id>');
  const abs = path.resolve(input);
  const st = fs.statSync(abs);
  if (!st.isFile()) throw new Error(`${abs} is not a file`);
  if (st.size > MAX_BYTES) throw new Error(`${path.basename(abs)} is ${(st.size / 1048576).toFixed(1)} MB; the Markdown adapter accepts up to 5 MB`);
  const raw = fs.readFileSync(abs);
  let text = raw.toString('utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const notes = [];
  // A source's own frontmatter would be read as frontmatter of the normalized file; keep it, but as a visible block.
  if (text.startsWith('---\n')) {
    const end = text.indexOf('\n---', 3);
    if (end !== -1) {
      const fm = text.slice(4, end);
      text = '```yaml\n# original frontmatter of the source file\n' + fm + '\n```\n' + text.slice(text.indexOf('\n', end + 1) + 1);
      notes.push('original frontmatter kept as a code block');
    }
  }
  return {
    markdown: text.replace(/\n{3,}/g, '\n\n'),
    metadata: { location: path.basename(abs), modified: dateOf(st.mtimeMs), contentHash: sha256(raw) },
    notes,
  };
}
