#!/usr/bin/env node
// Report which kb pages are out of date relative to their sources.
//
//   repo sources   page.verified_at.commit vs the repo's current HEAD: stale when files
//                  changed in between overlap the page's `sources[].paths`.
//   other sources  stale when page.verified_at.date is before the source's `modified`
//                  date (falling back to `fetched`) in sources/manifest.yaml.
//   age            pages not verified for more than refresh.max_age_days are "aging".
//
// What it can see depends on where it runs. With a local clone of each code repo (see
// `repo_paths` in .aik/local.yaml) it gives confirmed answers. Without one (for example in
// CI) it can only compare against the commit recorded in the manifest, so a page whose
// commit differs is reported as "possibly stale", not confirmed.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadConfig, loadManifest, loadLocal, resolveWorkspace } from './lib/workspace.mjs';
import { listPages, isPlaceholder, isGenerated } from './lib/kb.mjs';
import { listFindings, stateOf } from './lib/findings.mjs';
import { git } from './lib/git.mjs';
import { DEFAULT_MAX_AGE_DAYS } from './lib/constants.mjs';
import { today, isMain } from './lib/fs-safe.mjs';
import { hint, viaAik, cliUsage } from './lib/cli-hint.mjs';

const USAGE = cliUsage(`Usage: node scripts/check-stale.mjs [--workspace <dir>] [--format text|markdown|json] [--today YYYY-MM-DD]

Exit status: 0 nothing needs attention, 2 findings (stale, possibly stale, unknown source or
aging pages, or open findings in findings/), 1 error. Pass the findings to the aik-refresh skill.`);

