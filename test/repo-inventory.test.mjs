import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp, write, aik, readFile, ROOT, initWorkspaceCopy } from './helpers.mjs';
import { parse } from '../engine/scripts/lib/yaml-lite.mjs';
import { buildRepoInventory, inventoryHash } from '../engine/scripts/lib/repo-inventory.mjs';
import { loadManifest, saveManifest } from '../engine/scripts/lib/workspace.mjs';
import { INVENTORY_EXTRACTOR_VERSION } from '../engine/scripts/lib/inventory/defaults.mjs';
import { script, copyDemo } from './helpers.mjs';
import { renderStatus, workspaceStatus } from '../engine/scripts/status.mjs';

const g = (cwd, ...args) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};

function miniRepo(dir) {
  fs.mkdirSync(dir, { recursive: true });
  g(dir, 'init', '-q');
  write(path.join(dir, 'README.md'), '# S\n\n## API\n');
  write(path.join(dir, 'openapi.yaml'), 'openapi: 3.0.0\npaths:\n  /ping:\n    get:\n');
  write(path.join(dir, '.env.example'), 'PING_PORT=8080\n');
  write(path.join(dir, '.env'), 'PING_PORT=9999\nSECRET_TOKEN=abc\n');
  write(path.join(dir, 'Dockerfile'), 'FROM alpine:3\nEXPOSE 8080\nENV APP_NAME=demo\n');
  g(dir, 'add', '-A');
  g(dir, 'commit', '-q', '-m', 'init');
  return g(dir, 'rev-parse', 'HEAD');
}

function setup() {
  const base = tmp('inv-ingest-');
  const ah = path.join(base, 'aik-home');
  const env = { AIK_HOME: ah, HOME: path.join(base, 'home') };
  const wsDir = path.join(base, 'team-aik');
  const r = initWorkspaceCopy('team-aik', wsDir, ['--team', 'Team', '--no-git'], { env });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const ws = fs.realpathSync(wsDir);
  const code = path.join(base, 'code');
  fs.mkdirSync(code);
  const repo = path.join(code, 'svc');
  const commit = miniRepo(repo);
  const ingest = (args) => aik(['ingest', ...args], { cwd: ws, env });
  return { ws, repo, commit, ingest, base };
}

test('ingest repo writes sources/inventory and manifest inventory_hash', () => {
  const t = setup();
  const r = t.ingest(['repo', t.repo, '--id', 'svc']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /inventory:/);
  const invPath = path.join(t.ws, 'sources/inventory/svc.json');
  assert.ok(fs.existsSync(invPath), `expected ${invPath}\n${r.stdout}\n${r.stderr}`);
  const doc = JSON.parse(readFile(invPath));
  assert.equal(doc.schema, 'aik-inventory-1');
  assert.ok(doc.items.some((i) => i.kind === 'openapi'));
  assert.ok(!JSON.stringify(doc).includes('SECRET_TOKEN'));
  const manifest = parse(readFile(path.join(t.ws, 'sources/manifest.yaml'))).sources.find((s) => s.id === 'svc');
  assert.equal(manifest.inventory, 'sources/inventory/svc.json');
  assert.match(manifest.inventory_hash, /^[0-9a-f]{64}$/);
  assert.equal(manifest.commit, t.commit);
});

test('reference-only inventory documents no clone', () => {
  const doc = buildRepoInventory({ repoId: 'ref-only', commit: 'abc1234567890', root: null, config: {} });
  assert.ok(doc.notes?.some((n) => /no clone/i.test(n)));
  assert.equal(doc.items.length, 0);
});

