#!/usr/bin/env node
// KB coverage: how much of ingested sources and repo inventories is cited in kb/ and roles/.
import { parseArgs } from 'node:util';
import { resolveWorkspace } from './lib/workspace.mjs';
import { computeCoverage, renderCoverage, highValueThresholdStatus } from './lib/kb-coverage.mjs';
import { cliUsage } from './lib/cli-hint.mjs';
import { isMain } from './lib/fs-safe.mjs';
import { lockOrExit } from './lib/workspace-lock.mjs';

const USAGE = cliUsage(`Usage: node scripts/coverage.mjs [--workspace <dir>] [--json] [--min <pct>]

Reports citation coverage per source and workspace totals. Document line % and overall inventory % are informational.
With --min <pct>, exit 2 when any high-value inventory kind (see docs/reference-inventory.md) with items
is below that percent cited.`);

function main() {
  let args;
  try {
    args = parseArgs({
      options: { workspace: { type: 'string' }, json: { type: 'boolean' }, min: { type: 'string' }, help: { type: 'boolean' } },
      allowPositionals: true,
      strict: true,
    });
  } catch (e) {
    console.error(`${e.message}\n\n${USAGE}`);
    process.exit(1);
  }
  if (args.values.help) { console.log(USAGE); return; }
  const ws = resolveWorkspace(args.values.workspace);
  lockOrExit(ws, 'coverage');
  const report = computeCoverage(ws);
  if (args.values.json) console.log(JSON.stringify(report, null, 2));
  else console.log(renderCoverage(report, ws));
  const min = args.values.min != null ? Number(args.values.min) : null;
  if (min != null && !Number.isNaN(min)) {
    const { met, gaps } = highValueThresholdStatus(report, min);
    if (!met) {
      for (const g of gaps) console.error(`below --min ${min}%: ${g.kind} ${g.pct}% (${g.cited}/${g.total})`);
      process.exit(2);
    }
  }
}

if (isMain(import.meta.url)) {
  try { main(); } catch (e) { console.error(`error: ${e.message}`); process.exit(1); }
}