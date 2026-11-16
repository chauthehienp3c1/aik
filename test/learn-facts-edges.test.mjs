import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { node, ROOT } from './helpers.mjs';
import { getLearnFixtureRepos, wsWithLearnRepos } from './helpers-learn.mjs';
import { extractSpringFacts, joinEdges } from '../engine/scripts/lib/profiles/spring.mjs';

const LEARN = path.join(ROOT, 'engine/scripts/learn.mjs');
const learn = (ws, ...args) => node([LEARN, '--workspace', ws, ...args]);

const edgeSort = (a, b) => `${a.type}|${a.what}|${a.status}|${a.from?.repo}|${a.to?.repo}`.localeCompare(`${b.type}|${b.what}|${b.status}|${b.from?.repo}|${b.to?.repo}`);
const edgeProject = (e) => {
  const o = { type: e.type, what: e.what, status: e.status, from: e.from?.repo ?? null, to: e.to?.repo ?? null };
  if (e.basis) o.basis = e.basis;
  if (e.reason) o.reason = e.reason;
  return o;
};

const FIXTURE_EDGES = [
  { type: 'cache', what: 'order:cache', status: 'matched', from: 'order-service', to: 'payment-service' },
  { type: 'db', what: 'payments', status: 'matched', from: 'order-service', to: 'payment-service' },
  { type: 'kafka', what: '${app.dynamic-topic}', status: 'unresolved', from: null, to: 'payment-service' },
  { type: 'kafka', what: 'billing.invoice', status: 'matched', from: 'order-service', to: 'payment-service' },
  { type: 'kafka', what: 'catalog.updated', status: 'unmatched', from: null, to: 'payment-service' },
  { type: 'kafka', what: 'KafkaTopics.MISSING_TOPIC', status: 'unresolved', from: 'order-service', to: null },
  { type: 'kafka', what: 'order.created', status: 'matched', from: 'order-service', to: 'payment-service' },
  { type: 'kafka', what: 'TOPIC', status: 'unresolved', from: 'order-service', to: null },
  { type: 'mq', what: 'alerts.bound', status: 'matched', from: 'order-service', to: 'payment-service', basis: '@QueueBinding exchange and key' },
  { type: 'mq', what: 'orphan.key', status: 'unresolved', from: 'order-service', to: null, reason: 'no @QueueBinding listener for exchange and routing key' },
  { type: 'mq', what: 'payment.paid', status: 'matched', from: 'order-service', to: 'payment-service', basis: 'default-exchange routing key equals queue' },
  { type: 'mq', what: 'reconciliation.backlog', status: 'unmatched', from: null, to: 'payment-service' },
  { type: 'rest', what: '/billing/ping', status: 'unmatched', from: 'order-service', to: null },
  { type: 'rest', what: '/catalog/methodless', status: 'unresolved', from: 'order-service', to: null },
  { type: 'rest', what: '/catalog/ping', status: 'unmatched', from: 'order-service', to: null },
  { type: 'rest', what: '/fallback/portfolio', status: 'matched', from: 'order-service', to: 'payment-service' },
  { type: 'rest', what: '/nope', status: 'unmatched', from: 'order-service', to: null },
  { type: 'rest', what: '/payments/charge-ambiguous', status: 'ambiguous', from: 'order-service', to: null },
  { type: 'rest', what: '/payments/charge', status: 'matched', from: 'order-service', to: 'payment-service' },
  { type: 'rest', what: 'HTTP client', status: 'unresolved', from: 'order-service', to: null },
];

function fixtureFacts() {
  const { order, pay } = getLearnFixtureRepos();
  return [...extractSpringFacts('order-service', 'c1', order), ...extractSpringFacts('payment-service', 'c2', pay)];
}

