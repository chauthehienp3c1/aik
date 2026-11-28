#!/usr/bin/env node
// Lint the knowledge base: frontmatter vs schema, evidence rules, internal links,
// Mermaid structure, obvious secrets, and whether kb/index.md is up to date.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadConfig, loadManifest, loadLocal, loadSchema, resolveWorkspace, groundingMode } from './lib/workspace.mjs';
import { validate } from './lib/schema.mjs';
import { listPages, kindOf, isPlaceholder, isGenerated, INDEX_FILE } from './lib/kb.mjs';
import { walk, isInside, isMain } from './lib/fs-safe.mjs';
import { splitFrontmatter } from './lib/frontmatter.mjs';
import { extractMermaid, checkBlock, mermaidCliAvailable, parseWithCli } from './lib/mermaid.mjs';
import { DIAGRAMS_BY_KIND, DIAGRAM_LABEL, DIAGRAM_NODES_WARN, DIAGRAM_NODES_ERROR } from './lib/constants.mjs';
import { buildIndex } from './build-index.mjs';
import { parseFootnotes, parseCitation, createResolver, codeCitations } from './lib/citations.mjs';
import { segmentBody, needsCitation, plainText, wordCount } from './lib/claims.mjs';
import { diagramModel, uncoveredElements } from './lib/diagram-model.mjs';
import { reviewState, bannerText } from './lib/status.mjs';
import { SECRET_PATTERNS } from './lib/secrets.mjs';
import { lintWork } from './lint-work.mjs';
import { resolveLifecycle, parseArtifactFileName } from './lib/lifecycle.mjs';
import { hint, cliUsage } from './lib/cli-hint.mjs';
import { adapterFindings } from './lib/adapters.mjs';
import { placeholderFindings } from './lib/placeholder-content.mjs';

const USAGE = cliUsage(`Usage: node scripts/lint-kb.mjs [--workspace <dir>] [--strict] [--require-checked] [--mermaid-cli] [--json]

Checks every page under kb/ (and links/diagrams in roles/*.md when a workspace still has that optional folder).
  errors    frontmatter that does not match the schema; evidence rules (a "verified" page needs a code or
            history citation on every statement; a repo source needs verified_at.commit);
            sources not in sources/manifest.yaml; broken internal links;
            Mermaid blocks that are unclosed, of the wrong type for the page kind, unbalanced, or over
            ${DIAGRAM_NODES_ERROR} nodes; secret-shaped strings (also in the adapters block of aik.config.yaml and in .cursor/mcp.json); a stale kb/index.md; a stale review-status banner.
            GROUNDING: a paragraph, list item, table row or code block with no footnote citation; a footnote
            that is malformed or cites a source the page does not list; a citation whose source file is
            missing or was edited after ingest, whose line range is out of bounds, whose pull request or
            timestamp does not exist, or whose quote is not verbatim in the cited place; code citations that
            cannot be found at their commit (when a local clone is registered); diagram boxes or arrows
            that no cited statement mentions; inferred statements when grounding.inference is "forbid".
            WRITING: a table cell or list item whose whole plain text is "not found", "unknown", "none shown",
            "no data", "N/A", "TBD" or a dash (leave out what was not found), and a heading with nothing under
            it (placeholder-content; not checked on kb/open-questions.md or pages with front matter kind: reference).
  warnings  diagrams over ${DIAGRAM_NODES_WARN} nodes or more than one per page; pages over ~1500 words;
            missing "## Evidence" section; repo sources without paths; broken #anchors; hedging words
            (probably, seems to, ...) that usually signal inference; claims resting only on a transcript;
            very long units with a single citation; citations of very wide ranges; edited pages whose
            second-agent check or human review is now out of date
  --strict            treat warnings as errors
  --require-checked   treat citations that could not be resolved (code with no local clone) as errors
  --mermaid-cli       additionally parse every diagram with the Mermaid CLI (mmdc), if installed

Citations that cannot be resolved here (code citations when the repo is not cloned: always the case in CI)
are reported as UNCHECKED in the summary, never counted as passed.

NOT verified: that a citation SUPPORTS the statement it is attached to (that is aik-verify, a second agent),
that a diagram renders (only the Mermaid CLI check does that), that a source is itself correct, that nothing
relevant was omitted, or that nothing sensitive is in the text (secret detection knows common token shapes).
Exit status: 0 clean, 1 errors (or warnings with --strict, or unchecked citations with --require-checked).`);

