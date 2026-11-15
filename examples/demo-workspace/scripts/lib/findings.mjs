// Findings: one small file per mismatch between two layers, in findings/F-NNNN.md.
//
// A finding says what was expected (cited), what was observed (cited), and, once a person has decided, what
// they decided. Agents raise findings; only a person at a terminal closes one (scripts/findings.mjs decide).
// findings/index.md and kb/doc-vs-code.md are generated from these files and never edited by hand.
import fs from 'node:fs';
import path from 'node:path';
import { sha256, today, safeJoin } from './fs-safe.mjs';
import { splitFrontmatter } from './frontmatter.mjs';
import { parseCitation } from './citations.mjs';
import { stringify } from './yaml-lite.mjs';
import { setFrontmatterBlock } from './status.mjs';

export const FINDINGS_DIR = 'findings';
export const FINDINGS_INDEX = 'findings/index.md';
export const DOC_VS_CODE = 'kb/doc-vs-code.md';
export const FINDING_FILE_RE = /^F-(\d{4,})\.md$/;
export const RESOLUTIONS = ['document-is-wrong', 'code-is-wrong', 'intentional', 'not-a-mismatch'];
const MAX_TEXT = 300;

export function listFindings(ws) {
  const dir = path.join(ws, FINDINGS_DIR);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const name of fs.readdirSync(dir).sort()) {
    const abs = path.join(dir, name);
    if (!fs.statSync(abs).isFile()) continue;
    const rel = `${FINDINGS_DIR}/${name}`;
    if (name === 'index.md' || name.startsWith('.')) continue;
    const text = fs.readFileSync(abs, 'utf8');
    const f = { rel, name, text, data: null, body: text, bodyStartLine: 1, error: null, named: FINDING_FILE_RE.test(name) };
    try { Object.assign(f, splitFrontmatter(text)); } catch (e) { f.error = e.message; f.errorLine = e.line ?? 1; }
    out.push(f);
  }
  return out;
}

/** What a decision rests on: the finding's title, the paths it affects and its body. Editing any of them outdates the decision. */
export function findingHash(data, body) {
  const text = body.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
  return sha256(JSON.stringify({ title: data.title ?? null, affects: data.affects ?? null, body: text }));
}

const oneLine = (s, what) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  if (!t) throw new Error(`${what} is required`);
  if (t.length > MAX_TEXT) throw new Error(`${what} is ${t.length} characters; a finding states each side in one short sentence (max ${MAX_TEXT}). Put the detail in the cited source, not here`);
  return t;
};

