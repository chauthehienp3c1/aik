#!/usr/bin/env node
// Mechanical half of /aik-learn: scope repos, extract Spring facts, join edges, check service pages.
//   node scripts/learn.mjs scope [repo ...] [--json]
//   node scripts/learn.mjs facts <repo> [--json]
//   node scripts/learn.mjs edges [repo ...] [--json]
//   node scripts/learn.mjs check <page-under-kb/> [--json]
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { resolveWorkspace } from './lib/workspace.mjs';
import { cliUsage, hint } from './lib/cli-hint.mjs';
import { isMain } from './lib/fs-safe.mjs';
import { listRepoSources, repoSource, resolveScopeRepos } from './lib/learn-repo.mjs';
import { extractSpringFacts, joinEdges } from './lib/profiles/spring.mjs';
import { buildLearnOutline } from './lib/learn-outline.mjs';
import { checkLearnPageFile } from './lib/learn-check.mjs';

const USAGE = cliUsage(`Usage:
  node scripts/learn.mjs scope [repo ...] [--json] [--workspace DIR]
  node scripts/learn.mjs facts <repo> [--json] [--workspace DIR]
  node scripts/learn.mjs outline <repo> [--json] [--workspace DIR]
  node scripts/learn.mjs edges [repo ...] [--json] [--workspace DIR]
  node scripts/learn.mjs check <kb/page.md> [--json] [--workspace DIR]

scope with no repo names lists every type:repo source in aik.config.yaml / the manifest.
facts reads the local clone via .aik/local.yaml (same as cite.mjs code).
outline groups facts into catch-up page sections (inbound, outbound, schedulers, database erDiagram skeleton, suggested flows).
check validates a kb/ page's grounding, not its structure: footnotes defined, mermaid arrows labelled and backed by a cited who-talks-to-whom row, legend, 12-node cap, sample labels, no secrets or personal data in samples. It requires no particular sections or order.
Exit status: 0 ok, 1 error, 2 (check) one or more problems.`);

export function cmdScope(ws, ids, { json = false } = {}) {
  const { repos, failed } = resolveScopeRepos(ws, ids);
  if (json) console.log(JSON.stringify({ repos }, null, 2));
  else if (!repos.length && !ids?.length) console.log('No type:repo sources are registered.');
  else for (const r of repos) console.log(`${r.id} @ ${r.commit}`);
  return failed ? 1 : 0;
}

export function cmdOutline(ws, id, { json = false } = {}) {
  const r = repoSource(ws, id);
  if (r.error) {
    if (r.error === 'unknown') throw new Error(`no source "${id}" with type repo in sources/manifest.yaml`);
    if (r.error === 'no-clone') throw new Error(`no local clone of "${id}" in .aik/local.yaml; ${r.hint}`);
    throw new Error(`"${id}" is not ready for learn: ${hint('ingest', `repo <url or clone path> --id ${id}`)}`);
  }
  const facts = extractSpringFacts(r.id, r.commit, r.root);
  const outline = buildLearnOutline(r.id, r.commit, facts, { stack: 'spring' });
  const out = { repo: r.id, commit: r.commit, profile: 'spring', outline };
  if (json) console.log(JSON.stringify(out, null, 2));
  else console.log(JSON.stringify(out));
  return 0;
}

export function cmdFacts(ws, id, { json = false } = {}) {
  const r = repoSource(ws, id);
  if (r.error) {
    if (r.error === 'unknown') throw new Error(`no source "${id}" with type repo in sources/manifest.yaml`);
    if (r.error === 'no-clone') throw new Error(`no local clone of "${id}" in .aik/local.yaml; ${r.hint}`);
    throw new Error(`"${id}" is not ready for learn: ${hint('ingest', `repo <url or clone path> --id ${id}`)}`);
  }
  const facts = extractSpringFacts(r.id, r.commit, r.root);
  const out = { repo: r.id, commit: r.commit, profile: 'spring', facts };
  if (json) console.log(JSON.stringify(out, null, 2));
  else console.log(JSON.stringify(out));
  return 0;
}

export function cmdEdges(ws, ids, { json = false } = {}) {
  const { repos, failed } = resolveScopeRepos(ws, ids?.length ? ids : listRepoSources(ws).map((s) => s.id));
  if (failed) return 1;
  const allFacts = [];
  for (const row of repos) {
    const r = repoSource(ws, row.id);
    allFacts.push(...extractSpringFacts(r.id, r.commit, r.root));
  }
  const edges = joinEdges(allFacts, repos.map((r) => r.id));
  const out = { repos: repos.map((r) => r.id), edges };
  if (json) console.log(JSON.stringify(out, null, 2));
  else console.log(JSON.stringify(out));
  return 0;
}

export function cmdCheck(ws, rel, { json = false } = {}) {
  const page = rel.replace(/\\/g, '/');
  if (!page.startsWith('kb/') || !page.endsWith('.md')) throw new Error('check takes a kb/ page path, e.g. kb/system/service-map.md');
  const { problems } = checkLearnPageFile(ws, page);
  if (json) console.log(JSON.stringify({ page, problems }, null, 2));
  else for (const p of problems) console.log(`${page}:${p.line}: ${p.message}`);
  return problems.length ? 2 : 0;
}

function main() {
  let args;
  try {
    args = parseArgs({ options: { workspace: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean' } }, allowPositionals: true, strict: true });
  } catch (e) {
    console.error(`${e.message}\n\n${USAGE}`);
    process.exit(1);
  }
  if (args.values.help) { console.log(USAGE); return; }
  const [cmd, ...pos] = args.positionals;
  if (!cmd) { console.log(USAGE); process.exit(1); }
  const ws = resolveWorkspace(args.values.workspace);
  const json = Boolean(args.values.json);
  let code = 0;
  switch (cmd) {
    case 'scope':
      code = cmdScope(ws, pos, { json });
      break;
    case 'facts':
      if (pos.length !== 1) throw new Error('facts takes exactly one repo id');
      code = cmdFacts(ws, pos[0], { json });
      break;
    case 'outline':
      if (pos.length !== 1) throw new Error('outline takes exactly one repo id');
      code = cmdOutline(ws, pos[0], { json });
      break;
    case 'edges':
      code = cmdEdges(ws, pos, { json });
      break;
    case 'check':
      if (pos.length !== 1) throw new Error('check takes one kb/ page path');
      code = cmdCheck(ws, pos[0], { json });
      break;
    default:
      throw new Error(`unknown command "${cmd}"\n\n${USAGE}`);
  }
  process.exitCode = code;
}

if (isMain(import.meta.url)) {
  try { main(); } catch (e) { console.error(`error: ${e.message}`); process.exitCode = 1; }
}