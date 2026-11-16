// Service page and service-map checks for learn.mjs check.
import fs from 'node:fs';
import path from 'node:path';
import { splitFrontmatter } from './frontmatter.mjs';
import { parseFootnotes } from './citations.mjs';
import { extractMermaid, checkBlock } from './mermaid.mjs';
import { SECRET_PATTERNS } from './secrets.mjs';
import { personalDataKinds } from './personal-data.mjs';
import { safeJoin } from './fs-safe.mjs';

const MAX_NODES = 12;
const ARROW_RE = /(-->|==>|-.->|<-->|\.\.\.>|---)/;
const TYPED_ARROW_RE = /(-->|==>|-.->|<-->)[^|\n]*\|[^|\n]+\|/;
const SAMPLE_FENCE = /^\s*```(?:json|yaml|yml|avro)?\s*$/i;
const SAMPLE_LABEL_RE = /\*\*(real|derived from the class, not observed)\*\*/i;

function extractSamples(body) {
  const samples = [];
  const lines = body.split('\n');
  let fence = false;
  let lang = '';
  let fenceLine = 0;
  let start = 0;
  let buf = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (/^\s*```/.test(raw)) {
      if (!fence) {
        const m = /^\s*```(\w*)/.exec(raw);
        lang = (m?.[1] ?? '').toLowerCase();
        if (['json', 'yaml', 'yml', 'avro'].includes(lang)) {
          fence = true;
          fenceLine = i + 1;
          start = i + 2;
          buf = [];
        }
      } else {
        if (fence) samples.push({ fenceLine, line: start, end: i + 1, text: buf.join('\n'), lang });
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

function arrowLines(mermaidText) {
  return mermaidText.split('\n').filter((l) => ARROW_RE.test(l.trim()) && !/^\s*(subgraph|end|classDef|style|linkStyle|click|%%)/.test(l));
}

function footnoteIdsOnLine(line) {
  return [...line.matchAll(/\[\^([A-Za-z0-9_-]+)\]/g)].map((m) => m[1]);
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

  for (const block of extractMermaid(content, 1)) {
    const chk = checkBlock(block.text);
    if (chk.nodes > MAX_NODES) add(block.line, `mermaid diagram has ${chk.nodes} nodes; the limit is ${MAX_NODES}`);
    if (chk.kind === 'flowchart') {
      for (const al of arrowLines(block.text)) {
        const rel = block.text.split('\n').findIndex((l) => l === al) + block.line + 1;
        if (!TYPED_ARROW_RE.test(al)) add(rel, 'flowchart arrow has no type label (use -->|"label"|)');
        const refs = footnoteIdsOnLine(al);
        if (!refs.length) add(rel, 'flowchart arrow has no footnote citation ([^id] on the line)');
      }
    }
  }

  const foot = parseFootnotes(content, 1);
  const defIds = new Set(foot.defs.map((d) => d.id));
  for (const ref of foot.refs) {
    if (!defIds.has(ref.id)) add(ref.line, `footnote [^${ref.id}] has no definition at the bottom of the page`);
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
  const text = fs.readFileSync(file, 'utf8');
  return checkLearnPage(text);
}