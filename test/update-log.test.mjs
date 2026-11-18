import test from 'node:test';
import assert from 'node:assert/strict';
import { createUpdateLog, formatStepLine } from '../src/update-log.mjs';

test('update log formatter: numbered ok, skipped, failed with next action', () => {
  const lines = [];
  const u = createUpdateLog({ log: (l) => lines.push(l), total: 4 });
  u.channel('main (default)');
  u.syncSkipped('already at abc1234');
  u.depsDegraded('degraded (docx, pdf ingest disabled)');
  u.installOk('aik 0.1 -> 0.2');
  assert.match(lines[0], /^\[1\/4\] ok  channel —/);
  assert.match(lines[1], /^\[2\/4\] skipped  sync source clone —/);
  assert.match(lines[2], /^\[3\/4\] skipped  document libraries \(npm\) — degraded/);
  assert.match(lines[3], /^\[4\/4\] ok  install live engine —/);
  const failLines = [];
  const f = createUpdateLog({ log: (l) => failLines.push(l), total: 2 });
  f.syncFailed('git blocked', 'check VPN or proxy, then retry `aik update`');
  assert.match(failLines[1], /^      next: check VPN/);
  assert.equal(formatStepLine(2, 7, 'failed', 'stage engine', 'install.sh error'), '[2/7] failed  stage engine — install.sh error');
});