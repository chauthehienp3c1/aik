import test from 'node:test';
import assert from 'node:assert/strict';
import {
  UPDATE_STEP_LABELS,
  createUpdateLog,
  formatChannelStepDetail,
  formatStepLine,
  POST_HANDOVER_STEPS,
} from '../src/update-log.mjs';

function linesOf(u) {
  return u.lines;
}

test('formatChannelStepDetail avoids nested parentheses', () => {
  assert.equal(formatChannelStepDetail('main', 'default (main branch)'), 'main (default)');
  assert.equal(formatChannelStepDetail('main', 'saved channel in ~/.aik/update-state.json'), 'main (saved)');
  assert.equal(formatChannelStepDetail('main', '--main'), 'main (--main)');
  assert.equal(formatChannelStepDetail('release', '--release'), 'release (--release)');
});

test('success variant: steps 1–7 in fixed order', () => {
  const u = createUpdateLog({ log: () => {} });
  u.channel(formatChannelStepDetail('main', 'default (main branch)'));
  u.syncOk('pulling source clone');
  u.stageOk('staged abc1234');
  u.installOk('aik 0.19.0 -> 0.20.0');
  u.depsOk('installed');
  u.globalsOk('refreshed');
  u.workspacesOk('done');
  assert.deepEqual(linesOf(u), [
    '[1/7] ok  channel — main (default)',
    '[2/7] ok  sync source clone — pulling source clone',
    '[3/7] ok  stage engine — staged abc1234',
    '[4/7] ok  install live engine — aik 0.19.0 -> 0.20.0',
    '[5/7] ok  document libraries (npm) — installed',
    '[6/7] ok  Cursor commands and rule — refreshed',
    '[7/7] ok  workspaces — done',
  ]);
});

test('up-to-date variant: sync ok; stage, install, deps skipped', () => {
  const u = createUpdateLog({ log: () => {} });
  u.channel(formatChannelStepDetail('main', 'saved channel in ~/.aik/update-state.json'));
  u.syncOk('pulling source clone');
  u.stageSkipped('already at abc1234');
  u.installSkipped('already at abc1234');
  u.depsSkipped('already installed');
  u.globalsOk('refreshed');
  u.workspacesSkipped('--no-workspaces');
  assert.deepEqual(linesOf(u), [
    '[1/7] ok  channel — main (saved)',
    '[2/7] ok  sync source clone — pulling source clone',
    '[3/7] skipped  stage engine — already at abc1234',
    '[4/7] skipped  install live engine — already at abc1234',
    '[5/7] skipped  document libraries (npm) — already installed',
    '[6/7] ok  Cursor commands and rule — refreshed',
    '[7/7] skipped  workspaces — --no-workspaces',
  ]);
});

test('network blocked variant: sync failed; remaining steps not reached', () => {
  const out = [];
  const u = createUpdateLog({ log: (l) => out.push(l) });
  u.channel(formatChannelStepDetail('main', 'default (main branch)'));
  u.syncFailed('git pull blocked', 'check VPN or proxy, then retry `aik update`');
  u.finish();
  assert.deepEqual(linesOf(u), [
    '[1/7] ok  channel — main (default)',
    '[2/7] failed  sync source clone — git pull blocked',
    '[3/7] skipped  stage engine — not reached',
    '[4/7] skipped  install live engine — not reached',
    '[5/7] skipped  document libraries (npm) — not reached',
    '[6/7] skipped  Cursor commands and rule — not reached',
    '[7/7] skipped  workspaces — not reached',
  ]);
  assert.equal(out[2], '      next: check VPN or proxy, then retry `aik update`');
});

test('npm degraded variant: install before document libraries in numbering', () => {
  const u = createUpdateLog({ log: () => {} });
  u.channel(formatChannelStepDetail('main', 'default (main branch)'));
  u.syncOk('pulling source clone');
  u.stageOk('staged def5678');
  u.installOk('aik 0.19.0 -> 0.20.0');
  u.depsDegraded('degraded (docx, html, pdf, xlsx, zip ingest disabled)');
  u.globalsOk('refreshed');
  u.workspacesOk('done');
  assert.deepEqual(linesOf(u), [
    '[1/7] ok  channel — main (default)',
    '[2/7] ok  sync source clone — pulling source clone',
    '[3/7] ok  stage engine — staged def5678',
    '[4/7] ok  install live engine — aik 0.19.0 -> 0.20.0',
    '[5/7] skipped  document libraries (npm) — degraded (docx, html, pdf, xlsx, zip ingest disabled)',
    '[6/7] ok  Cursor commands and rule — refreshed',
    '[7/7] ok  workspaces — done',
  ]);
});

test('post-handover phase uses steps 5–7 only', () => {
  const u = createUpdateLog({ log: () => {}, onlySteps: POST_HANDOVER_STEPS });
  u.depsOk('installed');
  u.globalsOk('refreshed');
  u.workspacesSkipped('--no-workspaces');
  assert.deepEqual(linesOf(u), [
    '[5/7] ok  document libraries (npm) — installed',
    '[6/7] ok  Cursor commands and rule — refreshed',
    '[7/7] skipped  workspaces — --no-workspaces',
  ]);
});

test('formatStepLine helper', () => {
  assert.equal(
    formatStepLine(2, 7, 'failed', 'stage engine', 'install.sh error'),
    '[2/7] failed  stage engine — install.sh error',
  );
  assert.equal(UPDATE_STEP_LABELS.length, 7);
});