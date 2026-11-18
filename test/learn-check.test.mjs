import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { write, node, ROOT, copyDemo } from './helpers.mjs';
import { lintWorkspace } from '../engine/scripts/lint-kb.mjs';
import { checkLearnPage } from '../engine/scripts/lib/learn-check.mjs';

const LEARN = path.join(ROOT, 'engine/scripts/learn.mjs');
const LINT = path.join(ROOT, 'engine/scripts/lint-kb.mjs');
const learn = (ws, ...args) => node([LEARN, '--workspace', ws, ...args]);
const lint = (ws, ...args) => node([LINT, '--workspace', ws, ...args]);

const fmHeader = `title: Service map
kind: system
evidence: documented-only
summary: Service map for learn fixture tests.
sources: []
`;

const goodMap = `---
${fmHeader}---

# Service map

The map ties each arrow to a cited path in a cloned service. [^1]

\`\`\`mermaid
flowchart LR
  orderSvc["order-service"]
  paymentSvc["payment-service"]
  orderSvc -->|"REST POST /payments/charge"| paymentSvc
\`\`\`

Legend: solid arrow = REST; dotted = Kafka/MQ; thick = database or cache.

## Who talks to whom

| From | To | Type | What | Evidence |
|------|-----|------|------|----------|
| order-service | payment-service | REST | POST /payments/charge | [^1] |

Sample (**real**):

\`\`\`json
{"orderId": "ORD-001"}
\`\`\`

[^1]: [order-service@abcdef0] src/main/java/com/fictionmart/order/PaymentClient.java:8-8 "PaymentClient charge PostMapping"
`;

