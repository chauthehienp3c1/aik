#!/usr/bin/env node
/**
 * Runs a test suite with a timeout, optional concurrency, and wall budgets.
 * Gate (`npm test`): default 90s wall on the whole gate set.
 * Full (`npm run test:full`): default 180s wall on the whole suite.
 * Override: AIK_GATE_WALL_SEC, AIK_FULL_WALL_SEC, AIK_TEST_CONCURRENCY, AIK_TEST_TIMEOUT_MS.
 * Files run at once by default: 6 (gate) or 8 (full), and never more than the machine's CPU count.
 *
 * Usage: node test/run-suite.mjs gate|full
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { GATE_FILES, FULL_FILES } from './suites.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const mode = process.argv[2];
if (mode !== 'gate' && mode !== 'full') {
  console.error('Usage: node test/run-suite.mjs <gate|full>');
  process.exit(2);
}

const files = mode === 'gate' ? GATE_FILES : FULL_FILES;
const testTimeoutMs = Number(process.env.AIK_TEST_TIMEOUT_MS ?? 120_000);
const wallBudgetSec = mode === 'gate'
  ? Number(process.env.AIK_GATE_WALL_SEC ?? 90)
  : Number(process.env.AIK_FULL_WALL_SEC ?? 180);
const cpus = os.availableParallelism?.() ?? os.cpus().length;
const concurrency = Number(process.env.AIK_TEST_CONCURRENCY ?? Math.min(mode === 'gate' ? 6 : 8, cpus));

function runOneFile(file) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(
      process.execPath,
      ['--test', `--test-timeout=${testTimeoutMs}`, file],
      { cwd: ROOT, env: process.env },
    );
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('close', (code) => {
      resolve({
        file,
        status: code ?? 1,
        wallSec: (Date.now() - started) / 1000,
        stdout,
        stderr,
      });
    });
  });
}

async function runPool(fileList, parallel) {
  const results = [];
  let next = 0;
  const active = new Set();

  return new Promise((resolve) => {
    const done = () => {
      if (next >= fileList.length && active.size === 0) {
        results.sort((a, b) => fileList.indexOf(a.file) - fileList.indexOf(b.file));
        resolve(results);
      }
    };
    const kick = () => {
      while (active.size < parallel && next < fileList.length) {
        const file = fileList[next++];
        const job = runOneFile(file).then((r) => {
          results.push(r);
          if (r.status !== 0) {
            process.stderr.write(r.stdout);
            process.stderr.write(r.stderr);
          }
          active.delete(job);
          kick();
          done();
        });
        active.add(job);
      }
    };
    kick();
    done();
  });
}

function printSlowest(results, n = 10) {
  const ranked = [...results]
    .filter((r) => r.status === 0)
    .sort((a, b) => b.wallSec - a.wallSec);
  console.error(`Top ${Math.min(n, ranked.length)} slowest files:`);
  for (const r of ranked.slice(0, n)) {
    console.error(`  ${r.file}: ${r.wallSec.toFixed(1)}s`);
  }
}

const suiteStarted = Date.now();
const results = await runPool(files, concurrency);
const wallSec = (Date.now() - suiteStarted) / 1000;
const suiteExit = results.some((r) => r.status !== 0) ? 1 : 0;

let budgetExit = 0;
if (wallBudgetSec > 0 && wallSec > wallBudgetSec) {
  console.error(
    `${mode} suite exceeded wall budget: ${wallSec.toFixed(1)}s > ${wallBudgetSec}s (${mode === 'gate' ? 'AIK_GATE_WALL_SEC' : 'AIK_FULL_WALL_SEC'})`,
  );
  printSlowest(results);
  budgetExit = 1;
}

for (const r of results) {
  if (r.status === 0) {
    console.error(`  ${r.file}: ${r.wallSec.toFixed(1)}s`);
  }
}

const exit = suiteExit || budgetExit;
console.error(`${mode} suite: ${wallSec.toFixed(1)}s wall, ${concurrency} files at a time, exit ${exit}`);
process.exit(exit);