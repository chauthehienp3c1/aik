import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { node, ROOT } from './helpers.mjs';
import { getLearnFixtureRepos, wsWithLearnRepos } from './helpers-learn.mjs';
import { extractSpringFacts } from '../engine/scripts/lib/profiles/spring.mjs';
import { buildLearnOutline } from '../engine/scripts/lib/learn-outline.mjs';

const LEARN = path.join(ROOT, 'engine/scripts/learn.mjs');
const learn = (ws, ...args) => node([LEARN, '--workspace', ws, ...args]);

test('buildLearnOutline groups payment-service tables and columns', () => {
  const { pay } = getLearnFixtureRepos();
  const facts = extractSpringFacts('payment-service', 'c2', pay);
  const outline = buildLearnOutline('payment-service', 'c2', facts);
  assert.ok(outline.database.tables.some((t) => t.name === 'payments'));
  assert.match(outline.database.erDiagramSkeleton ?? '', /erDiagram/);
  assert.match(outline.database.erDiagramSkeleton ?? '', /payments/);
  const cols = outline.database.columnsByTable.payments ?? [];
  assert.ok(cols.some((c) => c.name === 'id'), JSON.stringify(cols));
});

test('buildLearnOutline suggests POST flows from order-service', () => {
  const { order } = getLearnFixtureRepos();
  const facts = extractSpringFacts('order-service', 'c1', order);
  const outline = buildLearnOutline('order-service', 'c1', facts);
  assert.ok(outline.suggestedFlows.length >= 1);
  assert.ok(outline.inbound.rest.some((r) => r.path?.includes('/api/orders')));
  assert.ok(outline.outbound.rest.some((r) => r.path?.includes('/payments/charge')));
});

test('learn.mjs outline exits 0 for fixture workspace', () => {
  const { ws } = wsWithLearnRepos();
  const r = learn(ws, 'outline', 'order-service', '--json');
  assert.equal(r.status, 0, r.stderr || r.stdout);
  const parsed = JSON.parse(r.stdout);
  assert.equal(parsed.repo, 'order-service');
  assert.ok(parsed.outline?.database);
});