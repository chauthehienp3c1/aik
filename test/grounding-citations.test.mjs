// Multi-repo code citation commit matching (learn fixture workspace; not gate budget).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createResolver, parseCitation } from '../engine/scripts/lib/citations.mjs';
import { loadManifest, loadLocal } from '../engine/scripts/lib/workspace.mjs';
import { wsWithLearnRepos, getLearnFixtureRepos } from './helpers-learn.mjs';

test('multi-repo code citations accept each repo manifest commit when verified_at names another', () => {
  const { ws } = wsWithLearnRepos();
  const { order, pay } = getLearnFixtureRepos();
  const orderCommit = spawnSync('git', ['-C', order, 'rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const payCommit = spawnSync('git', ['-C', pay, 'rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const resolver = createResolver(ws, loadManifest(ws), loadLocal(ws));
  const payCit = parseCitation(`[payment-service@${payCommit}] src/main/java/com/fictionmart/payment/PaymentController.java:1-1`).cit;
  const payOk = resolver.resolve(payCit, { pageCommit: orderCommit });
  assert.equal(payOk.status, 'ok', payOk.msg);
  const orderCit = parseCitation(`[order-service@${orderCommit}] src/main/java/com/fictionmart/order/OrderController.java:14-16`).cit;
  assert.equal(resolver.resolve(orderCit, { pageCommit: orderCommit }).status, 'ok');
  const wrongOnOrder = parseCitation(`[order-service@${payCommit}] src/main/java/com/fictionmart/order/OrderController.java:14-16`).cit;
  const bad = resolver.resolve(wrongOnOrder, { pageCommit: orderCommit });
  assert.equal(bad.status, 'error');
  assert.equal(bad.code, 'citation-commit-mismatch');
});