test('REST inbound mapping keeps source path spelling and class prefix', () => {
  const { order } = getLearnFixtureRepos();
  const facts = extractSpringFacts('order-service', 'c1', order);
  const cancel = facts.find((f) => f.file === 'src/main/java/com/fictionmart/order/OrderController.java' && f.path === '/api/orders/{id}/cancel');
  assert.ok(cancel, 'path uses brace form from source');
  assert.equal(cancel.method, 'POST');
  assert.equal(cancel.first, 20);
  assert.equal(cancel.last, 20);
});

test('multiline PostMapping resolves path without class prefix bleed', () => {
  const { order } = getLearnFixtureRepos();
  const facts = extractSpringFacts('order-service', 'c1', order);
  const refund = facts.find((f) => f.file === 'src/main/java/com/fictionmart/order/RefundController.java' && f.method === 'POST');
  assert.equal(refund.path, '/refund');
  assert.equal(refund.first, 8);
  assert.equal(refund.last, 9);
});

test('mapping array emits one inbound fact per path', () => {
  const { order } = getLearnFixtureRepos();
  const facts = extractSpringFacts('order-service', 'c1', order);
  const paths = facts.filter((f) => f.file === 'src/main/java/com/fictionmart/order/MultiPathController.java' && f.path);
  assert.equal(paths.length, 2);
  assert.deepEqual(paths.map((f) => f.path).sort(), ['/paths/a', '/paths/b']);
});

test('same REST path with different HTTP method does not match', () => {
  const edges = joinEdges(fixtureFacts(), ['order-service', 'payment-service']);
  const bad = edges.find((e) => e.type === 'rest' && e.what === '/payments/charge' && e.status === 'matched'
    && e.to?.file === 'src/main/java/com/fictionmart/payment/PaymentChargeGetController.java');
  assert.equal(bad, undefined);
});

test('method-less inbound RequestMapping on RestController resolves to ANY', () => {
  const { pay } = getLearnFixtureRepos();
  const facts = extractSpringFacts('payment-service', 'c2', pay);
  const anyIn = facts.find((f) => f.file === 'src/main/java/com/fictionmart/payment/FallbackController.java' && f.method === 'ANY');
  assert.ok(anyIn);
  assert.equal(anyIn.path, '/fallback/portfolio');
  assert.equal(anyIn.resolved, true);
  assert.equal(anyIn.name, 'ANY /fallback/portfolio');
  assert.equal(anyIn.first, 9);
  assert.equal(anyIn.last, 9);
});

test('POST outbound matches inbound ANY handler on the same path', () => {
  const edges = joinEdges(fixtureFacts(), ['order-service', 'payment-service']);
  const m = edges.find((e) => e.type === 'rest' && e.what === '/fallback/portfolio' && e.status === 'matched');
  assert.ok(m);
  assert.equal(m.from?.file, 'src/main/java/com/fictionmart/order/FallbackPortClient.java');
  assert.equal(m.from?.first, 8);
  assert.equal(m.to?.file, 'src/main/java/com/fictionmart/payment/FallbackController.java');
  assert.equal(m.to?.first, 9);
});

test('method-less RequestMapping on Feign client stays unresolved', () => {
  const { order } = getLearnFixtureRepos();
  const facts = extractSpringFacts('order-service', 'c1', order);
  const feign = facts.find((f) => f.file === 'src/main/java/com/fictionmart/order/MethodlessFeignClient.java' && f.kind === 'out');
  assert.ok(feign);
  assert.equal(feign.resolved, false);
  assert.equal(feign.path, '/catalog/methodless');
  const edges = joinEdges(fixtureFacts(), ['order-service', 'payment-service']);
  assert.ok(edges.some((e) => e.type === 'rest' && e.what === '/catalog/methodless' && e.status === 'unresolved'));
});

