// `aik upgrade` replaces a workspace README only when it is provably untouched.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { aik, tmp, ROOT, initWorkspaceCopy } from './helpers.mjs';
import { upgradeWorkspace } from '../src/upgrade.mjs';
import { renderTemplate } from '../src/init.mjs';
import { readmeHash, renderReadme } from '../src/readme.mjs';

const HIST = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'readme-history.json'), 'utf8'));
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

function ws(name = 'team-x', team = 'Team X') {
  const dir = path.join(tmp(), name);
  assert.equal(initWorkspaceCopy(name, dir, ['--team', team]).status, 0);
  return dir;
}
const readmeOf = (dir) => fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
const lockOf = (dir) => JSON.parse(fs.readFileSync(path.join(dir, '.aik', 'engine.lock.json'), 'utf8'));
const upgrade = async (dir, check = false) => {
  const lines = [];
  const r = await upgradeWorkspace(dir, { check, log: (l) => lines.push(l) });
  return { ...r, lines: lines.join('\n') };
};
/** The README an earlier release's init would have written. */
const oldReadme = (version, name, team) => renderTemplate(HIST[version], { name, team, engine_version: version.slice(1), engine_source: 'https://github.com/chauthehienp3c1/aik', schema_version: '1', date: '2026-11-15' });

