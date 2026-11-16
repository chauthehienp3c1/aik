// Citation and diagram unit checks plus demo hygiene (fast; no planted KB integration).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { copyDemoWithClone, script, readFile, write, node, DEMO } from './helpers.mjs';
import { parseCitation, parseFootnotes } from '../engine/scripts/lib/citations.mjs';
import { segmentBody, needsCitation } from '../engine/scripts/lib/claims.mjs';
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