import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { ROOT, tmp } from './helpers.mjs';
import { resolveIntent, foldDiacritics, rememberIntentPick } from '../src/intent.mjs';

test('synonyms and old verbs map to the expected skill verb', () => {
  assert.equal(resolveIntent('ingest repo x').action, 'ingest');
  assert.equal(resolveIntent('add sources').action, 'add');
  assert.equal(resolveIntent('onboard me').action, 'onboard');
  assert.equal(resolveIntent('hoi ve ordering').action, 'ask');
  assert.equal(resolveIntent('hỏi về ordering').action, 'ask');
});

test('Vietnamese matches with and without diacritics', () => {
  assert.equal(resolveIntent('kiem tra pr nay').action, 'check-change');
  assert.equal(resolveIntent('kiểm tra pr này').action, 'check-change');
  assert.equal(foldDiacritics('đăng ký'), 'dang ky');
});

test('typos never reach a write action', () => {
  for (const typo of ['ingst', 'publsh', 'onw', 'ad', 'shre']) {
    const r = resolveIntent(`${typo} something`);
    assert.equal(r.write, false, typo);
    assert.ok(!['add', 'share', 'handover', 'ingest', 'publish', 'own'].includes(r.action), typo);
  }
});

test('review stays reserved', () => {
  const r = resolveIntent('review kb/orientation.md');
  assert.equal(r.action, 'review');
  assert.equal(r.reserved, true);
  assert.equal(r.write, false);
});

test('unclear sentence returns choose with two guesses', () => {
  const r = resolveIntent('maybe something vague');
  assert.equal(r.action, 'choose');
  assert.equal(r.confidence, 'choose');
  assert.ok(r.guesses?.length >= 2);
});

test('learned picks honour AIK_HOME', () => {
  const home = tmp('intent-home-');
  rememberIntentPick('our team phrase', 'explore', { home });
  const r = resolveIntent('our team phrase', { home });
  assert.equal(r.action, 'explore');
  assert.equal(r.source, 'learned');
});

test('check this pr maps to check-change', () => {
  const r = resolveIntent('check this pr');
  assert.equal(r.action, 'check-change');
  assert.equal(r.confidence, 'high');
});