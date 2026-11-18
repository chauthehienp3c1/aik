// bin/install: clone vs update paths and argument parsing (local bare repo, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, tmp, minimalPath } from './helpers.mjs';
import { PKG, TAG, gitc, tagAtHead, makeRemote } from './install-helpers.mjs';

const BIN_INSTALL = path.join(ROOT, 'bin/install');

function runBinInstall(env, args = []) {
  const e = {
    ...process.env,
    AIK_BIN_CANDIDATES: '/nonexistent/aik-test-candidates',
    PATH: minimalPath(),
    ...env,
  };
  return spawnSync('/bin/bash', [BIN_INSTALL, ...args], { encoding: 'utf8', env: e });
}

function bareUpstream() {
  const remote = makeRemote();
  const bare = path.join(tmp('aik-bare-'), 'aik.git');
  fs.mkdirSync(path.dirname(bare), { recursive: true });
  assert.equal(gitc(ROOT, 'clone', '--bare', remote.url, bare).status, 0);
  return { bare, remote };
}

test('bin/install is executable and --help exits 0', () => {
  assert.ok(fs.statSync(BIN_INSTALL).mode & 0o111);
  const r = runBinInstall({ HOME: tmp('aik-bi-h-') }, ['--help']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /AIK_SRC_DIR/);
});

test('bin/install rejects an invalid tag', () => {
  const { bare } = bareUpstream();
  const src = path.join(tmp('aik-bi-src-'), 'aik');
  fs.mkdirSync(src, { recursive: true });
  assert.equal(gitc(ROOT, 'clone', bare, src).status, 0);
  const r = runBinInstall({ HOME: tmp('aik-bi-h-'), AIK_SRC_DIR: src }, ['not-a-tag']);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr + r.stdout, /v0\.\d+\.\d+/);
});

test('bin/install clones when AIK_SRC_DIR is missing, then installs from AIK_INSTALL_SOURCE', () => {
  const { bare } = bareUpstream();
  const h = tmp('aik-bi-home-');
  const src = path.join(h, 'aik-src');
  const r = runBinInstall({
    HOME: h,
    AIK_SRC_DIR: src,
    AIK_REPO_URL: bare,
    AIK_HOME: path.join(h, '.aik'),
    AIK_NO_MODIFY_PATH: '1',
    PATH: `${path.join(h, '.local', 'bin')}:/usr/bin:/bin:${path.dirname(process.execPath)}`,
  });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.ok(fs.existsSync(path.join(src, '.git')));
  assert.ok(fs.existsSync(path.join(h, '.aik/engine/bin/aik')));
  assert.match(r.stdout, new RegExp(PKG.version.replace(/\./g, '\\.')));
});

test('bin/install on an existing clone checks out a tag without network', () => {
  const { bare, remote } = bareUpstream();
  const h = tmp('aik-bi-home-');
  const src = path.join(h, 'aik-src');
  fs.mkdirSync(src, { recursive: true });
  assert.equal(gitc(ROOT, 'clone', bare, src).status, 0);
  const later = '9.8.7';
  const pj = JSON.parse(fs.readFileSync(path.join(remote.dir, 'package.json'), 'utf8'));
  pj.version = later;
  fs.writeFileSync(path.join(remote.dir, 'package.json'), JSON.stringify(pj, null, 2) + '\n');
  assert.equal(gitc(remote.dir, 'commit', '-q', '-am', `release ${later}`).status, 0);
  const vt = `v${later}`;
  tagAtHead(remote.dir, vt);
  assert.equal(gitc(bare, 'fetch', remote.url, '+refs/tags/*:refs/tags/*').status, 0);
  assert.equal(gitc(src, 'fetch', bare, '+refs/tags/*:refs/tags/*').status, 0);

  const r = runBinInstall({
    HOME: h,
    AIK_SRC_DIR: src,
    AIK_REPO_URL: bare,
    AIK_HOME: path.join(h, '.aik'),
    AIK_NO_MODIFY_PATH: '1',
    PATH: `${path.join(h, '.local', 'bin')}:/usr/bin:/bin:${path.dirname(process.execPath)}`,
  }, [vt]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(
    spawnSync('node', [path.join(h, '.aik/engine/bin/aik'), '--version'], { encoding: 'utf8' }).stdout.trim(),
    later,
  );
});