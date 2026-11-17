#!/usr/bin/env node
// Bring every source in the manifest up to date where this machine can do it on its own, say
// plainly what it could not do, then show which pages that leaves out of date.
//
//   code repo     fetch + fast-forward pull on clean clones (skip when dirty or unsafe); else record only with --no-pull
//   pull requests fetch them again with the same settings (needs gh, read-only)
//   exported file re-ingest it if the file on disk changed
//   Confluence, OneDrive, recordings   cannot be fetched from here: they have to be exported again
//
// Registered clones are pulled only when the working tree is clean, you are on a branch with an
// upstream, and the branch is not ahead of or diverged from that upstream. Otherwise it warns and
// skips that repo (no pull, no snapshot refresh). Ends with the freshness report; the pages it
// lists are what /aik-refresh then re-checks. Pages whose sources did not change are not touched.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadManifest, loadLocal, resolveWorkspace } from './lib/workspace.mjs';
import { walk, sha256File, today, isMain } from './lib/fs-safe.mjs';
import { git } from './lib/git.mjs';
import { splitFrontmatter } from './lib/frontmatter.mjs';
import { checkStale, render } from './check-stale.mjs';
import { ingestSource } from './ingest.mjs';
import { SKIP_ADVICE } from './lib/folder-ingest.mjs';
import { hint, inCursor, cliUsage } from './lib/cli-hint.mjs';
import { lockOrExit } from './lib/workspace-lock.mjs';
import { maybeUpdateCorpusIndex } from './lib/corpus-index.mjs';
import { refreshRepoInventory, inventoryNeedsRefresh } from './lib/repo-inventory.mjs';

const USAGE = cliUsage(`Usage: node scripts/sync-sources.mjs [--workspace <dir>] [--no-pull] [--pull]

Brings each source in sources/manifest.yaml up to date where it can, then prints the freshness report.
  By default registered code clones are fetched and pulled (fast-forward only) when the clone is clean and safe.
  --no-pull   record each clone's commit without fetching or pulling
  --pull      accepted for compatibility (pull is already the default)

Exit status: 0 nothing needs attention, 2 pages (or findings) need attention, 1 error.`);

const short = (c) => (c ? c.slice(0, 7) : '?');

function findExport(ws, local, src) {
  const known = local.export_paths[src.id];
  if (known && fs.existsSync(known)) return known;
  const dir = path.join(ws, 'sources', 'exports');
  const hits = walk(dir).filter((r) => path.basename(r) === src.location);
  return hits.length === 1 ? path.join(dir, hits[0]) : null;
}

/** @returns {{ ok: true } | { ok: false, reason: string, paths?: string[], more?: number }} */
function assessCloneBeforePull(clone) {
  const lines = git(['-C', clone, 'status', '--porcelain']).trim();
  if (lines) {
    const all = lines.split('\n');
    const paths = all.slice(0, 10).map((line) => {
      const rest = line.slice(3).trim();
      return rest.includes(' -> ') ? rest.split(' -> ').pop() : rest;
    });
    return { ok: false, reason: 'uncommitted or untracked changes in the clone', paths, more: Math.max(0, all.length - 10) };
  }
  const branch = git(['-C', clone, 'rev-parse', '--abbrev-ref', 'HEAD']).trim();
  if (branch === 'HEAD') return { ok: false, reason: 'detached HEAD (not on a branch)' };
  try {
    git(['-C', clone, 'rev-parse', '--abbrev-ref', '@{u}']).trim();
  } catch {
    return { ok: false, reason: `branch "${branch}" has no upstream` };
  }
  let ahead = 0;
  let behind = 0;
  try {
    ahead = Number(git(['-C', clone, 'rev-list', '--count', '@{u}..HEAD']).trim());
    behind = Number(git(['-C', clone, 'rev-list', '--count', 'HEAD..@{u}']).trim());
  } catch { /* treat as safe if counts unavailable */ }
  if (ahead > 0 && behind > 0) {
    return { ok: false, reason: `branch has diverged from its upstream (${ahead} local, ${behind} remote commit(s) not merged)` };
  }
  if (ahead > 0) {
    return { ok: false, reason: `unpushed local commit(s) (${ahead} ahead of upstream)` };
  }
  return { ok: true };
}

function formatPullSkipWarning(id, assess) {
  let w = `warning: ${id}: pull skipped — ${assess.reason}`;
  if (assess.paths?.length) {
    w += `: ${assess.paths.join(', ')}`;
    if (assess.more) w += ` (+${assess.more} more)`;
  }
  return w;
}

