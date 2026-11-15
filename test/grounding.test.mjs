// Grounding: what the script layer catches (planted errors in a copy of the demo), and the units that make it up.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { copyDemo, copyDemoWithClone, script, edit, readFile, write, codesOf, node, DEMO } from './helpers.mjs';
import { parseCitation, parseFootnotes, quoteAppearsIn, normalizedHash } from '../engine/scripts/lib/citations.mjs';
import { segmentBody, needsCitation } from '../engine/scripts/lib/claims.mjs';
import { diagramModel, uncoveredElements } from '../engine/scripts/lib/diagram-model.mjs';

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

for (const [name, rel, from, to, code] of PLANTED) {
  test(`planted error caught: ${name} -> ${code}`, () => {
    const { r, codes } = plant(rel, from, to);
    assert.equal(r.status, 1, `lint should fail:\n${r.stdout}`);
    assert.ok(codes.includes(code), `expected ${code}, got ${[...new Set(codes)].join(', ')}\n${r.stdout}`);
  });
}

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
  edit(ws, 'atlas.config.yaml', 'grounding:\n  inference: forbid', 'grounding:\n  inference: label');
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

test('citations resolve against the clone: the code exists at that commit and the lines are in range', () => {
  const ws = copyDemoWithClone();
  // citing the retry at the OLD commit's file would be out of range: charge.ts had 5 lines at 75319f4
  edit(ws, 'kb/flows/place-order.md', 'src/payments/charge.ts:1-5', 'src/payments/charge.ts:1-10');
  const r = lint(ws);
  assert.ok(codesOf(r).includes('citation-range'), r.stdout);
});

// --- units ---------------------------------------------------------------------------------------------

test('parseCitation reads the four forms and rejects the rest with a reason', () => {
  assert.deepEqual(parseCitation('[pebble-api@2d462c2] src/a.ts:4-9').cit, { source: 'pebble-api', commit: '2d462c2', quote: null, kind: 'code', path: 'src/a.ts', start: 4, end: 9 });
  assert.equal(parseCitation('[doc] L12-14 "a quote that is long enough"').cit.kind, 'lines');
  assert.equal(parseCitation('[t] @12:31 "a quote that is long enough"').cit.ts, '00:12:31');
  assert.equal(parseCitation('[prs] #123 "a quote that is long enough"').cit.pr, 123);
  for (const bad of ['see the readme', '[x] somewhere', '[x] L9-3', '[x] L0-3']) assert.ok(parseCitation(bad).error, bad);
});

test('parseFootnotes ignores code fences and inline code', () => {
  const { defs, refs } = parseFootnotes('Text [^1] and `[^9]`.\n\n```\n[^8]: not a def\n```\n\n[^1]: [a] L1-1 "x"\n');
  assert.deepEqual(refs.map((r) => r.id), ['1']);
  assert.deepEqual(defs.map((d) => d.id), ['1']);
});

test('segmentBody finds the units that need a citation, skipping the banner, comments, links-only lines and questions', () => {
  const body = ['# T', '', '<!-- atlas:status - x -->', '> **Review status.** x', '<!-- /atlas:status -->', '', '> One line.', '', '[Glossary](g.md)', '', 'A claim. [^1]', '', 'A bare claim.', '', '## Open questions', '', '- Is it so?', '- It is so.', '', '## Evidence', '', '[^1]: [a] L1-1 "x"'].join('\n');
  const { units } = segmentBody(body, 1);
  const sneaky = segmentBody('[The service retries every failed payment three times before giving up](glossary.md)\n\n[Glossary](glossary.md)', 1).units;
  assert.deepEqual(sneaky.filter((u) => needsCitation(u, {})).length, 1, 'a long sentence inside link text is a claim; a short link is navigation');
  const bare = units.filter((u) => needsCitation(u, { summary: 'One line.' })).map((u) => u.text);
  assert.deepEqual(bare, ['A bare claim.', '- It is so.']);
});

test('diagram model: boxes and arrows of each type, and which are uncovered by cited text', () => {
  const m = diagramModel('flowchart LR\n  A[checkout] --> B[charge]\n  B --> C[(provider)]');
  assert.equal(m.nodes.size, 3);
  assert.equal(m.edges.length, 2);
  const u = uncoveredElements(m, ['checkout calls charge']);
  assert.deepEqual(u.nodes.map((n) => n.label), ['provider']);
  assert.equal(u.edges.length, 1);
  const s = diagramModel('sequenceDiagram\n  participant A as checkout\n  A->>B: charge');
  assert.ok(s.edges.length >= 1);
  const st = diagramModel('stateDiagram-v2\n  [*] --> placed\n  placed --> paid');
  assert.equal(st.edges.length, 2);
  assert.ok(diagramModel('erDiagram\n  ORDER ||--o{ LINE : has').edges.length >= 1);
});

test('the CLI never lets an agent write a human review: review.mjs needs an interactive terminal', () => {
  const ws = copyDemoWithClone();
  const r = script(ws, 'review.mjs', [LIFECYCLE, '--by', 'Somebody']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /interactive terminal/);
  assert.doesNotMatch(readFile(path.join(ws, LIFECYCLE)), /human_review/);
});

test('the demo workspace has no machine-local state committed', () => {
  assert.ok(!fs.existsSync(path.join(DEMO, '.atlas', 'local.yaml')));
  assert.ok(!fs.existsSync(path.join(DEMO, '.atlas', 'verify')));
  assert.match(readFile(path.join(DEMO, '.gitignore')), /\.atlas\/verify\//);
  void write; void node;
});
