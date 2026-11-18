// Schema 4: migration, discover, revisions, url ingest, kb-template helpers, adapter policy.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { aik, tmp, write, readFile, node, script } from './helpers.mjs';
import { engineSchemaVersion } from '../engine/scripts/lib/workspace.mjs';
import { discoverRepos, writeDiscover, applyDiscoverSkill } from '../engine/scripts/lib/adapter-discover.mjs';
import { entryRequired, isCiEnv, resolveAdapter, adapterFindings } from '../engine/scripts/lib/adapters.mjs';
import { setAdapter } from '../engine/scripts/adapters.mjs';
import { migrate } from '../engine/schema/migrations/0003-from-3-to-4.mjs';
import { parseKbTemplateArg, applyKbTemplate } from '../engine/scripts/lib/kb-template.mjs';
import { Readable } from 'node:stream';
import { ingest as urlIngest, testHooks as urlHooks } from '../engine/scripts/adapters/url.mjs';
import { loadConfig, loadManifest, saveManifest } from '../engine/scripts/lib/workspace.mjs';
import { ingestSource } from '../engine/scripts/ingest.mjs';
import { syncSources } from '../engine/scripts/sync-sources.mjs';

const ENV = { PATH: process.env.PATH };

/** A stand-in for the url adapter's network transport: the body is whatever `body()` returns; nothing touches the network or DNS. */
const stubPage = (body, headers = {}) => async () => ({
  status: 200,
  headers: { get: (h) => ({ 'content-type': 'text/html', ...headers })[h.toLowerCase()] ?? null },
  body: Readable.from([Buffer.from(typeof body === 'function' ? body() : body)]),
});
const cfgPath = (ws) => path.join(ws, 'aik.config.yaml');
const ingestScript = (ws) => path.join(ws, 'scripts', 'ingest.mjs');
const adaptersScript = (ws) => path.join(ws, 'scripts', 'adapters.mjs');

function initWs(name = 'v4-team') {
  const dir = path.join(tmp(), name);
  assert.equal(aik(['init', name, dir]).status, 0);
  return dir;
}

function enableFetchUrls(ws) {
  const file = cfgPath(ws);
  let text = readFile(file);
  if (/^\s*fetch_urls:\s*true\s*$/m.test(text)) return;
  text = text.replace(/^(\s*)#\s*ingest:\s*$/m, '$1ingest:').replace(/^(\s*)#\s*fetch_urls:\s*false.*$/m, '$1  fetch_urls: true');
  if (!/^\s*fetch_urls:\s*true\s*$/m.test(text)) text = `${text.trimEnd()}\n\ningest:\n  fetch_urls: true\n`;
  fs.writeFileSync(file, text);
}

test('engine schema version is 4', () => assert.equal(engineSchemaVersion(), 4));

test('migration 0003 adds commented blocks and sources/history without touching adapters', async () => {
  const dir = path.join(tmp(), 'mig-ws');
  assert.equal(aik(['init', 'mig-team', dir]).status, 0);
  const cfgBefore = readFile(path.join(dir, 'aik.config.yaml'));
  const acts = await migrate({ workspace: dir });
  assert.ok(acts.some((a) => /adapters_policy/.test(a)));
  assert.ok(fs.existsSync(path.join(dir, 'sources', 'history', '.gitkeep')));
  assert.doesNotMatch(readFile(path.join(dir, 'aik.config.yaml')), /adapters:\n  confluence:/);
  assert.ok(cfgBefore.length > 0);
});

test('discover writes suggestions under .aik/discover/', () => {
  const repo = path.join(tmp(), 'skill-repo');
  fs.mkdirSync(path.join(repo, 'adapters', 'conf-export'), { recursive: true });
  write(path.join(repo, 'adapters', 'conf-export', 'SKILL.md'), '---\nname: conf-export\nprovides: [docs.fetch]\n---\n');
  const ws = path.join(tmp(), 'disc-ws');
  assert.equal(aik(['init', 'disc-team', ws]).status, 0);
  const suggestions = discoverRepos([repo]);
  assert.ok(suggestions.some((s) => s.key === 'confluence'));
  const bag = writeDiscover(ws, suggestions);
  assert.ok(fs.existsSync(path.join(ws, '.aik', 'discover', 'suggestions.yaml')));
  assert.ok(bag.suggestions.length >= 1);
});

test('init --discover-repos writes discover output', () => {
  const repo = path.join(tmp(), 'team-aik-side');
  fs.mkdirSync(path.join(repo, 'adapters', 'exp'), { recursive: true });
  write(path.join(repo, 'adapters', 'exp', 'SKILL.md'), '---\nname: exp\nprovides: [docs.fetch]\n---\n');
  const ws = path.join(tmp(), 'init-disc');
  const r = aik(['init', 'init-disc-team', ws, '--discover-repos', repo]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(ws, '.aik', 'discover', 'suggestions.yaml')));
  assert.match(r.stdout, /Suggested adapter/);
});

