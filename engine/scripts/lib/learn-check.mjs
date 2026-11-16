// Service page and service-map checks for learn.mjs check.
import fs from 'node:fs';
import { splitFrontmatter } from './frontmatter.mjs';
import { parseFootnotes } from './citations.mjs';
import { tokens } from './diagram-model.mjs';
import { extractMermaid, checkBlock } from './mermaid.mjs';
import { diagramModel, uncoveredElements } from './diagram-model.mjs';
import { SECRET_PATTERNS } from './secrets.mjs';
import { personalDataKinds } from './personal-data.mjs';
import { safeJoin } from './fs-safe.mjs';

const MAX_NODES = 12;
const SAMPLE_LABEL_RE = /\*\*(real|derived from the class, not observed)\*\*/i;
const LEGEND_RE = /solid arrow.*REST|dotted.*Kafka|thick.*database/i;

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

function edgeStyle(text, fromId, toId) {
  const re = new RegExp(`${fromId}[^\\n]*?(-->|-.->|==>)[^\\n]*${toId}`);
  const m = re.exec(text);
  if (!m) return null;
  if (m[1] === '-->') return 'REST';
  if (m[1] === '-.->') return 'async';
  if (m[1] === '==>') return 'store';
  return null;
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

function rowMatchesEdge(row, model, edge) {
  const fromL = labelOf(model, edge.from);
  const toL = labelOf(model, edge.to);
  const hitFrom = tokens(row.from).includes(tokens(fromL).trim()) || tokens(fromL).includes(tokens(row.from).trim());
  const hitTo = tokens(row.to).includes(tokens(toL).trim()) || tokens(toL).includes(tokens(row.to).trim());
  return hitFrom && hitTo;
}

/** @returns {{ problems: { line: number, message: string }[] }} */
export function checkLearnPage(text) {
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

  for (const ref of foot.refs) {
    if (!defIds.has(ref.id)) add(ref.line, `footnote [^${ref.id}] has no definition at the bottom of the page`);
  }

  for (const block of extractMermaid(content, 1)) {
    const chk = checkBlock(block.text);
    if (chk.nodes > MAX_NODES) add(block.line, `mermaid diagram has ${chk.nodes} nodes; the limit is ${MAX_NODES}`);

    let legend = false;
    for (let i = block.line; i < Math.min(lines.length, block.line + 25); i++) {
      if (LEGEND_RE.test(lines[i - 1])) legend = true;
    }
    if (!legend) add(block.line + 1, 'diagram has no legend under it (solid REST, dotted Kafka/MQ, thick database or cache)');

    const model = diagramModel(block.text);
    if (!model || model.kind !== 'flowchart') continue;

    const citedTexts = table.map((r) => `${r.from} ${r.to} ${r.what}`);
    for (const def of foot.defs) citedTexts.push(def.text);
    const { edges: uncited } = uncoveredElements(model, citedTexts);
    for (const e of uncited) {
      add(block.line, `diagram arrow "${labelOf(model, e.from)}" -> "${labelOf(model, e.to)}" is not backed by a cited who-talks-to-whom row naming both ends`);
    }

    for (const edge of model.edges) {
      if (!edge.label) add(block.line, `flowchart arrow "${labelOf(model, edge.from)}" -> "${labelOf(model, edge.to)}" has no type label (use -->|"label"|)`);
      const row = table.find((r) => rowMatchesEdge(r, model, edge));
      if (!row) add(block.line, `flowchart arrow "${labelOf(model, edge.from)}" -> "${labelOf(model, edge.to)}" has no matching row in the who-talks-to-whom table`);
      else if (!row.footnote || !defIds.has(row.footnote)) add(row.line, `who-talks-to-whom row is missing a footnote in Evidence ([^id])`);
      const style = edgeStyle(block.text, edge.from, edge.to);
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
  return checkLearnPage(fs.readFileSync(file, 'utf8'));
}