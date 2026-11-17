#!/usr/bin/env node
// Where this workspace stands, and the one next thing to do. Reads only; changes nothing and runs no model.
// Everything it says is counted from files: the manifest, sources/exports/, kb/, findings/ and the freshness check.
// It does not judge whether a page is right (nothing here can); it says how much exists and how far it has been checked.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadConfig, loadManifest, loadLocal, resolveWorkspace } from './lib/workspace.mjs';
import { listPages, isPlaceholder, isGenerated } from './lib/kb.mjs';
import { reviewState } from './lib/status.mjs';
import { walk, isMain } from './lib/fs-safe.mjs';
import { checkStale } from './check-stale.mjs';
import { hint, inCursor, viaAik, cliUsage } from './lib/cli-hint.mjs';
import { loadExploreQuietly, summarize } from './lib/explore-state.mjs';
import { describeAdapters, providerLabel } from './lib/adapters.mjs';
import { coverageSummaryLine } from './lib/kb-coverage.mjs';
import { inventoryTruncationWarnings } from './lib/repo-inventory.mjs';
import {
  kbSectionGaps, formatKbSectionGaps, serviceFlowLinkGaps, formatServiceFlowGaps,
} from './lib/kb-sections.mjs';

const USAGE = cliUsage(`Usage: node scripts/status.mjs [--workspace <dir>]

Prints what this workspace holds (sources, pages, open findings, what has gone stale) and the single next thing to do.
Read-only. Exit status: 0 always, unless the workspace cannot be read (1).`);

const EXPORT_EXT = new Set(['.md', '.markdown', '.pdf', '.vtt', '.txt']); // what `ingest folder` reads

/** Files in sources/exports/ that `ingest folder` would read and that no registered source accounts for (matched by file name). */
function pendingExports(ws, manifest) {
  const dir = path.join(ws, 'sources', 'exports');
  if (!fs.existsSync(dir)) return [];
  const known = new Set(manifest.sources.map((s) => s.location).filter(Boolean));
  return walk(dir)
    .filter((rel) => !rel.split('/').some((seg) => seg.startsWith('.')))
    .filter((rel) => EXPORT_EXT.has(path.extname(rel).toLowerCase()))
    .filter((rel) => !known.has(path.basename(rel)));
}

export function workspaceStatus(ws) {
  const config = loadConfig(ws);
  const manifest = loadManifest(ws);
  const local = loadLocal(ws);

  const byType = {};
  for (const s of manifest.sources) byType[s.type] = (byType[s.type] ?? 0) + 1;
  const repos = manifest.sources.filter((s) => s.type === 'repo');
  const noClone = repos.filter((s) => { const p = local.repo_paths[s.id]; return !p || !fs.existsSync(p); }).map((s) => s.id);
  const pending = pendingExports(ws, manifest);

  let written = 0;
  let generated = 0;
  let placeholders = 0;
  let reviewed = 0;
  let orientationPlaceholder = false;
  for (const p of listPages(ws)) {
    if (p.error || !p.data) continue;
    if (isPlaceholder(p)) { placeholders++; if (p.rel === 'kb/orientation.md') orientationPlaceholder = true; continue; }
    if (isGenerated(p)) { generated++; continue; }
    written++;
    if (reviewState(p.data, p.body).human === 'current') reviewed++;
  }

  // Which providers bring sources in, if anyone chose one; and providers that already exist here but nobody chose. A nudge only: nothing switches by itself.
  const found = describeAdapters(ws);
  const adapters = {
    active: found.rows.filter((r) => r.provider.kind !== 'manual' && r.origin !== 'default').map((r) => ({ key: r.key, provider: providerLabel(r.provider), origin: r.origin, level: r.status.level })),
    nudges: found.nudges,
  };

  const stateOfExplore = loadExploreQuietly(ws);
  const explore = stateOfExplore ? summarize(stateOfExplore) : null;
  const stale = checkStale(ws);
  const outOfDate = stale.summary.stale + stale.summary.possibly + stale.summary.unknown + stale.summary.aging;
  const open = stale.openFindings.length;
  const roles = fs.existsSync(path.join(ws, 'roles')) ? fs.readdirSync(path.join(ws, 'roles')).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)).sort() : [];

  let next;
  if (manifest.sources.length === 0 && pending.length === 0) {
    next = { here: 'Nothing has been brought in yet.', do: hint('ingest', 'repo <clone path or git URL> [<another> ...]'), then: `Documents, exports and transcripts: put them in one folder (sources/exports/ if you like), then run: ${hint('ingest', 'folder [<folder>]')}` };
  } else if (pending.length) {
    next = { here: `${pending.length} file${pending.length === 1 ? '' : 's'} in sources/exports/ ${pending.length === 1 ? 'has' : 'have'} not been imported.`, do: hint('ingest', 'folder'), then: 'Its report names anything it skipped or refused, and why.' };
  } else if (noClone.length) {
    next = { here: `The code (${noClone.join(', ')}) is registered, but this machine does not know where your clone is.`, do: hint('ingest', `locate ${noClone[0]} <path to your clone>`), then: 'Without the clone, code citations cannot be opened, so pages cannot be checked against it.' };
  } else if (written === 0 || orientationPlaceholder) {
    next = { here: written === 0 ? 'Material is in, but no knowledge-base page has been written yet.' : 'The orientation page is still a placeholder.', cursor: '/aik-onboard', then: 'It asks for your role, then writes the orientation, glossary, system map and your reading path from the registered sources.' };
  } else if (outOfDate) {
    next = { here: `${outOfDate} page${outOfDate === 1 ? '' : 's'} may be out of date.`, do: hint('sync-sources'), then: `Then, ${inCursor('/aik-refresh')}: it re-checks only those pages.` };
  } else if (!explore || explore.total === 0 || explore.planned > 0) {
    // Sources are in, an orientation exists and nothing is stale: the newcomer's next problem is not knowing what to ask.
    next = explore?.planned > 0
      ? { here: `You are partway through /aik-explore: ${explore.covered + explore.unanswered + explore.skipped} of ${explore.total} questions dealt with.`, cursor: '/aik-explore', then: 'It picks up where you left off.' }
      : { here: 'Pages exist and nothing is out of date.', cursor: '/aik-explore', then: `Not sure what to ask? It plays a curious newcomer in your role, proposes the questions this system raises and answers them from the sources, citing each. Or ${roles.length ? 'read roles/<your role>.md, or ' : ''}ask one thing: /aik-ask.` };
  } else {
    next = { here: 'Pages exist and nothing is out of date.', do: roles.length ? `open roles/<your role>.md (${roles.join(', ')}) and read it top to bottom` : 'read kb/orientation.md', then: `${placeholders ? `${placeholders} page${placeholders === 1 ? ' is' : 's are'} still placeholders (a reading path links to them): ${inCursor('/aik-onboard')}, then "continue", writes the next stage. ` : ''}Ask anything: ${inCursor('/aik-ask')} and your question.` };
  }
  if (open && !next.also) next.also = `${open} place${open === 1 ? '' : 's'} where two documents or a document and the code disagree: ${hint('findings', 'list')}`;

  const coverage = coverageSummaryLine(ws);
  const inventoryTruncated = inventoryTruncationWarnings(ws);
  const kbGaps = kbSectionGaps(ws);
  const flowGaps = serviceFlowLinkGaps(ws);

  return {
    workspace: config.workspace, team: config.team, engine: config.engine_version,
    sources: { total: manifest.sources.length, byType, noClone, pendingExports: pending.length },
    pages: { written, placeholders, generated, reviewed },
    outOfDate, openFindings: open, explore, adapters, next, coverage, inventoryTruncated,
    kbGaps, flowGaps,
  };
}

