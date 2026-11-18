// Splitting a kb/ page body into the units that need a citation.
//
// A unit is a paragraph, a list item, a table row (not the header), a block quote, or a code block.
// Exempt from needing a citation: the frontmatter, headings, the generated status banner, HTML comments,
// footnote and link definitions, table header rows, units made only of links (navigation), the
// one-line summary repeated under the title, and a list item that only introduces a list (ends with ":").
// One citation anywhere in a unit covers the unit, so keep units short.
import { normWs } from './citations.mjs';

export const BANNER_START = '<!-- aik:status';
export const BANNER_END = '<!-- /aik:status -->';

const FOOTNOTE_REF = /\[\^[A-Za-z0-9_-]+\](?!:)/g;
const FOOTNOTE_DEF = /^\s*\[\^[A-Za-z0-9_-]+\]:/;
const LINK_DEF = /^\s*\[[^\]]+\]:\s*\S+/;
const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const FENCE = /^\s*(```|~~~)\s*([\w-]*)\s*$/;

export function refsIn(text) {
  return [...text.matchAll(FOOTNOTE_REF)].map((m) => m[0].slice(2, -1));
}

/** Text of a unit with markup, links and footnote markers removed: what is left is what it claims. */
export function plainText(text) {
  return text
    .replace(FOOTNOTE_REF, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*_>|]/g, ' ')
    .replace(/^\s*(?:[-+]|\d+[.)])\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A unit made only of links (and list/table punctuation) is navigation, not a claim. */
export function isNavigation(text) {
  // a long link text is a sentence wearing a link: it is a claim and needs a citation
  for (const m of text.matchAll(/!?\[([^\]]*)\]\([^)]*\)/g)) if (m[1].trim().split(/\s+/).length > 10) return false;
  const withoutLinks = text.replace(FOOTNOTE_REF, '').replace(/!?\[[^\]]*\]\([^)]*\)/g, '').replace(/[`*_>|\s]/g, '').replace(/^(?:[-+]|\d+[.)])/, '');
  return !/[A-Za-z0-9]/.test(withoutLinks);
}

/**
 * Walk the body once. Returns { units, diagrams, headings }.
 * unit: { kind: 'paragraph'|'list'|'table-row'|'quote'|'code', line, endLine, text, refs, section }
 * diagram: { line, text, closed }
 */
export function segmentBody(body, startLine = 1) {
  const lines = body.split('\n');
  const units = [];
  const diagrams = [];
  const headings = [];
  let section = '';
  let i = 0;

  const startsBlock = (l) =>
    l.trim() === '' || /^\s{0,3}#{1,6}\s/.test(l) || FENCE.test(l) || /^\s*\|/.test(l) || LIST_ITEM.test(l) || /^\s*>/.test(l) ||
    FOOTNOTE_DEF.test(l) || /^\s*<!--/.test(l) || /^\s*([-*_])(\s*\1){2,}\s*$/.test(l);
  const push = (kind, from, to, text) => units.push({ kind, line: startLine + from, endLine: startLine + to, text, refs: refsIn(text), section });

  while (i < lines.length) {
    const l = lines[i];
    if (l.trim() === '') { i++; continue; }

    if (l.includes(BANNER_START)) { while (i < lines.length && !lines[i].includes(BANNER_END)) i++; i++; continue; }
    if (/^\s*<!--/.test(l)) { while (i < lines.length && !lines[i].includes('-->')) i++; i++; continue; }

    const f = FENCE.exec(l);
    if (f) {
      const open = i;
      const lang = f[2].toLowerCase();
      const buf = [];
      i++;
      while (i < lines.length && !new RegExp(`^\\s*${f[1]}\\s*$`).test(lines[i])) buf.push(lines[i++]);
      const closed = i < lines.length;
      i++;
      if (lang === 'mermaid') diagrams.push({ line: startLine + open, text: buf.join('\n'), closed });
      else {
        // a code block is cited from the line just before or just after it
        let before = open - 1;
        while (before >= 0 && lines[before].trim() === '') before--;
        let after = i;
        while (after < lines.length && lines[after].trim() === '') after++;
        const near = [lines[before] ?? '', lines[after] ?? ''].join(' ');
        units.push({ kind: 'code', line: startLine + open, endLine: startLine + Math.min(i - 1, lines.length - 1), text: `${buf.join('\n')} ${near}`.trim(), refs: refsIn(near), section, codeText: buf.join('\n') });
      }
      continue;
    }

    const h = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l);
    if (h) { section = h[2].trim(); headings.push({ level: h[1].length, text: section, line: startLine + i }); i++; continue; }

    if (FOOTNOTE_DEF.test(l) || LINK_DEF.test(l)) { i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { i++; continue; }

    if (/^\s*\|/.test(l)) {
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(i++);
      const isSep = (s) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(s);
      const body0 = rows.length > 1 && isSep(lines[rows[1]]) ? rows.slice(2) : rows;
      for (const r of body0) if (!isSep(lines[r])) push('table-row', r, r, lines[r]);
      continue;
    }

    const li = LIST_ITEM.exec(l);
    if (li) {
      const indent = li[1].length;
      const from = i;
      const buf = [l];
      i++;
      while (i < lines.length && lines[i].trim() !== '' && !LIST_ITEM.test(lines[i]) && !/^\s{0,3}#{1,6}\s/.test(lines[i]) && !FENCE.test(lines[i]) && !/^\s*\|/.test(lines[i]) && !FOOTNOTE_DEF.test(lines[i]) && (lines[i].match(/^\s*/)[0].length > indent || !startsBlock(lines[i]))) buf.push(lines[i++]);
      push('list', from, i - 1, buf.join('\n'));
      continue;
    }

    if (/^\s*>/.test(l)) {
      const from = i;
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
      push('quote', from, i - 1, buf.join('\n'));
      continue;
    }

    const from = i;
    const buf = [];
    while (i < lines.length && !startsBlock(lines[i])) buf.push(lines[i++]);
    if (buf.length === 0) { i++; continue; }
    push('paragraph', from, i - 1, buf.join('\n'));
  }
  return { units, diagrams, headings };
}

/** Mermaid diagram legend line (template text); not a factual claim. */
export function isDiagramLegendLine(text) {
  const t = plainText(text).trim();
  return /^Legend:\s/i.test(t) && /solid|dotted|thick|arrow|REST|Kafka|database|cache/i.test(t);
}

/** Which units still need a citation, given the page's summary and the rules above. */
export function needsCitation(unit, { summary, questionsPage = false }) {
  if (unit.kind === 'code') return unit.refs.length === 0;
  if (unit.refs.length > 0) return false;
  if (isDiagramLegendLine(unit.text)) return false;
  if (isNavigation(unit.text)) return false;
  const t = normWs(plainText(unit.text));
  if (summary && t === normWs(plainText(summary))) return false; // the one-line summary repeated under the title
  if (unit.kind === 'list' && /:\s*$/.test(plainText(unit.text))) return false; // introduces a list
  if (questionsPage) return false;
  if (/^open questions?$/i.test(unit.section) && unit.text.includes('?')) return false; // a question is not a claim
  return true;
}

export function wordCount(text) {
  return plainText(text).split(/\s+/).filter(Boolean).length;
}