test('apply-discover copies skill and sets team adapter', async () => {
  const repo = path.join(tmp(), 'disc-apply-repo');
  fs.mkdirSync(path.join(repo, 'adapters', 'pull-conf'), { recursive: true });
  write(path.join(repo, 'adapters', 'pull-conf', 'SKILL.md'), '---\nname: pull-conf\nprovides: [docs.fetch]\n---\nbody\n');
  const ws = initWs('apply-disc');
  writeDiscover(ws, discoverRepos([repo]));
  const r = node([adaptersScript(ws), '--workspace', ws, 'apply-discover', 'confluence']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(ws, 'adapters', 'pull-conf', 'SKILL.md')));
  assert.match(readFile(cfgPath(ws)), /confluence:.*pull-conf/);
});

test('entryRequired honors explicit flag and enforce_team policy', () => {
  const skill = { kind: 'skill', name: 'x', path: 'adapters/x' };
  assert.equal(entryRequired(skill, {}), false);
  assert.equal(entryRequired({ ...skill, required: true }, {}), true);
  assert.equal(entryRequired(skill, { adapters_policy: { enforce_team: true } }), true);
});

test('required unusable team skill falls back to manual only', () => {
  const ws = initWs('req-unusable');
  fs.appendFileSync(cfgPath(ws), '\nadapters:\n  confluence: { kind: skill, name: missing, path: adapters/missing, required: true }\n');
  const r = resolveAdapter(ws, 'confluence', { env: ENV });
  assert.equal(r.required, true);
  assert.equal(r.provider.kind, 'manual');
  assert.match(r.from, /unusable|manual export/i);
});

test('required team mcp beats built-in connector on the same machine', async () => {
  const ws = initWs('req-mcp');
  const home = tmp('mcp-home-req-');
  write(path.join(home, 'mcp.json'), JSON.stringify({ mcpServers: { 'ms-365': { command: 'echo' } } }));
  await setAdapter(ws, 'onedrive', 'mcp:ms-365', { env: { ...ENV, AIK_CURSOR_HOME: home } });
  write(cfgPath(ws), readFile(cfgPath(ws)).replace(
    /onedrive: \{ kind: mcp, server: ms-365 \}/,
    'onedrive: { kind: mcp, server: ms-365, required: true }',
  ));
  const r = resolveAdapter(ws, 'onedrive', { env: { ...ENV, AIK_CURSOR_HOME: home } });
  assert.equal(r.origin, 'team');
  assert.equal(r.required, true);
});

test('personal override refused without break-glass when team requires type', async () => {
  const ws = initWs('no-bg');
  fs.appendFileSync(cfgPath(ws), '\nadapters:\n  confluence: { kind: cli, command: gh, required: true }\n');
  write(path.join(ws, '.aik', 'local.yaml'), 'repo_paths: {}\nadapters:\n  confluence: { kind: cli, command: curl }\n');
  const r = resolveAdapter(ws, 'confluence', { env: ENV });
  assert.equal(r.origin, 'team');
  assert.equal(r.provider.command, 'gh');
  const cfg = loadConfig(ws, { check: false });
  const findings = adapterFindings(ws, cfg);
  assert.ok(findings.some((f) => f.code === 'adapter-override'));
});

