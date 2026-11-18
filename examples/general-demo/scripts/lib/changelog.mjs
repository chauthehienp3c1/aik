// The workspace CHANGELOG.md collects changes made between knowledge-base refreshes under "## Unreleased" (see its own header).
// Ingest writes its line there itself, in the style the file already uses: "- Added source <id> (<type>)".
import fs from 'node:fs';
import path from 'node:path';

/**
 * Add `line` (without the leading "- ") under "## Unreleased" of the workspace CHANGELOG.md, once: an identical line already in that
 * section is left as it is, so running the same ingest again changes nothing. Creates the heading before the first dated entry when the
 * file has none. A workspace without a CHANGELOG.md is left alone. Returns true when the file was written.
 */
export function noteUnreleased(ws, line) {
  const file = path.join(ws, 'CHANGELOG.md');
  if (!fs.existsSync(file)) return false;
  const text = fs.readFileSync(file, 'utf8');
  const lines = text.split('\n');
  let at = lines.findIndex((l) => /^##\s+Unreleased\s*$/i.test(l));
  if (at === -1) {
    const first = lines.findIndex((l) => /^## /.test(l));
    const heading = ['## Unreleased', ''];
    if (first === -1) lines.push('', ...heading); else lines.splice(first, 0, ...heading);
    at = lines.findIndex((l) => /^##\s+Unreleased\s*$/i.test(l));
  }
  let end = lines.findIndex((l, i) => i > at && /^## /.test(l));
  if (end === -1) end = lines.length;
  const entry = `- ${line}`;
  if (lines.slice(at + 1, end).some((l) => l.trim() === entry)) return false;
  // after the last bullet of the section, or right under the heading
  let insert = at + 1;
  for (let i = at + 1; i < end; i++) if (/^- /.test(lines[i])) insert = i + 1;
  if (insert === at + 1) { lines.splice(insert, 0, '', entry); } else lines.splice(insert, 0, entry);
  fs.writeFileSync(file, lines.join('\n').replace(/\n*$/, '\n'));
  return true;
}
