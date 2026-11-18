import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { copyDemo, edit, readFile, ROOT } from './helpers.mjs';
import { resolveProfile } from '../engine/scripts/lib/profile.mjs';
import { checkLearnPage, checkLearnPageFile } from '../engine/scripts/lib/learn-check.mjs';
import { loadConfig } from '../engine/scripts/lib/workspace.mjs';
import { migrate } from '../engine/schema/migrations/0004-from-4-to-5.mjs';
import { upgradeWorkspace } from '../src/upgrade.mjs';

const DEMO = path.join(ROOT, 'examples/demo-workspace');

function demoSystemLearnFindings(ws) {
  const dir = path.join(ws, 'kb', 'system');
  if (!fs.existsSync(dir)) return [];
  const rows = [];
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
    const rel = `kb/system/${name}`;
    const { problems } = checkLearnPageFile(ws, rel);
    rows.push({ rel, problems });
  }
  return rows;
}

const minimalCatchUp = `---
title: Minimal
kind: component
evidence: documented-only
summary: Catch-up shell with no sections.
sources: []
---

# Minimal

Body only.
`;

test('resolveProfile: absent knowledge.profile is software', () => {
  assert.equal(resolveProfile({}), 'software');
  assert.equal(resolveProfile({ knowledge: {} }), 'software');
});

test('demo workspace learn findings unchanged without knowledge.profile', () => {
  const baseline = demoSystemLearnFindings(DEMO);
  const ws = copyDemo();
  assert.deepEqual(demoSystemLearnFindings(ws), baseline);
  assert.deepEqual(demoSystemLearnFindings(ws), demoSystemLearnFindings(copyDemo()));
});

test('neither profile requires catch-up sections or an erDiagram; diagram grounding applies to both', () => {
  const general = { knowledge: { profile: 'general' } };
  const software = { knowledge: { profile: 'software' } };
  const softProblems = checkLearnPage(minimalCatchUp, { rel: 'kb/system/minimal.md', config: software }).problems;
  assert.equal(softProblems.some((p) => /missing required section|erDiagram/.test(p.message)), false, 'sections are the author\'s choice under the software profile too');
  const genProblems = checkLearnPage(minimalCatchUp, { rel: 'kb/system/minimal.md', config: general }).problems;
  assert.equal(genProblems.some((p) => /missing required section|erDiagram/.test(p.message)), false);
  const mapBody = `---
title: Map
kind: system
evidence: documented-only
summary: Map without table.
sources: []
---

\`\`\`mermaid
flowchart LR
  a["A"]
  b["B"]
  a -->|"REST"| b
\`\`\`
`;
  const mapProblems = checkLearnPage(mapBody, { rel: 'kb/system/service-map.md', config: general }).problems;
  assert.ok(mapProblems.some((p) => /no From \| To \| Type \| What \| Evidence table/.test(p.message)));
});

test('invalid knowledge.profile and unknown knowledge keys are rejected', () => {
  const ws = copyDemo();
  edit(ws, 'aik.config.yaml', 'publish: []', 'publish: []\nknowledge:\n  profile: banking\n');
  assert.throws(() => loadConfig(ws), /knowledge\.profile/);
  const ws2 = copyDemo();
  edit(ws2, 'aik.config.yaml', 'publish: []', 'publish: []\nknowledge:\n  profile: general\n  extra: 1\n');
  assert.throws(() => loadConfig(ws2), /extra/);
  const ws3 = copyDemo();
  edit(ws3, 'aik.config.yaml', 'publish: []', 'publish: []\nknowledge:\n  audience: solo\n');
  assert.throws(() => loadConfig(ws3), /knowledge\.audience/);
});

test('migration 0004 is a no-op on config bytes; upgrade 4 to 5 is idempotent', async () => {
  const ws = copyDemo();
  const cfgPath = path.join(ws, 'aik.config.yaml');
  let before = readFile(cfgPath);
  if (/^schema_version: 5/m.test(before)) {
    before = before.replace(/^schema_version: 5/m, 'schema_version: 4');
    fs.writeFileSync(cfgPath, before);
  }
  assert.match(before, /schema_version: 4/);
  const acts = await migrate({ workspace: ws });
  assert.equal(readFile(cfgPath), before);
  assert.ok(acts.some((a) => /knowledge\.profile/.test(a)));
  const acts2 = await migrate({ workspace: ws });
  assert.deepEqual(acts2, acts);
  const logs = [];
  const r = await upgradeWorkspace(ws, { log: (m) => logs.push(m) });
  assert.equal(r.applied, true);
  const afterFirst = readFile(cfgPath).replace(/^schema_version: \d+/m, 'schema_version: 4');
  assert.equal(afterFirst, before);
  assert.match(readFile(cfgPath), /schema_version: 5/);
  assert.match(logs.join('\n'), /0004-from-4-to-5/);
  const r2 = await upgradeWorkspace(ws, { log: () => {} });
  assert.equal(r2.applied, false);
});