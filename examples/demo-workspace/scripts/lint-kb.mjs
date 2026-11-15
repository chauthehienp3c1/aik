#!/usr/bin/env node
// Lint the knowledge base: frontmatter vs schema, evidence rules, internal links,
// Mermaid structure, obvious secrets, and whether kb/index.md is up to date.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadConfig, loadManifest, loadSchema, resolveWorkspace } from './lib/workspace.mjs';
import { validate } from './lib/schema.mjs';
import { listPages, kindOf, isPlaceholder, INDEX_FILE } from './lib/kb.mjs';
import { walk, isInside, isMain } from './lib/fs-safe.mjs';
import { splitFrontmatter } from './lib/frontmatter.mjs';
import { extractMermaid, checkBlock, mermaidCliAvailable, parseWithCli } from './lib/mermaid.mjs';
import { DIAGRAMS_BY_KIND, DIAGRAM_LABEL, DIAGRAM_NODES_WARN, DIAGRAM_NODES_ERROR } from './lib/constants.mjs';
import { buildIndex } from './build-index.mjs';

const USAGE = `Usage: node scripts/lint-kb.mjs [--workspace <dir>] [--strict] [--mermaid-cli] [--json]

Checks every page under kb/ (and links/diagrams in roles/*.md):
  errors    frontmatter that does not match the schema; evidence rules (verified needs a repo
            source; a repo source needs verified_at.commit); roles not in atlas.config.yaml;
            sources not in sources/manifest.yaml; broken internal links; Mermaid blocks that
            are unclosed, of a type not allowed for the page kind, unbalanced, or over
            ${DIAGRAM_NODES_ERROR} nodes; secret-shaped strings; a stale kb/index.md
  warnings  diagrams over ${DIAGRAM_NODES_WARN} nodes or more than one per page; pages over ~1500 words;
            missing "## Evidence" section; repo sources without paths; broken #anchors
  --strict       treat warnings as errors
  --mermaid-cli  additionally parse every diagram with the Mermaid CLI (mmdc), if installed

NOT verified: that a diagram renders (only the Mermaid CLI check does that), that any claim
is true, that a "verified" page really was checked, or that nothing sensitive is in the text
(secret detection only knows common token shapes).
Exit status: 0 clean, 1 errors (or warnings with --strict).`;

const SECRET_PATTERNS = [
  [/-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/, 'private key block'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'AWS access key id'],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}\b/, 'GitHub token'],
  [/\bgithub_pat_[A-Za-z0-9_]{30,}\b/, 'GitHub token'],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}/, 'Slack token'],
  [/\bsk-[A-Za-z0-9]{20,}\b/, 'API secret key'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, 'Google API key'],
  [/\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@[^\s/]+/i, 'URL with embedded credentials'],
];

