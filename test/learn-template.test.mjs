import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { write, node, ROOT } from './helpers.mjs';
import { lintWorkspace } from '../engine/scripts/lint-kb.mjs';
import { wsWithLearnRepos, getLearnFixtureRepos } from './helpers-learn.mjs';
import { loadManifest } from '../engine/scripts/lib/workspace.mjs';
import { extractSpringFacts } from '../engine/scripts/lib/profiles/spring.mjs';
import { buildLearnOutline } from '../engine/scripts/lib/learn-outline.mjs';

const LEARN = path.join(ROOT, 'engine/scripts/learn.mjs');
const SYNC = path.join(ROOT, 'engine/scripts/sync-status.mjs');
const learn = (ws, ...args) => node([LEARN, '--workspace', ws, ...args]);
const syncStatus = (ws) => node([SYNC, '--workspace', ws]);

const TPL = (name) => fs.readFileSync(path.join(ROOT, 'engine/templates', name), 'utf8');

function shortRepoCommit(repoDir) {
  return spawnSync('git', ['-C', repoDir, 'rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
}

function citeFootnote(ws, repo, file, lines, find) {
  const args = [path.join(ROOT, 'engine/scripts/cite.mjs'), 'code', repo, file, '--lines', lines, '--workspace', ws];
  if (find) args.push('--find', find);
  const out = spawnSync(process.execPath, args, { encoding: 'utf8' });
  assert.equal(out.status, 0, out.stderr || out.stdout);
  const line = out.stdout.split('\n').find((l) => /^\s+\d+\s+\|/.test(l));
  assert.ok(line, 'cite.mjs printed no line');
  const quoted = line.replace(/^\s+\d+\s+\|\s*/, '').trim().replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const head = out.stdout.match(/Citation head: \[([^\]]+)\] ([^:]+):/);
  assert.ok(head, 'missing citation head');
  const commit = head[1].split('@')[1];
  return `[${head[1]}] ${head[2]}:${lines} "${quoted}"`;
}

function stripTemplateComment(text) {
  return text.replace(/<!--[\s\S]*?-->\n\n?/g, '');
}

function lintErrors(ws, rel) {
  return lintWorkspace(ws).findings.filter((f) => f.file === rel && f.level === 'error');
}

test('shipped service template fills to a page that passes learn check and lint-kb', () => {
  const { ws } = wsWithLearnRepos();
  const { order } = getLearnFixtureRepos();
  const commit = shortRepoCommit(order);
  const summary = 'Learn fixture order-service summary.';
  const facts = extractSpringFacts('order-service', commit, order);
  const outline = buildLearnOutline('order-service', commit, facts);
  const erBlock = outline.database.erDiagramSkeleton ?? 'erDiagram\n  orders {\n    string id PK\n  }';
  const f = (file, lines, find) => citeFootnote(ws, 'order-service', file, lines, find);

  let page = stripTemplateComment(TPL('service.md'));
  for (const [a, b] of [
    ['<Service name, e.g. "order-service">', 'order-service'],
    ['<Service name>', 'order-service'],
    ['<Service>', 'order-service'],
    ['<source-id>', 'order-service'],
    ['<service/root/>', 'src/main/java/com/fictionmart/order/'],
    ['<Datastore>', 'orders'],
    ['YYYY-MM-DD', '2026-11-16'],
    ['<hex-commit-hash>', commit],
    ['<One line: what this service does in the system.>', summary],
    ['<Business role in plain language — README, package metadata, or inventory.>', 'Fixture order API posts charges downstream.'],
    ['<@SpringBootApplication class or documented main>', 'No @SpringBootApplication in fixture (open question).'],
    ['<top-level Java packages or module layout>', 'com.fictionmart.order'],
    ['<POST>', 'POST'],
    ['</path>', '/api/orders'],
    ['<one line>', 'Creates orders.'],
    ['<@PreAuthorize, Bean Validation, or "not found">', 'not found in scan'],
    ['<Kafka, DB, Feign — cite lines>', 'PaymentClient charge POST'],
    ['<none — or method>', 'none'],
    ['<detail or open question>', ''],
    ['<Kafka/MQ>', 'Kafka'],
    ['<repo or unknown>', 'payment-service'],
    ['<name>', 'order.created'],
    ['<Avro/OpenAPI sample or open question>', 'open question'],
    ['<listener class purpose>', 'n/a inbound'],
    ['<Main use case>', 'Place order'],
    ['<repo>-<flow>', 'order-service-place-order'],
    ['<one cited line>', 'OrderController posts charge via PaymentClient.'],
    ['<Feign / WebClient>', 'PaymentClient'],
    ['<POST>', 'POST'],
    ['</path>', '/payments/charge'],
    ['<feign.client or open question>', 'open question'],
    ['<Kafka>', 'Kafka'],
    ['<topic>', 'order.created'],
    ['<matched repo or open question>', 'payment-service'],
    ['<cron / fixedRate / unresolved>', 'none in fixture'],
    ['<method>', 'n/a'],
    ['<behaviour from code comments or body>', 'n/a'],
    ['<comment, doc, or open question>', 'open question'],
    ['<DB/Kafka/REST>', 'REST to payment-service'],
    ['<table_name>', 'orders'],
    ['string <column> PK', 'string id PK'],
    ['<orders>', 'orders'],
    ['<as migration or entity states>', 'orders table from migration'],
    ['<id VARCHAR PK, …>', 'id VARCHAR PK'],
    ['<JpaRepository / SQL cite>', 'OrderRepository'],
    ['<One plain line per rule or validation the code shows.>', 'DuplicateOrderException on conflict.'],
    ['<Package layout and main dependencies as the build files list them, cited.>', 'Spring Boot in build.gradle.kts.'],
    ['<Gaps and unresolved facts as questions — also list each row from `learn.mjs outline` openQuestions.>', ''],
    ['| <claim from an ingested doc, cited> | <what the code shows, cited> | open finding / aligned / doc-only |', ''],
  ]) page = page.replaceAll(a, b);

  page = page.replace(/^summary:.*$/m, `summary: ${summary}`);
  page = page.replace('> <The same one-line summary.>', `> ${summary}`);
  page = page.replace(
    /paths: \[src\/main\/java\/com\/fictionmart\/order\/[^\]]*\]/,
    'paths: [src/main/java/com/fictionmart/order/, build.gradle.kts, src/main/resources/db/migration/]',
  );
  page = page.replace(
    /```mermaid\nerDiagram[\s\S]*?```/,
    `\`\`\`mermaid\n${erBlock}\n\`\`\``,
  );
  page = page.replace(
    /## Documents versus code[\s\S]*?## Open questions/,
    '## Documents versus code\n\n| Doc says | Code says | Status |\n|---|---|---|\n\n## Open questions\n\n',
  );
  page = page.replace(
    'Legend: solid arrow = REST; dotted arrow = Kafka/MQ; thick arrow = database or cache.',
    'Legend: solid arrow = REST; dotted arrow = Kafka/MQ; thick arrow = database or cache. [^12]',
  );
  const ctxNote = 'Context diagram: order-service and Postgres orders. [^3]\n\n';
  page = page.replace('## Context\n', `${ctxNote}## Context\n`);

  page = page.replace(
    /^## Evidence[\s\S]*/m,
    `## Evidence

[^1]: ${f('src/main/java/com/fictionmart/order/OrderController.java', '14-16', 'PostMapping')}
[^2]: ${f('src/main/resources/db/migration/V1__orders.sql', '1-1', 'CREATE')}
[^3]: ${f('src/main/resources/db/migration/V1__orders.sql', '1-3', 'orders')}
[^4]: ${f('src/main/java/com/fictionmart/order/OrderController.java', '14-16', 'PostMapping')}
[^5]: ${f('src/main/java/com/fictionmart/order/OrderController.java', '1-1', 'package')}
[^6]: ${f('src/main/java/com/fictionmart/order/OrderEventProducer.java', '15-16', 'order.created')}
[^7]: ${f('src/main/java/com/fictionmart/order/PaymentClient.java', '6-9', 'PostMapping')}
[^8]: ${f('src/main/java/com/fictionmart/order/PaymentClient.java', '8-9', 'PostMapping')}
[^9]: ${f('src/main/java/com/fictionmart/order/OrderEventProducer.java', '15-16', 'send')}
[^10]: ${f('src/main/java/com/fictionmart/order/OrderController.java', '1-1', 'package')}
[^11]: ${f('src/main/java/com/fictionmart/order/OrderRepository.java', '1-5', 'interface')}
[^12]: ${f('src/main/java/com/fictionmart/order/OrderPaymentsRef.java', '7-8', 'payments')}
[^13]: ${f('src/main/java/com/fictionmart/order/DuplicateOrderException.java', '1-3', 'class')}
[^14]: ${f('build.gradle.kts', '5-6', 'spring-boot')}
`,
  );

  write(path.join(ws, 'kb/flows/order-service-place-order.md'), '# Place order\n\n> Flow stub for link check.\n\nstatus: placeholder\n');
  const rel = 'kb/system/order-service.md';
  write(path.join(ws, rel), page);
  assert.equal(syncStatus(ws).status, 0);
  const chk = learn(ws, 'check', rel);
  assert.equal(chk.status, 0, chk.stdout + chk.stderr);
  const findings = lintErrors(ws, rel);
  assert.equal(findings.length, 0, JSON.stringify(findings, null, 2));
});

