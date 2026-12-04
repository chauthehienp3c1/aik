import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { copyDemo, script, tmp, write, node, ROOT, aik, initWorkspaceCopy } from './helpers.mjs';
import { pathsOverlap, checkStale } from '../engine/scripts/check-stale.mjs';
import { wsWithLearnRepos } from './helpers-learn.mjs';
import { spawnSync } from 'node:child_process';
import { parseVtt } from '../engine/scripts/adapters/transcript.mjs';
import { stripCredentials, commandStatus } from '../engine/scripts/lib/git.mjs';

function freshWs() {
  const dir = path.join(tmp(), 'w');
  assert.equal(initWorkspaceCopy('ing-ws', dir).status, 0);
  return dir;
}
const ingest = (ws, args, env) => node([path.join(ws, 'scripts', 'ingest.mjs'), '--workspace', ws, ...args], env ? { env: { ...process.env, ...env } } : {});

test('pathsOverlap matches files and directories, not prefixes of names', () => {
  const changed = ['src/payments/charge.ts', 'src/paymentsx/a.ts', 'README.md'];
  assert.deepEqual(pathsOverlap(changed, ['src/payments/']), ['src/payments/charge.ts']);
  assert.deepEqual(pathsOverlap(changed, ['src/payments']), ['src/payments/charge.ts']);
  assert.deepEqual(pathsOverlap(changed, ['README.md']), ['README.md']);
  assert.deepEqual(pathsOverlap(changed, ['docs/']), []);
});

test('check-stale: possibly stale without a clone, confirmed stale with one, current after re-verifying', () => {
  const ws = copyDemo();
  const noClone = JSON.parse(script(ws, 'check-stale.mjs', ['--format', 'json']).stdout);
  assert.equal(noClone.summary.possibly, 1);
  assert.equal(noClone.summary.stale, 0);

  const repo = path.join(tmp(), 'pebble-api');
  assert.equal(node([path.join(ROOT, 'examples', 'make-pebble-api.mjs'), repo]).status, 0);
  write(path.join(ws, '.aik', 'local.yaml'), `repo_paths:\n  pebble-api: ${JSON.stringify(repo)}\n`);
  const r = script(ws, 'check-stale.mjs', ['--format', 'json']);
  assert.equal(r.status, 2);
  const withClone = JSON.parse(r.stdout);
  assert.equal(withClone.summary.stale, 1);
  const stale = withClone.results.find((x) => x.status === 'stale');
  assert.equal(stale.page, 'kb/flows/place-order.md');
  assert.match(stale.reasons.join(), /src\/payments\/charge\.ts/);

  // a page whose paths were NOT touched stays current even though HEAD moved
  const p = path.join(ws, 'kb/flows/place-order.md');
  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('src/payments/, ', ''));
  assert.equal(JSON.parse(script(ws, 'check-stale.mjs', ['--format', 'json']).stdout).summary.stale, 0);
});

test('check-stale: a document that changed after the page was verified is stale; old pages are aging', () => {
  const ws = copyDemo();
  const m = path.join(ws, 'sources', 'manifest.yaml');
  fs.writeFileSync(m, fs.readFileSync(m, 'utf8').replace(/(id: ordering-design[\s\S]*?modified: )2026-11-15/, '$12026-11-20'));
  const r = JSON.parse(script(ws, 'check-stale.mjs', ['--format', 'json']).stdout);
  assert.ok(r.results.some((x) => x.page === 'kb/decisions/0001-kitchen-tickets-via-queue.md' && x.status === 'stale'));
  const later = JSON.parse(script(ws, 'check-stale.mjs', ['--format', 'json', '--today', '2027-06-01']).stdout);
  assert.ok(later.summary.aging > 0);
});

test('transcript adapter: merges cues by speaker and keeps start times', () => {
  const cues = parseVtt('WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.000\n<v Ann>Hello\n\n2\n00:00:02.500 --> 00:00:04.000\n<v Ann>there &amp; welcome\n\n3\n00:01:00.000 --> 00:01:02.000\n<v Bob>Hi\n');
  assert.deepEqual(cues, [{ start: '00:00:01', speaker: 'Ann', text: 'Hello there & welcome' }, { start: '00:01:00', speaker: 'Bob', text: 'Hi' }]);
});

