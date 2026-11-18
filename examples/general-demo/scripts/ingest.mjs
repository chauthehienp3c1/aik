#!/usr/bin/env node
// Register a source: run its adapter, write sources/normalized/<id>.md, update the manifest.
// Every adapter has the same contract: markdown + metadata in, a normalized file and a
// manifest entry out. See .aik/adapters/ for what each adapter does and relies on.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadManifest, saveManifest, loadLocal, saveLocal, loadConfig, resolveWorkspace, replaceTopLevelBlock, readYamlFile } from './lib/workspace.mjs';
import { stringify } from './lib/yaml-lite.mjs';
import { git, stripCredentials } from './lib/git.mjs';
import { assertName, safeJoin, writeFileEnsured, today, isMain } from './lib/fs-safe.mjs';
import { normalizedHash } from './lib/citations.mjs';
import { ingestFolder, renderFolderReport } from './lib/folder-ingest.mjs';
import { ingestRepos, renderRepoReport } from './lib/repo-ingest.mjs';
import { noteUnreleased } from './lib/changelog.mjs';
import { scanSources } from './lib/source-scan.mjs';
import { SOURCE_TYPES, IMPLEMENTED_TYPES, TRUST_TIERS, DEFAULT_TRUST } from './lib/constants.mjs';
import { hint, inCursor, cliUsage } from './lib/cli-hint.mjs';
import { lockOrExit } from './lib/workspace-lock.mjs';
import { maybeUpdateCorpusIndex } from './lib/corpus-index.mjs';
import { refreshRepoInventory } from './lib/repo-inventory.mjs';
import { archiveRevision } from './lib/source-history.mjs';

const USAGE = cliUsage(`Usage:
  node scripts/ingest.mjs repo <repo> [<repo> ...] [--id ID]                    code repos: each a local clone or a git URL; the id is the repo's name
  node scripts/ingest.mjs repo <local-clone-path> --url REMOTE [--id ID]        a clone, with the remote it should be recorded under
  node scripts/ingest.mjs repo --url REMOTE [--commit HASH] [--id ID]           reference-only repo entry (nothing is cloned)
  node scripts/ingest.mjs markdown <file.md> [--id ID]
  node scripts/ingest.mjs pdf <file.pdf> [--id ID]                              needs pdftotext (poppler)
  node scripts/ingest.mjs transcript <file.vtt|file.txt> [--id ID] [--date YYYY-MM-DD]
  node scripts/ingest.mjs github-pr <owner/name> [--id ID] [--limit N] [--state merged|open|closed|all] [--since YYYY-MM-DD]   needs gh
  node scripts/ingest.mjs folder [dir] [--trust TIER] [--date YYYY-MM-DD]       every .md/.pdf/.vtt/.txt in a folder (default sources/exports)
  node scripts/ingest.mjs locate <id> <path-to-clone>                           tell this machine where a repo source's clone is (changes nothing else)
  node scripts/ingest.mjs scan [<id> ...]                                       read-only: secret-shaped strings, e-mail addresses and phone numbers in the normalized sources (file:line and kind, never the value); exit 1 on a hit
  node scripts/ingest.mjs url <https://...> [--id ID]                           needs ingest.fetch_urls: true in aik.config.yaml; the page is read as Markdown when started through aik; personal data in it is reported, not refused
  node scripts/ingest.mjs mark <id> --reliability reliable|mixed|stale|unverified [--note TEXT]

Folders, files, web pages and repositories in one command, with Word, Excel, PDF, HTML and zip read as well: aik ingest <item> ... (run through the aik command; aik ingest --help).
Common options: --workspace DIR, --trust ${TRUST_TIERS.join('|')}, --ai-generated, --note TEXT
A URL is cloned once into <aik home>/repos/<workspace>/<id> (never into the workspace; no prompts, no credentials stored); --id is for exactly one repo.
Re-running with an existing id refreshes that source. Each new or refreshed source also gets its line under "## Unreleased" in CHANGELOG.md. Not implemented: confluence, onedrive, rally
(export to sources/exports/ and ingest as markdown or pdf; see .aik/adapters/).`);

const OPTIONS = {
  workspace: { type: 'string' }, id: { type: 'string' }, trust: { type: 'string' }, 'ai-generated': { type: 'boolean' },
  note: { type: 'string' }, url: { type: 'string' }, commit: { type: 'string' }, date: { type: 'string' },
  limit: { type: 'string' }, state: { type: 'string' }, since: { type: 'string' },
  reliability: { type: 'string' }, 'no-index': { type: 'boolean' }, help: { type: 'boolean' },
};

export function slugify(s) {
  return s.toLowerCase().replace(/\.[a-z0-9]{1,5}$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63);
}