test('Feign POST /payments/charge matches one inbound handler', () => {
  const edges = joinEdges(fixtureFacts(), ['order-service', 'payment-service']);
  const m = edges.find((e) => e.type === 'rest' && e.status === 'matched' && e.what === '/payments/charge');
  assert.ok(m);
  assert.equal(m.from?.file, 'src/main/java/com/fictionmart/order/PaymentClient.java');
  assert.equal(m.to?.file, 'src/main/java/com/fictionmart/payment/PaymentController.java');
  assert.equal(m.from?.first, 8);
  assert.equal(m.to?.first, 9);
});

test('duplicate inbound REST handlers on another path yield ambiguous edge', () => {
  const edges = joinEdges(fixtureFacts(), ['order-service', 'payment-service']);
  const amb = edges.find((e) => e.type === 'rest' && e.status === 'ambiguous' && e.what === '/payments/charge-ambiguous');
  assert.ok(amb);
  assert.equal(amb.to, null);
  assert.ok(amb.candidates?.length >= 2);
});

test('WebClient multiline chain emits POST with exact first and last lines', () => {
  const { order } = getLearnFixtureRepos();
  const facts = extractSpringFacts('order-service', 'c1', order);
  const ping = facts.find((f) => f.path === '/billing/ping' && f.method === 'POST');
  assert.ok(ping);
  assert.equal(ping.file, 'src/main/java/com/fictionmart/order/WebClientOutbound.java');
  assert.equal(ping.first, 15);
  assert.equal(ping.last, 17);
  assert.equal(ping.resolved, true);
});

test('WebClient non-literal uri stays unresolved on outbound fact', () => {
  const { order } = getLearnFixtureRepos();
  const facts = extractSpringFacts('order-service', 'c1', order);
  const bad = facts.find((f) => f.file === 'src/main/java/com/fictionmart/order/WebClientOutbound.java' && f.resolved === false && f.first === 22);
  assert.ok(bad);
  assert.equal(bad.reason, 'non-literal uri');
});

test('outbound REST with no target is unmatched', () => {
  const edges = joinEdges(fixtureFacts(), ['order-service', 'payment-service']);
  const u = edges.find((e) => e.type === 'rest' && e.status === 'unmatched' && e.from?.file === 'src/main/java/com/fictionmart/order/RestOutbound.java' && e.what === '/nope');
  assert.ok(u);
});

test('unresolved kafka listener for property placeholder', () => {
  const edges = joinEdges(fixtureFacts(), ['order-service', 'payment-service']);
  assert.ok(edges.some((e) => e.type === 'kafka' && e.status === 'unresolved' && String(e.what).includes('${')));
});

test('multi-topic kafka listener emits one fact per topic', () => {
  const { pay } = getLearnFixtureRepos();
  const facts = extractSpringFacts('payment-service', 'c2', pay);
  const multi = facts.filter((f) => f.subkind === 'kafka' && f.kind === 'in' && f.file === 'src/main/java/com/fictionmart/payment/MultiTopicListener.java');
  assert.equal(multi.length, 2);
  assert.ok(multi.some((f) => f.name === 'billing.invoice'));
  assert.ok(multi.some((f) => f.name === 'catalog.updated'));
});

test('rabbit listener via qualified constant resolves topic name', () => {
  const { pay } = getLearnFixtureRepos();
  const facts = extractSpringFacts('payment-service', 'c2', pay);
  const l = facts.find((f) => f.file === 'src/main/java/com/fictionmart/payment/QueueConstListener.java');
  assert.equal(l.name, 'payment.paid');
  assert.equal(l.via?.file, 'src/main/java/com/fictionmart/payment/QueueNames.java');
});

test('colliding bare string constants stay unresolved', () => {
  const hit = fixtureFacts().find((f) => f.subkind === 'kafka' && f.kind === 'out' && f.file === 'src/main/java/com/fictionmart/order/CollidingProducer.java');
  assert.ok(hit);
  assert.equal(hit.resolved, false);
  assert.match(hit.name, /TOPIC/);
});

