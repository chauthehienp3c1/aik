// Grounding: what the script layer catches (planted errors in a copy of the demo), and the units that make it up.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { copyDemo, copyDemoWithClone, script, edit, readFile, codesOf } from './helpers.mjs';
import { quoteAppearsIn, normalizedHash, createResolver, parseCitation } from '../engine/scripts/lib/citations.mjs';
import { loadManifest, loadLocal } from '../engine/scripts/lib/workspace.mjs';
import { wsWithLearnRepos, getLearnFixtureRepos } from './helpers-learn.mjs';
import { spawnSync } from 'node:child_process';

const LIFECYCLE = 'kb/domain/order-lifecycle.md';
const ORIENT = 'kb/orientation.md';
const MAP = 'kb/system/map.md';
const lint = (ws, extra = []) => script(ws, 'lint-kb.mjs', extra);

/** Plant one fault in a copy of the demo (clone registered) and return the lint result. */
function plant(rel, from, to, { clone = true, extra = [] } = {}) {
  const ws = clone ? copyDemoWithClone() : copyDemo();
  edit(ws, rel, from, to);
  const r = lint(ws, extra);
  return { ws, r, codes: codesOf(r) };
}

test('the compliant demo passes with code citations resolved, and reports what it could not check without a clone', () => {
  const ws = copyDemoWithClone();
  const r = lint(ws, ['--require-checked']);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /Citations: \d+ found, \d+ resolved against their sources, 0 UNCHECKED/);

  const ci = copyDemo(); // what CI sees: no clone registered
  const r2 = lint(ci);
  assert.equal(r2.status, 0, r2.stdout);
  assert.match(r2.stdout, /[1-9]\d* UNCHECKED/, 'code citations must be reported as unchecked, not silently passed');
  const r3 = lint(ci, ['--require-checked']);
  assert.equal(r3.status, 1);
  assert.ok(codesOf(r3).includes('citation-unchecked'));
});

// Each row: a fault a model could plausibly produce, and the code the linter must raise for it.
const PLANTED = [
  ['an uncited paragraph', LIFECYCLE, '## Open questions', 'Orders are usually cancelled automatically after a day.\n\n## Open questions', 'claim-uncited'],
  ['a citation to a file that does not exist', LIFECYCLE, 'src/orders/checkout.ts:5-5', 'src/orders/refunds.ts:5-5', 'citation-file-missing'],
  ['a line range past the end of the file', LIFECYCLE, 'src/orders/checkout.ts:5-5', 'src/orders/checkout.ts:5-90', 'citation-range'],
  ['a quote that is not in the cited source', 'kb/decisions/0001-kitchen-tickets-via-queue.md', '"We looked at calling the display directly, but then checkout would block on it."', '"We looked at calling the display directly, and it would have been cheaper."', 'citation-quote-missing'],
  ['a citation to an unknown source', ORIENT, '[^1]: [pebble-api@2d462c2] README.md:3-3', '[^1]: [pebble-docs@2d462c2] README.md:3-3', 'citation-source-unknown'],
  ['a code citation at a different commit than the page was checked at', ORIENT, '[^1]: [pebble-api@2d462c2] README.md:3-3', '[^1]: [pebble-api@75319f4] README.md:3-3', 'citation-commit-mismatch'],
  ['a commit that does not exist in the clone', ORIENT, '[^1]: [pebble-api@2d462c2] README.md:3-3', '[^1]: [pebble-api@deadbee] README.md:3-3', 'citation-commit-mismatch'],
  ['a reference to an undefined footnote', ORIENT, 'consumes. [^3]', 'consumes. [^3] [^77]', 'footnote-undefined'],
  ['an unreadable citation', ORIENT, '[^1]: [pebble-api@2d462c2] README.md:3-3', '[^1]: see the readme', 'citation-malformed'],
  ['a quote too short to mean anything', ORIENT, '"Probably, but nobody has decided how tickets get routed per location yet."', '"Probably"', 'citation-quote-short'],
  ['a transcript timestamp that does not exist', ORIENT, '@00:00:41', '@00:09:41', 'citation-time-missing'],
  ['an inferred statement (strict mode)', MAP, '## Open questions', '**Inferred:** the provider is probably a third party. [^1]\n\n## Open questions', 'inference-forbidden'],
  ['evidence: inferred (strict mode)', ORIENT, 'evidence: documented-only', 'evidence: inferred', 'inference-forbidden'],
  ['a diagram box nobody cites', MAP, '  Q -->|consumed, per a code comment| KD[kitchen display app]', '  Q -->|consumed, per a code comment| KD[kitchen display app]\n  KD --> DB[(orders database)]', 'diagram-node-uncited'],
  ['a diagram arrow nobody cites', MAP, '  S[server.ts] --> CO[checkout]', '  S[server.ts] --> CO[checkout]\n  S --> KT', 'diagram-edge-uncited'],
  ['a "verified" page that rests on a document', LIFECYCLE, '[^4]: [pebble-api@2d462c2] src/notifications/sms.ts:1-2', '[^4]: [ordering-design] L31-31 "Customers receive an SMS when the order is ready and when it is out for delivery."', 'evidence-verified-claim'],
  ['a citation to a source the page does not list', LIFECYCLE, 'paths: [src/orders/, src/notifications/sms.ts]', 'paths: [src/orders/]', 'citation-path-unwatched'],
];

