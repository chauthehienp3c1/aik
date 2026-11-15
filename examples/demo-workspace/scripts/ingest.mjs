#!/usr/bin/env node
// Register a source: run its adapter, write sources/normalized/<id>.md, update the manifest.
// Every adapter has the same contract: markdown + metadata in, a normalized file and a
// manifest entry out. See .atlas/adapters/ for what each adapter does and relies on.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadManifest, saveManifest, loadLocal, saveLocal, resolveWorkspace, replaceTopLevelBlock, readYamlFile } from './lib/workspace.mjs';
import { stringify } from './lib/yaml-lite.mjs';
import { assertName, safeJoin, writeFileEnsured, today, isMain } from './lib/fs-safe.mjs';
import { normalizedHash } from './lib/citations.mjs';
import { SOURCE_TYPES, IMPLEMENTED_TYPES, TRUST_TIERS, DEFAULT_TRUST } from './lib/constants.mjs';

const USAGE = `Usage:
  node scripts/ingest.mjs repo <local-clone-path> [--id ID] [--url REMOTE]      code repo (referenced, never copied)
  node scripts/ingest.mjs repo --url REMOTE [--commit HASH] [--id ID]           reference-only repo entry
  node scripts/ingest.mjs markdown <file.md> [--id ID]
  node scripts/ingest.mjs pdf <file.pdf> [--id ID]                              needs pdftotext (poppler)
  node scripts/ingest.mjs transcript <file.vtt|file.txt> [--id ID] [--date YYYY-MM-DD]
  node scripts/ingest.mjs github-pr <owner/name> [--id ID] [--limit N] [--state merged|open|closed|all] [--since YYYY-MM-DD]   needs gh
  node scripts/ingest.mjs mark <id> --reliability reliable|mixed|stale|unverified [--note TEXT]

Common options: --workspace DIR, --trust ${TRUST_TIERS.join('|')}, --ai-generated, --note TEXT
Re-running with an existing id refreshes that source. Not implemented: confluence, onedrive, rally
(export to sources/exports/ and ingest as markdown or pdf; see .atlas/adapters/).`;

const OPTIONS = {
  workspace: { type: 'string' }, id: { type: 'string' }, trust: { type: 'string' }, 'ai-generated': { type: 'boolean' },
  note: { type: 'string' }, url: { type: 'string' }, commit: { type: 'string' }, date: { type: 'string' },
  limit: { type: 'string' }, state: { type: 'string' }, since: { type: 'string' },
  reliability: { type: 'string' }, help: { type: 'boolean' },
};

function slugify(s) {
  return s.toLowerCase().replace(/\.[a-z0-9]{1,5}$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63);
}

function updateConfigSources(ws, entry) {
  const file = path.join(ws, 'atlas.config.yaml');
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
    throw new Error(`The ${type} adapter is not implemented in this engine version. Export the content into sources/exports/ and ingest it as markdown or pdf. See .atlas/adapters/${type}.md`);
  }
  const trust = opts.trust ?? (opts['ai-generated'] ? 'ai-or-undated' : DEFAULT_TRUST[type]);
  if (!TRUST_TIERS.includes(trust)) throw new Error(`--trust must be one of ${TRUST_TIERS.join(', ')}`);
  const id = assertName(opts.id ?? slugify(path.basename(input ?? opts.url ?? type)), 'source id');

  const adapter = await import(`./adapters/${type}.mjs`); // type is validated against a fixed list above
  const res = await adapter.ingest({ input, ...opts });
  const manifest = loadManifest(ws);
  const existing = manifest.sources.find((s) => s.id === id);
  if (existing && existing.type !== type) throw new Error(`Source id "${id}" is already used by a ${existing.type} source; choose another --id`);

  const date = today();
  const m = res.metadata;
  const contentChanged = !existing || existing.content_hash !== m.contentHash;
  const entry = {
    id, type, location: m.location, trust,
    ...(m.commit ? { commit: m.commit } : {}),
    fetched: date,
    modified: contentChanged ? (m.modified ?? date) : existing.modified ?? existing.fetched,
    content_hash: m.contentHash,
    normalized: `sources/normalized/${id}.md`,
    ...(opts['ai-generated'] ? { ai_generated: true } : existing?.ai_generated ? { ai_generated: true } : {}),
    // Code is the reference the other sources are judged against, so a repo gets no reliability verdict.
    ...(type === 'repo' ? {} : { reliability: existing && !contentChanged && existing.reliability ? existing.reliability : 'unverified' }),
    ...(type !== 'repo' && existing && !contentChanged && existing.reliability_note ? { reliability_note: existing.reliability_note } : {}),
    ...(opts.note ? { note: opts.note } : existing?.note ? { note: existing.note } : {}),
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
  if (m.localPath) {
    const local = loadLocal(ws);
    local.repo_paths[id] = m.localPath;
    saveLocal(ws, local);
  }
  const notes = [...res.notes];
  if (existing && contentChanged && existing.reliability && existing.reliability !== 'unverified') notes.push('source content changed, so its reliability was reset to "unverified": spot-check it again');
  return { id, entry, normalized: `sources/normalized/${id}.md`, notes, created: !existing };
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

async function main() {
  let args;
  try { args = parseArgs({ options: OPTIONS, allowPositionals: true, strict: true }); } catch (e) { console.error(`${e.message}\n\n${USAGE}`); process.exit(1); }
  const { values, positionals } = args;
  if (values.help || positionals.length === 0) { console.log(USAGE); return; }
  const [type, input] = positionals;
  const ws = resolveWorkspace(values.workspace);
  if (type === 'mark') {
    const e = mark(ws, input, { reliability: values.reliability, note: values.note });
    console.log(`Marked ${e.id} as ${e.reliability}.`);
    return;
  }
  const r = await ingestSource(ws, type, input, values);
  console.log(`${r.created ? 'Registered' : 'Refreshed'} source "${r.id}" (${r.entry.type}, trust: ${r.entry.trust}).`);
  console.log(`  normalized: ${r.normalized}`);
  const rel = r.entry.reliability;
  console.log(`  manifest:   sources/manifest.yaml${rel ? ` (reliability: ${rel}${rel === 'unverified' ? ' - spot-check it, then run: node scripts/ingest.mjs mark ' + r.id + ' --reliability <verdict> --note "<why>"' : ''})` : ''}`);
  for (const n of r.notes) console.log(`  note: ${n}`);
}

if (isMain(import.meta.url)) {
  main().catch((e) => { console.error(`error: ${e.message}`); process.exit(1); });
}
