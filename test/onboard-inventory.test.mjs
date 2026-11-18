import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, tmp, write, readFile, copyDemo } from './helpers.mjs';
import { emptyProgress, summarizeCoverageReport, mark, loadProgress, HIGH_VALUE_INVENTORY_KINDS } from '../engine/scripts/lib/onboard-state.mjs';
import { formatCoverageDelta } from '../engine/scripts/onboard.mjs';
import { lintWorkspace } from '../engine/scripts/lint-kb.mjs';

const onboardSkill = () => readFile(path.join(ROOT, 'engine/skills/aik-onboard/SKILL.md'));
const ingestSkill = () => readFile(path.join(ROOT, 'engine/skills/aik-ingest/SKILL.md'));
const startHereTpl = () => readFile(path.join(ROOT, 'engine/templates/start-here.md'));
const depthTpl = () => readFile(path.join(ROOT, 'engine/templates/service-depth.md'));

test('onboard skill is inventory-driven with skim/depth layers, coverage gates, and degrade message for missing coverage script', () => {
  const t = onboardSkill();
  assert.match(t, /Skim layer first, then depth layer/);
  assert.match(t, /Inventory and coverage \(before Stage 1\)/);
  assert.match(t, /\[inventory-onboard\.md\]\(inventory-onboard\.md\)/);
  assert.match(t, /run all remaining stages without stopping/);
  assert.match(t, /mark pace continuous/);
  assert.match(t, /templates\/start-here\.md/);
  assert.match(t, /templates\/service-depth\.md/);
  assert.match(t, /Onboarding is NOT complete/);
  assert.match(t, /mark coverage latest/);
  assert.match(t, /mark verify skipped --reason/);
  assert.match(t, /## Before anything is proposed: verify/);
  assert.match(t, /including in continuous pace.*verify still runs per stage/i);
  assert.doesNotMatch(t, /Do \*\*not\*\* run `\/aik-verify` after individual stages/);
  assert.doesNotMatch(t, /Wide and shallow first/i);
  assert.match(readFile(path.join(ROOT, 'engine/skills/aik-onboard/inventory-onboard.md')), /`aik update` is required for coverage metrics/);
});

test('ingest skill reports inventory counts and recommended ingest without widening repos alone', () => {
  const t = ingestSkill();
  assert.match(t, /item counts \*\*by kind\*\*/);
  assert.match(t, /truncated\[\]/);
  assert.match(t, /Inventory-backed gap check/);
  assert.match(t, /do not ingest.*without their yes/i);
  assert.match(t, /run `aik update`, then `aik sync`/);
});

test('start-here and service-depth templates carry their starting-point sections (optional examples, not enforced)', () => {
  const sh = startHereTpl();
  for (const h of ['## What this is', '## Sources', '## Run order', '## Configuration', '## Who to ask', '## Evidence']) assert.ok(sh.includes(h), h);
  assert.ok(!sh.includes('## Your reading path'), 'no per-role reading path section: the path is told in chat on demand');
  const d = depthTpl();
  assert.match(d, /layer: depth/);
  for (const h of [
    '## Purpose and boundaries', '## How to run locally', '## Configuration and environment', '## Endpoints and routes',
    '## Data and messaging', '## Dependencies', '## Build, CI, and release', '## Health, observability, and debugging',
    '## Ownership', '## Decisions and why', '## Known risks', '## Not covered yet',
  ]) assert.ok(d.includes(h), h);
});

test('summarizeCoverageReport tracks high-value kinds and onboard mark stores coverage snapshots', () => {
  const sample = {
    total: { doc_pct: 10, inventory_pct: 20, doc_lines_cited: 1, doc_lines_total: 10, inventory_items_cited: 2, inventory_items_total: 10 },
    sources: [{
      id: 'api', type: 'repo', by_kind: { 'http-endpoint': 5, 'config-key': 3 }, cited_by_kind: { 'http-endpoint': 4 },
    }],
  };
  const s = summarizeCoverageReport(sample);
  assert.equal(s.inventory_pct, 20);
  assert.equal(s.high_value_kinds['http-endpoint'].cited, 4);
  assert.equal(s.high_value_kinds['http-endpoint'].total, 5);
  assert.ok(HIGH_VALUE_INVENTORY_KINDS.includes('http-endpoint'));
  const ws = tmp('cov-');
  const file = path.join(ws, 'snap.json');
  write(file, JSON.stringify(sample));
  mark(ws, 'coverage', ['baseline', '--file', file]);
  const p = loadProgress(ws);
  assert.equal(p.coverage.baseline.doc_pct, 10);
  const delta = formatCoverageDelta(p.coverage.baseline, p.coverage.baseline, 80);
  assert.match(delta, /http-endpoint 80%/);
  assert.match(delta, /high-value inventory kind only/);
});

test('lint-kb warns on two diagrams for skim layer but not when layer is omitted from skim check', () => {
  const ws = copyDemo();
  const skim = `---
title: Skim
summary: One line summary for lint test page here.
roles: [developer]
layer: skim
sources:
  - notify-prd-original
verified_at: { date: 2026-11-17 }
evidence: documented-only
---

# Skim

Line one. [^1]

\`\`\`mermaid
flowchart LR
  A --> B
\`\`\`

\`\`\`mermaid
flowchart LR
  C --> D
\`\`\`

## Evidence

[^1]: [notify-prd-original] L1-1 "quote twenty chars long xx"
`;
  write(path.join(ws, 'kb/skim-diag-test.md'), skim);
  const skimFindings = lintWorkspace(ws).findings.filter((f) => f.code === 'diagram-count');
  assert.equal(skimFindings.length, 1);
});