test('good service map passes learn check and lint-kb diagram coverage', () => {
  const ws = copyDemo();
  write(path.join(ws, 'kb/system/service-map.md'), goodMap);
  const page = 'kb/system/service-map.md';
  const diagramLint = lintWorkspace(ws).findings.filter((f) => f.file === page && /diagram-(edge|node)-uncited/.test(f.code));
  assert.equal(diagramLint.length, 0, JSON.stringify(diagramLint));
  const r = learn(ws, 'check', 'kb/system/service-map.md');
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('legend after a long diagram and style mismatch are reported', () => {
  const ws = copyDemo();
  const pad = Array.from({ length: 36 }, (_, i) => `  %% pad-${i}`).join('\n');
  write(path.join(ws, 'kb/system/long-map.md'), `---
title: Long
kind: system
evidence: documented-only
summary: Long diagram legend placement.
sources: []
---

\`\`\`mermaid
flowchart LR
${pad}
  n0["Node 0"]
  n1["Node 1"]
  n0 -->|"REST"| n1
\`\`\`

Legend: solid arrow = REST.

## Who talks to whom

| From | To | Type | What | Evidence |
|------|-----|------|------|----------|
| Node 0 | Node 1 | REST | ping | [^1] |

[^1]: Node 0 Node 1 ping cited
`);
  const r = learn(ws, 'check', 'kb/system/long-map.md');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /diagram has no legend under it/);
});

test('check rejects type or footnote or substring node hazards', () => {
  const ws = copyDemo();
  write(path.join(ws, 'kb/system/bad-map.md'), `---
title: Bad
kind: system
evidence: documented-only
summary: Bad map negative cases.
sources: []
---

\`\`\`mermaid
flowchart LR
  orderSvc["order-service-v2"]
  paySvc["payment-service"]
  orderSvc -.->|"Kafka order.events"| paySvc
\`\`\`

Legend: solid arrow = REST; dotted = Kafka/MQ.

## Who talks to whom

| From | To | Type | What | Evidence |
|------|-----|------|------|----------|
| order-service | payment-service | REST | order.events | [^0] |

Sample (**real**):

\`\`\`json
{"orderId": "ORD-001"}
\`\`\`

[^0]: uncited placeholder
`);
  const r = learn(ws, 'check', 'kb/system/bad-map.md');
  assert.equal(r.status, 2);
  assert.match(r.stdout, /Type.*does not match|missing a footnote|no matching row/);
});

test('diagram edge ids match as whole tokens not substrings', () => {
  const body = `---
title: Ids
kind: system
evidence: documented-only
summary: Token-safe node ids.
sources: []
---

\`\`\`mermaid
flowchart LR
  order["order"]
  orderDb["orderDb"]
  order -->|"REST"| orderDb
\`\`\`

Legend: solid arrow = REST.

## Who talks to whom

| From | To | Type | What | Evidence |
|------|-----|------|------|----------|
| order | orderDb | REST | ping | [^1] |

[^1]: order orderDb ping
`;
  const { problems } = checkLearnPage(body);
  assert.equal(problems.some((p) => /Type.*does not match/.test(p.message)), false);
});

test('two arrows between same pair use distinct source lines for style', () => {
  const body = `---
title: Pair
kind: system
evidence: documented-only
summary: Occurrence-ordered arrow style.
sources: []
---

\`\`\`mermaid
flowchart LR
  a["A"]
  b["B"]
  a -->|"REST"| b
  a -.->|"Kafka evt"| b
\`\`\`

Legend: solid arrow = REST; dotted = Kafka/MQ.

## Who talks to whom

| From | To | Type | What | Evidence |
|------|-----|------|------|----------|
| A | B | REST | ping | [^1] |
| A | B | Kafka | evt | [^2] |

[^1]: A B ping
[^2]: A B evt
`;
  const { problems } = checkLearnPage(body);
  assert.equal(problems.filter((p) => /Type.*does not match/.test(p.message)).length, 0);
});

test('flowchart with arrows and no who-talks-to-whom table fails check', () => {
  const body = `---
title: No table
kind: system-map
evidence: documented-only
summary: Map with arrows but no table.
sources: []
---

\`\`\`mermaid
flowchart LR
  a["A"]
  b["B"]
  a -->|"REST"| b
\`\`\`

Legend: solid arrow = REST; dotted arrow = Kafka/MQ; thick arrow = database or cache.
`;
  const { problems } = checkLearnPage(body);
  assert.ok(problems.some((p) => /no From \| To \| Type \| What \| Evidence table/.test(p.message)));
});

test('service context diagram without a Connections row fails check', () => {
  const body = `---
title: Svc
kind: component
evidence: documented-only
summary: Service missing Connections row.
sources: []
---

\`\`\`mermaid
flowchart LR
  svc["order-service"]
  store[("Postgres: payments")]
  svc ==>|"reads and writes"| store
\`\`\`

Legend: solid arrow = REST; dotted arrow = Kafka/MQ; thick arrow = database or cache.
`;
  const { problems } = checkLearnPage(body);
  assert.ok(problems.some((p) => /no From \| To \| Type \| What \| Evidence table/.test(p.message)));
});

test('kafka mention only in table does not satisfy dotted legend', () => {
  const body = `---
title: TableOnly
kind: system
evidence: documented-only
summary: Legend stops before table.
sources: []
---

\`\`\`mermaid
flowchart LR
  x["X"]
  y["Y"]
  x -.->|"Kafka t"| y
\`\`\`

## Who talks to whom

| From | To | Type | What | Evidence |
|------|-----|------|------|----------|
| X | Y | Kafka | t | [^1] |

Legend: Kafka appears here in the table only.

[^1]: X Y t
`;
  const { problems } = checkLearnPage(body);
  assert.ok(problems.some((p) => /no legend under it|does not describe dotted/.test(p.message)));
});
// ---- structure is the author's, grounding is the check's ----------------------------------------------------------------------

const servicePage = (body) => `---
title: ledger-service
kind: component
evidence: documented-only
summary: A service page whose sections follow its sources, not templates/service.md.
sources: []
---

# ledger-service

${body}`;

const groundedBody = `## Evidence

[^1]: [ledger-service@abcdef0] src/main/java/Poster.java:3-9 "Poster posts a journal entry"
[^2]: [ledger-service@abcdef0] src/main/java/Gateway.java:5-5 "Gateway calls the bank"

## How a journal entry is posted

The poster writes one entry per request. [^1]

## What it calls

\`\`\`mermaid
flowchart LR
  ledger["ledger-service"]
  bank["bank-gateway"]
  ledger -->|"REST POST /entries"| bank
\`\`\`

Legend: solid arrow = REST; dotted arrow = Kafka/MQ; thick arrow = database or cache.

| From | To | Type | What | Evidence |
|------|-----|------|------|----------|
| ledger-service | bank-gateway | REST | POST /entries | [^2] |
`;

test('learn check passes a service page with its own section order: no template section is required, none is ordered', () => {
  const page = servicePage(groundedBody);
  for (const must of ['Purpose and structure', 'Inbound surface', 'End-to-end flows', 'Outbound surface', 'Schedulers and jobs', 'Database', 'Open questions']) assert.ok(!page.includes(`## ${must}`), `fixture has no "## ${must}"`);
  assert.deepEqual(checkLearnPage(page).problems, []);
  const ws = copyDemo();
  write(path.join(ws, 'kb/system/ledger-service.md'), page);
  const r = learn(ws, 'check', 'kb/system/ledger-service.md');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  // a page with no database section needs no erDiagram, and a page that mentions one is not asked for it
  assert.equal(checkLearnPage(servicePage(`${groundedBody}\n## Database\n\nThe ledger table holds one row per entry. [^1]\n`)).problems.length, 0);
});

test('learn check still fails a service page with an uncited claim: a dangling footnote, an arrow no cited row backs, or a diagram with no legend', () => {
  const dangling = checkLearnPage(servicePage(groundedBody.replace(/\[\^1\]: [^\n]*\n/, '')));
  assert.ok(dangling.problems.some((p) => /footnote \[\^1\] has no definition/.test(p.message)), JSON.stringify(dangling.problems));
  const unbacked = checkLearnPage(servicePage(groundedBody.replace('| ledger-service | bank-gateway | REST | POST /entries | [^2] |', '| ledger-service | audit-log | REST | POST /audit | [^2] |')));
  assert.ok(unbacked.problems.some((p) => /bank-gateway" has no matching row|not backed by a cited who-talks-to-whom row/.test(p.message)), JSON.stringify(unbacked.problems));
  const noLegend = checkLearnPage(servicePage(groundedBody.replace(/Legend:[^\n]*\n/, '')));
  assert.ok(noLegend.problems.some((p) => /no legend under it/.test(p.message)), JSON.stringify(noLegend.problems));
  const ws = copyDemo();
  write(path.join(ws, 'kb/system/ledger-service.md'), servicePage(groundedBody.replace(/\[\^1\]: [^\n]*\n/, '')));
  const r = learn(ws, 'check', 'kb/system/ledger-service.md');
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout, /footnote \[\^1\] has no definition/);
});

test('learn check keeps its other grounding guards on a free-form page: the node cap and unlabelled or secret-looking samples', () => {
  const nodes = Array.from({ length: 13 }, (_, i) => `  n${i}["N${i}"]`).join('\n');
  const big = checkLearnPage(servicePage(`\`\`\`mermaid\nflowchart LR\n${nodes}\n\`\`\`\n`));
  assert.ok(big.problems.some((p) => /13 nodes; the limit is 12/.test(p.message)), JSON.stringify(big.problems));
  const sample = checkLearnPage(servicePage('```json\n{"token": "ghp_abcdefghijklmnopqrstuvwxyz0123456789"}\n```\n'));
  assert.ok(sample.problems.some((p) => /no \*\*real\*\* or \*\*derived/.test(p.message)));
});