test('init writes a README with no version or date in it, and records what it wrote', () => {
  const dir = ws();
  const text = readmeOf(dir);
  assert.ok(!/\{\{/.test(text));
  assert.ok(!/created with aik|Engine version here/.test(text), 'nothing in it goes stale at a release');
  assert.match(text, /^## Catch up/m);
  assert.equal(lockOf(dir).rendered['README.md'], readmeHash(text));
});

test('a current README is left as it is, and the upgrade has nothing to do', async () => {
  const dir = ws();
  const r = await upgrade(dir);
  assert.equal(r.changes, 0);
  assert.doesNotMatch(r.lines, /README/);
});

for (const version of Object.keys(HIST).filter((k) => !k.startsWith('_'))) {
  test(`an unedited README from ${version} is refreshed`, async () => {
    const dir = ws('payments-aik', 'Payments');
    fs.writeFileSync(path.join(dir, 'README.md'), oldReadme(version, 'payments-aik', 'Payments'));
    const lock = lockOf(dir);
    delete lock.rendered; // a workspace made before the lock recorded it
    fs.writeFileSync(path.join(dir, '.aik/engine.lock.json'), JSON.stringify(lock, null, 2));
    const check = await upgrade(dir, true);
    assert.match(check.lines, /README\.md to refresh/);
    assert.equal(check.changes, 1);
    assert.equal(readmeOf(dir), oldReadme(version, 'payments-aik', 'Payments'), '--check changes nothing');
    const r = await upgrade(dir);
    assert.match(r.lines, /README\.md to refresh/);
    assert.equal(readmeOf(dir), renderReadme(ROOT, { name: 'payments-aik', team: 'Payments' }));
    assert.equal(lockOf(dir).rendered['README.md'], readmeHash(readmeOf(dir)));
    assert.equal((await upgrade(dir)).changes, 0);
  });
}

test('CRLF line endings do not make an unedited README look edited', async () => {
  const dir = ws('crlf-aik', 'Crlf');
  fs.writeFileSync(path.join(dir, 'README.md'), oldReadme('v0.3.0', 'crlf-aik', 'Crlf').replace(/\n/g, '\r\n'));
  const lock = lockOf(dir); delete lock.rendered;
  fs.writeFileSync(path.join(dir, '.aik/engine.lock.json'), JSON.stringify(lock));
  assert.match((await upgrade(dir)).lines, /README\.md to refresh/);
});

test('a README anyone has edited is never replaced, and the upgrade says so', async () => {
  for (const edit of [
    (t) => t.replace('placeholders', 'placeholder pages'),
    (t) => t + '\nOur on-call rota: see the wiki.\n',
    (t) => t.replace(/^# .*$/m, '# Payments handbook'),
  ]) {
    const dir = ws('payments-aik', 'Payments');
    const edited = edit(oldReadme('v0.3.0', 'payments-aik', 'Payments'));
    fs.writeFileSync(path.join(dir, 'README.md'), edited);
    const lock = lockOf(dir); delete lock.rendered;
    fs.writeFileSync(path.join(dir, '.aik/engine.lock.json'), JSON.stringify(lock));
    const r = await upgrade(dir);
    assert.match(r.lines, /README\.md left alone/);
    assert.equal(readmeOf(dir), edited);
    assert.equal(lockOf(dir).rendered?.['README.md'], undefined, 'an edited README is not recorded as the engine\'s');
  }
});

test('token values must be plausible: another team\'s name, a made-up version or a sentence in a token slot all count as edits', async () => {
  const base = oldReadme('v0.3.0', 'payments-aik', 'Payments');
  for (const bad of [
    base.replace(/Payments/g, 'Billing'),                      // not this workspace's team
    base.replace('created with team-aik 0.3.0', 'created with team-aik banana'),
    base.replace(/on \d{4}-\d{2}-\d{2}\./, 'on a Tuesday.'),
  ]) {
    assert.notEqual(bad, base);
    const dir = ws('payments-aik', 'Payments');
    fs.writeFileSync(path.join(dir, 'README.md'), bad);
    const lock = lockOf(dir); delete lock.rendered;
    fs.writeFileSync(path.join(dir, '.aik/engine.lock.json'), JSON.stringify(lock));
    assert.match((await upgrade(dir)).lines, /README\.md left alone/);
    assert.equal(readmeOf(dir), bad);
  }
});

test('a README the lock recorded (written by an earlier init or upgrade) is refreshed when it is still byte-for-byte that', async () => {
  const dir = ws();
  const written = '# Written by some earlier release\n\nOld text.\n';
  fs.writeFileSync(path.join(dir, 'README.md'), written);
  const lock = lockOf(dir);
  lock.rendered = { 'README.md': readmeHash(written) };
  fs.writeFileSync(path.join(dir, '.aik/engine.lock.json'), JSON.stringify(lock));
  assert.match((await upgrade(dir)).lines, /README\.md to refresh/);
  assert.equal(readmeOf(dir), renderReadme(ROOT, { name: 'team-x', team: 'Team X' }));
  // ... but not once someone has changed a word
  const dir2 = ws();
  fs.writeFileSync(path.join(dir2, 'README.md'), written + 'Added by hand.\n');
  const l2 = lockOf(dir2);
  l2.rendered = { 'README.md': readmeHash(written) };
  fs.writeFileSync(path.join(dir2, '.aik/engine.lock.json'), JSON.stringify(l2));
  assert.match((await upgrade(dir2)).lines, /README\.md left alone/);
  assert.match(readmeOf(dir2), /Added by hand/);
});

test('a missing README is not created, and the demo (whose README is its own) is left alone', async () => {
  const dir = ws();
  fs.rmSync(path.join(dir, 'README.md'));
  await upgrade(dir);
  assert.ok(!fs.existsSync(path.join(dir, 'README.md')));
  const demo = await upgradeWorkspace(path.join(ROOT, 'examples/demo-workspace'), { check: true, log: () => {} });
  assert.equal(demo.changes, 0);
});

test('the current README names the steps a newcomer follows, in order', () => {
  const t = renderReadme(ROOT, { name: 'x-aik', team: 'X' });
  const i = (s) => t.indexOf(s);
  assert.ok(i('git clone') > 0 && i('git clone') < i('aik add') && i('aik add') < i('aik status') && i('aik status') < i('aik ingest locate') && i('aik ingest locate') < i('/aik-onboard') && i('/aik-onboard') < i('## Add sources'));
  assert.ok(!/Open Folder|open the folder/i.test(t), 'opening the workspace folder in Cursor is not a requirement');
  assert.match(t, /works from any folder/);
  assert.ok(PKG.version);
});
