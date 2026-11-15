// The second-agent record (packet -> report -> stamp), the human record, the migration to schema 2 and the no-sources gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { copyDemoWithClone, copyDemo, script, edit, readFile, write, codesOf, atlas, tmp, DEMO, ROOT } from './helpers.mjs';
import { recordReview } from '../engine/scripts/review.mjs';
import { upgradeWorkspace } from '../src/upgrade.mjs';

const PAGE = 'kb/domain/order-lifecycle.md';

function packetFor(ws, page = PAGE) {
  const r = script(ws, 'verify-packet.mjs', [page]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const file = path.join(ws, '.atlas', 'verify', `${page.replace(/^kb\//, '').replace(/\.md$/, '').replace(/\//g, '-')}.packet.md`);
  const text = readFile(file);
  const sha = /packet_sha256: ([0-9a-f]{64})/.exec(text)[1];
  const ids = [...text.matchAll(/^#{2,3} ([A-Z]\d+(?:\.[a-z]\d+)?) - /gm)].map((m) => m[1]);
  return { text, sha, ids };
}

function writeReport(ws, packet, { verdict = () => 'supported', page = PAGE, sha = packet.sha, verifier = 'test-verifier (model x)', drop = [] } = {}) {
  const results = packet.ids.filter((id) => !drop.includes(id)).map((id) => ({ id, verdict: verdict(id), note: verdict(id) === 'supported' ? '' : 'the text does not say this' }));
  const file = path.join(ws, '.atlas', 'verify', 'report.json');
  write(file, JSON.stringify({ page, packet_sha256: sha, verifier, results }));
  return file;
}

test('packet lists every statement and the cited text; a stamp needs a complete, all-supported report for this exact packet', () => {
  const ws = copyDemoWithClone();
  const packet = packetFor(ws);
  assert.ok(packet.ids.includes('S1') && packet.ids.includes('C1'));
  assert.match(packet.text, /Trust tier of this source: code/);
  assert.match(packet.text, /export const transitions/);
  assert.doesNotMatch(packet.text, /Not reviewed by a human/, 'the banner is not a claim and is not in the packet');

  const stamp = (report) => script(ws, 'verify-stamp.mjs', [PAGE, '--report', path.relative(ws, report)]);
  // each of these must NOT stamp
  assert.equal(stamp(writeReport(ws, packet, { verdict: (id) => (id === 'C2' ? 'partly supported' : 'supported') })).status, 1);
  assert.equal(stamp(writeReport(ws, packet, { drop: ['C3'] })).status, 1, 'a missing result must not pass');
  assert.equal(stamp(writeReport(ws, packet, { sha: '0'.repeat(64) })).status, 1, 'a report for another packet must not pass');
  assert.equal(stamp(writeReport(ws, packet, { verifier: '' })).status, 1);
  assert.doesNotMatch(readFile(path.join(ws, PAGE)), /^verification:/m);
  // this one does
  const ok = stamp(writeReport(ws, packet));
  assert.equal(ok.status, 0, ok.stderr);
  const text = readFile(path.join(ws, PAGE));
  assert.match(text, /^verification:/m);
  assert.match(text, /Second-agent check: \*\*passed on /);
  const lint = script(ws, 'lint-kb.mjs');
  assert.equal(lint.status, 0, lint.stdout);
  assert.match(lint.stdout, /1 second-agent checked only|second-agent checked only/);
});

test('editing a verified page makes the record stale: the banner and the linter say so', () => {
  const ws = copyDemoWithClone();
  const packet = packetFor(ws);
  script(ws, 'verify-stamp.mjs', [PAGE, '--report', path.relative(ws, writeReport(ws, packet))]);
  edit(ws, PAGE, 'The allowed moves are defined', 'The allowed moves are all defined');
  script(ws, 'sync-status.mjs');
  assert.match(readFile(path.join(ws, PAGE)), /Second-agent check passed on [^\n]*but the page has changed since/);
  assert.ok(codesOf(script(ws, 'lint-kb.mjs')).includes('verification-outdated'));
  // and the old report cannot be replayed on the edited page
  const r = script(ws, 'verify-stamp.mjs', [PAGE, '--report', '.atlas/verify/report.json']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /different packet/);
});

test('a human review is recorded with a hash, shows in the banner and the index, and goes stale on edit', () => {
  const ws = copyDemoWithClone();
  recordReview(ws, PAGE, 'Dana Reviewer', '2026-11-16');
  assert.match(readFile(path.join(ws, PAGE)), /Reviewed by Dana Reviewer on 2026-11-16/);
  script(ws, 'build-index.mjs');
  assert.match(readFile(path.join(ws, 'kb/index.md')), /human-reviewed by Dana Reviewer/);
  assert.equal(script(ws, 'lint-kb.mjs').status, 0);
  edit(ws, PAGE, 'The allowed moves are defined', 'The allowed moves are all defined');
  script(ws, 'sync-status.mjs');
  assert.match(readFile(path.join(ws, PAGE)), /Reviewed by Dana Reviewer on [^\n]*but the page has changed since/);
  assert.ok(codesOf(script(ws, 'lint-kb.mjs')).includes('review-outdated'));
});

test('doctor --require-sources: an empty workspace has nothing to write pages from; the demo does', () => {
  const dir = path.join(tmp(), 'empty');
  assert.equal(atlas(['init', 'team-e', dir]).status, 0);
  const r = script(dir, 'doctor.mjs', ['--skip-tools', '--require-sources']);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /no sources are registered/i);
  assert.equal(script(dir, 'doctor.mjs', ['--skip-tools']).status, 0, 'without the flag an empty workspace is fine');
  assert.equal(script(copyDemo(), 'doctor.mjs', ['--skip-tools', '--require-sources']).status, 0);
});

test('migration 1 -> 2 on a v0.1-shaped workspace: adds the new config, hashes and ignore entry, and says which pages now need citations', async () => {
  const ws = copyDemo();
  // make it look like a 0.1.0 workspace: schema 1, no grounding block, no normalized hashes, no .atlas/verify ignore, no citations
  fs.writeFileSync(path.join(ws, 'atlas.config.yaml'), readFile(path.join(ws, 'atlas.config.yaml')).replace(/^schema_version: \d+/m, 'schema_version: 1').replace(/^engine_version: ".*"/m, 'engine_version: "0.1.0"'));
  edit(ws, 'atlas.config.yaml', 'grounding:\n  inference: forbid\n', '');
  fs.writeFileSync(path.join(ws, 'sources/manifest.yaml'), readFile(path.join(ws, 'sources/manifest.yaml')).replace('schema_version: 2', 'schema_version: 1').replace(/^ *normalized_hash: .*\n/gm, ''));
  fs.writeFileSync(path.join(ws, '.gitignore'), readFile(path.join(ws, '.gitignore')).replace('.atlas/verify/\n', ''));
  const old = readFile(path.join(ws, 'kb/glossary.md')).replace(/\n\[\^\d+\]: .*/g, '').replace(/ \[\^\d+\]/g, '');
  fs.writeFileSync(path.join(ws, 'kb/glossary.md'), old);
  edit(ws, 'kb/decisions/overview.md', 'evidence: documented-only', 'evidence: inferred');

  const logs = [];
  const r = await upgradeWorkspace(ws, { log: (m) => logs.push(m) });
  assert.equal(r.applied, true);
  const out = logs.join('\n');
  assert.match(readFile(path.join(ws, 'atlas.config.yaml')), /grounding:\n {2}inference: forbid/);
  assert.match(readFile(path.join(ws, 'atlas.config.yaml')), /schema_version: 3/);
  const manifestText = readFile(path.join(ws, 'sources/manifest.yaml'));
  assert.equal([...manifestText.matchAll(/normalized_hash: [0-9a-f]{64}/g)].length, [...manifestText.matchAll(/^ {2}- id: /gm)].length);
  assert.match(readFile(path.join(ws, '.gitignore')), /\.atlas\/verify\//);
  assert.match(out, /NEEDS ATTENTION: \d+ filled-in page\(s\) have no citations.*kb\/glossary\.md/);
  assert.match(out, /evidence: inferred.*kb\/decisions\/overview\.md/);
  // team content is untouched except the generated banner; the migration did not invent citations
  assert.doesNotMatch(readFile(path.join(ws, 'kb/glossary.md')), /\[\^1\]/);
  // and the linter now says exactly what is left to do
  const lint = script(ws, 'lint-kb.mjs');
  assert.equal(lint.status, 1);
  assert.ok(codesOf(lint).includes('claim-uncited'));
  assert.ok(codesOf(lint).includes('inference-forbidden'));
  // running it again changes nothing (the workspace is now at the engine's schema)
  const again = [];
  const r2 = await upgradeWorkspace(ws, { log: (m) => again.push(m) });
  assert.equal(r2.applied, false);
});

test('ingest records the hash of the normalized file; editing that file afterwards is caught, re-ingesting is the way to change it', () => {
  const dir = path.join(tmp(), 'ws');
  assert.equal(atlas(['init', 'team-i', dir]).status, 0);
  const doc = path.join(tmp(), 'design.md');
  fs.writeFileSync(doc, '# Design\n\nThe service retries a failed call twice before giving up.\n');
  const ingest = () => script(dir, 'ingest.mjs', ['markdown', doc, '--id', 'design']);
  assert.equal(ingest().status, 0);
  assert.match(readFile(path.join(dir, 'sources/manifest.yaml')), /normalized_hash: [0-9a-f]{64}/);
  const normalized = readFile(path.join(dir, 'sources/normalized/design.md'));
  const line = normalized.split('\n').findIndex((l) => l.includes('retries a failed call')) + 1;
  write(path.join(dir, 'kb/design.md'), `---
title: Retries
summary: How failed calls are retried.
roles: [developer]
sources:
  - markdown: design
verified_at: { date: 2026-11-15 }
evidence: documented-only
---

# Retries

> How failed calls are retried.

The design document says the service retries a failed call twice. [^1]

## Evidence

[^1]: [design] L${line}-${line} "The service retries a failed call twice before giving up."
`);
  script(dir, 'sync-status.mjs');
  script(dir, 'build-index.mjs');
  const ok = script(dir, 'lint-kb.mjs');
  assert.equal(ok.status, 0, ok.stdout);
  // an agent "fixes" the source so that a wrong sentence becomes true
  fs.writeFileSync(path.join(dir, 'sources/normalized/design.md'), normalized.replace('twice', 'three times'));
  assert.ok(codesOf(script(dir, 'lint-kb.mjs')).includes('source-modified'));
  // changing the source properly (re-ingest) updates the hash, and the page's quote then fails on its own merits
  fs.writeFileSync(doc, '# Design\n\nThe service retries a failed call three times before giving up.\n');
  assert.equal(ingest().status, 0);
  const after = script(dir, 'lint-kb.mjs');
  assert.ok(codesOf(after).includes('citation-quote-missing'), after.stdout);
  assert.ok(!codesOf(after).includes('source-modified'));
  void ROOT; void DEMO; void copyDemo;
});
