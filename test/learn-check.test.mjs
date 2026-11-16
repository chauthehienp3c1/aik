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