import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { write, node, ROOT, copyDemo } from './helpers.mjs';
import { lintWorkspace } from '../engine/scripts/lint-kb.mjs';
import { wsWithLearnRepos } from './helpers-learn.mjs';

const LEARN = path.join(ROOT, 'engine/scripts/learn.mjs');
const learn = (ws, ...args) => node([LEARN, '--workspace', ws, ...args]);

const servicePage = `---
title: order-service
summary: Orders call payment over REST and Kafka.
roles: [developer]
kind: system
sources:
  - repo: order-service
verified_at: { date: 2026-11-16, commit: c1 }
evidence: documented-only
---

# order-service

> Orders call payment over REST and Kafka.

## What it does

It exposes HTTP APIs as order-service. [^1]
It calls payment-service to charge. [^2]
It uses the payments table for storage. [^3]
A Client can place order through the HTTP API. [^5]

## Input / output / storage

| Kind | What | Evidence |
|---|---|---|
| REST out | POST /payments/charge | [^2] |

## Context

\`\`\`mermaid
flowchart LR
  orderSvc["order-service"]
  payDb[("payments")]
  orderSvc ==> payDb
\`\`\`

Legend: solid arrow = REST; dotted arrow = Kafka/MQ; thick arrow = database or cache.

## Main flow

\`\`\`mermaid
sequenceDiagram
  participant Client
  participant Order as order-service
  participant Pay as payment-service
  Client->>Order: place order
  Order->>Pay: POST /payments/charge
  Pay-->>Order: accepted
\`\`\`

| Step | What | Sample | Evidence |
|---|---|---|---|
| 1 | Feign client posts charge | see below | [^2] |

Sample (**derived from the class, not observed**):

\`\`\`json
{"orderId": "ORD-1"}
\`\`\`

## Business rules

- POST charge mapping on PaymentClient. [^2]

## Code layout and main libraries

- Spring Boot web starter in build.gradle.kts. [^4]

## Documents versus code

| Doc says | Code says | Status |
|---|---|---|
| n/a | n/a | aligned |

## Open questions

None.

## Evidence

[^1]: [order-service@c1] src/main/java/com/fictionmart/order/OrderController.java:20-20 "order-service exposes REST for orders"
[^2]: [order-service@c1] src/main/java/com/fictionmart/order/PaymentClient.java:8-8 "order-service payment-service POST /payments/charge"
[^3]: [order-service@c1] src/main/java/com/fictionmart/order/OrderPaymentsRef.java:7-7 "order-service payments"
[^4]: [order-service@c1] build.gradle.kts:6-6
[^5]: [order-service@c1] src/main/java/com/fictionmart/order/OrderController.java:20-20 "Client place order order-service"
`;

const mapPage = `---
title: Service map
summary: Learn fixture service map.
roles: [developer]
kind: system
sources:
  - repo: order-service
  - repo: payment-service
verified_at: { date: 2026-11-16, commit: c1 }
evidence: documented-only
---

# Service map

> Learn fixture service map.

\`\`\`mermaid
flowchart LR
  orderSvc["order-service"]
  paySvc["payment-service"]
  orderSvc -->|"REST POST /payments/charge"| paySvc
\`\`\`

Legend: solid arrow = REST; dotted arrow = Kafka/MQ; thick arrow = database or cache.

## Who talks to whom

| From | To | Type | What | Evidence |
|---|---|---|---|---|
| order-service | payment-service | REST | POST /payments/charge | [^1] |

## Not drawn

| Type | What | Status | Question |
|---|---|---|---|
| REST | GET /nope | unmatched | Which service serves GET /nope? |

## Evidence

[^1]: [order-service@c1] src/main/java/com/fictionmart/order/PaymentClient.java:8-8 "PostMapping /payments/charge"
`;

test('template-filled service page passes learn check and lint-kb', () => {
  const { ws } = wsWithLearnRepos();
  write(path.join(ws, 'kb/system/order-service.md'), servicePage);
  const r = learn(ws, 'check', 'kb/system/order-service.md');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const findings = lintWorkspace(ws).findings.filter((f) => f.file === 'kb/system/order-service.md' && f.level === 'error' && /^diagram-/.test(f.code));
  assert.equal(findings.length, 0, JSON.stringify(findings));
});

test('template-filled service map passes learn check and lint-kb', () => {
  const { ws } = wsWithLearnRepos();
  write(path.join(ws, 'kb/system/service-map.md'), mapPage);
  const r = learn(ws, 'check', 'kb/system/service-map.md');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const findings = lintWorkspace(ws).findings.filter((f) => f.file === 'kb/system/service-map.md' && f.level === 'error' && /^diagram-/.test(f.code));
  assert.equal(findings.length, 0, JSON.stringify(findings));
});

test('aik-learn skill is registered like other verbs', () => {
  const skill = path.join(ROOT, 'engine/skills/aik-learn/SKILL.md');
  assert.ok(fs.existsSync(skill));
  assert.match(fs.readFileSync(skill, 'utf8'), /^---\nname: aik-learn/);
});