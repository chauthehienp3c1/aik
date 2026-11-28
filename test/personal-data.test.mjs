// `aik ingest scan` also reports e-mail addresses and phone numbers (kind and place, never the value). Positive and negative fixtures for each
// pattern, the command's output and exit status, and that lint-kb does not flag them. Throwaway HOME and aik home.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, tmp, write, node, readFile, initWorkspaceCopy } from './helpers.mjs';
import { aikVerb } from './helpers-verb.mjs';
import { personalDataKinds } from '../engine/scripts/lib/personal-data.mjs';

const kinds = (s) => personalDataKinds(s);

test('an e-mail address is reported; a mailbox nobody reads, a documentation domain and the ssh user of a git URL are not', () => {
  for (const s of ['Ask ada.lovelace@acme.io about it', 'Mail Ada <ada@corp.co.uk>', 'owner: grace_h+aik@sub.example-company.com', 'Contact: B.Sample@Acme.Org.']) assert.deepEqual(kinds(s), ['email address'], s);
  for (const s of ['noreply@acme.io', 'no-reply@acme.io', 'user@example.com', 'a@example.org', 'dev@localhost.test', '12345+bot@users.noreply.github.com', 'git@github.com:acme/pebble-api.git', 'ssh://git@host.example/acme/x.git', '@acme/aik-owners', 'scope@3', 'arr[0]@x', 'version 1.2@3.4']) assert.deepEqual(kinds(s), [], s);
});

test('a phone number is reported when it has a plausible shape: + country code, grouped or parenthesised digits, or a national number with its leading 0', () => {
  const yes = ['Call +84 912 345 678 now', 'tel: (555) 123-4567', 'phone 090 123 4567', 'phone 555-123-4567', '0912345678 is her number', 'fax 555.123.4567', 'on-call +1-202-555-0143', 'hotline +44 (0)20 7946 0958', 'mobile: 0912 345 678'];
  for (const s of yes) assert.deepEqual(kinds(s), ['phone number'], s);
});

test('what is not a phone number: commit hashes, dates, versions, ports and IP addresses, UUIDs, epoch times, long ids, short numbers, line ranges', () => {
  const no = [
    'commit 3f2a9c1e5b7d9a0c4e8f1a2b3c4d5e6f7a8b9c0d', 'commit 0123456789abcdef0123', 'fix(abc1234): thing',
    'date 2026-11-16 and 2026-11-16T10:00:00Z and 2026-11-16 10:00:00.123',
    'version 1.2.3.4567 and 10.20.30 and v2026.11.16 and 1.0.0-rc.1', 'node >=18.17.0',
    'listening on 192.168.100.200:8080', 'host 10.0.0.1', 'port 5432 and 8080',
    'id 123e4567-e89b-12d3-a456-426614174000', 'trace 12345678-1234-1234-1234-123456789012',
    'epoch 1699999999 and 1699999999123', 'snowflake 12345678901234567890', 'order 4521', 'phone-like but short 12-34-56',
    'sources/normalized/x.md L10-20 #123', 'lines 10-20, 30-40', '00:00:01.000 --> 00:00:04.000', 'price 1,234,567,890',
    'https://example.invalid/pull/1234567890', 'abc-0123456789', '2026-11-16-sync.vtt',
  ];
  for (const s of no) assert.deepEqual(kinds(s), [], s);
});

test('one line can hold both; the result carries no value', () => {
  assert.deepEqual(kinds('Ada <ada@acme.io>, +84 912 345 678'), ['email address', 'phone number']);
  assert.ok(kinds('Ada <ada@acme.io>, +84 912 345 678').every((k) => typeof k === 'string' && !/ada|912/.test(k)));
});

function setup() {
  const base = tmp('pii-');
  const env = { AIK_HOME: path.join(base, 'aik-home'), HOME: path.join(base, 'home') };
  const wsDir = path.join(base, 'team-aik');
  assert.equal(initWorkspaceCopy('team-aik', wsDir, ['--team', 'Team', '--no-git'], { env }).status, 0);
  const ws = fs.realpathSync(wsDir);
  return { ws, env, scan: (...args) => aikVerb('ingest', ['scan', ...args], { cwd: ws, env }), ingestMd: (name, text) => { write(path.join(ws, 'sources/exports', `${name}.md`), text); const r = aikVerb('ingest', ['markdown', path.join(ws, 'sources/exports', `${name}.md`), '--id', name], { cwd: ws, env }); assert.equal(r.status, 0, r.stderr + r.stdout); } };
}