/** Next free id. The file is created exclusively, so two people creating at once cannot overwrite each other. */
export function createFinding(ws, { title, expected, expectedCites, observed, observedCites, affects = [], raisedBy, date = today() }) {
  title = oneLine(title, 'title').slice(0, 120);
  raisedBy = oneLine(raisedBy, 'raised_by').slice(0, 120);
  const e = oneLine(expected, 'expected');
  const o = oneLine(observed, 'observed');
  const ecs = (expectedCites ?? []).map((c) => oneLine(c, 'an expected citation'));
  const ocs = (observedCites ?? []).map((c) => oneLine(c, 'an observed citation'));
  if (!ecs.length || !ocs.length) throw new Error('a finding needs at least one citation for what was expected and one for what was observed: a mismatch with one side missing is a question, not a finding (put it in kb/open-questions.md)');
  for (const c of [...ecs, ...ocs]) {
    const r = parseCitation(c);
    if (r.error) throw new Error(`citation "${c}": ${r.error}`);
  }
  for (const a of affects) {
    if (typeof a !== 'string' || a.startsWith('/') || a.split('/').includes('..') || a.length > 200) throw new Error(`--affects "${a}" must be a path inside the workspace`);
  }
  const dir = safeJoin(ws, FINDINGS_DIR);
  fs.mkdirSync(dir, { recursive: true });
  for (let attempt = 0; attempt < 50; attempt++) {
    const max = fs.readdirSync(dir).map((n) => FINDING_FILE_RE.exec(n)).filter(Boolean).reduce((m, x) => Math.max(m, Number(x[1])), 0);
    const id = `F-${String(max + 1 + attempt).padStart(4, '0')}`;
    const refs = (from, n) => Array.from({ length: n }, (_, i) => `[^${from + i}]`).join('');
    const fm = { id, title, date, raised_by: raisedBy, ...(affects.length ? { affects } : {}), status: 'open' };
    const text = [
      '---', stringify(fm).trimEnd(), '---', '',
      `# ${id}: ${title}`, '',
      '## Expected', '', `${e} ${refs(1, ecs.length)}`, '',
      '## Observed', '', `${o} ${refs(1 + ecs.length, ocs.length)}`, '',
      '## Evidence', '', ...[...ecs, ...ocs].map((c, i) => `[^${i + 1}]: ${c}`), '',
    ].join('\n');
    try {
      fs.writeFileSync(path.join(dir, `${id}.md`), text, { flag: 'wx' });
      return { id, rel: `${FINDINGS_DIR}/${id}.md` };
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }
  throw new Error('could not allocate a finding id');
}

/** Writes the decision. Callers must have checked that a person is at a terminal (the CLI does); exported for tests. */
export function recordDecision(ws, id, { by, resolution, note, date = today() }) {
  if (!/^F-\d{4,}$/.test(id)) throw new Error(`"${id}" is not a finding id (F-0001)`);
  if (!RESOLUTIONS.includes(resolution)) throw new Error(`resolution must be one of ${RESOLUTIONS.join(', ')}`);
  const file = safeJoin(ws, FINDINGS_DIR, `${id}.md`);
  if (!fs.existsSync(file)) throw new Error(`${FINDINGS_DIR}/${id}.md does not exist`);
  let text = fs.readFileSync(file, 'utf8');
  const { data, body } = splitFrontmatter(text);
  if (!data) throw new Error(`${id} has no frontmatter`);
  const rec = { decided_by: oneLine(by, 'who is deciding').slice(0, 120), date, resolution, ...(note ? { note: oneLine(note, 'note').slice(0, MAX_TEXT) } : {}), content_hash: findingHash(data, body) };
  text = setFrontmatterBlock(text, 'decision', rec);
  text = text.replace(/^status:.*$/m, 'status: decided');
  fs.writeFileSync(file, text);
  return rec;
}

const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();

/** The first sentence under "## Expected" / "## Observed", footnote markers removed. */
export function sideOf(body, heading) {
  const m = new RegExp(`(?:^|\\n)##\\s+${heading}\\s*\\n+([\\s\\S]*?)(?=\\n##\\s|(?![\\s\\S]))`, 'i').exec(body);
  return m ? m[1].replace(/\[\^[A-Za-z0-9_-]+\]/g, '').replace(/\s+/g, ' ').trim() : '';
}

export function stateOf(f) {
  if (!f.data) return 'unreadable';
  if (f.data.status !== 'decided') return 'open';
  return f.data.decision?.content_hash === findingHash(f.data, f.body) ? 'decided' : 'decision-outdated';
}

/** findings/index.md: one line per finding, open first. */
export function renderIndex(findings) {
  const ok = findings.filter((f) => f.data && f.named);
  const open = ok.filter((f) => stateOf(f) !== 'decided');
  const done = ok.filter((f) => stateOf(f) === 'decided');
  const line = (f) => `- [${f.data.id}](${f.name}) ${f.data.title}${f.data.affects?.length ? ` (${f.data.affects.join(', ')})` : ''}${stateOf(f) === 'decision-outdated' ? ' - **decision is out of date: the finding changed after it was decided**' : ''}`;
  const doneLine = (f) => `${line(f)} - ${f.data.decision.resolution} (${f.data.decision.decided_by}, ${f.data.decision.date})`;
  return [
    '# Findings', '',
    '<!-- generated by scripts/findings.mjs; do not edit by hand -->',
    'Mismatches between two layers (a document and the code, an artifact and its parent, a change and its scope, two documents). Agents raise them; a person closes them with `node scripts/findings.mjs decide`.', '',
    `## Open (${open.length})`, '', ...(open.length ? open.map(line) : ['None.']), '',
    `## Decided (${done.length})`, '', ...(done.length ? done.map(doneLine) : ['None.']), '',
  ].join('\n');
}

export function renderDocVsCode(findings) {
  const ok = findings.filter((f) => f.data && f.named);
  const open = ok.filter((f) => stateOf(f) !== 'decided');
  const done = ok.filter((f) => stateOf(f) === 'decided');
  const link = (f) => `[${f.data.id}](../findings/${f.name}) ${cell(f.data.title)}`;
  return [
    '---',
    'title: Doc vs code',
    'summary: Every mismatch found between a document, an artifact and the code, from findings/. Generated; do not edit.',
    'roles: [all]',
    'generated: findings',
    '---', '',
    '# Doc vs code', '',
    '<!-- generated by scripts/findings.mjs from findings/; do not edit by hand -->',
    'Where two layers disagree. Each row links to its finding, which holds the citations for both sides. A person closes a finding with `node scripts/findings.mjs decide`; until then it stays here.', '',
    `## Open (${open.length})`, '',
    ...(open.length ? ['| Finding | Expected | Observed |', '| --- | --- | --- |', ...open.map((f) => `| ${link(f)} | ${cell(sideOf(f.body, 'Expected'))} | ${cell(sideOf(f.body, 'Observed'))} |`)] : ['None.']), '',
    `## Decided (${done.length})`, '',
    ...(done.length ? ['| Finding | Decision |', '| --- | --- |', ...done.map((f) => `| ${link(f)} | ${f.data.decision.resolution}, ${cell(f.data.decision.decided_by)}, ${f.data.decision.date}${f.data.decision.note ? `: ${cell(f.data.decision.note)}` : ''} |`)] : ['None.']), '',
  ].join('\n');
}

/**
 * Rewrite findings/index.md and kb/doc-vs-code.md. kb/doc-vs-code.md is only replaced when it is an untouched placeholder,
 * missing, or already generated: a page a team wrote by hand is left alone (returns it in `skipped`).
 */
export function writeGeneratedViews(ws, { docVsCode = true } = {}) {
  const findings = listFindings(ws);
  const wrote = [];
  const skipped = [];
  const idx = renderIndex(findings);
  const idxFile = safeJoin(ws, FINDINGS_INDEX);
  if (!fs.existsSync(idxFile) || fs.readFileSync(idxFile, 'utf8') !== idx) { fs.mkdirSync(path.dirname(idxFile), { recursive: true }); fs.writeFileSync(idxFile, idx); wrote.push(FINDINGS_INDEX); }
  if (!docVsCode) return { wrote, skipped };
  const dvc = renderDocVsCode(findings);
  const dvcFile = safeJoin(ws, DOC_VS_CODE);
  let mayWrite = true;
  if (fs.existsSync(dvcFile)) {
    let data = null;
    try { data = splitFrontmatter(fs.readFileSync(dvcFile, 'utf8')).data; } catch { data = {}; }
    mayWrite = data?.generated === 'findings' || data?.status === 'placeholder';
  }
  if (!mayWrite) skipped.push(DOC_VS_CODE);
  else if (!fs.existsSync(dvcFile) || fs.readFileSync(dvcFile, 'utf8') !== dvc) { fs.mkdirSync(path.dirname(dvcFile), { recursive: true }); fs.writeFileSync(dvcFile, dvc); wrote.push(DOC_VS_CODE); }
  return { wrote, skipped };
}
