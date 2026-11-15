// Structural checks for ```mermaid blocks. This is NOT a Mermaid parser: it cannot tell
// you a diagram renders. It checks the things the style rules in engine/AGENTS.md care
// about (allowed type for the page kind, node cap, balanced blocks/brackets), and can
// optionally hand each block to the real Mermaid CLI (`mmdc`) when it is installed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run, hasCommand } from './git.mjs';

export function extractMermaid(body, startLine = 1) {
  const blocks = [];
  const lines = body.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*```\s*mermaid\s*$/.test(lines[i])) {
      const open = i;
      const buf = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) buf.push(lines[i++]);
      blocks.push({ line: startLine + open, text: buf.join('\n'), closed: i < lines.length });
    }
  }
  return blocks;
}

const TYPE_RE = /^(flowchart|graph|sequenceDiagram|stateDiagram-v2|stateDiagram|erDiagram|classDiagram|gantt|pie|journey|gitGraph|mindmap|timeline|quadrantChart|requirementDiagram|C4Context|sankey-beta|xychart-beta|block-beta)\b/;

function stripConfig(text) {
  let t = text.replace(/^\s*---\n[\s\S]*?\n---\n/, ''); // optional title/config frontmatter
  t = t.replace(/^\s*%%\{[\s\S]*?\}%%\s*\n/gm, '');
  return t;
}

export function codeLines(text) {
  return stripConfig(text)
    .split('\n')
    .map((l) => l.replace(/%%.*$/, '').trimEnd())
    .filter((l) => l.trim() !== '');
}

export function diagramType(text) {
  const first = codeLines(text)[0]?.trim() ?? '';
  const m = TYPE_RE.exec(first);
  if (!m) return { raw: first.split(/\s+/)[0] || '(empty)', kind: null };
  const raw = m[1];
  const kind =
    raw === 'flowchart' || raw === 'graph' ? 'flowchart'
    : raw === 'sequenceDiagram' ? 'sequence'
    : raw.startsWith('stateDiagram') ? 'state'
    : raw === 'erDiagram' ? 'er'
    : 'other';
  return { raw, kind };
}

function stripLabels(s) {
  let prev;
  let cur = s.replace(/"[^"]*"/g, '');
  do {
    prev = cur;
    cur = cur.replace(/\[[^[\]]*\]|\([^()]*\)|\{[^{}]*\}/g, '');
  } while (cur !== prev);
  return cur;
}

function countFlowchart(lines) {
  const ids = new Set();
  for (const raw of lines.slice(1)) {
    const l = raw.trim();
    if (/^(subgraph|end$|direction|style|classDef|class|linkStyle|click|%%)/.test(l)) continue;
    const t = stripLabels(l)
      .replace(/\|[^|]*\|/g, ' ')
      .replace(/(--|==)\s+[^-=>|]+?\s+(-->|==>|---)/g, ' $2 '); // "A -- text --> B"
    const parts = t.split(/\s*(?:<?[-=.~]{2,}[->ox]?|<?[-=]+>|&)\s*/);
    for (const p of parts) {
      const m = /^([A-Za-z0-9_]+)/.exec(p.trim().replace(/^[:@]+/, ''));
      if (m && !/^(o|x)$/.test(m[1])) ids.add(m[1]);
    }
  }
  return ids.size;
}

function countSequence(lines) {
  const ids = new Set();
  for (const l of lines.slice(1)) {
    const d = /^\s*(?:participant|actor)\s+([A-Za-z0-9_]+)/.exec(l);
    if (d) ids.add(d[1]);
    const m = /^\s*([A-Za-z0-9_]+)\s*(?:-{1,2}(?:>>|>|x|\)))[+-]?\s*([A-Za-z0-9_]+)\s*:/.exec(l);
    if (m) { ids.add(m[1]); ids.add(m[2]); }
  }
  return ids.size;
}

function countState(lines) {
  const ids = new Set();
  for (const l of lines.slice(1)) {
    const m = /^\s*(\[\*\]|[\w.-]+)\s*-->\s*(\[\*\]|[\w.-]+)/.exec(l);
    if (m) for (const x of [m[1], m[2]]) if (x !== '[*]') ids.add(x);
    const d = /^\s*state\s+(?:"[^"]*"\s+as\s+)?([\w.-]+)/.exec(l);
    if (d) ids.add(d[1]);
  }
  return ids.size;
}

function countEr(lines) {
  const ids = new Set();
  for (const l of lines.slice(1)) {
    const r = /^\s*([A-Za-z_][\w-]*)\s+[|}o]{1,2}(?:--|\.\.)[|{o]{1,2}\s+([A-Za-z_][\w-]*)\s*:/.exec(l);
    if (r) { ids.add(r[1]); ids.add(r[2]); }
    const e = /^\s*([A-Za-z_][\w-]*)\s*\{\s*$/.exec(l);
    if (e) ids.add(e[1]);
  }
  return ids.size;
}

function balance(lines, kind) {
  const problems = [];
  const text = lines.join('\n');
  if (kind === 'flowchart') {
    const noQuotes = text.replace(/"[^"]*"/g, '');
    for (const [o, c] of [['[', ']'], ['(', ')'], ['{', '}']]) {
      const a = noQuotes.split(o).length - 1;
      const b = noQuotes.split(c).length - 1;
      if (a !== b) problems.push(`unbalanced "${o}" and "${c}" (${a} vs ${b})`);
    }
    const subs = lines.filter((l) => /^\s*subgraph\b/.test(l)).length;
    const ends = lines.filter((l) => /^\s*end\s*$/.test(l)).length;
    if (subs !== ends) problems.push(`${subs} "subgraph" but ${ends} "end"`);
  } else if (kind === 'sequence') {
    const opens = lines.filter((l) => /^\s*(alt|opt|loop|par|critical|break|rect)\b/.test(l)).length;
    const ends = lines.filter((l) => /^\s*end\s*$/.test(l)).length;
    if (opens !== ends) problems.push(`${opens} block opener(s) (alt/opt/loop/par/...) but ${ends} "end"`);
  } else if (kind === 'state' || kind === 'er') {
    const o = text.split('{').length - 1;
    const c = text.split('}').length - 1;
    if (o !== c) problems.push(`unbalanced "{" and "}" (${o} vs ${c})`);
  }
  return problems;
}

/** Returns { type, kind, nodes, problems[] } for one block's text. */
export function checkBlock(text) {
  const lines = codeLines(text);
  const type = diagramType(text);
  const result = { type: type.raw, kind: type.kind, nodes: 0, problems: [] };
  if (!type.kind) { result.problems.push(`unknown or missing diagram type "${type.raw}"`); return result; }
  if (lines.length < 2) { result.problems.push('diagram has no content after the type line'); return result; }
  result.nodes =
    type.kind === 'flowchart' ? countFlowchart(lines)
    : type.kind === 'sequence' ? countSequence(lines)
    : type.kind === 'state' ? countState(lines)
    : type.kind === 'er' ? countEr(lines)
    : 0;
  if (type.kind !== 'other') result.problems.push(...balance(lines, type.kind));
  return result;
}

export function mermaidCliAvailable() {
  return hasCommand('mmdc', ['--version']);
}

/** Full parse via the Mermaid CLI. Needs `mmdc` (and the headless browser it drives). */
export function parseWithCli(text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-mmd-'));
  try {
    const input = path.join(dir, 'in.mmd');
    fs.writeFileSync(input, text);
    run('mmdc', ['-i', input, '-o', path.join(dir, 'out.svg'), '--quiet'], { timeout: 90000 });
    return null;
  } catch (e) {
    return e.message.split('\n').slice(0, 4).join(' ');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
