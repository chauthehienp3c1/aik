#!/usr/bin/env node
// Lint work/ artifacts and findings/ against the lifecycle in aik.config.yaml.
// lint-kb runs this too, so the pull-request workflow needs no extra step; run it alone for a quick check.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadConfig, loadManifest, loadLocal, loadSchema, resolveWorkspace } from './lib/workspace.mjs';
import { validate } from './lib/schema.mjs';
import { isMain, isInside } from './lib/fs-safe.mjs';
import { splitFrontmatter } from './lib/frontmatter.mjs';
import { resolveLifecycle, budgetWords } from './lib/lifecycle.mjs';
import { listWork, isArtifact, workState, workBanner, bodyWords, sentences, mustCite, leftOutFile, BANNER_START, BANNER_END } from './lib/work.mjs';
import { parseFootnotes, parseCitation, createResolver } from './lib/citations.mjs';
import { segmentBody, needsCitation, plainText } from './lib/claims.mjs';
import { SECRET_PATTERNS } from './lib/secrets.mjs';
import { leftOutState } from './lib/left-out.mjs';
import { listFindings, findingHash, stateOf, renderIndex, renderDocVsCode, FINDINGS_INDEX, DOC_VS_CODE } from './lib/findings.mjs';
import { ownershipPolicy, bannerInput, lintOwnership } from './lib/own.mjs';
import { cliUsage } from './lib/cli-hint.mjs';

const USAGE = cliUsage(`Usage: node scripts/lint-work.mjs [--workspace <dir>] [--strict] [--require-checked] [--json]

Checks every artifact in work/<ID>/ and every finding in findings/ against the lifecycle in aik.config.yaml
(the engine's defaults when the config has no lifecycle block).
  errors    frontmatter that does not match the schema; a kind that is unknown, disabled or does not match the file
            name; a missing required section; acceptance criteria that are not a numbered list; a parent that does
            not exist or is not an allowed parent kind; a slim artifact (derived_from) with a line that cites
            nothing, or that cites nothing from its original; a citation that is malformed or does not resolve
            (including a quote that is not verbatim); a check with a criterion missing, out of order, or marked
            "met" with no evidence; a finding with an unevidenced side; a stale review banner; stale generated
            views (findings/index.md, kb/doc-vs-code.md, ownership/index.md); secret-shaped strings; an ownership note
            that is malformed, about something that no longer exists, or whose signature does not match its text
  warnings  over the word budget (unless budget_reason says why); a section the kind does not define; text repeated
            from the parent or a linked kb page; a high-tier item with no design note, or a design note on a lower
            tier; approvals and checks that are out of date; a left-out list that is missing or stale; a criterion
            with no evidence; an ownership note that is unsigned or whose quoted lines changed, or one the team expects
            (ownership.mode, high tier) and nobody has recorded; open findings are listed in the summary
  --strict            treat warnings as errors
  --require-checked   treat citations that could not be resolved (code with no local clone) as errors

NOT verified: that a clear objective is clear, that criteria are testable, that a slim artifact kept every
requirement of its original (left-out.mjs lists what it does not cite; a second agent judges it), that a cited
passage supports the line it is attached to (aik-verify), or that anything is true.
Exit status: 0 clean, 1 errors (or warnings with --strict).`);

const VERDICT = /^\s*\d+[.)]\s+\*{0,2}(met|not met|partly met|no evidence)\*{0,2}(?![A-Za-z])/i;
const NUMBERED = /^\s*(\d+)[.)]\s+/;
const ci = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const inList = (list, name) => (list ?? []).some((x) => ci(x, name));

