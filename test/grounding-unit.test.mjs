// Citation and diagram unit checks plus demo hygiene (fast; no planted KB integration).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { copyDemoWithClone, script, readFile, write, node, DEMO } from './helpers.mjs';
import { parseCitation, parseFootnotes, createResolver } from '../engine/scripts/lib/citations.mjs';
import { segmentBody, needsCitation, isDiagramLegendLine } from '../engine/scripts/lib/claims.mjs';
import { loadManifest, loadLocal } from '../engine/scripts/lib/workspace.mjs';
import { wsWithLearnRepos, getLearnFixtureRepos } from './helpers-learn.mjs';
import { spawnSync } from 'node:child_process';
import { diagramModel, uncoveredElements } from '../engine/scripts/lib/diagram-model.mjs';

const LIFECYCLE = 'kb/domain/order-lifecycle.md';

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

test('short code quote passes when it equals the full cited line', () => {
  const { ws, order } = wsWithLearnRepos();
  const commit = spawnSync('git', ['-C', order, 'rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const resolver = createResolver(ws, loadManifest(ws), loadLocal(ws));
  const cit = parseCitation(`[order-service@${commit}] src/main/java/com/fictionmart/order/OrderController.java:10-10 "@RestController"`).cit;
  const res = resolver.resolve(cit, { pageCommit: commit });
  assert.equal(res.status, 'ok', res.msg ?? res.code);
  const partial = parseCitation(`[order-service@${commit}] src/main/java/com/fictionmart/order/OrderController.java:10-15 "@RestController"`).cit;
  const bad = resolver.resolve(partial, { pageCommit: commit });
  assert.equal(bad.status, 'error');
  assert.equal(bad.code, 'citation-quote-short');
});

test('diagram legend line is exempt from needsCitation', () => {
  const legend = 'Legend: solid arrow = REST; dotted arrow = Kafka/MQ; thick arrow = database or cache.';
  assert.ok(isDiagramLegendLine(legend));
  assert.equal(needsCitation({ kind: 'paragraph', text: legend, refs: [] }, {}), false);
});

test('segmentBody finds the units that need a citation, skipping the banner, comments, links-only lines and questions', () => {
  const body = ['# T', '', '<!-- aik:status - x -->', '> **Review status.** x', '<!-- /aik:status -->', '', '> One line.', '', '[Glossary](g.md)', '', 'A claim. [^1]', '', 'A bare claim.', '', '## Open questions', '', '- Is it so?', '- It is so.', '', '## Evidence', '', '[^1]: [a] L1-1 "x"'].join('\n');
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
  assert.ok(!fs.existsSync(path.join(DEMO, '.aik', 'local.yaml')));
  assert.ok(!fs.existsSync(path.join(DEMO, '.aik', 'verify')));
  assert.match(readFile(path.join(DEMO, '.gitignore')), /\.aik\/verify\//);
  void write; void node;
});
test('the status banner is one short line: state of the review, second-agent check, human date and short source commit; the markers stay for sync-status', async () => {
  const { bannerText, reviewSummary, reviewDetails, humanDate, withBanner, stripBanner, contentHash } = await import('../engine/scripts/lib/status.mjs');
  const body = '# T\n\nA claim. [^1]\n';
  const data = { title: 'T', evidence: 'verified', verified_at: { date: '2026-11-15', commit: '01117ba4e5d6f7a8b9c0' } };
  assert.equal(humanDate('2026-11-19'), '19 Nov 2026');
  assert.equal(humanDate('2026-01-05'), '5 Jan 2026');
  assert.equal(humanDate('not a date'), 'not a date');
  assert.equal(reviewSummary(data, body), 'Draft · not agent-checked · source 01117ba');
  const hash = contentHash(data, body);
  const checked = { ...data, verification: { verified_by: 'agent', date: '2026-11-19', claims_checked: 7, content_hash: hash } };
  assert.equal(reviewSummary(checked, body), 'Draft · agent-checked 19 Nov 2026 · source 01117ba');
  assert.equal(reviewSummary({ ...checked, human_review: { reviewed_by: 'Ada', date: '2026-11-20', content_hash: hash } }, body), 'Reviewed by Ada 20 Nov 2026 · agent-checked 19 Nov 2026 · source 01117ba');
  assert.equal(reviewSummary(checked, `${body}An edit.\n`), 'Draft · agent check out of date · source 01117ba', 'an edit after the check is shown');
  assert.equal(reviewSummary({ ...checked, human_review: { reviewed_by: 'Ada', date: '2026-11-20', content_hash: 'old' } }, body), 'Changed since review · agent-checked 19 Nov 2026 · source 01117ba');
  assert.equal(reviewSummary({ title: 'T' }, body), 'Draft · not agent-checked', 'no commit recorded: no source part');
  assert.equal(reviewSummary({ ...data, evidence: 'inferred' }, body, { inference: 'label' }), 'Draft · not agent-checked · source 01117ba · contains labelled inferences');
  const lines = bannerText(checked, body);
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^<!-- aik:status - generated by scripts\/sync-status\.mjs/);
  assert.equal(lines[1], '> Draft · agent-checked 19 Nov 2026 · source 01117ba');
  assert.equal(lines[2], '<!-- /aik:status -->');
  assert.ok(lines[1].length < 80);
  assert.doesNotMatch(lines.join('\n'), /Review status|An agent drafted/);
  const details = reviewDetails(checked, body).join('\n');
  assert.match(details, /Second-agent check: \*\*Passed on 19 Nov 2026\*\* \(7 claims checked/);
  assert.match(details, /Checked against the sources on 15 Nov 2026, at commit 01117ba4e5d6f7a8b9c0/, 'the full hash lives in the details');
  const placed = withBanner(body, lines);
  assert.equal(stripBanner(placed).replace(/\n{2,}/g, '\n'), body.replace(/\n{2,}/g, '\n'));
  assert.equal(withBanner(placed, lines), placed, 'writing the banner twice changes nothing');
});

test('humanDate formats only real calendar dates (ISO date or timestamp); anything else is shown as written', async () => {
  const { humanDate } = await import('../engine/scripts/lib/status.mjs');
  assert.equal(humanDate('2026-11-19'), '19 Nov 2026');
  assert.equal(humanDate('2026-01-05T08:30:00Z'), '5 Jan 2026');
  assert.equal(humanDate('2024-02-29'), '29 Feb 2024', 'a leap day');
  for (const bad of ['2026-02-30', '2026-13-01', '2026-00-10', '2026-04-31', '2025-02-29', '19 Nov 2026', 'yesterday', '', null, undefined]) {
    assert.equal(humanDate(bad), String(bad ?? ''), `${bad} is left as written`);
  }
});
