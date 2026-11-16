import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmp, write, node, ROOT, copyDemo } from './helpers.mjs';

const LEARN = path.join(ROOT, 'engine/scripts/learn.mjs');
const learn = (ws, ...args) => node([LEARN, '--workspace', ws, ...args]);

const goodMap = `---
title: Service map
sources: []
---

# Service map

\`\`\`mermaid
flowchart LR
  orderSvc["order-service"]
  paymentSvc["payment-service"]
  orderSvc -->|"REST POST /payments/charge"| paymentSvc [^1]
\`\`\`

Sample (**real**):

\`\`\`json
{"orderId": "ORD-001"}
\`\`\`

[^1]: [order-service@abcdef0] src/main/java/com/fictionmart/order/PaymentClient.java:8-8 "PaymentClient"
`;

test('check passes a valid service map page', () => {
  const ws = copyDemo();
  write(path.join(ws, 'kb/system/service-map.md'), goodMap);
  const r = learn(ws, 'check', 'kb/system/service-map.md');
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('check rejects uncited and untyped arrows, too many nodes, unlabelled samples, and secrets', () => {
  const ws = copyDemo();
  const thirteen = Array.from({ length: 13 }, (_, i) => `  n${i}[\"Node ${i}\"]`).join('\n');
  write(path.join(ws, 'kb/system/bad-map.md'), `---
title: Bad
sources: []
---

\`\`\`mermaid
flowchart LR
${thirteen}
  n0 --> n1
  n1 -->|"REST"| n2
  n2 -.-> n3
\`\`\`

\`\`\`json
{"apiKey": "ghp_12345678901234567890123456789012345678901234567890"}
\`\`\`
`);
  const r = learn(ws, 'check', 'kb/system/bad-map.md');
  assert.equal(r.status, 2);
  assert.match(r.stdout, /13 nodes/);
  assert.match(r.stdout, /no footnote citation/);
  assert.match(r.stdout, /no type label/);
  assert.match(r.stdout, /no \*\*real\*\*/);
  assert.match(r.stdout, /GitHub token/);
});