test('planted KB faults each raise the expected lint code', () => {
  const ws = copyDemoWithClone();
  const originals = new Map();
  for (const [name, rel, from, to, code] of PLANTED) {
    const abs = path.join(ws, rel);
    if (!originals.has(rel)) originals.set(rel, readFile(abs));
    edit(ws, rel, from, to);
    const r = lint(ws);
    const codes = codesOf(r);
    assert.equal(r.status, 1, `${name}: lint should fail:\n${r.stdout}`);
    assert.ok(codes.includes(code), `${name}: expected ${code}, got ${[...new Set(codes)].join(', ')}\n${r.stdout}`);
    fs.writeFileSync(abs, originals.get(rel));
  }
});

test('an edited normalized source is caught (a quote cannot be made true by editing the source)', () => {
  const ws = copyDemoWithClone();
  edit(ws, 'sources/normalized/ordering-design.md', 'up to three times', 'once');
  const r = lint(ws);
  assert.equal(r.status, 1);
  assert.ok(codesOf(r).includes('source-modified'), r.stdout);
});

test('re-ingesting a changed source records a new hash, so quotes are judged against the new text', () => {
  const ws = copyDemoWithClone();
  const manifest = readFile(path.join(ws, 'sources/manifest.yaml'));
  assert.match(manifest, /normalized_hash: [0-9a-f]{64}/);
  const hash = (id) => new RegExp(`id: ${id}[\\s\\S]*?normalized_hash: ([0-9a-f]{64})`).exec(manifest)[1];
  const text = readFile(path.join(ws, 'sources/normalized/ordering-design.md'));
  assert.equal(normalizedHash(text), hash('ordering-design'));
});

test('verified-or-not: whitespace in a quote is normalised, wording is not', () => {
  assert.ok(quoteAppearsIn('An order  that is not\npaid within 15 minutes', 'An order that is not paid within'));
  assert.ok(!quoteAppearsIn('An order that is not paid within 15 minutes', 'An order that is never paid within'));
  assert.ok(quoteAppearsIn('the quick brown fox jumps over the lazy dog today', 'the quick brown ... over the lazy dog'));
  assert.ok(!quoteAppearsIn('the quick brown fox jumps over the lazy dog today', 'over the lazy dog ... the quick brown'), 'fragments must appear in order');
});

