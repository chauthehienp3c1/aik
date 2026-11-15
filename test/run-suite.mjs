#!/usr/bin/env node
/**
 * Runs a test suite with per-test timeout, optional concurrency, and (gate only) a wall-clock budget.
 * Usage: node test/run-suite.mjs gate|full
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { GATE_FILES, FULL_FILES } from './suites.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mode = process.argv[2];
if (mode !== 'gate' && mode !== 'full') {
  console.error('Usage: node test/run-suite.mjs <gate|full>');
  process.exit(2);
}

const files = mode === 'gate' ? GATE_FILES : FULL_FILES;
const testTimeoutMs = Number(process.env.AIK_TEST_TIMEOUT_MS ?? 30_000);
const wallBudgetSec = mode === 'gate' ? Number(process.env.AIK_GATE_WALL_SEC ?? 180) : 0;
const concurrency = Number(process.env.AIK_TEST_CONCURRENCY ?? (mode === 'gate' ? 4 : 4));

const started = Date.now();
const r = spawnSync(
  process.execPath,
  ['--test', `--test-timeout=${testTimeoutMs}`, `--test-concurrency=${concurrency}`, ...files],
  { cwd: ROOT, stdio: 'inherit', env: process.env },
);
const wallSec = (Date.now() - started) / 1000;

if (wallBudgetSec > 0 && wallSec > wallBudgetSec) {
  console.error(
    `release gate exceeded wall budget: ${wallSec.toFixed(1)}s > ${wallBudgetSec}s (set AIK_GATE_WALL_SEC to override)`,
  );
  process.exit(1);
}

console.error(`${mode} suite: ${wallSec.toFixed(1)}s wall, exit ${r.status ?? 1}`);
process.exit(r.status ?? 1);