function updateConfigSources(ws, entry) {
  const file = path.join(ws, 'aik.config.yaml');
  const text = fs.readFileSync(file, 'utf8');
  const cfg = readYamlFile(file);
  const sources = (cfg.sources ?? []).filter((s) => s.id !== entry.id);
  const declared = { id: entry.id, type: entry.type };
  if (entry.location) declared.location = entry.location;
  sources.push(declared);
  fs.writeFileSync(file, replaceTopLevelBlock(text, 'sources', stringify({ sources })));
}

export async function ingestSource(ws, type, input, opts) {
  if (!SOURCE_TYPES.includes(type)) throw new Error(`Unknown source type "${type}". Types: ${SOURCE_TYPES.join(', ')}`);
  if (!IMPLEMENTED_TYPES.includes(type)) {
    throw new Error(`The ${type} adapter is not implemented in this engine version. Export the content into sources/exports/ and ingest it as markdown or pdf. See .aik/adapters/${type}.md`);
  }
  const trust = opts.trust ?? (opts['ai-generated'] ? 'ai-or-undated' : DEFAULT_TRUST[type]);
  if (!TRUST_TIERS.includes(trust)) throw new Error(`--trust must be one of ${TRUST_TIERS.join(', ')}`);
  let id = assertName(opts.id ?? slugify(path.basename(input ?? opts.url ?? type)), 'source id');

  const cfg = loadConfig(ws, { check: false });
  if (type === 'url' && !cfg.ingest?.fetch_urls) {
    throw new Error('ingest.fetch_urls is false in aik.config.yaml; set it to true or export offline and use aik ingest folder');
  }
  const adapter = await import(`./adapters/${type}.mjs`); // type is validated against a fixed list above
  const res = await adapter.ingest({ input, ...opts, ws, config: cfg });
  if (opts.guard) opts.guard(res.markdown); // lets a caller refuse before anything is written
  const manifest = loadManifest(ws);
  let existing = manifest.sources.find((s) => s.id === id);
  if (existing && existing.type !== type) throw new Error(`Source id "${id}" is already used by a ${existing.type} source; choose another --id`);

  const date = today();
  const m = res.metadata;
  const contentChanged = !existing || existing.content_hash !== m.contentHash;
  let aliasFromMerge = null;
  const sameHashElsewhere = !['repo', 'github-pr'].includes(type)
    ? manifest.sources.find((s) => s.id !== id && s.content_hash === m.contentHash)
    : null;
  if (!existing && sameHashElsewhere) {
    aliasFromMerge = id;
    id = sameHashElsewhere.id;
    existing = sameHashElsewhere;
  }
  if (opts.onlyIfChanged && existing && !contentChanged && existing.trust === trust) {
    // nothing to say about this source: write nothing, so a routine refresh leaves no diff
    return { id, entry: existing, normalized: existing.normalized, notes: [], created: false, changed: false, previousCommit: existing.commit };
  }
  const revisions = [...(existing?.revisions ?? [])];
  if (existing && contentChanged && existing.normalized && fs.existsSync(safeJoin(ws, existing.normalized))) {
    const prevBody = fs.readFileSync(safeJoin(ws, existing.normalized), 'utf8');
    revisions.push(archiveRevision(ws, id, existing.content_hash, existing.normalized, prevBody, existing.fetched ?? date));
  }
  const aliasList = [...new Set([...(existing?.aliases ?? []), ...(aliasFromMerge ? [aliasFromMerge] : []), ...(opts.id && opts.id !== id ? [opts.id] : [])])];
  const entry = {
    id, type, location: m.location, trust,
    ...(m.commit ? { commit: m.commit } : {}),
    fetched: date,
    modified: contentChanged ? (m.modified ?? date) : existing.modified ?? existing.fetched,
    content_hash: m.contentHash,
    normalized: `sources/normalized/${id}.md`,
    canonical_key: m.contentHash,
    ...(revisions.length ? { revisions } : {}),
    ...(aliasFromMerge ? { supersedes: aliasFromMerge } : {}),
    ...(aliasList.length ? { aliases: aliasList } : {}),
    ...(opts['ai-generated'] ? { ai_generated: true } : existing?.ai_generated ? { ai_generated: true } : {}),
    // Code is the reference the other sources are judged against, so a repo gets no reliability verdict.
    ...(type === 'repo' ? {} : { reliability: existing && !contentChanged && existing.reliability ? existing.reliability : 'unverified' }),
    ...(type !== 'repo' && existing && !contentChanged && existing.reliability_note ? { reliability_note: existing.reliability_note } : {}),
    ...(opts.note ? { note: opts.note } : existing?.note ? { note: existing.note } : {}),
    // what was asked of gh, so a later refresh fetches the same thing
    ...(type === 'github-pr' ? { fetch_args: { limit: String(opts.limit ?? 30), state: opts.state ?? 'merged', ...(opts.since ? { since: opts.since } : {}) } } : {}),
    ...(m.source_url ? { source_url: m.source_url, ...(m.etag ? { etag: m.etag } : {}), ...(m.last_modified ? { last_modified: m.last_modified } : {}), last_checked: date } : existing?.source_url ? { source_url: existing.source_url, last_checked: existing.last_checked } : {}),
  };

  const front = {
    source_id: id, type, location: m.location, trust, fetched: date,
    ...(m.commit ? { commit: m.commit } : {}),
    ...(m.meeting_date ? { meeting_date: m.meeting_date } : {}),
    content_hash: m.contentHash,
    adapter: type,
  };
  const out = safeJoin(ws, 'sources', 'normalized', `${id}.md`);
  const normalizedText = `---\n${stringify(front)}---\n\n${res.markdown.replace(/\n*$/, '\n')}`;
  writeFileEnsured(out, normalizedText);
  // Recorded so lint-kb can tell if the normalized file is edited after ingest (quotes are checked against it).
  entry.normalized_hash = normalizedHash(normalizedText);

  manifest.sources = [...manifest.sources.filter((s) => s.id !== id), entry].sort((a, b) => a.id.localeCompare(b.id));
  saveManifest(ws, manifest);
  updateConfigSources(ws, entry);
  // a routine refresh (sync) leaves no trace; ingesting writes its own CHANGELOG line, once
  if (!opts.onlyIfChanged && (!existing || contentChanged)) noteUnreleased(ws, `${existing ? 'Refreshed' : 'Added'} source ${id} (${type})${existing && m.commit ? ` at ${m.commit.slice(0, 7)}` : ''}`);
  const fileBased = ['markdown', 'pdf', 'transcript'].includes(type);
  if (m.localPath || fileBased) {
    // machine-local: lets "sync-sources" find the original again on this machine
    const local = loadLocal(ws);
    if (m.localPath) local.repo_paths[id] = m.localPath;
    if (fileBased) local.export_paths[id] = path.resolve(input);
    saveLocal(ws, local);
  }
  const notes = [...res.notes];
  if (existing && contentChanged && existing.reliability && existing.reliability !== 'unverified') notes.push('source content changed, so its reliability was reset to "unverified": spot-check it again');
  if (type === 'repo') {
    const inv = refreshRepoInventory(ws, id, {
      root: m.localPath ?? null,
      commit: m.commit,
      referenceOnly: !m.localPath,
    });
    if (inv.ok) notes.push(`inventory: ${inv.itemCount} item(s) at ${inv.path}${inv.truncated?.length ? ' (truncated)' : ''}`);
    else notes.push(`inventory: failed (${inv.message})`);
    for (const n of inv.notes ?? []) if (!notes.includes(n)) notes.push(n);
    const withInv = loadManifest(ws).sources.find((s) => s.id === id);
    if (withInv) {
      entry.inventory = withInv.inventory;
      entry.inventory_hash = withInv.inventory_hash;
      entry.inventory_note = withInv.inventory_note;
    }
  }
  return { id, entry, normalized: `sources/normalized/${id}.md`, notes, created: !existing, changed: contentChanged, previousCommit: existing?.commit };
}

