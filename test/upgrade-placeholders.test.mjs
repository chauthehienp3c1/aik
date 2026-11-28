// `aik upgrade` refreshes a placeholder page only when it is provably an untouched placeholder, and never replaces a page a team has written in.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { aik, tmp, ROOT, readFile, write, initWorkspaceCopy } from './helpers.mjs';
import { upgradeWorkspace } from '../src/upgrade.mjs';
import { textHash, templateKbPages } from '../src/placeholders.mjs';

function initWs() {
  const dir = path.join(tmp(), 'ws');
  const r = initWorkspaceCopy('ws', dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return dir;
}
const lockOf = (ws) => JSON.parse(readFile(path.join(ws, '.aik/engine.lock.json')));
const setLock = (ws, fn) => { const l = lockOf(ws); fn(l); fs.writeFileSync(path.join(ws, '.aik/engine.lock.json'), JSON.stringify(l, null, 2) + '\n'); };
const upgrade = async (ws) => { const logs = []; const r = await upgradeWorkspace(ws, { log: (m) => logs.push(m) }); return { ...r, out: logs.join('\n') }; };

const PAGE = 'kb/delivery/overview.md';
const tpl = () => templateKbPages(ROOT);

test('init records the hash of every untouched placeholder page in the lock', () => {
  const ws = initWs();
  const placeholders = lockOf(ws).placeholders;
  assert.ok(Object.keys(placeholders).length >= 10);
  for (const [rel, h] of Object.entries(placeholders)) assert.equal(h, textHash(readFile(path.join(ws, rel))), rel);
  assert.ok(placeholders['kb/doc-vs-code.md']);
});

test('an untouched placeholder is refreshed when the engine rewords it', async () => {
  const ws = initWs();
  const abs = path.join(ws, PAGE);
  const old = `${readFile(abs).trimEnd()}\n\nOld wording from an earlier release.\n`;
  fs.writeFileSync(abs, old);
  setLock(ws, (l) => { l.placeholders[PAGE] = textHash(old); }); // as init or upgrade of that earlier release recorded it
  assert.equal(aik(['upgrade', ws, '--check']).status, 1); // --check reports it
  assert.match(aik(['upgrade', ws, '--check']).stdout, /placeholder pages to refresh.*delivery\/overview\.md/);
  const r = await upgrade(ws);
  assert.equal(r.applied, true);
  assert.match(r.out, /placeholder pages to refresh/);
  assert.equal(readFile(abs), tpl().get(PAGE).text);
  assert.equal(lockOf(ws).placeholders[PAGE], textHash(tpl().get(PAGE).text));
  assert.equal(aik(['upgrade', ws, '--check']).status, 0); // and nothing is left to do
});

test('a placeholder with CRLF line endings but the same text still counts as untouched', async () => {
  const ws = initWs();
  const abs = path.join(ws, PAGE);
  const old = `${readFile(abs).trimEnd()}\n\nOld wording.\n`;
  setLock(ws, (l) => { l.placeholders[PAGE] = textHash(old); });
  fs.writeFileSync(abs, old.replace(/\n/g, '\r\n'));
  await upgrade(ws);
  assert.equal(readFile(abs), tpl().get(PAGE).text);
});

test('a page a team has edited is never replaced: one added word, a changed status, a filled page, an unknown text', async () => {
  const ws = initWs();
  const pages = ['kb/current/overview.md', 'kb/risks-and-debt.md', 'kb/domain/overview.md', 'kb/flows/overview.md'].filter((p) => fs.existsSync(path.join(ws, p)));
  assert.ok(pages.length >= 4, pages.join());
  const [a, b, c, d] = pages;
  const state = {};
  const reword = (rel) => `${readFile(path.join(ws, rel)).trimEnd()}\n\nOld wording.\n`;
  // all four were once a known placeholder wording (so the lock would allow a refresh) ...
  for (const rel of pages) setLock(ws, (l) => { l.placeholders[rel] = textHash(reword(rel)); });
  // ... but then: a: someone added one word; b: someone changed the status; c: someone filled it in; d: text differs and is not known
  state[a] = `${reword(a)}Extra.\n`;
  state[b] = reword(b).replace('status: placeholder', 'status: draft');
  state[c] = `---\ntitle: Risks\nsummary: Real content.\nroles: [all]\nkind: reference\nsources: []\nevidence: documented-only\n---\n\n# Risks\n\nThe team wrote this.\n`;
  state[d] = `${readFile(path.join(ws, d)).trimEnd()}\n\nAnother team's wording.\n`;
  for (const [rel, text] of Object.entries(state)) fs.writeFileSync(path.join(ws, rel), text);
  const r = await upgrade(ws);
  for (const [rel, text] of Object.entries(state)) assert.equal(readFile(path.join(ws, rel)), text, `${rel} was replaced`);
  assert.doesNotMatch(r.out, /placeholder pages to refresh/);
  // a placeholder page with text nobody shipped is reported as left alone, so someone can look at it
  assert.match(r.out, /placeholder pages left alone/);
  assert.ok(r.out.includes(a) && r.out.includes(d));
  assert.ok(!r.out.split('\n').find((l) => /left alone/.test(l)).includes(c)); // a filled page is not even mentioned
});

test('a page that does not exist is never created, and a team-added page is untouched', async () => {
  const ws = initWs();
  fs.rmSync(path.join(ws, PAGE));
  write(path.join(ws, 'kb/our-own.md'), '---\ntitle: Ours\nsummary: Ours.\nroles: [all]\nstatus: placeholder\n---\n\n# Ours\n');
  const before = readFile(path.join(ws, 'kb/our-own.md'));
  await upgrade(ws);
  assert.ok(!fs.existsSync(path.join(ws, PAGE)));
  assert.equal(readFile(path.join(ws, 'kb/our-own.md')), before);
});

test('an upgrade never touches work/, findings/, sources/ or a filled kb page', async () => {
  const ws = initWs();
  write(path.join(ws, 'work/X-1/story.md'), 'team content\n');
  write(path.join(ws, 'findings/F-0001.md'), 'team content\n');
  write(path.join(ws, 'kb/orientation.md'), 'team content\n');
  const old = `${readFile(path.join(ws, PAGE)).trimEnd()}\n\nOld.\n`;
  fs.writeFileSync(path.join(ws, PAGE), old);
  setLock(ws, (l) => { l.placeholders[PAGE] = textHash(old); });
  await upgrade(ws);
  assert.equal(readFile(path.join(ws, 'work/X-1/story.md')), 'team content\n');
  assert.equal(readFile(path.join(ws, 'findings/F-0001.md')), 'team content\n');
  assert.equal(readFile(path.join(ws, 'kb/orientation.md')), 'team content\n');
});

test('the history file covers earlier releases and only names pages the template ships', () => {
  const hist = JSON.parse(readFile(path.join(ROOT, 'src/placeholder-history.json')));
  const pages = tpl();
  assert.ok(Object.keys(hist).filter((k) => !k.startsWith('_')).length >= 10);
  for (const [rel, hashes] of Object.entries(hist).filter(([k]) => !k.startsWith('_'))) {
    assert.ok(pages.has(rel) || rel === 'kb/doc-vs-code.md', `${rel} is not a template page`);
    assert.ok(Array.isArray(hashes) && hashes.length >= 1);
    for (const h of hashes) assert.match(h, /^[0-9a-f]{64}$/);
  }
});

const hasTag = spawnSync('git', ['-C', ROOT, 'rev-parse', '--verify', '--quiet', 'v0.2.0^{commit}'], { encoding: 'utf8' }).status === 0;
test('a v0.2.0 workspace with untouched placeholders gets all of them refreshed, from the history file alone', { skip: hasTag ? false : 'the v0.2.0 tag is not in this checkout (a shallow clone)' }, async () => {
  const ws = initWs();
  const hist = JSON.parse(readFile(path.join(ROOT, 'src/placeholder-history.json')));
  for (const rel of Object.keys(hist)) {
    const r = spawnSync('git', ['-C', ROOT, 'show', `v0.2.0:workspace-template/${rel}`], { encoding: 'utf8' });
    if (r.status === 0) fs.writeFileSync(path.join(ws, rel), r.stdout); // the page exactly as 0.2.0 shipped it
  }
  setLock(ws, (l) => { delete l.placeholders; }); // a 0.2.0 lock does not record them
  const out = await upgrade(ws);
  assert.match(out.out, /placeholder pages to refresh/);
  for (const [rel, t] of tpl()) assert.equal(textHash(readFile(path.join(ws, rel))), t.hash, rel);
});
