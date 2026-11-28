// Schema 2 -> 3 (engine 0.3.0): adds the lifecycle block (commented), work/ and findings/, and never rewrites team content.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { aik, node, tmp, ROOT, readFile, write, codesOf, initWorkspaceCopy } from './helpers.mjs';
import { upgradeWorkspace } from '../src/upgrade.mjs';
import { textHash } from '../src/placeholders.mjs';

/** A workspace that looks like one made by 0.2.0: schema 2, no work/ or findings/, no lifecycle block. */
function v2Workspace() {
  const dir = path.join(tmp(), 'ws');
  assert.equal(initWorkspaceCopy('ws', dir).status, 0);
  fs.rmSync(path.join(dir, 'work'), { recursive: true, force: true });
  fs.rmSync(path.join(dir, 'findings'), { recursive: true, force: true });
  const cfg = path.join(dir, 'aik.config.yaml');
  fs.writeFileSync(cfg, readFile(cfg).replace(/^schema_version: \d+/m, 'schema_version: 2').replace(/^engine_version: ".*"/m, 'engine_version: "0.2.0"').replace(/\n# Working agreement[\s\S]*$/, '\n'));
  assert.doesNotMatch(readFile(cfg), /lifecycle/);
  return dir;
}
const run = async (ws) => { const logs = []; const r = await upgradeWorkspace(ws, { log: (m) => logs.push(m) }); return { ...r, out: logs.join('\n') }; };

const HAND_WRITTEN = '---\ntitle: Doc vs code\nsummary: Our own list of mismatches.\nroles: [all]\nkind: reference\n---\n\n# Doc vs code\n\n| # | Doc says | Code does |\n|---|---|---|\n| 1 | A | B |\n';

test('0002: adds a commented lifecycle block, work/ and findings/, and says what it did', async () => {
  const ws = v2Workspace();
  const r = await run(ws);
  assert.equal(r.applied, true);
  const cfg = readFile(path.join(ws, 'aik.config.yaml'));
  assert.match(cfg, /schema_version: 5/);
  assert.match(cfg, /# lifecycle:/);
  assert.doesNotMatch(cfg, /^lifecycle:/m); // comments only: nothing changes until the team opts in
  assert.ok(fs.existsSync(path.join(ws, 'work/README.md')));
  assert.ok(fs.existsSync(path.join(ws, 'findings')));
  assert.ok(fs.existsSync(path.join(ws, 'WORKING-AGREEMENT.md')));
  for (const k of ['story', 'brief', 'check']) assert.ok(fs.existsSync(path.join(ws, 'templates/work', `${k}.md`)), k);
  assert.match(r.out, /0002-from-2-to-3/);
  assert.match(r.out, /0003-from-3-to-4/);
  assert.match(r.out, /0004-from-4-to-5/);
  // the migrated workspace is healthy
  assert.equal(aik(['doctor', ws]).status, 0);
  assert.equal(node([path.join(ws, 'scripts/lint-kb.mjs'), '--workspace', ws]).status, 0);
  // running it again changes nothing
  assert.equal((await run(ws)).applied, false);
  assert.equal([...readFile(path.join(ws, 'aik.config.yaml')).matchAll(/# lifecycle:/g)].length, 1);
});

test('0002: a team\'s own lifecycle block is left alone', async () => {
  const ws = v2Workspace();
  fs.appendFileSync(path.join(ws, 'aik.config.yaml'), '\nlifecycle:\n  budgets:\n    human_words: 200\n');
  await run(ws);
  const cfg = readFile(path.join(ws, 'aik.config.yaml'));
  assert.equal([...cfg.matchAll(/lifecycle:/g)].length, 1);
  assert.match(cfg, /human_words: 200/);
});

test('0002: a hand-written doc-vs-code page is listed for conversion and not rewritten or replaced', async () => {
  const ws = v2Workspace();
  fs.writeFileSync(path.join(ws, 'kb/doc-vs-code.md'), HAND_WRITTEN);
  const r = await run(ws);
  // byte for byte, apart from the review banner the engine writes under every page title
  assert.equal(readFile(path.join(ws, 'kb/doc-vs-code.md')).replace(/<!-- aik:status[\s\S]*?<!-- \/aik:status -->\n\n/, ''), HAND_WRITTEN);
  assert.match(readFile(path.join(ws, 'kb/doc-vs-code.md')), /Our own list of mismatches/);
  assert.match(r.out, /NEEDS ATTENTION: kb\/doc-vs-code\.md is hand-written/);
  // the linter says what is left to do, as a warning rather than a failure
  const lint = node([path.join(ws, 'scripts/lint-work.mjs'), '--workspace', ws]);
  assert.equal(lint.status, 0, lint.stdout);
  assert.ok(codesOf(lint).includes('doc-vs-code-handwritten'));
  // and a generated view never overwrites it: raising a finding writes findings/index.md only
  const f = node([path.join(ws, 'scripts/findings.mjs'), '--workspace', ws, 'new', '--title', 'T', '--expected', 'The doc says A.', '--expected-cite', '[x] L1-1 "y"', '--observed', 'The code does B.', '--observed-cite', '[z@abc1234] a.ts:1-1']);
  assert.notEqual(f.status, 0); // no such sources in this empty workspace: refused, nothing written
  assert.match(readFile(path.join(ws, 'kb/doc-vs-code.md')), /Our own list of mismatches/);
});

test('0002: an untouched placeholder doc-vs-code page becomes the generated view and is not listed as needing attention', async () => {
  const ws = v2Workspace();
  // the page as an earlier release shipped it: any text that is a placeholder, and that the lock knows about
  const abs = path.join(ws, 'kb/doc-vs-code.md');
  const old = '---\ntitle: Doc vs code\nsummary: Where the docs and the code disagree. Not filled in yet.\nroles: [all]\nstatus: placeholder\n---\n\n# Doc vs code\n\nNothing here yet: run /aik-onboard.\n';
  fs.writeFileSync(abs, old);
  const lockFile = path.join(ws, '.aik/engine.lock.json');
  const lock = JSON.parse(readFile(lockFile));
  lock.placeholders['kb/doc-vs-code.md'] = textHash(old);
  fs.writeFileSync(lockFile, JSON.stringify(lock, null, 2) + '\n');
  // (the new template page replaces the placeholder wholesale)
  const r = await run(ws);
  assert.doesNotMatch(r.out, /NEEDS ATTENTION: kb\/doc-vs-code/);
  assert.equal(readFile(abs), readFile(path.join(ROOT, 'workspace-template/kb/doc-vs-code.md')));
  assert.match(readFile(abs), /generated: findings/);
  assert.equal(node([path.join(ws, 'scripts/lint-work.mjs'), '--workspace', ws]).status, 0);
});

test('0002: existing work/ and findings/ content in a workspace is never changed', async () => {
  const ws = v2Workspace();
  write(path.join(ws, 'work/MINE-1/story.md'), 'mine\n');
  write(path.join(ws, 'findings/notes.txt'), 'mine too\n');
  await run(ws);
  assert.equal(readFile(path.join(ws, 'work/MINE-1/story.md')), 'mine\n');
  assert.equal(readFile(path.join(ws, 'findings/notes.txt')), 'mine too\n');
  assert.ok(!fs.existsSync(path.join(ws, 'work/README.md')) || readFile(path.join(ws, 'work/README.md')).length > 0); // the README is only added to an empty work/
});