function locate(ws, id, dir) {
  const entry = loadManifest(ws).sources.find((s) => s.id === id);
  if (!entry) throw new Error(`No source "${id}" in sources/manifest.yaml`);
  if (entry.type !== 'repo') throw new Error(`"${id}" is a ${entry.type} source, not a code repository`);
  if (!dir) throw new Error(`Give the path of your clone: ${hint('ingest', 'locate <id> <path-to-clone>')}`);
  const abs = path.resolve(dir);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) throw new Error(`${abs} is not a folder`);
  let root;
  try { root = git(['-C', abs, 'rev-parse', '--show-toplevel']).trim(); } catch { throw new Error(`${abs} is not inside a git repository`); }
  const notes = [];
  try {
    const remote = stripCredentials(git(['-C', root, 'remote', 'get-url', 'origin']).trim());
    if (entry.location && !/^\(local only\)/.test(entry.location) && remote !== entry.location) notes.push(`its "origin" is ${remote}, but the manifest says ${entry.location}: make sure this is the right repository`);
  } catch { notes.push('it has no "origin" remote, so it cannot be compared with the manifest'); }
  const local = loadLocal(ws);
  local.repo_paths[id] = root;
  saveLocal(ws, local);
  const inv = refreshRepoInventory(ws, id, { root, commit: entry.commit });
  if (inv.ok) notes.push(`inventory refreshed (${inv.itemCount} item(s))`);
  else notes.push(`inventory refresh failed (${inv.message})`);
  return { root, notes };
}

