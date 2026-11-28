import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { node, write, tmp, aik, ROOT, readFile, initWorkspaceCopy } from './helpers.mjs';
import { computeCoverage, renderCoverage } from '../engine/scripts/lib/kb-coverage.mjs';

const COV = path.join(ROOT, 'engine/scripts/coverage.mjs');

function wsMini() {
  const base = tmp('cov-');
  const wsDir = path.join(base, 'ws');
  const env = { AIK_HOME: path.join(base, 'ah'), HOME: path.join(base, 'home') };
  const r = initWorkspaceCopy('cov', wsDir, ['--team', 'T', '--no-git'], { env });
  assert.equal(r.status, 0);
  const ws = fs.realpathSync(wsDir);
  write(path.join(ws, 'sources/normalized/doc-a.md'), `---
source_id: doc-a
type: markdown
location: doc-a.md
trust: human-docs
fetched: 2026-01-01
content_hash: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
adapter: markdown
---

Line one
Line two
Line three
`);
  const manifest = `schema_version: 4
sources:
  - id: doc-a
    type: markdown
    location: doc-a.md
    trust: human-docs
    fetched: 2026-01-01
    content_hash: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
    normalized: sources/normalized/doc-a.md
    normalized_hash: bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
`;
  write(path.join(ws, 'sources/manifest.yaml'), manifest);
  write(path.join(ws, 'kb/cite.md'), `---
title: Cite
---

See [^1].

[^1]: [doc-a] L1-1 "Line one"
`);
  return ws;
}

test('coverage counts cited normalized lines', () => {
  const ws = wsMini();
  const report = computeCoverage(ws);
  const doc = report.sources.find((s) => s.id === 'doc-a');
  assert.ok(doc.lines_cited >= 1);
  assert.ok(doc.lines_total >= 3);
  assert.ok(doc.pct > 0 && doc.pct < 100);
  assert.match(renderCoverage(report), /doc-a/);
});

test('coverage warns when repo inventory is truncated', () => {
  const ws = wsMini();
  write(path.join(ws, 'sources/inventory/trunc.json'), `${JSON.stringify({
    schema: 'aik-inventory-1', repo: 'trunc', commit: 'abc12345678901234567890123456789012345678', extractor_version: 4, items: [],
    truncated: [{ what: 'kind:config-key', reason: 'max_items_per_kind', kind: 'config-key', limit: 5000, dropped: 12, files_total: 3, files_sample: ['a.yml'] }],
  }, null, 2)}\n`);
  const manifest = readFile(path.join(ws, 'sources/manifest.yaml'));
  write(path.join(ws, 'sources/manifest.yaml'), `${manifest.trim()}\n  - id: trunc\n    type: repo\n    location: (local only)\n    trust: code\n    commit: abc12345678901234567890123456789012345678\n    fetched: 2026-01-01\n    inventory: sources/inventory/trunc.json\n    inventory_hash: bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\n`);
  const text = renderCoverage(computeCoverage(ws), ws);
  assert.match(text, /WARNING: structural inventory is incomplete/);
  assert.match(text, /trunc/);
});

test('coverage --json and --min exit codes', () => {
  const ws = wsMini();
  const ok = node([COV, '--workspace', ws, '--json']);
  assert.equal(ok.status, 0);
  const parsed = JSON.parse(ok.stdout);
  assert.ok(parsed.total);
  const low = node([COV, '--workspace', ws, '--min', '99']);
  assert.equal(low.status, 0, 'no high-value kinds: --min is vacuously met');
});

test('coverage --min fails on low high-value kind, not bulk config-key only', () => {
  const ws = wsMini();
  write(path.join(ws, 'sources/inventory/api.json'), `${JSON.stringify({
    schema: 'aik-inventory-1', repo: 'api', commit: 'abc12345678901234567890123456789012345678', extractor_version: 5,
    items: [
      { repo: 'api', commit: 'abc12345678901234567890123456789012345678', kind: 'http-endpoint', name: 'GET /health', path: 'src/a.java', start: 1, end: 1 },
      { repo: 'api', commit: 'abc12345678901234567890123456789012345678', kind: 'config-key', name: 'app.name', path: 'application.yml', start: 1, end: 1 },
    ],
  }, null, 2)}\n`);
  const manifest = readFile(path.join(ws, 'sources/manifest.yaml'));
  write(path.join(ws, 'sources/manifest.yaml'), `${manifest.trim()}\n  - id: api\n    type: repo\n    location: (local)\n    trust: code\n    commit: abc12345678901234567890123456789012345678\n    fetched: 2026-01-01\n    inventory: sources/inventory/api.json\n    inventory_hash: cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc\n`);
  assert.equal(node([COV, '--workspace', ws, '--min', '50']).status, 2);
  write(path.join(ws, 'kb/endpoint.md'), `---
title: E
sources:
  - repo: api
    paths: [src/]
verified_at: { date: 2026-01-01, commit: abc12345678901234567890123456789012345678 }
---

See [^1].

[^1]: [api@abc1234] src/a.java:1-1 "@RestController mapping health endpoint here"
`);
  assert.equal(node([COV, '--workspace', ws, '--min', '50']).status, 0);
});

test('coverage ignores roles/: a citation there is not counted', () => {
  const ws = wsMini();
  const before = computeCoverage(ws).sources.find((s) => s.id === 'doc-a').lines_cited;
  write(path.join(ws, 'roles/developer.md'), `---
title: Developer
---

Read [^1].

[^1]: [doc-a] L2-3 "Line two"
`);
  const after = computeCoverage(ws).sources.find((s) => s.id === 'doc-a').lines_cited;
  assert.equal(after, before);
  assert.doesNotMatch(renderCoverage(computeCoverage(ws)), /roles/);
});