export function renderStatus(s) {
  const types = Object.entries(s.sources.byType).map(([t, n]) => `${n} ${t}`).join(', ');
  const L = [];
  L.push(`${s.workspace} (${s.team})   engine ${s.engine}`);
  L.push('');
  L.push(`  Sources      ${s.sources.total}${types ? ` (${types})` : ''}`);
  L.push(`  Pages        ${s.pages.written} written, ${s.pages.placeholders} still placeholders${s.pages.generated ? `, ${s.pages.generated} generated` : ''}; ${s.pages.reviewed} of ${s.pages.written} confirmed by a person`);
  L.push(`  Out of date  ${s.outOfDate} page${s.outOfDate === 1 ? '' : 's'}`);
  L.push(`  Findings     ${s.openFindings} open (documents and code that disagree)`);
  if (s.explore?.total) L.push(`  Explore      ${s.explore.covered + s.explore.unanswered + s.explore.skipped} of ${s.explore.total} questions dealt with (yours, not shared)`);
  if (s.coverage) L.push(`  Coverage     ${s.coverage.replace(/^KB coverage: /, '')}`);
  if (s.inventoryTruncated?.length) {
    L.push(`  Inventory    WARNING: ${s.inventoryTruncated.length} repo(s) hit extraction caps (truncated) — run aik coverage`);
  }
  if (s.adapters.active.length) L.push(`  Adapters     ${s.adapters.active.map((a) => `${a.key}: ${a.provider} (${a.origin}${a.level === 'warn' ? ', needs attention' : a.level === 'todo' ? ', TODO' : ''})`).join('; ')}; ${hint('adapters')} for details`);
  if (s.kbGaps?.length) {
    L.push('');
    L.push(...formatKbSectionGaps(s.kbGaps, { prefix: 'KB gaps (no filled pages yet)' }));
  }
  if (s.flowGaps?.length) {
    L.push('');
    L.push(...formatServiceFlowGaps(s.flowGaps));
  }
  L.push('');
  L.push(`You are here: ${s.next.here}`);
  L.push(s.next.cursor ? `Next, in Cursor chat (not the terminal): ${s.next.cursor}` : `Next: ${s.next.do}`);
  if (s.next.then) L.push(`  ${s.next.then}`);
  if (s.next.also) L.push(`Also: ${s.next.also}`);
  for (const n of s.adapters.nudges.slice(0, 2)) L.push(`Tip: ${n.kind === 'mcp' ? 'an MCP server' : 'a skill'} "${n.name}" (${n.where}) could bring ${n.key} in automatically. To use it: ${n.command} (nothing changes unless you run that)`);
  return L.join('\n');
}

function main() {
  let args;
  try { args = parseArgs({ options: { workspace: { type: 'string' }, help: { type: 'boolean' } }, strict: true }); } catch (e) { console.error(`${e.message}\n\n${USAGE}`); process.exit(1); }
  if (args.values.help) { console.log(USAGE); return; }
  console.log(renderStatus(workspaceStatus(resolveWorkspace(args.values.workspace))));
}

if (isMain(import.meta.url)) {
  try { main(); } catch (e) { console.error(`error: ${e.message}`); process.exit(1); }
}
