import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { node, ROOT } from './helpers.mjs';
import { wsWithLearnRepos } from './helpers-learn.mjs';
import { extractSpringFacts, joinEdges } from '../engine/scripts/lib/profiles/spring.mjs';

const LEARN = path.join(ROOT, 'engine/scripts/learn.mjs');
const learn = (ws, ...args) => node([LEARN, '--workspace', ws, ...args]);

const edgeSort = (a, b) => `${a.type}|${a.what}|${a.status}|${a.from?.repo}|${a.to?.repo}`.localeCompare(`${b.type}|${b.what}|${b.status}|${b.from?.repo}|${b.to?.repo}`);
const edgeProject = (e) => ({ type: e.type, what: e.what, status: e.status, from: e.from?.repo ?? null, to: e.to?.repo ?? null });

function fixtureFacts() {
  const { order, pay } = wsWithLearnRepos();
  return [...extractSpringFacts('order-service', 'c1', order), ...extractSpringFacts('payment-service', 'c2', pay)];
}

test('REST inbound mapping keeps source path spelling and class prefix', () => {
  const { order } = wsWithLearnRepos();
  const facts = extractSpringFacts('order-service', 'c1', order);
  const cancel = facts.find((f) => f.path === '/api/orders/{id}/cancel');
  assert.ok(cancel, 'path uses brace form from source');
  assert.equal(cancel.method, 'POST');
});

test('same REST path with different HTTP method does not match', () => {
  const facts = fixtureFacts();
  const edges = joinEdges(facts, ['order-service', 'payment-service']);
  const bad = edges.find((e) => e.type === 'rest' && e.what === '/payments/charge' && e.status === 'matched' && e.to?.file?.includes('PaymentChargeGetController'));
  assert.equal(bad, undefined);
});

test('duplicate inbound REST handlers yield ambiguous edge with to null', () => {
  const facts = fixtureFacts();
  const edges = joinEdges(facts, ['order-service', 'payment-service']);
  const amb = edges.find((e) => e.type === 'rest' && e.status === 'ambiguous' && e.what === '/payments/charge');
  assert.ok(amb);
  assert.equal(amb.to, null);
  assert.ok(amb.candidates?.length >= 2);
});

test('outbound REST with no target is unmatched', () => {
  const facts = fixtureFacts();
  const edges = joinEdges(facts, ['order-service', 'payment-service']);
  assert.ok(edges.some((e) => e.type === 'rest' && e.status === 'unmatched' && e.from?.file?.includes('RestOutbound') && e.what?.includes('/nope')));
});

test('unresolved kafka listener for property placeholder', () => {
  const facts = fixtureFacts();
  const edges = joinEdges(facts, ['order-service', 'payment-service']);
  assert.ok(edges.some((e) => e.type === 'kafka' && e.status === 'unresolved' && String(e.what).includes('${')));
});

test('multi-topic kafka listener emits one fact per topic', () => {
  const { pay } = wsWithLearnRepos();
  const facts = extractSpringFacts('payment-service', 'c2', pay);
  const multi = facts.filter((f) => f.subkind === 'kafka' && f.kind === 'in' && f.file?.includes('MultiTopicListener'));
  assert.equal(multi.length, 2);
  assert.ok(multi.some((f) => f.name === 'billing.invoice'));
  assert.ok(multi.some((f) => f.name === 'catalog.updated'));
});

test('rabbit listener via qualified constant resolves topic name', () => {
  const { pay } = wsWithLearnRepos();
  const facts = extractSpringFacts('payment-service', 'c2', pay);
  const l = facts.find((f) => f.file?.includes('QueueConstListener'));
  assert.equal(l.name, 'payment.paid');
  assert.ok(l.via?.file?.includes('QueueNames'));
});

test('colliding bare string constants stay unresolved', () => {
  const facts = fixtureFacts();
  const hit = facts.find((f) => f.subkind === 'kafka' && f.kind === 'out' && f.file?.includes('CollidingProducer'));
  assert.ok(hit);
  assert.equal(hit.resolved, false);
  assert.match(hit.name, /TOPIC/);
});

test('shared table name yields one db edge per repo pair', () => {
  const facts = fixtureFacts();
  const edges = joinEdges(facts, ['order-service', 'payment-service']).filter((e) => e.type === 'db' && e.what === 'payments');
  assert.equal(edges.length, 1);
});

test('three-argument rabbit publish is unresolved with binding reason', () => {
  const facts = fixtureFacts();
  const edges = joinEdges(facts, ['order-service', 'payment-service']);
  const u = edges.find((e) => e.type === 'mq' && e.what === 'alerts.bound');
  assert.ok(u);
  assert.equal(u.status, 'unresolved');
  assert.equal(u.reason, 'binding not visible in code');
});

test('RestTemplate bean configuration is not an outbound REST fact', () => {
  const { order } = wsWithLearnRepos();
  const facts = extractSpringFacts('order-service', 'c1', order);
  assert.equal(facts.some((f) => f.subkind === 'rest' && f.kind === 'out' && f.file?.includes('RestConfig')), false);
});

test('postForObject records POST method on outbound REST fact', () => {
  const { order } = wsWithLearnRepos();
  const facts = extractSpringFacts('order-service', 'c1', order);
  const f = facts.find((x) => x.file?.includes('RestOutbound') && x.method === 'POST');
  assert.ok(f);
  assert.equal(f.path, '/catalog/ping');
});

test('maven spring-kafka dependency at exact pom line', () => {
  const { ws, order } = wsWithLearnRepos();
  const r = learn(ws, 'facts', 'order-service');
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  const dep = j.facts.find((f) => f.kind === 'libraries' && f.name === 'org.springframework.kafka:spring-kafka');
  assert.equal(dep.first, 12);
  assert.equal(dep.last, 15);
  const text = fs.readFileSync(path.join(order, 'pom.xml'), 'utf8').split('\n');
  const block = text.slice(dep.first - 1, dep.last).join('\n');
  assert.match(block, /spring-kafka/);
});

test('kafka template constant resolves via qualified symbol', () => {
  const { ws } = wsWithLearnRepos();
  const r = learn(ws, 'facts', 'order-service');
  const j = JSON.parse(r.stdout);
  const kafkaConst = j.facts.find((f) => f.name === 'order.created' && f.via?.file?.includes('KafkaTopics'));
  assert.ok(kafkaConst);
});

test('joinEdges fixture channel summary', () => {
  const { ws } = wsWithLearnRepos();
  const facts = fixtureFacts();
  const edges = joinEdges(facts, ['order-service', 'payment-service']).sort(edgeSort);
  const projected = edges.map(edgeProject);
  assert.ok(projected.some((e) => e.type === 'mq' && e.what === 'payment.paid' && e.status === 'matched'));
  assert.ok(projected.some((e) => e.type === 'kafka' && e.what === 'order.created' && e.status === 'matched'));
  const r = learn(ws, 'edges', '--json');
  assert.equal(r.status, 0, r.stderr);
});