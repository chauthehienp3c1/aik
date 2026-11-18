// Service page and service-map checks for learn.mjs check.
import fs from 'node:fs';
import { splitFrontmatter } from './frontmatter.mjs';
import { parseFootnotes } from './citations.mjs';
import { tokens, diagramModel, uncoveredElements } from './diagram-model.mjs';
import { extractMermaid, checkBlock } from './mermaid.mjs';
import { SECRET_PATTERNS } from './secrets.mjs';
import { personalDataKinds } from './personal-data.mjs';
import { safeJoin } from './fs-safe.mjs';
import { loadConfig } from './workspace.mjs';
import { resolveProfile } from './profile.mjs';

const MAX_NODES = 12;
const SAMPLE_LABEL_RE = /\*\*(real|derived from the class, not observed)\*\*/i;

/** Catch-up service pages (templates/service.md) — legacy headings still accepted. */
const SERVICE_SECTIONS = [
  { re: /^##\s+Purpose and structure\b/m, label: 'Purpose and structure', legacy: /^##\s+What it does\b/m },
  { re: /^##\s+Inbound surface\b/m, label: 'Inbound surface', legacy: /^##\s+Input \/ output \/ storage\b/m },
  { re: /^##\s+End-to-end flows\b/m, label: 'End-to-end flows', legacy: /^##\s+Main flows\b/m },
  { re: /^##\s+Outbound surface\b/m, label: 'Outbound surface' },
  { re: /^##\s+Schedulers and jobs\b/m, label: 'Schedulers and jobs' },
  { re: /^##\s+Database\b/m, label: 'Database' },
  { re: /^##\s+Open questions\b/m, label: 'Open questions' },
  { re: /^##\s+Evidence\b/m, label: 'Evidence' },
];

function isCatchUpServicePage(content, rel) {
  if (!rel.startsWith('kb/system/') || rel.includes('service-map')) return false;
  if (/^layer:\s*depth\b/m.test(content)) return false;
  if (/^kind:\s*flow\b/m.test(content)) return false;
  if (/^kind:\s*system\b/m.test(content)) return false;
  return /^kind:\s*component\b/m.test(content);
}

function labelEq(a, b) {
  return tokens(a).trim() === tokens(b).trim();
}

function extractSamples(body) {
  const samples = [];
  const lines = body.split('\n');
  let fence = false;
  let fenceLine = 0;
  let start = 0;
  let buf = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (/^\s*```/.test(raw)) {
      if (!fence) {
        const m = /^\s*```(\w*)/.exec(raw);
        const lang = (m?.[1] ?? '').toLowerCase();
        if (['json', 'yaml', 'yml', 'avro'].includes(lang)) {
          fence = true;
          fenceLine = i + 1;
          start = i + 2;
          buf = [];
        }
      } else {
        if (fence) samples.push({ fenceLine, line: start, text: buf.join('\n') });
        fence = false;
      }
      continue;
    }
    if (fence) buf.push(raw);
  }
  return samples;
}

function sampleLabelNear(lines, fenceLineOneBased) {
  for (let i = Math.max(0, fenceLineOneBased - 5); i <= fenceLineOneBased - 2; i++) {
    const m = SAMPLE_LABEL_RE.exec(lines[i]);
    if (m) return m[1].toLowerCase().startsWith('real') ? 'real' : 'derived';
  }
  return null;
}

function parseWhoTable(content) {
  const rows = [];
  const lines = content.split('\n');
  let header = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^\|\s*From\s*\|/i.test(lines[i]) && /Evidence/i.test(lines[i])) { header = i; break; }
  }
  if (header < 0) return rows;
  for (let i = header + 2; i < lines.length && /^\|/.test(lines[i]); i++) {
    if (!/^\|[^|]+\|/.test(lines[i])) break;
    const cells = lines[i].split('|').slice(1, -1).map((c) => c.trim());
    if (cells.length < 5) continue;
    const fn = cells[4].match(/\[\^([A-Za-z0-9_-]+)\]/)?.[1];
    rows.push({ from: cells[0], to: cells[1], type: cells[2], what: cells[3], footnote: fn, line: i + 1 });
  }
  return rows;
}

function arrowStyleOnLine(line) {
  if (/-->/.test(line) && !/-\.->/.test(line) && !/==>/.test(line)) return 'REST';
  if (/-\.->/.test(line)) return 'async';
  if (/==>/.test(line)) return 'store';
  return null;
}

function idOnLine(line, id) {
  return new RegExp(`\\b${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(line);
}

function edgeStyleFromSource(blockText, fromId, toId, occurrence = 0) {
  let seen = 0;
  for (const line of blockText.split('\n')) {
    if (!idOnLine(line, fromId) || !idOnLine(line, toId)) continue;
    const style = arrowStyleOnLine(line);
    if (!style) continue;
    if (seen === occurrence) return style;
    seen++;
  }
  return null;
}

function diagramArrowKinds(blockText) {
  const kinds = new Set();
  for (const line of blockText.split('\n')) {
    const s = arrowStyleOnLine(line);
    if (s) kinds.add(s);
  }
  return kinds;
}

function legendCoversStyle(line, style) {
  const l = line.toLowerCase();
  if (style === 'REST') return /solid/.test(l) && /rest/.test(l);
  if (style === 'async') return /dotted/.test(l) && /(?:kafka|mq)/.test(l);
  if (style === 'store') return /thick/.test(l) && /(?:database|cache)/.test(l);
  return false;
}

function blockEndLine(block) {
  return block.line + block.text.split('\n').length + 1;
}

function legendAfterBlock(lines, endLine) {
  const found = [];
  for (let i = endLine; i < lines.length; i++) {
    const t = lines[i].trim();
    if (/^#{1,6}\s/.test(t)) break;
    if (/^\|/.test(t)) break;
    if (!t) continue;
    found.push(lines[i]);
  }
  return found;
}

function typeAgrees(rowType, style) {
  const t = rowType.toLowerCase();
  if (style === 'REST') return t.includes('rest');
  if (style === 'async') return t.includes('kafka') || t.includes('mq');
  if (style === 'store') return t.includes('database') || t.includes('cache') || t.includes('postgres') || t.includes('redis');
  return false;
}

function labelOf(model, id) {
  return model.nodes.get(id)?.label ?? id;
}

function rowMatchesEdge(row, model, edge, table) {
  const fromL = labelOf(model, edge.from);
  const toL = labelOf(model, edge.to);
  if (!labelEq(row.from, fromL) || !labelEq(row.to, toL)) return false;
  const peerRows = table.filter((r) => labelEq(r.from, fromL) && labelEq(r.to, toL));
  if (peerRows.length <= 1) return true;
  if (!edge.label) return true;
  if (labelEq(row.what, edge.label)) return true;
  const stripped = edge.label.replace(/^REST\s+/i, '');
  return labelEq(row.what, stripped);
}

/** @returns {{ problems: { line: number, message: string }[] }} */
export function checkLearnPage(text, { rel = '', config = {} } = {}) {
  const problems = [];
  let bodyStart = 1;
  let content = text;
  if (text.startsWith('---\n')) {
    const fm = splitFrontmatter(text);
    content = fm.body;
    bodyStart = fm.bodyStartLine;
  }
  const add = (line, message) => problems.push({ line: bodyStart + line - 1, message });
  const lines = content.split('\n');
  const foot = parseFootnotes(content, 1);
  const defIds = new Set(foot.defs.map((d) => d.id));
  const table = parseWhoTable(content);

  if (isCatchUpServicePage(text, rel) && resolveProfile(config) === 'software') {
    for (const sec of SERVICE_SECTIONS) {
      if (sec.re.test(content) || (sec.legacy && sec.legacy.test(content))) continue;
      add(1, `service page is missing required section "## ${sec.label}"`);
    }
    const mermaidBlocks = extractMermaid(content, 1);
    const hasEr = mermaidBlocks.some((b) => /^erDiagram\b/m.test(b.text.trim()));
    if (!hasEr && /^##\s+Database\b/m.test(content)) {
      add(content.split('\n').findIndex((l) => /^##\s+Database\b/.test(l)) + 1, 'Database section must include an erDiagram mermaid block built from migrations/entities');
    }
  }

  for (const ref of foot.refs) {
    if (!defIds.has(ref.id)) add(ref.line, `footnote [^${ref.id}] has no definition at the bottom of the page`);
  }

  for (const block of extractMermaid(content, 1)) {
    const chk = checkBlock(block.text);
    if (chk.nodes > MAX_NODES) add(block.line, `mermaid diagram has ${chk.nodes} nodes; the limit is ${MAX_NODES}`);

    const model = diagramModel(block.text);
    const kinds = model?.kind === 'flowchart' ? diagramArrowKinds(block.text) : new Set();
    if (kinds.size > 0) {
      const legendLines = legendAfterBlock(lines, blockEndLine(block) - 1);
      const legendText = legendLines.join('\n');
      const hasLegendLine = legendText.length > 0 && /solid|dotted|thick|arrow/i.test(legendText);
      if (!hasLegendLine) add(block.line + 1, 'diagram has no legend under it (solid REST, dotted Kafka/MQ, thick database or cache)');
      else {
        for (const k of kinds) {
          if (!legendLines.some((ln) => legendCoversStyle(ln, k))) {
            add(block.line + 1, `legend under the diagram does not describe ${k === 'async' ? 'dotted Kafka/MQ' : k === 'store' ? 'thick database or cache' : 'solid REST'} arrows used in the diagram`);
          }
        }
      }
    }

    if (!model || model.kind !== 'flowchart') continue;

    const hasArrows = model.edges.length > 0;
    if (hasArrows && table.length === 0) {
      add(block.line, 'diagram has arrows but the page has no From | To | Type | What | Evidence table');
      continue;
    }
    if (!hasArrows) continue;

    const citedTexts = table.map((r) => `${r.from} ${r.to} ${r.what}`);
    for (const def of foot.defs) citedTexts.push(def.text);
    const { edges: uncited } = uncoveredElements(model, citedTexts);
    for (const e of uncited) {
      add(block.line, `diagram arrow "${labelOf(model, e.from)}" -> "${labelOf(model, e.to)}" is not backed by a cited who-talks-to-whom row naming both ends`);
    }

    const edgeOccurrence = new Map();
    for (const edge of model.edges) {
      if (!edge.label) add(block.line, `flowchart arrow "${labelOf(model, edge.from)}" -> "${labelOf(model, edge.to)}" has no type label (use -->|"label"|)`);
      const row = table.find((r) => rowMatchesEdge(r, model, edge, table));
      if (!row) add(block.line, `flowchart arrow "${labelOf(model, edge.from)}" -> "${labelOf(model, edge.to)}" has no matching row in the who-talks-to-whom table`);
      else if (!row.footnote || !defIds.has(row.footnote)) add(row.line, `who-talks-to-whom row is missing a footnote in Evidence ([^id])`);
      const pairKey = `${edge.from}|${edge.to}`;
      const occ = edgeOccurrence.get(pairKey) ?? 0;
      edgeOccurrence.set(pairKey, occ + 1);
      const style = edgeStyleFromSource(block.text, edge.from, edge.to, occ);
      if (row && style && !typeAgrees(row.type, style)) add(row.line, `who-talks-to-whom Type "${row.type}" does not match the arrow style in the diagram`);
    }
  }

  for (const sample of extractSamples(content)) {
    const label = sampleLabelNear(lines, sample.fenceLine);
    if (!label) add(sample.fenceLine, 'sample block has no **real** or **derived from the class, not observed** label above it');
    sample.text.split('\n').forEach((l, i) => {
      const ln = sample.line + i;
      for (const [re, what] of SECRET_PATTERNS) if (re.test(l)) add(ln, `sample looks like a ${what}; refused`);
      for (const what of personalDataKinds(l)) add(ln, `sample looks like a ${what}; refused`);
    });
  }

  return { problems };
}

export function checkLearnPageFile(ws, rel) {
  const file = safeJoin(ws, rel);
  if (!fs.existsSync(file)) throw new Error(`${rel} does not exist`);
  const config = loadConfig(ws, { check: false });
  return checkLearnPage(fs.readFileSync(file, 'utf8'), { rel, config });
}