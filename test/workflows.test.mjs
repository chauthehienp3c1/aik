import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT } from './helpers.mjs';

const WORKFLOWS = [
  ['workspace-template/.github/workflows/atlas-lint.yml', 'engine/scripts'],
  ['workspace-template/.github/workflows/atlas-stale-check.yml', 'engine/scripts'],
  ['.github/workflows/ci.yml', null],
];

const ruby = spawnSync('ruby', ['-e', 'puts 1']).status === 0;

for (const [file, scripts] of WORKFLOWS) {
  test(`workflow ${file} parses as YAML and only runs commands that exist`, { skip: !ruby && 'ruby not available for an independent YAML parse' }, () => {
    const abs = path.join(ROOT, file);
    const r = spawnSync('ruby', ['-ryaml', '-rjson', '-e', 'puts JSON.generate(YAML.safe_load(File.read(ARGV[0])))', abs], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const wf = JSON.parse(r.stdout);
    assert.ok(wf.name && (wf.on || wf.true), 'has a name and triggers'); // YAML 1.1 reads `on` as true
    for (const job of Object.values(wf.jobs)) {
      assert.ok(job['runs-on']);
      for (const step of job.steps) {
        assert.ok(step.uses || step.run, 'every step uses or runs something');
        for (const m of (step.run ?? '').matchAll(/node (scripts\/[\w.-]+\.mjs)([^\n|>]*)/g)) {
          const flags = [...m[2].matchAll(/--[\w-]+/g)].map((x) => x[0]);
          const src = scripts ? path.join(ROOT, scripts, path.basename(m[1])) : path.join(ROOT, m[1]);
          assert.ok(fs.existsSync(src), `${m[1]} does not exist`);
          const text = fs.readFileSync(src, 'utf8');
          for (const f of flags) assert.ok(text.includes(f.slice(2)), `${m[1]} has no ${f} option`);
        }
      }
    }
  });
}
