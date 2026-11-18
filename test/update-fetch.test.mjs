// `aik update` download fallback and git install staging (local bare repo, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PKG, gitc, tagAtHead, makeRemote, home, installFromRemote, run } from './install-helpers.mjs';
import { tmp, minimalPath } from './helpers.mjs';

const testPath = (h) => minimalPath(path.join(h, '.local', 'bin'));
import { friendlyDownloadReason, syncGitSource } from '../src/engine-release.mjs';

const LATER = '9.9.8';

function bareUpstream() {
  const remote = makeRemote();
  const bareDir = path.join(tmp('aik-bare-up-'), 'aik.git');
  assert.equal(gitc(remote.dir, 'clone', '--bare', remote.url, bareDir).status, 0);
  return { bare: `file://${bareDir}`, bareDir, remote };
}

function tagOnRemote(remote, version) {
  const pj = JSON.parse(fs.readFileSync(path.join(remote.dir, 'package.json'), 'utf8'));
  pj.version = version;
  fs.writeFileSync(path.join(remote.dir, 'package.json'), JSON.stringify(pj, null, 2) + '\n');
  assert.equal(gitc(remote.dir, 'commit', '-q', '-am', `release ${version}`).status, 0);
  tagAtHead(remote.dir, `v${version}`);
}

function release({ remote, bareDir }, version) {
  tagOnRemote(remote, version);
  assert.equal(gitc(bareDir, 'fetch', remote.url, '+refs/tags/*:refs/tags/*').status, 0);
}

test('friendlyDownloadReason maps HTTP codes', () => {
  assert.equal(friendlyDownloadReason({ status: 403 }), 'HTTP 403');
  assert.equal(friendlyDownloadReason({ status: 404 }), 'HTTP 404');
});

test('download fails then git updates the engine (bare origin)', () => {
  const { bare, remote, bareDir } = bareUpstream();
  const { h, env } = home();
  const r0 = installFromRemote({ ...env, AIK_NO_MODIFY_PATH: '1', PATH: testPath(h) }, remote);
  assert.equal(r0.status, 0, r0.out);
  release({ remote, bareDir }, LATER);
  const r = run(
    h,
    ['update', '--release'],
  {
    AIK_REPO_URL: bare,
    AIK_UPDATE_SKIP_DOWNLOAD: '0',
    AIK_UPDATE_DOWNLOAD_URL: 'http://127.0.0.1:9/nope.tgz',
    PATH: testPath(h),
  },
  );
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /Download blocked \(.*\); updating from git instead/);
  assert.equal(run(h, ['--version']).stdout.trim(), LATER);
  assert.match(fs.readFileSync(path.join(h, '.aik/update-state.json'), 'utf8'), /downloadBlocked/);
});

test('dirty source clone skips pull', () => {
  const { h, env } = home();
  const remote = makeRemote();
  const src = path.join(h, 'aik-src');
  fs.mkdirSync(src, { recursive: true });
  assert.equal(gitc(remote.dir, 'clone', remote.url, src).status, 0);
  const dirty = path.join(src, 'DIRTY.txt');
  fs.writeFileSync(dirty, 'x\n');
  const lines = [];
  syncGitSource({ srcDir: src, tag: `v${PKG.version}`, repoUrl: remote.url, env: { ...env, HOME: h }, log: (l) => lines.push(l) });
  assert.match(lines.join('\n'), /git pull was skipped/);
  assert.ok(fs.existsSync(dirty));
});

test('git failure leaves a clear error and non-zero exit', () => {
  const { h, env } = home();
  const remote = makeRemote();
  assert.equal(installFromRemote({ ...env, AIK_NO_MODIFY_PATH: '1', PATH: testPath(h) }, remote).status, 0);
  tagOnRemote(remote, LATER);
  const r = run(h, ['update'], {
    AIK_UPDATE_SKIP_DOWNLOAD: '1',
    AIK_REPO_URL: `file://${path.join(h, 'missing-repo')}`,
    AIK_SRC_DIR: path.join(h, 'nope-aik'),
    AIK_ENGINE_SOURCE: path.join(h, 'nope-aik'),
    PATH: testPath(h),
  });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr + r.stdout, /\[2\/7\] failed  sync source clone|Could not update the engine from main/);
  assert.match(r.stderr + r.stdout, /offline|git archive|AIK_REPO_URL|git pull|source clone/i);
  assert.equal(run(h, ['--version']).stdout.trim(), PKG.version);
});

test('failed staged install keeps previous engine version', () => {
  const { h, env } = home();
  const remote = makeRemote();
  assert.equal(installFromRemote({ ...env, AIK_NO_MODIFY_PATH: '1', PATH: testPath(h) }, remote).status, 0);
  tagOnRemote(remote, LATER);
  fs.writeFileSync(path.join(remote.dir, 'install.sh'), '#!/bin/bash\nexit 1\n');
  assert.equal(gitc(remote.dir, 'commit', '-q', '-am', 'break install.sh').status, 0);
  const r = run(h, ['update'], {
    AIK_UPDATE_SKIP_DOWNLOAD: '1',
    AIK_SRC_DIR: remote.dir,
    AIK_ENGINE_SOURCE: remote.dir,
    PATH: testPath(h),
  });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr + r.stdout, /\[3\/7\] failed  stage engine|previous version|Could not update/i);
  assert.match(r.stderr + r.stdout, /install from local files failed|Could not update the engine from main/i);
  assert.equal(run(h, ['--version']).stdout.trim(), PKG.version);
});