test('break-glass is logged and personal override applies', async () => {
  const ws = initWs('bg-ok');
  fs.appendFileSync(cfgPath(ws), '\nadapters:\n  confluence: { kind: cli, command: gh, required: true }\n');
  const r = await setAdapter(ws, 'confluence', 'cli:node', {
    env: ENV,
    personal: true,
    breakGlass: true,
    approvedBy: 'Ada Example',
    reason: 'local gh broken',
  });
  assert.match(r.lines.join('\n'), /break-glass recorded/);
  const local = readFile(path.join(ws, '.aik', 'local.yaml'));
  assert.match(local, /break_glass:[\s\S]*approved_by: Ada Example/);
  const pick = resolveAdapter(ws, 'confluence', { env: ENV });
  assert.equal(pick.provider.command, 'node');
  assert.ok(pick.break_glass);
});

test('break-glass personal set refused in CI', async () => {
  const ws = initWs('bg-ci');
  fs.appendFileSync(cfgPath(ws), '\nadapters:\n  rally: { kind: cli, command: gh, required: true }\n');
  await assert.rejects(
    () => setAdapter(ws, 'rally', 'cli:curl', { env: { ...ENV, CI: 'true' }, personal: true, breakGlass: true, approvedBy: 'x', reason: 'y' }),
    /refused in CI/,
  );
});

test('isCiEnv detects CI and GITHUB_ACTIONS', () => {
  assert.ok(isCiEnv({ CI: 'true' }));
  assert.ok(isCiEnv({ GITHUB_ACTIONS: 'true' }));
  assert.equal(isCiEnv({}), false);
});

test('markdown ingest revisions, alias merge, canonical_key latest-wins, supersedes', async () => {
  const ws = initWs('rev-ws');
  const src = path.join(tmp(), 'one.md');
  write(src, '# A\n\nv1\n');
  assert.equal(node([ingestScript(ws), '--workspace', ws, 'markdown', src, '--id', 'doc']).status, 0);
  write(src, '# A\n\nv2\n');
  assert.equal(node([ingestScript(ws), '--workspace', ws, 'markdown', src, '--id', 'doc']).status, 0);
  let manifest = readFile(path.join(ws, 'sources', 'manifest.yaml'));
  assert.match(manifest, /revisions:/);
  assert.match(manifest, /canonical_key:/);
  const hash2 = manifest.match(/canonical_key: ([0-9a-f]{64})/)[1];
  const histDir = path.join(ws, 'sources', 'history', 'doc');
  assert.ok(fs.existsSync(histDir));
  assert.ok(fs.readdirSync(histDir).some((f) => f.endsWith('.md')));

  const srcB = path.join(tmp(), 'alias.md');
  write(srcB, '# A\n\nv2\n');
  assert.equal(node([ingestScript(ws), '--workspace', ws, 'markdown', srcB, '--id', 'alias-id']).status, 0);
  manifest = readFile(path.join(ws, 'sources', 'manifest.yaml'));
  assert.match(manifest, /id: doc/);
  assert.match(manifest, /aliases:[\s\S]*alias-id/);
  assert.match(manifest, /supersedes: alias-id/);
  assert.equal(manifest.match(/canonical_key: ([0-9a-f]{64})/)[1], hash2);
});

test('url adapter refuses http, credentials, and secret-shaped content', async () => {
  await assert.rejects(() => urlIngest({ input: 'http://example.com/x' }), /https/);
  await assert.rejects(() => urlIngest({ input: 'https://user:pw@example.com/x' }), /credentialed/);
  await assert.rejects(() => urlIngest({ input: 'https://example.com/safe-path', transport: stubPage('token ghp_abcdefghijklmnopqrstuvwxyz0123456789ABCD\n') }), /secret|personal-data/);
});

test('ingest url behind fetch_urls with mocked https fetch', async () => {
  const ws = initWs('url-ing');
  enableFetchUrls(ws);
  try {
    const r = await ingestSource(ws, 'url', 'https://example.com/policy', { id: 'policy', transport: stubPage('# Page\n\nPublished facts only.\n', { etag: 'W/"abc"', 'content-type': 'text/plain' }) });
    assert.equal(r.created, true);
    const manifest = readFile(path.join(ws, 'sources', 'manifest.yaml'));
    assert.match(manifest, /id: policy[\s\S]*type: url/);
    assert.match(manifest, /source_url: "?https:\/\/example\.com\/policy"?/);
  } finally {
    urlHooks.transport = null;
  }
});