test('component service page with a sequenceDiagram fails lint-kb mermaid-type', () => {
  const { ws } = wsWithLearnRepos();
  const { order } = getLearnFixtureRepos();
  const commit = shortRepoCommit(order);
  const summary = 'Learn fixture order-service summary.';
  let page = stripTemplateComment(TPL('service.md'));
  page = page.replace(/^summary:.*$/m, `summary: ${summary}`);
  page = page.replace('> <The same one-line summary.>', `> ${summary}`);
  page = page.replace('<hex-commit-hash>', commit);
  page = page.replace('<source-id>', 'order-service');
  page = page.replace(
    '## Context\n',
    '## Context\n\n```mermaid\nsequenceDiagram\n  A->>B: probe\n```\n\n',
  );
  const rel = 'kb/system/order-service-seq.md';
  write(path.join(ws, rel), page);
  const findings = lintErrors(ws, rel);
  assert.ok(findings.some((f) => f.code === 'mermaid-type'), JSON.stringify(findings, null, 2));
});

test('shipped service-flow template fills to a page that passes learn check and lint-kb', () => {
  const { ws } = wsWithLearnRepos();
  const { order } = getLearnFixtureRepos();
  const commit = shortRepoCommit(order);
  const summary = 'Place order via order-service.';
  let page = stripTemplateComment(TPL('service-flow.md'));
  page = page.replace(/^summary:.*$/m, `summary: ${summary}`);
  page = page.replace('> <The same one-line summary.>', `> ${summary}`);
  for (const [a, b] of [
    ['<Flow name, e.g. "order-service — place order">', 'order-service — place order'],
    ['<Flow name>', 'Place order'],
    ['<Service>', 'order-service'],
    ['<Downstream>', 'payment-service'],
    ['<source-id>', 'order-service'],
    ['<service/root/>', 'src/main/java/com/fictionmart/order/'],
    ['paths: [<service/root/>, <paths/for/this/flow/>]', 'paths: [src/main/java/com/fictionmart/order/]'],
    ['participant Caller', 'participant Client'],
    ['participant This as <Service>', 'participant Order as order-service'],
    ['participant Down as <Downstream>', 'participant Pay as payment-service'],
    ['Caller->>This: <request>', 'Client->>Order: place order'],
    ['This->>Down: <call>', 'Order->>Pay: POST /payments/charge'],
    ['Down-->>This: <response>', 'Pay-->>Order: accepted'],
    ['This-->>Caller: <response>', 'Order-->>Client: accepted'],
    ['YYYY-MM-DD', '2026-11-16'],
    ['<hex-commit-hash>', commit],
    ['<One line: what request enters, what leaves, and which neighbour is called.>', summary],
    ['<1>', '1'],
    ['<what happens, cited>', 'Feign client posts charge'],
    ['<request>', 'place order'],
    ['<call>', 'POST /payments/charge'],
    ['<response>', 'accepted'],
    ['<Gaps and unresolved facts as questions, also on [open-questions](../open-questions.md).>', ''],
  ]) page = page.replaceAll(a, b);

  const seqNote = [
    'Client Order Pay place order POST /payments/charge accepted order-service payment-service. [^1]',
    '',
  ].join('\n');
  page = page.replace('## Follow one request\n', `## Follow one request\n\n${seqNote}`);
  page = page.replace(/Sample \(\*\*real\*\*\):[\s\S]*?```\n\n/, '');

  const f = (file, lines, find) => citeFootnote(ws, 'order-service', file, lines, find);
  page = page.replace(
    /^## Evidence[\s\S]*/m,
    `## Evidence

[^1]: ${f('src/main/java/com/fictionmart/order/PaymentClient.java', '6-9', 'PostMapping')}
`,
  );

  const rel = 'kb/flows/order-service-place-order.md';
  write(path.join(ws, rel), page);
  assert.equal(syncStatus(ws).status, 0);
  const chk = learn(ws, 'check', rel);
  assert.equal(chk.status, 0, chk.stdout + chk.stderr);
  const findings = lintErrors(ws, rel);
  assert.equal(findings.length, 0, JSON.stringify(findings, null, 2));
});

test('shipped service-map template fills to a page that passes learn check and lint-kb', () => {
  const { ws } = wsWithLearnRepos();
  const { order } = getLearnFixtureRepos();
  const commit = shortRepoCommit(order);
  const summary = 'Learn fixture order and payment integration map.';
  let page = stripTemplateComment(TPL('service-map.md'));
  page = page.replace(/^summary:.*$/m, `summary: ${summary}`);
  for (const [a, b] of [
    ['<source-id-a>', 'order-service'],
    ['<source-id-b>', 'payment-service'],
    ['<order-service>', 'order-service'],
    ['<payment-service>', 'payment-service'],
    ['<topic.name>', 'order.created'],
    ['<payments>', 'payments'],
    ['<path>', 'payments/charge'],
    ['YYYY-MM-DD', '2026-11-16'],
    ['<hex-commit-hash>', commit],
    ['<The same one-line summary.>', summary],
  ]) page = page.replaceAll(a, b);

  page = page.replace(
    /## Not drawn[\s\S]*?(?=## Evidence)/m,
    '',
  );

  const fOrder = (file, lines, find) => citeFootnote(ws, 'order-service', file, lines, find);
  const fPay = (file, lines, find) => citeFootnote(ws, 'payment-service', file, lines, find);
  page = page.replace(
    /^## Evidence[\s\S]*/m,
    `## Evidence

[^1]: ${fOrder('src/main/java/com/fictionmart/order/PaymentClient.java', '8-9', 'PostMapping')}
[^2]: ${fOrder('src/main/java/com/fictionmart/order/OrderEventProducer.java', '15-16', 'order.created')}
[^3]: ${fPay('src/main/java/com/fictionmart/payment/OrderPaidListener.java', '8-8', 'KafkaListener')}
[^4]: ${fOrder('src/main/java/com/fictionmart/order/OrderPaymentsRef.java', '7-8', 'Table')}
[^5]: ${fOrder('build.gradle.kts', '5-6', 'spring-boot')}
`,
  );

  const intro = 'The map includes order-service, payment-service, Kafka: order.created, and Postgres: payments. [^1]\n\n';
  page = page.replace('# Service map\n\n> ', `# Service map\n\n${intro}> `);
  page = page.replace(
    'Legend: solid arrow = REST; dotted arrow = Kafka/MQ; thick arrow = database or cache.',
    'Legend: solid arrow = REST; dotted arrow = Kafka/MQ; thick arrow = database or cache. [^5]',
  );

  const rel = 'kb/system/service-map.md';
  write(path.join(ws, rel), page);
  assert.equal(syncStatus(ws).status, 0);
  const chk = learn(ws, 'check', rel);
  assert.equal(chk.status, 0, chk.stdout + chk.stderr);
  const findings = lintErrors(ws, rel);
  assert.equal(findings.length, 0, JSON.stringify(findings, null, 2));
});