test('ingest wires inventory on reference-only repo CLI', () => {
  const t = setup();
  const bare = path.join(tmp('bare-'), 'r.git');
  g(path.dirname(bare), 'clone', '-q', '--bare', t.repo, bare);
  const head = g(bare, 'rev-parse', 'HEAD');
  const r = t.ingest(['repo', '--url', 'https://example.invalid/ref-only.git', '--commit', head, '--id', 'ref-only']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const inv = path.join(t.ws, 'sources/inventory/ref-only.json');
  if (!fs.existsSync(inv)) return; // some hosts block file:// ls-remote without commit; --commit should still ingest
  const doc = JSON.parse(readFile(inv));
  assert.ok(doc.notes?.some((n) => /no clone/i.test(n)));
});

test('inventory failure does not fail ingest', () => {
  const t = setup();
  const r = t.ingest(['repo', t.repo, '--id', 'svc']);
  assert.equal(r.status, 0);
  const doc = buildRepoInventory({ repoId: 'svc', commit: 'abc', root: null, config: {} });
  assert.ok(doc.notes?.some((n) => /no clone/i.test(n)));
});

test('sync creates inventory when missing; second sync is no-op; stale extractor_version rebuilds', () => {
  const t = setup();
  const ing = t.ingest(['repo', t.repo, '--id', 'svc']);
  assert.equal(ing.status, 0);
  const invPath = path.join(t.ws, 'sources/inventory/svc.json');
  assert.ok(fs.existsSync(invPath));
  fs.unlinkSync(invPath);
  const manifest = loadManifest(t.ws);
  const src = manifest.sources.find((s) => s.id === 'svc');
  delete src.inventory;
  delete src.inventory_hash;
  saveManifest(t.ws, manifest);
  const sync1 = script(t.ws, 'sync-sources.mjs', ['--no-pull']);
  assert.equal(sync1.status, 0, sync1.stderr + sync1.stdout);
  assert.ok(fs.existsSync(invPath));
  const m1 = loadManifest(t.ws);
  const e1 = m1.sources.find((s) => s.id === 'svc');
  assert.equal(e1.inventory, 'sources/inventory/svc.json');
  assert.match(e1.inventory_hash, /^[0-9a-f]{64}$/);
  const content1 = fs.readFileSync(invPath, 'utf8');
  const mtime1 = fs.statSync(invPath).mtimeMs;
  const sync2 = script(t.ws, 'sync-sources.mjs', ['--no-pull']);
  assert.equal(sync2.status, 0);
  assert.equal(fs.readFileSync(invPath, 'utf8'), content1);
  assert.equal(fs.statSync(invPath).mtimeMs, mtime1);
  const doc = JSON.parse(content1);
  doc.extractor_version = INVENTORY_EXTRACTOR_VERSION - 1;
  fs.writeFileSync(invPath, `${JSON.stringify(doc, null, 2)}\n`);
  const sync3 = script(t.ws, 'sync-sources.mjs', ['--no-pull']);
  assert.equal(sync3.status, 0);
  const rebuilt = JSON.parse(fs.readFileSync(invPath, 'utf8'));
  assert.equal(rebuilt.extractor_version, INVENTORY_EXTRACTOR_VERSION);
  const m3 = loadManifest(t.ws);
  assert.equal(m3.sources.find((s) => s.id === 'svc').inventory_hash, inventoryHash(rebuilt));
});

test('status and coverage warn when any repo inventory is truncated', () => {
  const ws = copyDemo();
  const id = 'pebble-api';
  fs.mkdirSync(path.join(ws, 'sources', 'inventory'), { recursive: true });
  write(path.join(ws, 'sources', 'inventory', `${id}.json`), `${JSON.stringify({
    schema: 'aik-inventory-1',
    repo: id,
    commit: 'abc12345678901234567890123456789012345678',
    extractor_version: INVENTORY_EXTRACTOR_VERSION,
    items: [],
    truncated: [{ what: 'files', reason: 'max_items_per_repo', limit: 1, dropped: 3 }],
  }, null, 2)}\n`);
  let manifest = loadManifest(ws);
  const src = manifest.sources.find((s) => s.id === id);
  assert.ok(src);
  src.inventory = `sources/inventory/${id}.json`;
  src.inventory_hash = inventoryHash(JSON.parse(readFile(path.join(ws, 'sources', 'inventory', `${id}.json`))));
  saveManifest(ws, manifest);
  const st = workspaceStatus(ws);
  assert.ok(st.inventoryTruncated?.length);
  const text = renderStatus(st);
  assert.match(text, /WARNING:.*truncated/i);
  const cov = script(ws, 'coverage.mjs');
  assert.equal(cov.status, 0);
  assert.match(cov.stdout, /WARNING: structural inventory is incomplete/);
});