test('ingest url refused when fetch_urls is false', () => {
  const ws = initWs('url-off');
  const r = node([ingestScript(ws), '--workspace', ws, 'url', 'https://example.com/x', '--id', 'x']);
  assert.equal(r.status, 1);
  assert.match(r.stderr + r.stdout, /fetch_urls/);
});

test('sync-sources re-fetches url sources when content changes', async () => {
  const ws = initWs('sync-url');
  enableFetchUrls(ws);
  let body = 'version-one\n';
  urlHooks.transport = stubPage(() => body, { 'content-type': 'text/plain' });
  try {
    await ingestSource(ws, 'url', 'https://example.com/sync', { id: 'synced' });
    body = 'version-two\n';
    const { rows } = await syncSources(ws);
    const row = rows.find((r) => r.id === 'synced');
    assert.equal(row?.result, 'updated');
  } finally {
    urlHooks.transport = null;
  }
});

test('check-stale uses max(modified, last_checked, fetched) for non-repo sources', async () => {
  const ws = initWs('stale-url');
  const src = path.join(tmp(), 'stale-doc.md');
  write(src, '# Doc\n\nStale body.\n');
  assert.equal(node([ingestScript(ws), '--workspace', ws, 'markdown', src, '--id', 'stale-doc', '--trust', 'human-docs']).status, 0);
  const manifest = loadManifest(ws, { check: false });
  const entry = manifest.sources.find((s) => s.id === 'stale-doc');
  entry.fetched = '2026-01-01';
  entry.modified = '2026-01-01';
  entry.last_checked = '2026-06-01';
  saveManifest(ws, manifest);
  write(path.join(ws, 'kb', 'test-stale.md'), `---
title: Stale check
summary: One line.
kind: reference
roles: [developer]
sources:
  - markdown: stale-doc
verified_at: { date: 2026-02-01 }
---
# T

> Line.

Fact. [^1]

## Evidence

[^1]: [stale-doc] sources/normalized/stale-doc.md:1-1
`);
  const r = JSON.parse(script(ws, 'check-stale.mjs', ['--format', 'json']).stdout);
  assert.ok(r.results.some((x) => x.page === 'kb/test-stale.md' && x.status === 'stale'));
});

test('kb-template parse, apply, and record in config', () => {
  const tplRoot = path.join(tmp(), 'kb-tpl');
  fs.mkdirSync(path.join(tplRoot, 'kb', 'domain'), { recursive: true });
  write(path.join(tplRoot, 'kb', 'index.md'), '---\ntitle: Home\nkind: overview\n---\n# Home\n');
  write(path.join(tplRoot, 'kb', 'domain', 'overview.md'), '---\ntitle: Domain\nkind: domain\n---\n# Domain\n');
  const spec = parseKbTemplateArg(tplRoot);
  assert.equal(spec.path, path.resolve(tplRoot));
  const ws = initWs('kb-tpl-ws');
  const recorded = applyKbTemplate(ws, spec);
  assert.ok(fs.existsSync(path.join(ws, 'kb', 'domain', 'overview.md')));
  assert.ok(recorded.path || recorded.repo);
  const custom = readFile(path.join(ws, 'kb', 'domain', 'overview.md'));
  fs.writeFileSync(path.join(ws, 'kb', 'domain', 'overview.md'), `${custom}\n\nTeam-owned paragraph.\n`);
  assert.doesNotMatch(custom, /Team-owned/);
  assert.match(readFile(path.join(ws, 'kb', 'domain', 'overview.md')), /Team-owned/);
});

test('kb-template refuses paths under .aik', () => {
  const bad = path.join(tmp(), 'bad-tpl');
  fs.mkdirSync(path.join(bad, 'kb', '.aik'), { recursive: true });
  write(path.join(bad, 'kb', 'index.md'), '---\ntitle: X\n---\n');
  write(path.join(bad, 'kb', '.aik', 'secret.md'), 'x\n');
  const ws = initWs('kb-bad');
  assert.throws(() => applyKbTemplate(ws, { path: bad }), /\.aik/);
});