/** Words that show a statement reports what a person said (the check is a heuristic; aik-verify judges whether it is faithful). */
const ATTRIBUTED = /\b(said|says|asked|answered|stated|mentioned|described|explained|according to|heard)\b/i;
const BANNER_START_RE = '<!-- aik:status';
const BANNER_END_RE = '<!-- /aik:status -->';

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

export function lintWorkspace(ws, { strict = false, mermaidCli = false, requireChecked = false } = {}) {
  const findings = [];
  const add = (file, line, level, code, msg) => findings.push({ file, line, level, code, msg });
  const config = loadConfig(ws);
  const manifest = loadManifest(ws);
  const sourceIds = new Set(manifest.sources.map((s) => s.id));
  const sourceById = new Map(manifest.sources.map((s) => [s.id, s]));
  const fmSchema = loadSchema('frontmatter');
  const lifecycle = resolveLifecycle(config);
  const useCli = mermaidCli;
  if (useCli && !mermaidCliAvailable()) {
    throw new Error('--mermaid-cli was requested but "mmdc" is not installed (npm i -g @mermaid-js/mermaid-cli).');
  }

  const pages = listPages(ws);
  const inference = groundingMode(config);
  const resolver = createResolver(ws, manifest, loadLocal(ws));
  resolver.prefetch(pages.flatMap((p) => codeCitations(p.body)));
  const citations = { total: 0, checked: 0, unchecked: 0, uncheckedBy: {} };
  const reviewCounts = { filled: 0, human: 0, agentOnly: 0, neither: 0 };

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
      if (file.startsWith('kb/')) {
        const rel = path.relative(ws, resolved).split(path.sep).join('/');
        const art = /^work\/[^/]+\/([^/]+\.md)$/.exec(rel);
        const k = art && parseArtifactFileName(lifecycle, art[1]);
        if (k && (lifecycle.kinds[k.kind].proposal_sections ?? []).length) add(file, line, 'error', 'kb-from-brief', `links to ${rel}, which contains an agent's proposals. Knowledge pages state what the sources show; they are updated from merged code and ingested sources, never from a brief`);
      }
      if (!fs.existsSync(resolved)) { add(file, line, 'error', 'link-broken', `internal link does not resolve: ${target}`); continue; }
      if (anchor && resolved.endsWith('.md') && fs.statSync(resolved).isFile()) {
        const slugs = headingSlugs(fs.readFileSync(resolved, 'utf8'));
        if (!slugs.has(anchor.toLowerCase())) add(file, line, 'warning', 'anchor-missing', `no heading matches #${anchor} in ${pathPart || path.basename(file)}`);
      }
    }
  }

  function diagramsAllowed(kind, layer) {
    const base = DIAGRAMS_BY_KIND[kind] ?? DIAGRAMS_BY_KIND.reference;
    if (layer === 'depth') {
      if (kind === 'component') return [...new Set([...base, 'sequence'])];
      return [...new Set([...base, 'sequence'])];
    }
    return base;
  }

  function checkMermaid(file, body, bodyStartLine, kind, layer) {
    const blocks = extractMermaid(body, bodyStartLine);
    const allowed = diagramsAllowed(kind, layer);
    if (blocks.length > 1 && layer !== 'depth') add(file, blocks[1].line, 'warning', 'diagram-count', `${blocks.length} diagrams on one page; the style is one per page (split the page if both are needed, or set layer: depth on a reference page)`);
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

  const HEDGE = /\b(probably|likely|presumably|perhaps|apparently|seems? to|appears? to|it looks like|looks like|I think|we think|suggests? that|might be|most likely|supposedly|typically|usually|generally)\b/i;
  const INFERRED_LABEL = /\*\*\s*Inferred\b/i;

  /** Citations, uncited statements, inference, diagram coverage, status banner. Non-placeholder pages only. */
  function checkGrounding(page, d, kind) {
    const file = page.rel;
    const { defs, refs } = parseFootnotes(page.body, page.bodyStartLine);
    const seg = segmentBody(page.body, page.bodyStartLine);
    const questionsPage = page.kbRel === 'open-questions.md';

    // what the page lists as its sources (so check-stale and the citations agree)
    const listed = new Map();
    for (const s of Array.isArray(d.sources) ? d.sources : []) {
      const key = Object.keys(s ?? {}).find((k) => k !== 'paths');
      if (key && typeof s[key] === 'string') {
        const e = listed.get(s[key]) ?? { type: key, paths: [], cited: false };
        e.paths.push(...(s.paths ?? []));
        listed.set(s[key], e);
      }
    }

    const parsed = new Map();
    const defById = new Map();
    for (const def of defs) {
      if (defById.has(def.id)) { add(file, def.line, 'error', 'footnote-duplicate', `footnote [^${def.id}] is defined twice`); continue; }
      defById.set(def.id, def);
      const r = parseCitation(def.text);
      if (r.error) add(file, def.line, 'error', 'citation-malformed', `[^${def.id}]: ${r.error}`);
      else parsed.set(def.id, r.cit);
    }
    const used = new Set(refs.map((r) => r.id));
    for (const r of refs) if (!defById.has(r.id)) add(file, r.line, 'error', 'footnote-undefined', `[^${r.id}] is used but never defined at the bottom of the page`);
    for (const [id, def] of defById) if (!used.has(id)) add(file, def.line, 'warning', 'footnote-unused', `footnote [^${id}] is defined but nothing in the page cites it`);
    const evidenceHeading = seg.headings.find((h) => /^evidence$/i.test(h.text));
    if (evidenceHeading) for (const def of defs) if (def.line < evidenceHeading.line) add(file, def.line, 'warning', 'footnote-placement', `[^${def.id}] is defined above "## Evidence"; keep the references at the bottom of the page`);

    for (const [id, cit] of parsed) {
      const def = defById.get(id);
      citations.total++;
      const entry = listed.get(cit.source);
      if (!sourceIds.has(cit.source)) { add(file, def.line, 'error', 'citation-source-unknown', `[^${id}] cites source "${cit.source}", which is not in sources/manifest.yaml`); continue; }
      if (!entry) add(file, def.line, 'error', 'citation-source-unlisted', `[^${id}] cites "${cit.source}", which is not in this page's frontmatter sources; list it there so check-stale watches it`);
      else {
        entry.cited = true;
        if (cit.kind === 'code' && entry.paths.length && !entry.paths.some((p) => (p.endsWith('/') ? cit.path.startsWith(p) : cit.path === p || cit.path.startsWith(`${p}/`)))) {
          add(file, def.line, 'error', 'citation-path-unwatched', `[^${id}] cites ${cit.path}, which is not under this page's sources paths for "${cit.source}": check-stale would not notice when it changes. Add it to paths`);
        }
      }
      const res = resolver.resolve(cit, { pageCommit: d.verified_at?.commit });
      cit.resolved = res;
      if (res.status === 'ok') {
        citations.checked++;
        if (res.warn) add(file, def.line, 'warning', res.warn.code, `[^${id}] ${res.warn.msg}`);
      } else if (res.status === 'unchecked') {
        citations.unchecked++;
        citations.uncheckedBy[cit.source] = (citations.uncheckedBy[cit.source] ?? 0) + 1;
        if (requireChecked) add(file, def.line, 'error', 'citation-unchecked', `[^${id}] could not be checked: ${res.reason}`);
      } else add(file, def.line, 'error', res.code, `[^${id}] ${res.msg}`);
    }
    for (const [id, e] of listed) if (!e.cited && sourceIds.has(id)) add(file, 1, 'warning', 'source-uncited', `frontmatter lists source "${id}" but no statement cites it`);

    // statements
    const trustOf = (cit) => sourceById.get(cit.source)?.trust;
    const verifiedGrade = (cit) => cit.kind === 'code' || ['code', 'history'].includes(trustOf(cit));
    const citedTexts = [];
    for (const u of seg.units) {
      const text = plainText(u.text);
      const snippet = text.length > 70 ? `${text.slice(0, 67)}...` : text;
      if (needsCitation(u, { summary: d.summary, questionsPage })) {
        add(file, u.line, 'error', 'claim-uncited', `${u.kind === 'code' ? 'code block' : u.kind} has no footnote citation: "${snippet}". Cite a source, or if nothing supports it, remove it (a gap goes in open-questions.md as a question)`);
        continue;
      }
      const cits = u.refs.map((r) => parsed.get(r)).filter(Boolean);
      if (u.refs.length) citedTexts.push(u.text);
      if (!questionsPage) {
        if (u.refs.length === 1 && wordCount(u.text) > 80 && u.kind !== 'code') add(file, u.line, 'warning', 'claim-unit-long', `${wordCount(u.text)} words under one citation; one footnote covers the whole unit, so split it so each citation backs one claim`);
        const bare = u.text.replace(/["\u201c][^"\u201d]*["\u201d]/g, ' ').replace(/`[^`]*`/g, ' ');
        const h = u.kind === 'code' ? null : HEDGE.exec(bare);
        if (h) add(file, u.line, 'warning', 'hedge-wording', `"${h[0]}" usually marks a guess. State only what the cited source says; put the guess in open-questions.md as a question`);
        if (INFERRED_LABEL.test(u.text) && inference === 'forbid') add(file, u.line, 'error', 'inference-forbidden', 'an inferred statement: this workspace is in strict mode (grounding.inference: forbid), so reasoning beyond the sources goes in open-questions.md as a question ("it looks like X because of Y; confirm with Z")');
        if (cits.length && cits.every((c) => sourceById.get(c.source)?.type === 'transcript') && !ATTRIBUTED.test(plainText(u.text))) add(file, u.line, 'warning', 'transcript-only', 'rests only on a transcript and is not phrased as what someone said ("X said ..."); speech-to-text mangles names, numbers and product terms, so confirm it against another source or attribute it to the speaker');
        if (d.evidence === 'verified' && u.refs.length && !cits.some(verifiedGrade)) add(file, u.line, 'error', 'evidence-verified-claim', `page is marked "verified" but this statement has no citation to code or git history; mark the page documented-only (or move the statement to its own page)`);
      }
    }
    if (d.evidence === 'inferred' && inference === 'forbid') add(file, 1, 'error', 'inference-forbidden', 'evidence: inferred is not allowed in strict mode (grounding.inference: forbid in aik.config.yaml). Turn the inference into a question in open-questions.md and label the page documented-only or verified');

    // diagrams: every box and arrow must be mentioned in a cited statement
    for (const dg of seg.diagrams) {
      if (!dg.closed) continue;
      const model = diagramModel(dg.text);
      if (!model) continue;
      for (const u of model.unparsed) add(file, dg.line, 'warning', 'diagram-unparsed', `could not read this diagram line, so it was not matched to a citation: ${u}`);
      const { nodes, edges } = uncoveredElements(model, citedTexts);
      const name = (id) => model.nodes.get(id)?.label ?? id;
      for (const n of nodes) add(file, dg.line, 'error', 'diagram-node-uncited', `diagram box "${n.label}" is not mentioned in any cited statement on the page; add a cited statement that names it, or remove it from the diagram`);
      for (const e of edges) add(file, dg.line, 'error', 'diagram-edge-uncited', `diagram arrow "${name(e.from)}" -> "${name(e.to)}"${e.label ? ` (${e.label})` : ''} is not backed by a cited statement naming both ends; add one, or remove the arrow`);
    }

    // review status banner and records
    const st = reviewState(d, page.body);
    const expected = bannerText(d, page.body, { inference }).join('\n');
    const m = new RegExp(`${BANNER_START_RE}[\\s\\S]*?${BANNER_END_RE}`).exec(page.body);
    if (!m) add(file, page.bodyStartLine, 'error', 'status-banner-missing', `the review-status banner is missing; run ${hint('sync-status')}`);
    else if (m[0] !== expected) add(file, page.bodyStartLine, 'error', 'status-banner-stale', `the review-status banner does not match the page review records; run ${hint('sync-status')} (never edit the banner by hand)`);
    if (st.agent === 'outdated') add(file, 1, 'warning', 'verification-outdated', 'the page changed after the second-agent check passed, so that check no longer counts; run aik-verify again');
    if (st.human === 'outdated') add(file, 1, 'warning', 'review-outdated', 'the page changed after a human reviewed it; ask a teammate to review it again');
    for (const f of ['verification', 'human_review']) {
      const date = d[f]?.date;
      if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) add(file, 1, 'error', 'date-invalid', `${f}.date ${date} is not a real calendar date`);
    }
    reviewCounts.filled++;
    if (st.human === 'current') reviewCounts.human++;
    else if (st.agent === 'current') reviewCounts.agentOnly++;
    else reviewCounts.neither++;
  }

  for (const page of pages) {
    const file = page.rel;
    checkSecrets(file, page.text);
    if (page.error) { add(file, page.errorLine, 'error', 'frontmatter-parse', `cannot read frontmatter: ${page.error}`); continue; }
    if (!page.data) { add(file, 1, 'error', 'frontmatter-missing', 'page has no frontmatter block (--- ... ---) at the top'); continue; }
    const d = page.data;
    for (const msg of validate(d, fmSchema)) add(file, 1, 'error', 'frontmatter-schema', msg);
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
    const generated = isGenerated(page);
    if (!placeholder && !generated) {
      if (d.evidence === 'verified' && !hasRepo) add(file, 1, 'error', 'evidence-verified', '"verified" means seen in code, tests or config, so the page needs a repo source; otherwise use documented-only or inferred');
      if (hasRepo && !d.verified_at?.commit) add(file, 1, 'error', 'commit-missing', 'page cites a repo source, so verified_at.commit is required (check-stale compares against it)');
      if (!/^##\s+Evidence\b/m.test(stripCode(page.body))) add(file, page.bodyStartLine, 'warning', 'evidence-section', 'no "## Evidence" section at the bottom of the page');
      const words = stripCode(page.body).split(/\s+/).filter(Boolean).length;
      if (d.layer !== 'depth' && words > 1500) add(file, 1, 'warning', 'page-length', `about ${words} words; skim-layer pages should read in about five minutes (~1500 words or fewer); set layer: depth on reference pages with no cap`);
    }
    checkLinks(file, page.body, page.bodyStartLine - 1);
    checkMermaid(file, page.body, page.bodyStartLine, kindOf(page), d.layer);
    if (!placeholder && !generated) {
      checkGrounding(page, d, kindOf(page));
      // open questions and pages that declare themselves reference inventories exist to record what is unknown: filler words are content there
      const recordsUncertainty = page.kbRel === 'open-questions.md' || d.kind === 'reference';
      for (const f of recordsUncertainty ? [] : placeholderFindings(page.body, page.bodyStartLine)) add(file, f.line, 'error', 'placeholder-content', f.msg);
    }
  }
  for (const [id, bad] of resolver.integrity) if (bad.level === 'warning') add('sources/manifest.yaml', 1, 'warning', bad.code, bad.msg);

  // roles/*.md: optional, legacy reading paths (no longer created or required). Links must resolve; diagrams follow the same structural rules.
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
  if (!fs.existsSync(indexFile)) add(INDEX_FILE, 1, 'error', 'index-missing', `kb/index.md does not exist; run ${hint('build-index')}`);
  else {
    if (fs.readFileSync(indexFile, 'utf8') !== buildIndex(ws)) add(INDEX_FILE, 1, 'error', 'index-stale', `kb/index.md is out of date; run ${hint('build-index')}`);
    checkLinks(INDEX_FILE, fs.readFileSync(indexFile, 'utf8'));
  }

  const work = lintWork(ws, { requireChecked });
  findings.push(...work.findings);
  findings.push(...adapterFindings(ws, config));
  citations.total += work.stats.citations;
  citations.unchecked += work.stats.unchecked;
  for (const [id, n] of Object.entries(work.stats.uncheckedBy ?? {})) citations.uncheckedBy[id] = (citations.uncheckedBy[id] ?? 0) + n;
  citations.checked += work.stats.citations - work.stats.unchecked;

  const errors = findings.filter((f) => f.level === 'error').length;
  const warnings = findings.length - errors;
  return { findings, errors, warnings, pages: pages.length, generated: pages.filter(isGenerated).length, work: work.stats, citations, review: reviewCounts, failed: errors > 0 || (strict && warnings > 0) };
}

function main() {
  let args;
  try {
    args = parseArgs({
      options: { workspace: { type: 'string' }, strict: { type: 'boolean' }, 'require-checked': { type: 'boolean' }, 'mermaid-cli': { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean' } },
      strict: true,
    });
  } catch (e) {
    console.error(`${e.message}\n\n${USAGE}`);
    process.exit(1);
  }
  if (args.values.help) { console.log(USAGE); return; }
  const ws = resolveWorkspace(args.values.workspace);
  const r = lintWorkspace(ws, { strict: args.values.strict, mermaidCli: args.values['mermaid-cli'], requireChecked: args.values['require-checked'] });
  if (args.values.json) console.log(JSON.stringify(r, null, 2));
  else {
    for (const f of r.findings) console.log(`${f.file}:${f.line} ${f.level} [${f.code}] ${f.msg}`);
    console.log(`\nlint-kb: ${r.pages} page(s) checked${r.generated ? ` (${r.generated} generated)` : ''}, ${r.errors} error(s), ${r.warnings} warning(s).`);
    const w = r.work;
    if (w.artifacts || w.findingsOpen || w.findingsDecided) console.log(`Work: ${w.artifacts} artifact(s) (${w.approved} approved by their owner), ${w.findingsOpen} open finding(s), ${w.findingsDecided} decided (also checked by lint-work).`);
    const c = r.citations;
    const unchecked = Object.entries(c.uncheckedBy).map(([id, n]) => `${n} in "${id}"`).join(', ');
    console.log(`Citations: ${c.total} found, ${c.checked} resolved against their sources, ${c.unchecked} UNCHECKED${c.unchecked ? ` (code in a repo with no local clone registered: ${unchecked}; register clones in .aik/local.yaml and use --require-checked to enforce them)` : ''}.`);
    const v = r.review;
    console.log(`Review status of ${v.filled} filled-in page(s): ${v.human} human-reviewed, ${v.agentOnly} second-agent checked only, ${v.neither} neither.`);
    if (!args.values['mermaid-cli']) console.log('Note: diagrams were checked structurally only; pass --mermaid-cli to parse them with the Mermaid CLI.');
  }
  process.exit(r.failed ? 1 : 0);
}

if (isMain(import.meta.url)) {
  try { main(); } catch (e) { console.error(`error: ${e.message}`); process.exit(1); }
}