const norm = (p) => p.replace(/\\/g, '/').replace(/^\.\//, '');

export function pathsOverlap(changedFiles, paths) {
  const hits = new Set();
  for (const raw of paths) {
    const p = norm(raw);
    const dir = p.endsWith('/') ? p : `${p}/`;
    for (const f of changedFiles) if (f === p || f.startsWith(dir)) hits.add(f);
  }
  return [...hits];
}

function repoState(ws, local, src) {
  const dir = local.repo_paths[src.id];
  if (dir && fs.existsSync(dir)) {
    try {
      const head = git(['-C', dir, 'rev-parse', 'HEAD']).trim();
      return { dir, head, live: true };
    } catch { /* fall through to manifest */ }
  }
  return { dir: null, head: src.commit ?? null, live: false };
}

const daysBetween = (a, b) => Math.floor((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

export function checkStale(ws, { now = today() } = {}) {
  const config = loadConfig(ws);
  const manifest = loadManifest(ws);
  const local = loadLocal(ws);
  const byId = new Map(manifest.sources.map((s) => [s.id, s]));
  const maxAge = config.refresh?.max_age_days ?? DEFAULT_MAX_AGE_DAYS;
  const repoCache = new Map();
  const results = [];

  for (const page of listPages(ws)) {
    if (page.error || !page.data) { results.push({ page: page.rel, status: 'unchecked', reasons: ['frontmatter unreadable (run lint-kb)'] }); continue; }
    if (isPlaceholder(page)) { results.push({ page: page.rel, status: 'placeholder', reasons: [] }); continue; }
    if (isGenerated(page)) continue; // written from findings/, has no sources to go stale
    const d = page.data;
    const reasons = [];
    const rank = { current: 0, aging: 1, unchecked: 2, possibly: 3, unknown: 4, stale: 5 };
    let status = 'current';
    const bump = (s, reason) => { if (rank[s] > rank[status]) status = s; reasons.push(reason); };

    for (const s of d.sources ?? []) {
      const key = Object.keys(s).find((k) => k !== 'paths');
      const id = s[key];
      const src = byId.get(id);
      if (!src) { bump('unknown', `${key} source "${id}" is not in the manifest`); continue; }
      if (key === 'repo') {
        if (!repoCache.has(id)) repoCache.set(id, repoState(ws, local, src));
        const st = repoCache.get(id);
        const verifiedCommit = (typeof s.commit === 'string' && /^[0-9a-f]{7,64}$/.test(s.commit))
          ? s.commit
          : d.verified_at?.commit;
        if (!verifiedCommit) { bump('unchecked', `repo "${id}": page has no verified_at.commit`); continue; }
        if (!/^[0-9a-f]{7,64}$/.test(verifiedCommit)) { bump('unchecked', `repo "${id}": verified_at.commit "${verifiedCommit}" is not a hex commit hash`); continue; }
        if (!st.head) { bump('unchecked', `repo "${id}": no commit recorded and no local clone`); continue; }
        if (st.head.startsWith(verifiedCommit) || verifiedCommit.startsWith(st.head)) continue; // same commit
        if (!st.live) {
          bump('possibly', `repo "${id}": manifest is at ${st.head.slice(0, 7)} but page was verified at ${verifiedCommit.slice(0, 7)}; no local clone to tell which files changed`);
          continue;
        }
        let changed;
        try {
          git(['-C', st.dir, 'cat-file', '-e', `${verifiedCommit}^{commit}`]);
          changed = git(['-C', st.dir, 'diff', '--name-only', verifiedCommit, st.head]).split('\n').filter(Boolean);
        } catch {
          bump('possibly', `repo "${id}": commit ${verifiedCommit.slice(0, 7)} is not in the local clone (rebased or not fetched)`);
          continue;
        }
        if (!Array.isArray(s.paths) || s.paths.length === 0) {
          if (changed.length) bump('possibly', `repo "${id}": ${changed.length} file(s) changed since ${verifiedCommit.slice(0, 7)} and the page lists no paths to narrow it down`);
          continue;
        }
        const hits = pathsOverlap(changed, s.paths);
        if (hits.length) bump('stale', `repo "${id}": ${hits.length} file(s) under the page's paths changed since ${verifiedCommit.slice(0, 7)} (e.g. ${hits.slice(0, 3).join(', ')})`);
      } else {
        const changedOn = [src.modified, src.last_checked, src.fetched].filter(Boolean).sort().pop();
        const verified = d.verified_at?.date;
        if (!verified) { bump('unchecked', `${key} "${id}": page has no verified_at.date`); continue; }
        if (verified < changedOn) bump('stale', `${key} "${id}" changed on ${changedOn} but the page was verified on ${verified}`);
      }
    }

    const verified = d.verified_at?.date;
    if (verified) {
      const age = daysBetween(verified, now);
      if (age > maxAge && status === 'current') bump('aging', `not re-verified for ${age} days (limit ${maxAge})`);
    }
    results.push({ page: page.rel, title: d.title, status, reasons });
  }

  const notes = [];
  for (const src of manifest.sources.filter((s) => s.type === 'repo')) {
    const st = repoCache.get(src.id) ?? repoState(ws, local, src);
    if (!st.live) notes.push(`repo "${src.id}": no local clone registered in .aik/local.yaml; used the manifest commit${src.commit ? ` (${src.commit.slice(0, 7)})` : ' (none recorded)'} instead, so results for this source are less certain.`);
  }
  const count = (s) => results.filter((r) => r.status === s).length;
  const summary = {
    stale: count('stale'), possibly: count('possibly'), unknown: count('unknown'), aging: count('aging'),
    unchecked: count('unchecked'), current: count('current'), placeholder: count('placeholder'),
  };
  const openFindings = listFindings(ws).filter((f) => f.data && f.named && stateOf(f) !== 'decided').map((f) => ({ id: f.data.id, title: f.data.title, affects: f.data.affects ?? [] }));
  summary.findings = openFindings.length;
  const actionable = summary.stale + summary.possibly + summary.unknown + summary.aging + summary.findings;
  return { today: now, summary, actionable, results, openFindings, notes };
}

const ORDER = ['stale', 'possibly', 'unknown', 'aging', 'unchecked', 'current', 'placeholder'];
const TITLE = {
  stale: 'Stale - sources changed since the page was verified',
  possibly: 'Possibly stale - could not confirm',
  unknown: 'Cites a source that is not in the manifest',
  aging: 'Aging - not re-verified recently',
  unchecked: 'Not checkable',
  current: 'Current',
  placeholder: 'Placeholders (not filled in yet)',
};

export function render(report, format) {
  if (format === 'json') return JSON.stringify(report, null, 2);
  const md = format === 'markdown';
  const out = [];
  out.push(md ? '## Knowledge base freshness report' : 'Knowledge base freshness report');
  out.push('');
  const s = report.summary;
  out.push(`${report.actionable === 0 ? 'Nothing needs attention.' : `${report.actionable} item(s) need attention.`} ` +
    `stale ${s.stale}, possibly stale ${s.possibly}, unknown source ${s.unknown}, aging ${s.aging}, current ${s.current}, placeholders ${s.placeholder}, not checkable ${s.unchecked}, open findings ${s.findings}.`);
  out.push('');
  for (const st of ORDER) {
    const rows = report.results.filter((r) => r.status === st);
    if (!rows.length || st === 'placeholder' || (st === 'current' && !md && rows.length > 20)) continue;
    out.push(md ? `### ${TITLE[st]} (${rows.length})` : `${TITLE[st]} (${rows.length})`);
    for (const r of rows) {
      if (st === 'current') out.push(md ? `- \`${r.page}\`` : `  ${r.page}`);
      else {
        out.push(md ? `- \`${r.page}\`` : `  ${r.page}`);
        for (const reason of r.reasons) out.push(md ? `  - ${reason}` : `    - ${reason}`);
      }
    }
    out.push('');
  }
  if (report.openFindings.length) {
    out.push(md ? `### Open findings (${report.openFindings.length}) - mismatches waiting for a person to decide` : `Open findings (${report.openFindings.length}) - mismatches waiting for a person to decide`);
    for (const f of report.openFindings) out.push(md ? `- \`${f.id}\` ${f.title}${f.affects.length ? ` (${f.affects.join(', ')})` : ''}` : `  ${f.id} ${f.title}`);
    out.push('');
  }
  if (report.notes.length) {
    out.push(md ? '### What this run could not see' : 'What this run could not see');
    for (const n of report.notes) out.push(md ? `- ${n}` : `  - ${n}`);
    out.push('');
  }
  if (md) {
    out.push('**To refresh** (details: `.aik/docs/refresh.md`):');
    out.push('');
    out.push(`1. On a machine with the code clones, run \`${hint('sync-sources')}\` (brings the sources up to date and lists the pages again).`);
    out.push(viaAik() ? '2. In Cursor chat (not the terminal), type `/aik-refresh`. It re-checks only the pages listed above.' : '2. Ask the agent to run `/aik-refresh` on the pages listed above. It re-checks only those.');
    out.push('3. A teammate reviews the resulting pull request.');
    out.push('');
    out.push('_This weekly check cannot see new code commits or re-exported documents by itself: it only compares what the manifest already records._');
  }
  return out.join('\n');
}

function main() {
  let args;
  try {
    args = parseArgs({ options: { workspace: { type: 'string' }, format: { type: 'string', default: 'text' }, today: { type: 'string' }, help: { type: 'boolean' } }, strict: true });
  } catch (e) {
    console.error(`${e.message}\n\n${USAGE}`);
    process.exit(1);
  }
  if (args.values.help) { console.log(USAGE); return; }
  if (!['text', 'markdown', 'json'].includes(args.values.format)) { console.error('--format must be text, markdown or json'); process.exit(1); }
  if (args.values.today && !/^\d{4}-\d{2}-\d{2}$/.test(args.values.today)) { console.error('--today must be YYYY-MM-DD'); process.exit(1); }
  const ws = resolveWorkspace(args.values.workspace);
  const report = checkStale(ws, { now: args.values.today });
  console.log(render(report, args.values.format));
  process.exit(report.actionable > 0 ? 2 : 0);
}

if (isMain(import.meta.url)) {
  try { main(); } catch (e) { console.error(`error: ${e.message}`); process.exit(1); }
}