test('shared table name yields one db edge per repo pair', () => {
  const edges = joinEdges(fixtureFacts(), ['order-service', 'payment-service']).filter((e) => e.type === 'db' && e.what === 'payments');
  assert.equal(edges.length, 1);
});

test('three-argument rabbit publish without QueueBinding is unresolved', () => {
  const edges = joinEdges(fixtureFacts(), ['order-service', 'payment-service']);
  const u = edges.find((e) => e.type === 'mq' && e.what === 'orphan.key');
  assert.ok(u);
  assert.equal(u.status, 'unresolved');
  assert.equal(u.reason, 'no @QueueBinding listener for exchange and routing key');
});

test('RestTemplate bean configuration is not an outbound REST fact', () => {
  const { order } = getLearnFixtureRepos();
  const facts = extractSpringFacts('order-service', 'c1', order);
  assert.equal(facts.some((f) => f.subkind === 'rest' && f.kind === 'out' && f.file === 'src/main/java/com/fictionmart/order/RestConfig.java'), false);
});

test('postForObject records POST method on outbound REST fact', () => {
  const { order } = getLearnFixtureRepos();
  const facts = extractSpringFacts('order-service', 'c1', order);
  const f = facts.find((x) => x.file === 'src/main/java/com/fictionmart/order/RestOutbound.java' && x.method === 'POST');
  assert.ok(f);
  assert.equal(f.path, '/catalog/ping');
  assert.equal(f.first, 15);
  assert.equal(f.last, 15);
});

test('gradle dependency at exact build.gradle.kts line', () => {
  const dep = fixtureFacts().find((f) => f.kind === 'libraries' && f.subkind === 'gradle' && f.name === 'org.springframework.boot:spring-boot-starter-web');
  assert.ok(dep);
  assert.equal(dep.file, 'build.gradle.kts');
  assert.equal(dep.first, 6);
  assert.equal(dep.last, 6);
});

test('openapi multi-line example with exact first/last', () => {
  const ex = fixtureFacts().find((f) => f.subkind === 'openapi' && f.file === 'src/main/resources/openapi/order-api.yaml');
  assert.ok(ex);
  assert.equal(ex.first, 12);
  assert.equal(ex.last, 15);
  const { order } = getLearnFixtureRepos();
  const line = fs.readFileSync(path.join(order, ex.file), 'utf8').split('\n')[ex.first - 1].trim();
  assert.match(line, /^orderId:/);
  const lastLine = fs.readFileSync(path.join(order, ex.file), 'utf8').split('\n')[ex.last - 1].trim();
  assert.match(lastLine, /second/);
});

test('maven spring-kafka dependency at exact pom line', () => {
  const dep = fixtureFacts().find((f) => f.kind === 'libraries' && f.subkind === 'maven' && f.name === 'org.springframework.kafka:spring-kafka');
  assert.ok(dep);
  assert.equal(dep.file, 'pom.xml');
  assert.equal(dep.first, 12);
  assert.equal(dep.last, 15);
});

test('kafka template constant resolves via qualified symbol', () => {
  const kafkaConst = fixtureFacts().find((f) => f.name === 'order.created' && f.via?.file === 'src/main/java/com/fictionmart/order/KafkaTopics.java');
  assert.ok(kafkaConst);
});

test('joinEdges fixture channel summary', () => {
  const projected = joinEdges(fixtureFacts(), ['order-service', 'payment-service']).sort(edgeSort).map(edgeProject);
  assert.deepEqual(projected, FIXTURE_EDGES);
});

test('learn facts CLI round-trip', () => {
  const { ws } = wsWithLearnRepos();
  const r = learn(ws, 'facts', 'order-service');
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.ok(j.facts.some((f) => f.name === 'order.created'));
});

test('learn edges CLI round-trip', () => {
  const { ws } = wsWithLearnRepos();
  const r = learn(ws, 'edges', '--json');
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.ok(Array.isArray(j.edges));
});