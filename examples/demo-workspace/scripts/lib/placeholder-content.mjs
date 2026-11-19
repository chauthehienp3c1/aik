// Placeholder content: table cells and list items that only say "not found", and headings with nothing under them.
// A page states what its sources show. What was not found is left out (its cell, row, item or section is removed); where a reader would
// otherwise wrongly assume something, one cited sentence says so. A cell or item that holds nothing but a "nothing here" phrase is filler.
// Only plain text counts: a value in code (`None`, `unknown`) is a value, not an absence, and a lone "None" says nothing about absence, so
// it is left alone. Pages whose job is to record uncertainty (kb/open-questions.md, reference inventories) are exempt in lint-kb.

/** The whole plain text of a cell or item (markup, footnote markers and wrapping punctuation removed) is one of these. */
const FILLER = /^(?:not found(?: in (?:the )?(?:sources?|code|repo(?:sitory)?|material|docs?|documents?))?|not (?:specified|available|documented)|unknown|no data|none (?:shown|found|identified|listed)|n\/a|n\.a\.|n\/a\.|tbd|to be (?:determined|confirmed|decided))$/i;
/** A cell or item that is only a dash. */
const DASH_ONLY = /^[-\u2012\u2013\u2014\u2015]+$/;

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;
const TABLE_SEP = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const LIST_ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])\s+(.*)$/;

/** Text with footnote markers, emphasis, angle brackets and wrapping punctuation removed (code ticks are kept), for the filler test. */
export function bareText(text) {
  return String(text)
    .replace(/\[\^[^\]]+\]/g, ' ')
    .replace(/[*_<>]/g, '')
    .replace(/^[\s([{"'\u201c\u2018]+|[\s)\]}"'\u201d\u2019.!:;,]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isFiller(text) {
  const t = bareText(text);
  if (/^`+[^`]*`+$/.test(t)) return false; // a value written as code is not an absence
  const plain = t.replace(/[.!:;,]+$/g, '').trim();
  return DASH_ONLY.test(plain) || FILLER.test(plain);
}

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