test('ingest: markdown and transcript register in the manifest and config, re-ingest keeps modified when unchanged', () => {
  const ws = freshWs();
  const src = tmp();
  write(path.join(src, 'doc.md'), '---\ntitle: x\n---\n# Doc\n\nclaim\n');
  write(path.join(src, 'm.vtt'), 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<v A>Decision: use a queue\n');
  assert.equal(ingest(ws, ['markdown', path.join(src, 'doc.md'), '--id', 'doc', '--ai-generated']).status, 0);
  assert.equal(ingest(ws, ['transcript', path.join(src, 'm.vtt'), '--id', 'sync', '--date', '2026-09-03']).status, 0);
  const manifest = fs.readFileSync(path.join(ws, 'sources', 'manifest.yaml'), 'utf8');
  assert.match(manifest, /id: doc[\s\S]*trust: ai-or-undated/);
  assert.match(manifest, /id: sync[\s\S]*modified: 2026-09-03/);
  assert.match(fs.readFileSync(path.join(ws, 'aik.config.yaml'), 'utf8'), /sources:\n {2}- id: doc/);
  assert.match(fs.readFileSync(path.join(ws, 'sources', 'normalized', 'doc.md'), 'utf8'), /original frontmatter/);
  assert.equal(script(ws, 'doctor.mjs', ['--skip-tools']).status, 0);
  const before = fs.readFileSync(path.join(ws, 'sources', 'manifest.yaml'), 'utf8').match(/id: sync[\s\S]*?modified: (\S+)/)[1];
  assert.equal(ingest(ws, ['transcript', path.join(src, 'm.vtt'), '--id', 'sync']).status, 0);
  assert.match(fs.readFileSync(path.join(ws, 'sources', 'manifest.yaml'), 'utf8'), new RegExp(`id: sync[\\s\\S]*?modified: ${before}`));
  assert.equal(ingest(ws, ['mark', 'doc', '--reliability', 'mixed', '--note', 'checked 5 claims']).status, 0);
  assert.match(fs.readFileSync(path.join(ws, 'sources', 'manifest.yaml'), 'utf8'), /reliability: mixed/);
});

test('ingest: crafted ids and unimplemented types are refused; nothing is written outside the workspace', () => {
  const ws = freshWs();
  const src = tmp();
  write(path.join(src, 'a.md'), '# a');
  for (const id of ['../../escape', 'a/b', 'UP', '..']) {
    const r = ingest(ws, ['markdown', path.join(src, 'a.md'), '--id', id]);
    assert.notEqual(r.status, 0, id);
  }
  assert.ok(!fs.existsSync(path.join(path.dirname(ws), 'escape.md')));
  assert.deepEqual(fs.readdirSync(path.join(ws, 'sources', 'normalized')).filter((f) => f !== '.gitkeep'), []);
  const r = ingest(ws, ['confluence', 'PAY/Checkout', '--id', 'c']);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /not implemented/);
  assert.notEqual(ingest(ws, ['rally', 'x', '--id', 'r']).status, 0);
  assert.match(ingest(ws, ['github-pr', 'not a repo; rm -rf /', '--id', 'p']).stderr, /owner\/name/);
  assert.match(ingest(ws, ['repo', '--url', '--upload-pack=touch /tmp/x', '--id', 'r']).stderr + ingest(ws, ['repo', '--url', 'ext::sh -c touch% /tmp/pwned', '--id', 'r']).stderr, /--url must be/);
});

test('ingest: repo adapter references the clone by commit and keeps the local path out of the manifest', () => {
  const ws = freshWs();
  const repo = path.join(tmp(), 'pebble-api');
  assert.equal(node([path.join(ROOT, 'examples', 'make-pebble-api.mjs'), repo]).status, 0);
  const r = ingest(ws, ['repo', repo, '--id', 'pebble-api', '--url', 'https://example.invalid/pebble/pebble-api.git']);
  assert.equal(r.status, 0, r.stderr);
  const manifest = fs.readFileSync(path.join(ws, 'sources', 'manifest.yaml'), 'utf8');
  assert.match(manifest, /commit: 2d462c20c330caf79820d27bf6216a232fc830ab/);
  assert.ok(!manifest.includes(repo), 'local path must not be committed');
  assert.match(fs.readFileSync(path.join(ws, '.aik', 'local.yaml'), 'utf8'), /pebble-api:/);
  assert.match(fs.readFileSync(path.join(ws, 'sources', 'normalized', 'pebble-api.md'), 'utf8'), /Recent commits/);
  assert.ok(!fs.existsSync(path.join(ws, 'src')), 'code must not be copied into the workspace');
  assert.equal(stripCredentials('https://user:tok@github.com/a/b.git'), 'https://github.com/a/b.git');
  assert.equal(stripCredentials('git@github.com:a/b.git'), 'git@github.com:a/b.git');
});

