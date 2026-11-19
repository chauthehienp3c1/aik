// Placeholder content: table cells and list items that only say "not found", and headings with nothing under them.
// A page states what its sources show. What was not found is left out (its cell, row, item or section is removed); where a reader would
// otherwise wrongly assume something, one cited sentence says so. A cell or item that holds nothing but a "nothing here" word is filler.

/** The whole text of a cell or item, once markup, footnote markers and punctuation are removed, is one of these. */
const FILLER = /^(?:not found|not found in the (?:sources|code|repository|material)|unknown|none|none shown|none found|n\/a|n\.a\.|tbd|to be determined|to be confirmed)$/i;

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;
const TABLE_SEP = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const LIST_ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])\s+(.*)$/;

/** Text with footnote markers, emphasis, code ticks, angle brackets and wrapping punctuation removed, for the filler test. */
export function bareText(text) {
  return String(text)
    .replace(/\[\^[^\]]+\]/g, ' ')
    .replace(/[*_`<>]/g, '')
    .replace(/^[\s([{"'\u201c\u2018\u2014\u2013-]+|[\s)\]}"'\u201d\u2019.!:;,\u2014\u2013-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export const isFiller = (text) => FILLER.test(bareText(text));

function splitCells(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') { cur += '|'; i++; continue; }
    if (s[i] === '|') { cells.push(cur); cur = ''; continue; }
    cur += s[i];
  }
  cells.push(cur);
  return cells;
}

/** The body with HTML comments blanked out (line count kept), so template instructions never count as content. */
function withoutComments(lines) {
  let inComment = false;
  return lines.map((raw) => {
    let line = raw;
    let out = '';
    for (;;) {
      if (inComment) {
        const end = line.indexOf('-->');
        if (end === -1) return out;
        line = line.slice(end + 3);
        inComment = false;
      } else {
        const start = line.indexOf('<!--');
        if (start === -1) return out + line;
        out += line.slice(0, start);
        const end = line.indexOf('-->', start + 4);
        if (end === -1) { inComment = true; return out; }
        line = line.slice(end + 3);
      }
    }
  });
}

/**
 * Findings for one page body: { line, msg } for each filler cell or item and each heading with no body.
 * `startLine` is the file line of the first body line. Code fences are skipped.
 */
export function placeholderFindings(body, startLine = 1) {
  const lines = withoutComments(body.split('\n'));
  const found = [];
  let fence = null;
  const headings = [];
  let inTable = false;
  lines.forEach((line, i) => {
    const at = startLine + i;
    if (fence) {
      const close = FENCE.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length && line.trim() === close[1]) fence = null;
      return;
    }
    const open = FENCE.exec(line);
    if (open) { fence = open[1]; inTable = false; return; }
    const h = HEADING.exec(line);
    if (h) { headings.push({ i, level: h[1].length, text: h[2], line: at }); inTable = false; return; }
    if (/^\s*\|/.test(line) || (line.includes('|') && (inTable || (TABLE_SEP.test(lines[i + 1] ?? '') && (lines[i + 1] ?? '').includes('|'))))) {
      inTable = true;
      if (TABLE_SEP.test(line)) return;
      for (const cell of splitCells(line)) {
        if (isFiller(cell)) { found.push({ line: at, msg: `table cell "${cell.trim()}" is filler: remove the cell's row or column, or the table, when the sources show nothing for it` }); }
      }
      return;
    }
    inTable = false;
    const li = LIST_ITEM.exec(line);
    if (li && isFiller(li[1])) found.push({ line: at, msg: `list item "${li[1].trim()}" is filler: remove the item (and the list or heading above it if nothing else is left)` });
  });
  headings.forEach((h, k) => {
    const next = headings[k + 1];
    if (next && next.level > h.level) return; // a parent heading: its content is the subsections
    const stop = next ? next.i : lines.length;
    const hasBody = lines.slice(h.i + 1, stop).some((l) => l.trim() !== '');
    if (!hasBody) found.push({ line: h.line, msg: `heading "${h.text}" has nothing under it: write what the sources show, or remove the heading` });
  });
  return found.sort((a, b) => a.line - b.line);
}