test('strict mode forbids inferred pages; label mode allows them (and still demands citations)', () => {
  const ws = copyDemoWithClone();
  edit(ws, MAP, '## Open questions', '**Inferred:** the provider is probably a third party. [^1]\n\n## Open questions');
  script(ws, 'sync-status.mjs');
  assert.ok(codesOf(lint(ws)).includes('inference-forbidden'));
  edit(ws, 'aik.config.yaml', 'grounding:\n  inference: forbid', 'grounding:\n  inference: label');
  const r = lint(ws);
  assert.ok(!codesOf(r).includes('inference-forbidden'), r.stdout);
  // an uncited inferred statement is still an uncited statement
  edit(ws, MAP, 'probably a third party. [^1]', 'probably a third party.');
  assert.ok(codesOf(lint(ws)).includes('claim-uncited'));
});

test('hand-written review records go stale on any edit, and the banner says so', () => {
  const ws = copyDemoWithClone();
  const f = path.join(ws, LIFECYCLE);
  const text = readFile(f);
  fs.writeFileSync(f, text.replace('evidence: verified', 'evidence: verified\nhuman_review:\n  reviewed_by: Somebody\n  date: 2026-11-16\n  content_hash: ' + '0'.repeat(64)));
  script(ws, 'sync-status.mjs');
  const r = lint(ws);
  assert.ok(codesOf(r).includes('review-outdated'), r.stdout);
  assert.match(readFile(f), /but the page has changed since/);
  // a stale banner (edited by hand to claim review) is caught
  const ws2 = copyDemoWithClone();
  edit(ws2, ORIENT, '**Not reviewed by a human.**', '**Reviewed by Somebody on 2026-11-16.**');
  assert.ok(codesOf(lint(ws2)).includes('status-banner-stale'));
});

test('a placeholder page is exempt, but a filled-in page with no citations is not', () => {
  const ws = copyDemoWithClone();
  const r0 = lint(ws);
  assert.equal(r0.status, 0, r0.stdout);
  const f = path.join(ws, 'kb/risks-and-debt.md');
  let t = readFile(f);
  t = t.replace('status: placeholder\n', 'sources:\n  - repo: pebble-api\n    paths: [src/]\nverified_at: { date: 2026-11-15, commit: 2d462c2 }\nevidence: verified\n');
  t = t.replace('## Evidence', '## Evidence');
  fs.writeFileSync(f, t + '\nThe payment code is fragile.\n');
  script(ws, 'sync-status.mjs');
  const r = lint(ws);
  assert.ok(codesOf(r).includes('claim-uncited'), r.stdout);
});

test('multi-repo code citations accept each repo manifest commit when verified_at names another', () => {
  const { ws } = wsWithLearnRepos();
  const { order, pay } = getLearnFixtureRepos();
  const orderCommit = spawnSync('git', ['-C', order, 'rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const payCommit = spawnSync('git', ['-C', pay, 'rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const resolver = createResolver(ws, loadManifest(ws), loadLocal(ws));
  const payCit = parseCitation(`[payment-service@${payCommit}] src/main/java/com/fictionmart/payment/PaymentController.java:1-1`).cit;
  const payOk = resolver.resolve(payCit, { pageCommit: orderCommit });
  assert.equal(payOk.status, 'ok', payOk.msg);
  const orderCit = parseCitation(`[order-service@${orderCommit}] src/main/java/com/fictionmart/order/OrderController.java:14-16`).cit;
  assert.equal(resolver.resolve(orderCit, { pageCommit: orderCommit }).status, 'ok');
  const wrongOnOrder = parseCitation(`[order-service@${payCommit}] src/main/java/com/fictionmart/order/OrderController.java:14-16`).cit;
  const bad = resolver.resolve(wrongOnOrder, { pageCommit: orderCommit });
  assert.equal(bad.status, 'error');
  assert.equal(bad.code, 'citation-commit-mismatch');
});

test('citations resolve against the clone: the code exists at that commit and the lines are in range', () => {
  const ws = copyDemoWithClone();
  // citing the retry at the OLD commit's file would be out of range: charge.ts had 5 lines at 75319f4
  edit(ws, 'kb/flows/place-order.md', 'src/payments/charge.ts:1-5', 'src/payments/charge.ts:1-10');
  const r = lint(ws);
  assert.ok(codesOf(r).includes('citation-range'), r.stdout);
});

