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

test('F8-F11 facts: exact lines for rest, kafka, validation, spring-kafka, avro', () => {
  const { ws, order } = wsWithLearnRepos();
  const r = learn(ws, 'facts', 'order-service');
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  const post = j.facts.find((f) => f.kind === 'in' && f.name === 'POST /api/orders');
  assert.equal(post.file, 'src/main/java/com/fictionmart/order/OrderController.java');
  assert.equal(post.first, post.last);
  const text = fs.readFileSync(path.join(order, post.file), 'utf8').split('\n');
  assert.match(text[post.first - 1], /@PostMapping\("\/orders"\)/);
  const min = j.facts.find((f) => f.subkind === 'validation' && f.name.includes('Min(1)'));
  assert.ok(min, 'validation Min(1)');
  const dep = j.facts.find((f) => f.kind === 'libraries' && f.name.includes('spring-kafka'));
  assert.ok(dep && dep.first > 1);
  const avro = j.facts.find((f) => f.subkind === 'schema' && f.file.endsWith('.avsc'));
  assert.equal(avro.file, 'src/main/resources/avro/order-created.avsc');
  const kafkaConst = j.facts.find((f) => f.name === 'order.created' && f.via?.file?.includes('KafkaTopics'));
  assert.ok(kafkaConst, 'F12 constant topic');
});

test('F4-F6 edges: exact fixture edge set', () => {
  const { ws, order, pay } = wsWithLearnRepos();
  const facts = [...extractSpringFacts('order-service', 'c1', order), ...extractSpringFacts('payment-service', 'c2', pay)];
  const edges = joinEdges(facts, ['order-service', 'payment-service']).sort(edgeSort);
  const projected = edges.map(edgeProject).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  assert.deepEqual(projected, [
    { type: 'cache', what: 'order:cache', status: 'matched', from: 'order-service', to: 'payment-service' },
    { type: 'kafka', what: 'billing.invoice', status: 'unmatched', from: 'order-service', to: null },
    { type: 'kafka', what: 'KafkaTopics.MISSING_TOPIC', status: 'unresolved', from: 'order-service', to: null },
    { type: 'kafka', what: 'order.created', status: 'matched', from: 'order-service', to: 'payment-service' },
    { type: 'mq', what: 'payment.paid', status: 'matched', from: 'order-service', to: 'payment-service' },
    { type: 'mq', what: 'reconciliation.backlog', status: 'unmatched', from: null, to: 'payment-service' },
    { type: 'rest', what: '/payments/charge', status: 'matched', from: 'order-service', to: 'payment-service' },
  ]);
  const r = learn(ws, 'edges', '--json');
  assert.equal(r.status, 0, r.stderr);
});