function stripCode(text) {
  return text.replace(/^(\s*)```[\s\S]*?^\s*```\s*$/gm, (m) => m.replace(/[^\n]/g, ' ')).replace(/`[^`\n]*`/g, (m) => ' '.repeat(m.length));
}

function slug(heading) {
  return heading.trim().toLowerCase().replace(/[^\w\- ]+/g, '').replace(/ /g, '-');
}

function headingSlugs(text) {
  const slugs = new Set();
  for (const m of stripCode(text).matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)) slugs.add(slug(m[1]));
  return slugs;
}

export function lintWorkspace(ws, { strict = false, mermaidCli = false } = {}) {
  const findings = [];
  const add = (file, line, level, code, msg) => findings.push({ file, line, level, code, msg });
  const config = loadConfig(ws);
  const manifest = loadManifest(ws);
  const sourceIds = new Set(manifest.sources.map((s) => s.id));
  const sourceById = new Map(manifest.sources.map((s) => [s.id, s]));
  const allowedRoles = new Set([...config.roles, 'all']);
  const fmSchema = loadSchema('frontmatter');
  const useCli = mermaidCli;
  if (useCli && !mermaidCliAvailable()) {
    throw new Error('--mermaid-cli was requested but "mmdc" is not installed (npm i -g @mermaid-js/mermaid-cli).');
  }

  const pages = listPages(ws);

  function checkLinks(file, text, bodyOffset = 0) {
    const abs = path.join(ws, file);
    const scan = stripCode(text);
    const re = /(?<!!)\[[^\]\n]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
    for (const m of scan.matchAll(re)) {
      const target = m[1];
      const line = bodyOffset + scan.slice(0, m.index).split('\n').length;
      if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue; // http:, mailto:, ...
      const [pathPart, anchor] = target.split('#');
      const resolved = pathPart ? path.resolve(path.dirname(abs), decodeURIComponent(pathPart)) : abs;
      if (!isInside(ws, resolved)) { add(file, line, 'error', 'link-escape', `link leaves the workspace: ${target}`); continue; }
      if (!fs.existsSync(resolved)) { add(file, line, 'error', 'link-broken', `internal link does not resolve: ${target}`); continue; }
      if (anchor && resolved.endsWith('.md') && fs.statSync(resolved).isFile()) {
        const slugs = headingSlugs(fs.readFileSync(resolved, 'utf8'));
        if (!slugs.has(anchor.toLowerCase())) add(file, line, 'warning', 'anchor-missing', `no heading matches #${anchor} in ${pathPart || path.basename(file)}`);
      }
    }
  }

  function checkMermaid(file, body, bodyStartLine, kind) {
    const blocks = extractMermaid(body, bodyStartLine);
    const allowed = DIAGRAMS_BY_KIND[kind] ?? DIAGRAMS_BY_KIND.reference;
    if (blocks.length > 1) add(file, blocks[1].line, 'warning', 'diagram-count', `${blocks.length} diagrams on one page; the style is one per page (split the page if both are needed)`);
    for (const b of blocks) {
      if (!b.closed) { add(file, b.line, 'error', 'mermaid-unclosed', 'mermaid block is never closed with ```'); continue; }
      const r = checkBlock(b.text);
      for (const p of r.problems) add(file, b.line, 'error', 'mermaid-structure', p);
      if (r.kind && r.kind !== 'other' && !allowed.includes(r.kind)) {
        add(file, b.line, 'error', 'mermaid-type', `"${r.type}" is not allowed on a ${kind} page; use ${allowed.map((k) => DIAGRAM_LABEL[k]).join(' or ')}`);
      } else if (r.kind === 'other') {
        add(file, b.line, 'error', 'mermaid-type', `diagram type "${r.type}" is not one of flowchart, sequenceDiagram, stateDiagram, erDiagram`);
      }
      if (r.type === 'graph') add(file, b.line, 'warning', 'mermaid-graph', 'use "flowchart" rather than the older "graph" keyword');
      if (r.nodes > DIAGRAM_NODES_ERROR) add(file, b.line, 'error', 'mermaid-size', `diagram has about ${r.nodes} nodes (limit ${DIAGRAM_NODES_ERROR}, aim for ${DIAGRAM_NODES_WARN}); split it`);
      else if (r.nodes > DIAGRAM_NODES_WARN) add(file, b.line, 'warning', 'mermaid-size', `diagram has about ${r.nodes} nodes; aim for ${DIAGRAM_NODES_WARN} or fewer`);
      if (useCli && r.problems.length === 0) {
        const err = parseWithCli(b.text);
        if (err) add(file, b.line, 'error', 'mermaid-parse', `Mermaid CLI could not parse this diagram: ${err}`);
      }
    }
  }

  function checkSecrets(file, text) {
    text.split('\n').forEach((l, i) => {
      for (const [re, what] of SECRET_PATTERNS) {
        if (re.test(l)) add(file, i + 1, 'error', 'secret', `looks like a ${what}; never copy secrets into the knowledge base - say where it is configured instead`);
      }
    });
  }

  for (const page of pages) {
    const file = page.rel;
    checkSecrets(file, page.text);
    if (page.error) { add(file, page.errorLine, 'error', 'frontmatter-parse', `cannot read frontmatter: ${page.error}`); continue; }
    if (!page.data) { add(file, 1, 'error', 'frontmatter-missing', 'page has no frontmatter block (--- ... ---) at the top'); continue; }
    const d = page.data;
    for (const msg of validate(d, fmSchema)) add(file, 1, 'error', 'frontmatter-schema', msg);
    for (const r of Array.isArray(d.roles) ? d.roles : []) {
      if (typeof r === 'string' && !allowedRoles.has(r)) add(file, 1, 'error', 'role-unknown', `role "${r}" is not listed in atlas.config.yaml (known: ${[...allowedRoles].join(', ')})`);
    }
    if (typeof d.summary === 'string' && d.summary.includes('\n')) add(file, 1, 'error', 'summary-multiline', 'summary must be one line');
    for (const f of ['verified_at']) {
      const date = d[f]?.date;
      const parsed = typeof date === 'string' ? Date.parse(`${date}T00:00:00Z`) : NaN;
      if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && (Number.isNaN(parsed) || new Date(parsed).toISOString().slice(0, 10) !== date)) {
        add(file, 1, 'error', 'date-invalid', `${f}.date ${date} is not a real calendar date`);
      }
    }
    const placeholder = isPlaceholder(page);
    const sources = Array.isArray(d.sources) ? d.sources : [];
    let hasRepo = false;
    for (const s of sources) {
      if (!s || typeof s !== 'object') continue;
      const key = Object.keys(s).find((k) => k !== 'paths');
      if (!key) continue;
      const id = s[key];
      if (typeof id === 'string' && !sourceIds.has(id)) add(file, 1, 'error', 'source-unknown', `source "${id}" is not in sources/manifest.yaml (ingest it first, or fix the id)`);
      else if (typeof id === 'string' && sourceById.get(id).type !== key) add(file, 1, 'error', 'source-type', `source "${id}" is a ${sourceById.get(id).type} source, not ${key}`);
      if (key === 'repo') {
        hasRepo = true;
        if (!Array.isArray(s.paths) || s.paths.length === 0) add(file, 1, 'warning', 'repo-paths', `repo source "${id}" lists no paths, so check-stale cannot tell which changes affect this page`);
      }
    }
    if (!placeholder) {
      if (d.evidence === 'verified' && !hasRepo) add(file, 1, 'error', 'evidence-verified', '"verified" means seen in code, tests or config, so the page needs a repo source; otherwise use documented-only or inferred');
      if (hasRepo && !d.verified_at?.commit) add(file, 1, 'error', 'commit-missing', 'page cites a repo source, so verified_at.commit is required (check-stale compares against it)');
      if (!/^##\s+Evidence\b/m.test(stripCode(page.body))) add(file, page.bodyStartLine, 'warning', 'evidence-section', 'no "## Evidence" section at the bottom of the page');
      const words = stripCode(page.body).split(/\s+/).filter(Boolean).length;
      if (words > 1500) add(file, 1, 'warning', 'page-length', `about ${words} words; pages should read in about five minutes (~1500 words or fewer)`);
    }
    checkLinks(file, page.body, page.bodyStartLine - 1);
    checkMermaid(file, page.body, page.bodyStartLine, kindOf(page));
  }

  // roles/*.md: reading paths. Links must resolve; diagrams follow the same structural rules.
  for (const rel of walk(path.join(ws, 'roles')).filter((r) => r.endsWith('.md'))) {
    const file = `roles/${rel}`;
    const text = fs.readFileSync(path.join(ws, file), 'utf8');
    checkSecrets(file, text);
    let body = text;
    let start = 1;
    try { ({ body, bodyStartLine: start } = splitFrontmatter(text)); } catch (e) { add(file, e.line ?? 1, 'error', 'frontmatter-parse', e.message); }
    checkLinks(file, body, start - 1);
    checkMermaid(file, body, start, 'reference');
  }

  const indexFile = path.join(ws, INDEX_FILE);
  if (!fs.existsSync(indexFile)) add(INDEX_FILE, 1, 'error', 'index-missing', 'kb/index.md does not exist; run node scripts/build-index.mjs');
  else {
    if (fs.readFileSync(indexFile, 'utf8') !== buildIndex(ws)) add(INDEX_FILE, 1, 'error', 'index-stale', 'kb/index.md is out of date; run node scripts/build-index.mjs');
    checkLinks(INDEX_FILE, fs.readFileSync(indexFile, 'utf8'));
  }

  const errors = findings.filter((f) => f.level === 'error').length;
  const warnings = findings.length - errors;
  return { findings, errors, warnings, pages: pages.length, failed: errors > 0 || (strict && warnings > 0) };
}

function main() {
  let args;
  try {
    args = parseArgs({
      options: { workspace: { type: 'string' }, strict: { type: 'boolean' }, 'mermaid-cli': { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean' } },
      strict: true,
    });
  } catch (e) {
    console.error(`${e.message}\n\n${USAGE}`);
    process.exit(1);
  }
  if (args.values.help) { console.log(USAGE); return; }
  const ws = resolveWorkspace(args.values.workspace);
  const r = lintWorkspace(ws, { strict: args.values.strict, mermaidCli: args.values['mermaid-cli'] });
  if (args.values.json) console.log(JSON.stringify(r, null, 2));
  else {
    for (const f of r.findings) console.log(`${f.file}:${f.line} ${f.level} [${f.code}] ${f.msg}`);
    console.log(`\nlint-kb: ${r.pages} page(s) checked, ${r.errors} error(s), ${r.warnings} warning(s).`);
    if (!args.values['mermaid-cli']) console.log('Note: diagrams were checked structurally only; pass --mermaid-cli to parse them with the Mermaid CLI.');
  }
  process.exit(r.failed ? 1 : 0);
}

if (isMain(import.meta.url)) {
  try { main(); } catch (e) { console.error(`error: ${e.message}`); process.exit(1); }
}