export function lintWork(ws, { requireChecked = false } = {}) {
  const findings = [];
  const add = (file, line, level, code, msg) => findings.push({ file, line, level, code, msg });
  const stats = { artifacts: 0, approved: 0, findingsOpen: 0, findingsDecided: 0, citations: 0, unchecked: 0, uncheckedBy: {} };
  const hasWork = fs.existsSync(path.join(ws, 'work'));
  const hasFindings = fs.existsSync(path.join(ws, 'findings'));

  const config = loadConfig(ws);
  const lc = resolveLifecycle(config);
  for (const p of lc.problems) add('aik.config.yaml', 1, 'error', 'lifecycle-config', p);
  const manifest = loadManifest(ws);
  const sourceIds = new Set(manifest.sources.map((s) => s.id));
  const local = loadLocal(ws);
  const resolver = createResolver(ws, manifest, local);
  const policy = ownershipPolicy(config);
  const roles = new Set(config.roles);
  const workSchema = loadSchema('work');
  const findingSchema = loadSchema('finding');

  const checkSecrets = (file, text) => text.split('\n').forEach((l, i) => {
    for (const [re, what] of SECRET_PATTERNS) if (re.test(l)) add(file, i + 1, 'error', 'secret', `looks like a ${what}; never copy secrets into work artifacts or findings - say where it is configured instead`);
  });

  function checkLinks(file, body, startLine) {
    const abs = path.join(ws, file);
    let fence = false;
    body.split('\n').forEach((raw, i) => {
      if (/^\s*(```|~~~)/.test(raw)) { fence = !fence; return; }
      if (fence) return;
      for (const m of raw.replace(/`[^`]*`/g, '').matchAll(/(?<!!)\[[^\]\n]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
        const target = m[1];
        if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
        const [p] = target.split('#');
        if (!p) continue;
        const resolved = path.resolve(path.dirname(abs), decodeURIComponent(p));
        const line = startLine + i;
        if (!isInside(ws, resolved)) add(file, line, 'error', 'link-escape', `link leaves the workspace: ${target}`);
        else if (!fs.existsSync(resolved)) add(file, line, 'error', 'link-broken', `internal link does not resolve: ${target}`);
      }
    });
  }

  /** Footnote definitions parsed and resolved; returns what the statement checks need. */
  function checkCitations(file, body, startLine) {
    const { defs, refs } = parseFootnotes(body, startLine);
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
    for (const r of refs) if (!defById.has(r.id)) add(file, r.line, 'error', 'footnote-undefined', `[^${r.id}] is used but never defined at the bottom`);
    for (const [id, def] of defById) if (!used.has(id)) add(file, def.line, 'warning', 'footnote-unused', `footnote [^${id}] is defined but nothing cites it`);
    for (const [id, cit] of parsed) {
      const def = defById.get(id);
      stats.citations++;
      const res = resolver.resolve(cit, {});
      if (res.status === 'ok') { if (res.warn) add(file, def.line, 'warning', res.warn.code, `[^${id}] ${res.warn.msg}`); }
      else if (res.status === 'unchecked') { stats.unchecked++; stats.uncheckedBy[cit.source] = (stats.uncheckedBy[cit.source] ?? 0) + 1; if (requireChecked) add(file, def.line, 'error', 'citation-unchecked', `[^${id}] could not be checked: ${res.reason}`); }
      else add(file, def.line, 'error', res.code, `[^${id}] ${res.msg}`);
    }
    return { parsed, defs };
  }

  const items = hasWork ? listWork(ws, lc) : [];
  const arts = items.filter((a) => a.named && !a.stray && !a.generated);
  const byRel = new Map(arts.map((a) => [a.rel, a]));

  for (const it of items.filter((x) => x.stray)) {
    if (it.id === null) add(it.rel, 1, 'error', 'work-file-stray', 'files in work/ live in a folder per work item: work/<ID>/<kind>.md');
  }
  for (const it of items.filter((x) => !x.stray && !x.generated && !x.named)) {
    add(it.rel, 1, 'error', 'work-kind-unknown', `"${it.file}" is not an artifact of a known kind (known: ${Object.keys(lc.kinds).join(', ')}); add the kind to the lifecycle block of aik.config.yaml, or rename the file`);
  }

  const parentOf = (a) => (typeof a.data?.parent === 'string' ? byRel.get(a.data.parent) : null);

  for (const a of arts) {
    const file = a.rel;
    stats.artifacts++;
    checkSecrets(file, a.text);
    if (a.error) { add(file, a.errorLine, 'error', 'frontmatter-parse', `cannot read frontmatter: ${a.error}`); continue; }
    if (!a.data) { add(file, 1, 'error', 'frontmatter-missing', 'artifact has no frontmatter block (--- ... ---) at the top'); continue; }
    const d = a.data;
    const kd = lc.kinds[a.kind];
    for (const msg of validate(d, workSchema)) add(file, 1, 'error', 'frontmatter-schema', msg);
    if (d.kind !== a.kind) add(file, 1, 'error', 'kind-mismatch', `frontmatter says kind "${d.kind}" but the file name says "${a.kind}"`);
    if (kd.enabled === false) add(file, 1, 'error', 'kind-disabled', `kind "${a.kind}" is disabled in the lifecycle block of aik.config.yaml`);
    if (kd.per_role) {
      if (d.role !== a.role) add(file, 1, 'error', 'role-mismatch', `file name says role "${a.role}" but frontmatter says ${d.role ? `"${d.role}"` : 'nothing'}`);
      if (!roles.has(a.role)) add(file, 1, 'error', 'role-unknown', `role "${a.role}" is not listed in aik.config.yaml (known: ${[...roles].join(', ')})`);
    }
    for (const p of Array.isArray(d.paths) ? d.paths : []) {
      if (typeof p === 'string' && (p.startsWith('/') || p.split('/').includes('..'))) add(file, 1, 'error', 'paths-invalid', `paths entry "${p}" must be relative and must not contain ".."`);
    }

    // parent
    if (d.parent) {
      const parent = byRel.get(d.parent);
      if (d.parent === file) add(file, 1, 'error', 'parent-cycle', 'an artifact cannot be its own parent');
      else if (!parent) add(file, 1, 'error', 'parent-missing', `parent ${d.parent} does not exist`);
      else {
        if (!(kd.parents ?? []).includes(parent.kind)) add(file, 1, 'error', 'parent-kind', `a ${a.kind} hangs off ${(kd.parents ?? []).join(' or ') || 'nothing'}, not a ${parent.kind} (see lifecycle.kinds.${a.kind}.parents)`);
        let up = parent;
        for (let i = 0; up && i < 12; i++) { if (up === a) { add(file, 1, 'error', 'parent-cycle', 'the parent chain loops back to this artifact'); break; } up = parentOf(up); }
      }
    } else if ((kd.parents ?? []).length) add(file, 1, 'warning', 'parent-none', `no parent set; a ${a.kind} normally hangs off ${kd.parents.join(' or ')} (set parent: work/<ID>/<kind>.md, or ignore for a root item)`);

    const seg = segmentBody(a.body, a.bodyStartLine);
    checkLinks(file, a.body, a.bodyStartLine);

    // sections
    const h2 = seg.headings.filter((h) => h.level === 2);
    for (const s of kd.sections ?? []) if (!h2.some((h) => ci(h.text, s))) add(file, a.bodyStartLine, 'error', 'section-missing', `missing the section "## ${s}" required for a ${a.kind}`);
    for (const h of h2) if (!inList(kd.sections, h.text) && !ci(h.text, 'Evidence')) add(file, h.line, 'warning', 'section-extra', `"## ${h.text}" is not a section of a ${a.kind}; fold it into one of (${kd.sections.join(', ')}) or drop it - every extra section is more to read`);

    // size
    const words = bodyWords(a.body, a.bodyStartLine);
    const limit = budgetWords(lc, a.kind);
    if (words > limit && !d.budget_reason) add(file, 1, 'warning', 'over-budget', `about ${words} words against a budget of ${limit} for a ${a.kind}; cut it, or state why in budget_reason (frontmatter) if the length is deliberate`);

    // acceptance criteria
    if (kd.criteria) {
      const items0 = seg.units.filter((u) => ci(u.section, 'Acceptance criteria') && u.kind === 'list');
      if (!items0.length) add(file, a.bodyStartLine, 'error', 'criteria-missing', 'no acceptance criteria: list what must be true when this is done, as a numbered list');
      for (const u of items0) {
        if (!NUMBERED.test(u.text)) add(file, u.line, 'error', 'criteria-not-numbered', 'acceptance criteria are a numbered list (1. 2. 3.) so a check can refer to each one');
        else if (!plainText(u.text)) add(file, u.line, 'error', 'criteria-empty', 'an acceptance criterion is empty');
      }
    }

    // an agent's proposals must say so, where a reader meets them
    for (const ps of kd.proposal_sections ?? []) {
      const first = seg.units.find((u) => ci(u.section, ps));
      if (first && !/proposal/i.test(first.text)) add(file, first.line, 'error', 'proposal-unlabelled', `the section "${ps}" is an agent's proposal and must begin with a line that says so (for example "*Agent proposal. Not fact, not approved by anyone, and never copied into kb/.*")`);
    }

    // grounding
    const derived = typeof d.derived_from === 'string';
    const { parsed } = checkCitations(file, a.body, a.bodyStartLine);
    if (derived) {
      if (!sourceIds.has(d.derived_from)) add(file, 1, 'error', 'derived-source-unknown', `derived_from "${d.derived_from}" is not in sources/manifest.yaml (ingest the original first)`);
      else if (![...parsed.values()].some((c) => c.source === d.derived_from)) add(file, 1, 'error', 'derived-uncited', `derived_from "${d.derived_from}" but no line cites it`);
      const lo = leftOutState(ws, a);
      if (lo.state === 'missing') add(file, 1, 'warning', 'left-out-missing', `a slim artifact needs work/${a.id}/${leftOutFile(a.file)}, the list of what it did not cite; run node scripts/left-out.mjs ${file}`);
      else if (lo.state === 'stale') add(file, 1, 'warning', 'left-out-stale', `work/${a.id}/${leftOutFile(a.file)} is out of date (${lo.why}); run node scripts/left-out.mjs ${file}`);
    }
    for (const u of seg.units) {
      if (!mustCite(kd, derived, u)) continue;
      const t = plainText(u.text);
      add(file, u.line, 'error', 'claim-uncited', `${derived ? 'this line is in a slim artifact, so it' : `a ${a.kind} states only what a source says here, so it`} needs a citation of the original: "${t.length > 70 ? `${t.slice(0, 67)}...` : t}". Cite the passage it comes from, or remove it (an unclear point is an open question for the owner)`);
    }
    if (kd.evidence_section) {
      const cited = seg.units.some((u) => ci(u.section, kd.evidence_section) && u.refs.length);
      const qs = seg.units.some((u) => ci(u.section, 'Open questions') && /\S/.test(plainText(u.text)));
      if (!cited && !qs) add(file, 1, 'error', 'result-empty', `"${kd.evidence_section}" cites nothing and "Open questions" is empty. With no ingested report there is no result: say what is unknown as an open question`);
    }

    // a check covers every criterion of its parent, each with a verdict
    if (kd.covers_criteria) {
      const parent = parentOf(a);
      const mine = seg.units.filter((u) => ci(u.section, kd.covers_criteria) && u.kind === 'list');
      if (parent?.data) {
        const pseg = segmentBody(parent.body, parent.bodyStartLine);
        const theirs = pseg.units.filter((u) => ci(u.section, 'Acceptance criteria') && u.kind === 'list' && NUMBERED.test(u.text));
        if (mine.length !== theirs.length) add(file, 1, 'error', 'criteria-count', `${parent.rel} has ${theirs.length} acceptance criteria but "${kd.covers_criteria}" has ${mine.length} line(s): every criterion needs one line with a verdict`);
      } else add(file, 1, 'error', 'criteria-parent', `a ${a.kind} needs a parent with acceptance criteria to check against (set parent:)`);
      mine.forEach((u, i) => {
        const n = NUMBERED.exec(u.text);
        const v = VERDICT.exec(u.text);
        if (!n || Number(n[1]) !== i + 1) add(file, u.line, 'error', 'criteria-order', `line ${i + 1} must be numbered ${i + 1} so it matches that criterion`);
        if (!v) add(file, u.line, 'error', 'criteria-verdict', 'start each line with a verdict: met, partly met, not met or no evidence');
        else {
          const verdict = v[1].toLowerCase();
          if ((verdict === 'met' || verdict === 'partly met') && u.refs.length === 0) add(file, u.line, 'error', 'criterion-unevidenced', `marked "${verdict}" with no citation: evidence for a criterion is a cited line of the change or its tests; with none, the verdict is "no evidence"`);
          if (verdict === 'no evidence') add(file, u.line, 'warning', 'criterion-no-evidence', `criterion ${i + 1} has no evidence`);
          if (verdict === 'not met') add(file, u.line, 'warning', 'criterion-not-met', `criterion ${i + 1} is marked not met`);
        }
      });
    }

    // tiers
    if (kd.tiered && !d.tier) add(file, 1, 'warning', 'tier-missing', 'no tier set (small, medium or high); the agent proposes one with reasons and the owner confirms it');
    if (kd.tiered && d.tier) {
      const needs = lc.tiers.high_requires ?? [];
      const kids = (k) => arts.filter((x) => x.data?.parent === file && x.kind === k);
      for (const k of needs) {
        if (d.tier === 'high' && !kids(k).length) add(file, 1, 'warning', 'tier-needs-design-note', `tier is high, which calls for a ${k}, and none hangs off this ${a.kind}`);
        if (d.tier !== 'high' && kids(k).length) add(file, 1, 'warning', 'tier-not-high', `a ${k} exists but the tier is ${d.tier}; either the tier is higher than stated or the ${k} is more than this needs`);
      }
    }

    // repeating the parent or a linked kb page
    const own = new Set(sentences(a.body.split('\n').filter((l) => !/^\s*\[\^[^\]]+\]:/.test(l)).join('\n').replace(new RegExp(`${BANNER_START}[\\s\\S]*?${BANNER_END}`), '')));
    const compare = (otherText, code, what) => {
      const theirs = new Set(sentences(otherText.split('\n').filter((l) => !/^\s*\[\^[^\]]+\]:/.test(l)).join('\n')));
      const dup = [...own].filter((s) => theirs.has(s));
      if (dup.length) add(file, 1, 'warning', code, `${dup.length} sentence(s) repeat ${what} word for word, for example "${dup[0].slice(0, 80)}...". Link to it instead of repeating it`);
    };
    const parent = parentOf(a);
    if (parent?.body) compare(parent.body, 'repeats-parent', parent.rel);
    const seen = new Set();
    for (const m of a.body.matchAll(/\]\(\s*<?([^)\s>#]+\.md)(?:#[^)\s>]*)?>?\s*\)/g)) {
      const abs = path.resolve(path.dirname(path.join(ws, file)), m[1]);
      const rel = path.relative(ws, abs).split(path.sep).join('/');
      if (!rel.startsWith('kb/') || seen.has(rel) || !fs.existsSync(abs) || !isInside(ws, abs)) continue;
      seen.add(rel);
      compare(splitFrontmatter(fs.readFileSync(abs, 'utf8')).body, 'repeats-kb', rel);
    }

    // review records
    const st = workState(d, a.body);
    if (st.approval === 'current') stats.approved++;
    if (st.approval === 'outdated') add(file, 1, 'warning', 'approval-outdated', 'the artifact changed after its owner approved it; the owner needs to approve it again');
    if (st.agent === 'outdated') add(file, 1, 'warning', 'verification-outdated', 'the artifact changed after the claims check passed, so it no longer counts; run aik-verify again');
    if (st.completeness === 'outdated') add(file, 1, 'warning', 'completeness-outdated', 'the artifact changed after the completeness check passed, so it no longer counts; run aik-verify (completeness) again');
    const expected = workBanner(d, a.body, kd, bannerInput(ws, a, kd, policy, { manifest, local })).join('\n');
    const m = new RegExp(`${BANNER_START}[\\s\\S]*?${BANNER_END}`).exec(a.body);
    if (!m) add(file, a.bodyStartLine, 'error', 'status-banner-missing', 'the status banner is missing; run node scripts/sync-status.mjs');
    else if (m[0] !== expected) add(file, a.bodyStartLine, 'error', 'status-banner-stale', 'the status banner does not match the artifact records; run node scripts/sync-status.mjs (never edit the banner by hand)');
  }

  // ownership notes (this workspace's ownership/) and the artifacts that are expected to have one
  for (const f of lintOwnership(ws, { config, manifest, local, arts, lc, policy })) add(f.file, f.line, f.level, f.code, f.msg);

  // findings
  const fl = hasFindings ? listFindings(ws) : [];
  for (const f of fl) {
    checkSecrets(f.rel, f.text);
    if (!f.named) { add(f.rel, 1, 'error', 'finding-name', 'findings are named F-0001.md, F-0002.md, ...'); continue; }
    if (f.error) { add(f.rel, f.errorLine, 'error', 'frontmatter-parse', `cannot read frontmatter: ${f.error}`); continue; }
    if (!f.data) { add(f.rel, 1, 'error', 'frontmatter-missing', 'finding has no frontmatter block'); continue; }
    for (const msg of validate(f.data, findingSchema)) add(f.rel, 1, 'error', 'frontmatter-schema', msg);
    if (f.data.id !== f.name.replace(/\.md$/, '')) add(f.rel, 1, 'error', 'finding-id', `id ${f.data.id} does not match the file name`);
    const seg = segmentBody(f.body, f.bodyStartLine);
    const h2 = seg.headings.filter((h) => h.level === 2);
    for (const s of ['Expected', 'Observed']) if (!h2.some((h) => ci(h.text, s))) add(f.rel, f.bodyStartLine, 'error', 'section-missing', `missing the section "## ${s}"`);
    const { parsed } = checkCitations(f.rel, f.body, f.bodyStartLine);
    for (const side of ['Expected', 'Observed']) {
      const units = seg.units.filter((u) => ci(u.section, side));
      if (units.length && !units.some((u) => u.refs.some((r) => parsed.has(r)))) add(f.rel, units[0].line, 'error', 'finding-one-sided', `"${side}" cites nothing: a finding needs evidence for both sides, otherwise it is a question for kb/open-questions.md`);
    }
    for (const u of seg.units) if (needsCitation(u, { summary: null })) add(f.rel, u.line, 'error', 'claim-uncited', `"${plainText(u.text).slice(0, 70)}" has no citation; every line of a finding is cited`);
    const state = stateOf(f);
    if (state === 'open') stats.findingsOpen++;
    else if (state === 'decided') stats.findingsDecided++;
    else if (state === 'decision-outdated') { stats.findingsOpen++; add(f.rel, 1, 'warning', 'decision-outdated', 'the finding changed after it was decided, so the decision no longer counts; decide again'); }
    if (f.data.status === 'decided' && f.data.decision && f.data.decision.content_hash !== findingHash(f.data, f.body) && state === 'decided') add(f.rel, 1, 'error', 'decision-hash', 'decision does not match the finding');
  }

  // generated views must be what the generator would write now
  if (hasFindings || fl.length) {
    const idxFile = path.join(ws, FINDINGS_INDEX);
    if (fl.length && (!fs.existsSync(idxFile) || fs.readFileSync(idxFile, 'utf8') !== renderIndex(fl))) add(FINDINGS_INDEX, 1, 'error', 'generated-stale', 'findings/index.md is out of date; run node scripts/findings.mjs index');
  }
  const dvc = path.join(ws, DOC_VS_CODE);
  if (fs.existsSync(dvc)) {
    let data = null;
    try { data = splitFrontmatter(fs.readFileSync(dvc, 'utf8')).data; } catch { data = null; }
    if (data?.generated === 'findings') {
      if (fs.readFileSync(dvc, 'utf8') !== renderDocVsCode(fl)) add(DOC_VS_CODE, 1, 'error', 'generated-stale', 'kb/doc-vs-code.md is generated from findings/ and is out of date; run node scripts/findings.mjs index (never edit it by hand)');
    } else if (data && data.status !== 'placeholder') {
      add(DOC_VS_CODE, 1, 'warning', 'doc-vs-code-handwritten', 'this page is hand-written, so the findings register cannot update it. Raise each item as a finding (node scripts/findings.mjs new) and replace the page with the generated view, or keep it and read findings/index.md for the register');
    }
  }

  const errors = findings.filter((f) => f.level === 'error').length;
  return { findings, errors, warnings: findings.length - errors, stats };
}

function main() {
  let args;
  try { args = parseArgs({ options: { workspace: { type: 'string' }, strict: { type: 'boolean' }, 'require-checked': { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean' } }, strict: true }); } catch (e) { console.error(`${e.message}\n\n${USAGE}`); process.exit(1); }
  if (args.values.help) { console.log(USAGE); return; }
  const ws = resolveWorkspace(args.values.workspace);
  const r = lintWork(ws, { requireChecked: args.values['require-checked'] });
  if (args.values.json) console.log(JSON.stringify(r, null, 2));
  else {
    for (const f of r.findings) console.log(`${f.file}:${f.line} ${f.level} [${f.code}] ${f.msg}`);
    const s = r.stats;
    console.log(`\nlint-work: ${s.artifacts} artifact(s), ${r.errors} error(s), ${r.warnings} warning(s). ${s.approved} approved by their owner. ${s.findingsOpen} open finding(s), ${s.findingsDecided} decided.`);
  }
  process.exit(r.errors > 0 || (args.values.strict && r.warnings > 0) ? 1 : 0);
}

if (isMain(import.meta.url)) {
  try { main(); } catch (e) { console.error(`error: ${e.message}`); process.exit(1); }
}