function mark(ws, id, { reliability, note }) {
  if (!['reliable', 'mixed', 'stale', 'unverified'].includes(reliability ?? '')) throw new Error('--reliability must be reliable, mixed, stale or unverified');
  const manifest = loadManifest(ws);
  const entry = manifest.sources.find((s) => s.id === id);
  if (!entry) throw new Error(`No source "${id}" in sources/manifest.yaml`);
  entry.reliability = reliability;
  if (note) entry.reliability_note = note; else delete entry.reliability_note;
  saveManifest(ws, manifest);
  return entry;
}

async function afterIngest(ws, values) {
  await maybeUpdateCorpusIndex(ws, { noIndex: values['no-index'], notice: (m) => console.error(m) });
}

async function main() {
  let args;
  try { args = parseArgs({ options: OPTIONS, allowPositionals: true, strict: true }); } catch (e) { console.error(`${e.message}\n\n${USAGE}`); process.exit(1); }
  const { values, positionals } = args;
  if (values.help || positionals.length === 0) { console.log(USAGE); return; }
  const [type, input] = positionals;
  const ws = resolveWorkspace(values.workspace);
  if (type !== 'scan') lockOrExit(ws, `ingest ${type}`); // scan only reads
  if (type === 'folder') {
    if (values.trust && !TRUST_TIERS.includes(values.trust)) throw new Error(`--trust must be one of ${TRUST_TIERS.join(', ')}`);
    const dir = input ?? path.join(ws, 'sources', 'exports');
    console.log(`Ingesting ${input ?? 'sources/exports'} ...`);
    const { rows, counts } = await ingestFolder(ws, dir, { ingestSource, trust: values.trust, date: values.date, note: values.note });
    console.log(renderFolderReport(rows, counts));
    if (counts.added + counts.updated) console.log(`\nThe new sources are "unverified". Next: ${inCursor('/aik-ingest')} to spot-check them against the code (/aik-onboard does that as its first stage if you are new). Read each normalized file for private content before committing.`);
    await afterIngest(ws, values);
    return;
  }
  if (type === 'repo' && positionals.length > 1 && !values.url) {
    const { rows, failed } = await ingestRepos(ws, positionals.slice(1), { ingestSource, id: values.id, options: values });
    console.log(renderRepoReport(rows));
    if (rows.some((r) => r.status === 'ingested')) console.log(`\nThe code is the reference the other sources are checked against. Next, in Cursor chat (not the terminal): /aik-ingest for the other kinds of source, or /aik-onboard if you are new.`);
    if (failed) process.exitCode = 1;
    await afterIngest(ws, values);
    return;
  }
  if (type === 'repo' && positionals.length > 2) throw new Error('--url names one remote: give one repo with it');
  if (type === 'scan') {
    const { checked, hits } = scanSources(ws, positionals.slice(1));
    for (const h of hits) console.log(`${h.file}:${h.line}  ${h.what}`);
    const secrets = hits.filter((h) => !h.personal).length;
    const personal = hits.length - secrets;
    console.log(hits.length
      ? `${hits.length} finding(s) in ${new Set(hits.map((h) => h.file)).size} file(s) (values not shown): ${secrets} secret-shaped, ${personal} personal data. A person decides what each one is; remove a real one from the raw export and ingest it again, and never edit a normalized file by hand.`
      : `Nothing found in ${checked.length} normalized source file(s): no secret-shaped strings, e-mail addresses or phone numbers. This looks for common shapes only: read the files too.`);
    if (hits.length) process.exitCode = 1;
    return;
  }
  if (type === 'locate') {
    const r = locate(ws, input, positionals[2]);
    console.log(`Recorded ${r.root} as the clone of "${input}" on this machine (.aik/local.yaml, not committed).`);
    for (const n of r.notes) console.log(`  note: ${n}`);
    return;
  }
  if (type === 'mark') {
    const e = mark(ws, input, { reliability: values.reliability, note: values.note });
    console.log(`Marked ${e.id} as ${e.reliability}.`);
    return;
  }
  const r = await ingestSource(ws, type, input, values);
  console.log(`${r.created ? 'Registered' : 'Refreshed'} source "${r.id}" (${r.entry.type}, trust: ${r.entry.trust}).`);
  console.log(`  normalized: ${r.normalized}`);
  const rel = r.entry.reliability;
  console.log(`  manifest:   sources/manifest.yaml${rel ? ` (reliability: ${rel}${rel === 'unverified' ? ` - spot-check it, then run: ${hint('ingest', `mark ${r.id} --reliability <verdict> --note "<why>"`)}` : ''})` : ''}`);
  for (const n of r.notes) console.log(`  note: ${n}`);
  await afterIngest(ws, values);
}

if (isMain(import.meta.url)) {
  main().catch((e) => { console.error(`error: ${e.message}`); process.exit(1); });
}