test('aik ingest scan lists file:line and kind for e-mail addresses and phone numbers, never the value, and exits 1', () => {
  const t = setup();
  t.ingestMd('clean-doc', '# Clean\n\nA design note. Commit 3f2a9c1e5b7d9a0c4e8f1a2b3c4d5e6f7a8b9c0d on 2026-11-16, version 1.2.3.4567, host 10.0.0.1:8080.\n');
  const ok = t.scan('clean-doc');
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /Nothing found in 1 normalized source file\(s\): no secret-shaped strings, e-mail addresses or phone numbers\./);
  t.ingestMd('contacts', '# Contacts\n\nOwner: ada.lovelace@acme.io\n\nOn call: +84 912 345 678\n\nSupport (555) 123-4567 or noreply@acme.io.\n');
  const r = t.scan('contacts');
  assert.equal(r.status, 1);
  const lines = readFile(path.join(t.ws, 'sources/normalized/contacts.md')).split('\n');
  const at = (needle) => lines.findIndex((l) => l.includes(needle)) + 1;
  assert.match(r.stdout, new RegExp(`^sources/normalized/contacts\\.md:${at('ada.lovelace')} {2}email address$`, 'm'));
  assert.match(r.stdout, new RegExp(`^sources/normalized/contacts\\.md:${at('+84 912')} {2}phone number$`, 'm'));
  assert.match(r.stdout, new RegExp(`^sources/normalized/contacts\\.md:${at('(555)')} {2}phone number$`, 'm'));
  assert.equal((r.stdout.match(/ {2}email address$/gm) ?? []).length, 1, 'noreply@ on the same line as a phone number is not counted');
  assert.match(r.stdout, /3 finding\(s\) in 1 file\(s\) \(values not shown\): 0 secret-shaped, 3 personal data\. A person decides what each one is/);
  for (const value of ['ada.lovelace', 'acme.io', '912 345', '(555)', '123-4567', '+84']) assert.ok(!r.stdout.includes(value) && !r.stderr.includes(value), `the value "${value}" is never printed`);
  // every source when none is named, secrets and personal data together
  const token = `ghp_${'a1B2c3D4e5'.repeat(4)}`;
  t.ingestMd('leaky', `# Leaky\n\nToken ${token} and mail grace@acme.io\n`);
  const all = t.scan();
  assert.equal(all.status, 1);
  assert.match(all.stdout, /GitHub token$/m);
  assert.match(all.stdout, /leaky\.md:\d+ {2}email address$/m);
  assert.match(all.stdout, /5 finding\(s\) in 2 file\(s\) \(values not shown\): 1 secret-shaped, 4 personal data\./);
  assert.ok(!all.stdout.includes(token) && !all.stdout.includes('grace@'));
  assert.equal(t.scan('clean-doc').status, 0, 'one clean source at a time');
});

test('a repository snapshot is scanned too (a commit subject can carry an address), and lint-kb does not use the personal-data patterns', () => {
  const t = setup();
  const repo = path.join(path.dirname(t.ws), 'api');
  fs.mkdirSync(repo, { recursive: true });
  const git = (...a) => { const r = spawnSync('git', ['-c', 'user.name=Grace Hopper', '-c', 'user.email=grace@example.invalid', '-c', 'init.defaultBranch=main', ...a], { cwd: repo, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
  git('init', '-q');
  write(path.join(repo, 'README.md'), '# api\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'docs: ask priya.sample@acme.io about the retry');
  const r = aikVerb('ingest', ['repo', repo], { cwd: t.ws, env: t.env });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const scan = t.scan('api');
  assert.equal(scan.status, 1);
  assert.match(scan.stdout, /^sources\/normalized\/api\.md:\d+ {2}email address$/m);
  assert.ok(!scan.stdout.includes('priya'));
  assert.doesNotMatch(readFile(path.join(t.ws, 'sources/normalized/api.md')), /Grace Hopper|grace@example/, 'the author is not in the snapshot');
  assert.equal(node([path.join(t.ws, 'scripts/lint-kb.mjs'), '--workspace', t.ws]).status, 0);
  const lintSrc = readFile(path.join(ROOT, 'engine/scripts/lint-kb.mjs')) + readFile(path.join(ROOT, 'engine/scripts/lint-work.mjs')) + readFile(path.join(ROOT, 'engine/scripts/lib/secrets.mjs'));
  assert.doesNotMatch(lintSrc, /personal-data|personalDataKinds/, 'lint-kb, lint-work and the shared secret patterns do not use the personal-data patterns');
  assert.doesNotMatch(readFile(path.join(ROOT, 'engine/scripts/lib/personal-data.mjs')), /import .*secrets/);
});

test('the ingest skill and docs/sources.md say a hit is the person\'s call and what the scan skips', () => {
  const skill = readFile(path.join(ROOT, 'engine/skills/aik-ingest/SKILL.md'));
  assert.match(skill, /each secret-shaped string, e-mail address and phone number, never the value/);
  assert.match(skill, /\*\*A hit is reported to the person, who decides\*\* what it is/);
  assert.match(skill, /never edit a normalized file yourself/);
  const docs = readFile(path.join(ROOT, 'docs/sources.md'));
  assert.match(docs, /\*\*e-mail address\*\* and \*\*phone number\*\*/);
  assert.match(docs, /`lint-kb` does not flag personal data: it runs on every pull request/);
});