test('ingest: pdf adapter passes arguments as an array (no shell), using a stub pdftotext', () => {
  const ws = freshWs();
  const bin = tmp();
  const log = path.join(bin, 'args.log');
  write(path.join(bin, 'pdftotext'), `#!/bin/sh\nfor a in "$@"; do printf '%s\\n' "$a" >> "${log}"; done\nprintf 'Page one text that is long enough\\n\\fPage two text that is long enough\\n'\n`);
  fs.chmodSync(path.join(bin, 'pdftotext'), 0o755);
  const src = tmp();
  const weird = path.join(src, 'weird; touch PWNED $(touch PWNED2) .pdf');
  write(weird, '%PDF-1.4\nfake');
  const r = ingest(ws, ['pdf', weird, '--id', 'spec'], { PATH: `${bin}:${process.env.PATH}` });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!fs.existsSync(path.join(src, 'PWNED')) && !fs.existsSync('PWNED') && !fs.existsSync('PWNED2'));
  const args = fs.readFileSync(log, 'utf8').trim().split('\n');
  assert.deepEqual(args, ['-layout', '-enc', 'UTF-8', weird, '-']);
  const md = fs.readFileSync(path.join(ws, 'sources', 'normalized', 'spec.md'), 'utf8');
  assert.match(md, /<!-- page 1 -->[\s\S]*<!-- page 2 -->/);
  // not a PDF
  write(path.join(src, 'fake.pdf'), 'hello');
  assert.match(ingest(ws, ['pdf', path.join(src, 'fake.pdf'), '--id', 'fake'], { PATH: `${bin}:${process.env.PATH}` }).stderr, /does not look like a PDF/);
});

test('check-stale: per-source commit keeps multi-repo page current', () => {
  const { ws, order, pay } = wsWithLearnRepos();
  const orderCommit = spawnSync('git', ['-C', order, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const payCommit = spawnSync('git', ['-C', pay, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  write(path.join(ws, 'kb', 'multi-repo.md'), `---
title: Multi
sources:
  - repo: order-service
    paths: [src/]
    commit: ${orderCommit}
  - repo: payment-service
    paths: [src/]
    commit: ${payCommit}
verified_at: { date: 2026-11-17, commit: ${orderCommit} }
---

# Multi

Shared start-here style page. [^1]

[^1]: [order-service@${orderCommit.slice(0, 7)}] src/main/java/com/fictionmart/order/OrderController.java:1-1 "OrderController"
`);
  const row = checkStale(ws, { now: '2026-11-17' }).results.find((x) => x.page === 'kb/multi-repo.md');
  assert.equal(row?.status, 'current', row?.reasons?.join('; '));
});

test('ingest: pdf adapter says plainly when pdftotext is missing', () => {
  const ws = freshWs();
  const src = tmp();
  write(path.join(src, 'a.pdf'), '%PDF-1.4\nx');
  const r = node([path.join(ws, 'scripts', 'ingest.mjs'), '--workspace', ws, 'pdf', path.join(src, 'a.pdf'), '--id', 'a'], { env: { ...process.env, PATH: path.dirname(process.execPath) } });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /pdftotext is not installed/);
});

test('commandStatus tells a slow program from a missing one, so doctor never calls a slow git "not installed"', () => {
  assert.equal(commandStatus(process.execPath, ['--version']), 'ok');
  assert.equal(commandStatus('aik-no-such-program-here'), 'missing');
  assert.equal(commandStatus(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], { timeout: 200 }), 'slow');
  assert.equal(commandStatus(process.execPath, ['-e', 'process.exit(3)']), 'failed');
});