async function syncOne(ws, local, src, { pull, warn }) {
  const base = { id: src.id, type: src.type };
  if (src.type === 'repo') {
    const clone = local.repo_paths[src.id];
    if (!clone || !fs.existsSync(clone)) {
      return { ...base, result: 'cannot', msg: `no clone of this repo on this machine. Register one: ${hint('ingest', `repo <path-to-clone> --id ${src.id}`)}` };
    }
    const notes = [];
    if (!pull) {
      notes.push('the clone was not pulled (--no-pull)');
    } else {
      const assess = assessCloneBeforePull(clone);
      if (!assess.ok) {
        const line = formatPullSkipWarning(src.id, assess);
        warn(line);
        notes.push(assess.reason);
        if (assess.paths?.length) {
          notes.push(`changed paths: ${assess.paths.join(', ')}${assess.more ? ` (+${assess.more} more)` : ''}`);
        }
        return { ...base, result: 'skipped', msg: 'pull skipped; snapshot not refreshed', notes };
      }
      try {
        git(['-C', clone, 'fetch'], { timeout: 180000 });
        git(['-C', clone, 'pull', '--ff-only'], { timeout: 180000 });
        notes.push('fetched and pulled (fast-forward only)');
      } catch (e) {
        const reason = e.message.split('\n')[0].slice(0, 160);
        const line = `warning: ${src.id}: pull skipped — ${reason}`;
        warn(line);
        notes.push(`pull failed (${reason})`);
        return { ...base, result: 'skipped', msg: 'pull skipped; snapshot not refreshed', notes };
      }
    }
    let head;
    try { head = git(['-C', clone, 'rev-parse', 'HEAD']).trim(); } catch (e) { return { ...base, result: 'cannot', msg: `${clone} is not a readable git clone (${e.message.split('\n')[0]})` }; }
    if (head === src.commit) {
      const unchangedNotes = [...notes];
      if (inventoryNeedsRefresh(ws, src, { hasClone: true })) {
        const inv = refreshRepoInventory(ws, src.id, { root: clone, commit: head });
        if (inv.ok) unchangedNotes.push(`inventory: ${inv.skippedWrite ? 'unchanged' : 'refreshed'} (${inv.itemCount} item(s))`);
        else unchangedNotes.push(`inventory: failed (${inv.message})`);
      }
      return { ...base, result: 'unchanged', msg: `still at ${short(head)}`, notes: unchangedNotes };
    }
    let count = '';
    try { count = ` (${git(['-C', clone, 'rev-list', '--count', `${src.commit}..${head}`]).trim()} commit(s))`; } catch { /* old commit not in this clone */ }
    const remoteLooksLocal = /^\(local only\)/.test(src.location ?? '');
    const r = await ingestSource(ws, 'repo', clone, { id: src.id, trust: src.trust, ...(remoteLooksLocal || !src.location ? {} : { url: src.location }) });
    return { ...base, result: 'updated', msg: `${short(src.commit)} -> ${short(r.entry.commit)}${count}`, notes: [...notes, ...r.notes] };
  }

  if (src.type === 'github-pr') {
    const a = src.fetch_args;
    const owner = String(src.location ?? '').replace(/^github\.com\//, '');
    try {
      const r = await ingestSource(ws, 'github-pr', owner, {
        id: src.id, trust: src.trust, onlyIfChanged: true,
        limit: a?.limit ?? '30', state: a?.state ?? 'merged', ...(a?.since ? { since: a.since } : {}),
      });
      const notes = a ? [] : ['fetched with the defaults (30 merged PRs): this source was registered before its settings were recorded'];
      return { ...base, result: r.changed ? 'updated' : 'unchanged', msg: r.changed ? 're-fetched, content changed' : 'same pull requests', notes: [...notes, ...r.notes] };
    } catch (e) {
      return { ...base, result: 'cannot', msg: `could not fetch (${e.message.split('\n')[0].slice(0, 160)}). Needs the GitHub CLI (gh) logged in with read access` };
    }
  }

  if (src.type === 'url') {
    try {
      const r = await ingestSource(ws, 'url', src.source_url ?? src.location, { id: src.id, trust: src.trust, onlyIfChanged: true });
      return { ...base, result: r.changed ? 'updated' : 'unchanged', msg: r.changed ? 're-fetched URL, content changed' : 'URL unchanged', notes: r.notes };
    } catch (e) {
      return { ...base, result: 'cannot', msg: `could not re-fetch URL (${e.message.split('\n')[0].slice(0, 160)})` };
    }
  }

  if (['markdown', 'pdf', 'transcript'].includes(src.type)) {
    const file = findExport(ws, local, src);
    const where = src.note ? `: ${src.note}` : '';
    if (!file) {
      return { ...base, result: 'cannot', msg: `the original file is not on this machine. Export it again${where}, save it in sources/exports/ under the same name (${src.location}), then run: ${hint('ingest', 'folder')}` };
    }
    if (sha256File(file) === src.content_hash) {
      return { ...base, result: 'unchanged', msg: `${path.basename(file)} is the same file as before`, notes: src.note ? ['if the original changed since, export it again first: this command only sees the saved file'] : [] };
    }
    let date;
    if (src.type === 'transcript') {
      try { date = splitFrontmatter(fs.readFileSync(path.join(ws, src.normalized), 'utf8')).data?.meeting_date; } catch { /* no recorded date */ }
    }
    const r = await ingestSource(ws, src.type, file, {
      id: src.id, trust: src.trust, ...(src.ai_generated ? { 'ai-generated': true } : {}), ...(date ? { date: String(date) } : {}),
    });
    return { ...base, result: 'updated', msg: `${path.basename(file)} changed; re-ingested`, notes: r.notes };
  }

  return { ...base, result: 'cannot', msg: `${src.type} sources cannot be fetched from here. Export the content again into sources/exports/ and run: ${hint('ingest', 'folder')}` };
}

export async function syncSources(ws, { pull = true } = {}) {
  const manifest = loadManifest(ws);
  const local = loadLocal(ws);
  const rows = [];
  const warnings = [];
  const warn = (line) => warnings.push(line);
  for (const src of manifest.sources) rows.push(await syncOne(ws, local, src, { pull, warn }));
  // exported files nobody has ingested yet
  const known = new Set([...Object.values(local.export_paths).map((p) => path.resolve(p)), ...manifest.sources.map((s) => s.location)]);
  const exportsDir = path.join(ws, 'sources', 'exports');
  const fresh = walk(exportsDir).filter((r) => !path.basename(r).startsWith('.') && !known.has(path.resolve(exportsDir, r)) && !known.has(path.basename(r)));
  return { rows, fresh, warnings };
}

export function renderSync(rows, fresh, { pull }) {
  const out = [];
  const w = Math.max(8, ...rows.map((r) => r.id.length));
  for (const r of rows) {
    out.push(`  ${r.result.padEnd(9)} ${r.id.padEnd(w)}  ${r.type}: ${r.msg}`);
    for (const n of r.notes ?? []) out.push(`  ${' '.repeat(9)} ${' '.repeat(w)}  - ${n}`);
  }
  if (!rows.length) out.push('  (no sources registered yet: see "Add your sources" in the README)');
  const skipped = rows.filter((r) => r.result === 'skipped').length;
  if (skipped) out.push('', `  ${skipped} code repo(s) skipped (pull not run or snapshot not refreshed).`);
  const list = (a) => `${a.slice(0, 3).join(', ')}${a.length > 3 ? ', ...' : ''}`;
  const unreadable = fresh.filter((r) => SKIP_ADVICE[path.extname(r).toLowerCase()]);
  const ingestable = fresh.filter((r) => !unreadable.includes(r));
  if (ingestable.length) out.push('', `  ${ingestable.length} new file(s) in sources/exports/ are not ingested yet (${list(ingestable)}): run  ${hint('ingest', 'folder')}`);
  if (unreadable.length) out.push('', `  ${unreadable.length} file(s) in sources/exports/ cannot be read as they are (${list(unreadable)}). Nothing to do here unless you convert them first; "${hint('ingest', 'folder')}" says how.`);
  return out.join('\n');
}

async function main() {
  let args;
  try {
    args = parseArgs({
      options: {
        workspace: { type: 'string' },
        pull: { type: 'boolean' },
        'no-pull': { type: 'boolean' },
        'no-index': { type: 'boolean' },
        today: { type: 'string' },
        help: { type: 'boolean' },
      },
      strict: true,
    });
  } catch (e) { console.error(`${e.message}\n\n${USAGE}`); process.exit(1); }
  if (args.values.help) { console.log(USAGE); return; }
  const ws = resolveWorkspace(args.values.workspace);
  lockOrExit(ws, 'sync-sources');
  const pull = args.values['no-pull'] ? false : true;

  console.log(`Step 1 of 2: bring the sources up to date. ${pull ? 'Registered clones are fetched and pulled when clean (fast-forward only).' : 'Your code repositories are only read: nothing is fetched or pulled (--no-pull).'}`);
  const { rows, fresh, warnings } = await syncSources(ws, { pull });
  for (const line of warnings) console.warn(line);
  console.log(renderSync(rows, fresh, { pull }));
  const cannot = rows.filter((r) => r.result === 'cannot').length;
  if (cannot) console.log(`\n${cannot} source(s) could not be refreshed from here. Confluence and OneDrive content is only ever as new as the last export you saved.`);

  console.log('\nStep 2 of 2: which pages does that leave out of date?\n');
  const report = checkStale(ws, { now: args.values.today ?? today() });
  console.log(render(report, 'text'));
  const filled = report.results.filter((r) => r.status !== 'placeholder').length;
  const flagged = report.results.filter((r) => ['stale', 'possibly', 'unknown', 'aging', 'unchecked'].includes(r.status)).length;
  console.log(`${flagged} of ${filled} filled-in page(s) need re-checking. Only those are re-checked; the other ${filled - flagged} cite nothing that changed and are left alone.`);
  if (report.actionable > 0) {
    console.log(`\nNext: 1. ${inCursor('/aik-refresh')} (it re-checks just the pages above)   2. a teammate reviews the pull request.`);
    console.log('(Exit status 2 here means there is something to do. It is not an error.)');
  } else {
    console.log('\nNothing to refresh.');
  }
  await maybeUpdateCorpusIndex(ws, { noIndex: args.values['no-index'], notice: (m) => console.error(m) });
  process.exit(report.actionable > 0 ? 2 : 0);
}

if (isMain(import.meta.url)) {
  main().catch((e) => { console.error(`error: ${e.message}`); process.exit(1); });
}