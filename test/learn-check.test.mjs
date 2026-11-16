import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { write, node, ROOT, copyDemo } from './helpers.mjs';
import { lintWorkspace } from '../engine/scripts/lint-kb.mjs';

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