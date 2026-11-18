// Managed ~/.aik/source-clone must pull from AIK_REPO_URL, not the live engine copy.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmp } from './helpers.mjs';
import { gitc, makeRemote, home, PKG } from './install-helpers.mjs';
import {
  applyMainChannelUpdate,
  syncGitSource,
  gitHead,
  isHomeSourceClone,
  repoUrlFromEnv,
} from '../src/engine-release.mjs';

const LATER = '9.9.9';

function bareWithTwoCommits() {
  const remote = makeRemote();
  const commit1 = gitc(remote.dir, 'rev-parse', 'HEAD').stdout.trim();
  const pj = JSON.parse(fs.readFileSync(path.join(remote.dir, 'package.json'), 'utf8'));
  pj.version = LATER;
  fs.writeFileSync(path.join(remote.dir, 'package.json'), JSON.stringify(pj, null, 2) + '\n');
  assert.equal(gitc(remote.dir, 'commit', '-q', '-am', `main ${LATER}`).status, 0);
  const commit2 = gitc(remote.dir, 'rev-parse', 'HEAD').stdout.trim();
  const bareDir = path.join(tmp('aik-bare-sc-'), 'aik.git');
  assert.equal(gitc(remote.dir, 'clone', '--bare', remote.url, bareDir).status, 0);
  assert.equal(gitc(bareDir, 'fetch', remote.url, '+refs/heads/*:refs/heads/*').status, 0);
  return { bare: `file://${bareDir}`, remote, commit1, commit2 };
}

function liveEngineLikeInstall({ aikHome, remote, commit1 }) {
  const liveEngine = path.join(aikHome, 'engine');
  assert.equal(gitc(remote.dir, 'clone', '--local', '--quiet', remote.dir, liveEngine).status, 0);
  assert.equal(gitc(liveEngine, 'reset', '--hard', commit1).status, 0);
  assert.equal(gitc(liveEngine, 'remote', 'set-url', 'origin', path.resolve(liveEngine)).status, 0);
  return liveEngine;
}

function originOf(dir) {
  return gitc(dir, 'remote', 'get-url', 'origin').stdout.trim();
}

function sameFileRemote(a, b) {
  const toPath = (u) => {
    const s = String(u).replace(/^file:\/\//, '').replace(/^\/private/, '');
    return fs.realpathSync(s);
  };
  if (a.startsWith('file:') && b.startsWith('file:')) return toPath(a) === toPath(b);
  return a === b;
}

test('seeded source-clone origin tracks AIK_REPO_URL and advances to upstream main', () => {
  const { bare, remote, commit1, commit2 } = bareWithTwoCommits();
  const { h, env } = home();
  const aikHome = path.join(h, '.aik');
  fs.mkdirSync(aikHome, { recursive: true });
  const liveEngine = liveEngineLikeInstall({ aikHome, remote, commit1 });
  const fullEnv = {
    ...env,
    AIK_REPO_URL: bare,
    AIK_UPDATE_SKIP_DOWNLOAD: '1',
    AIK_TEST: '1',
    AIK_SKIP_DEPS: '1',
  };
  const workDir = path.join(aikHome, 'source-clone');
  assert.ok(isHomeSourceClone(workDir, aikHome));
  applyMainChannelUpdate({ home: aikHome, env: fullEnv, log: () => {}, engineRoot: liveEngine });
  assert.ok(sameFileRemote(originOf(workDir), bare));
  assert.equal(gitHead(workDir), commit2);
  assert.equal(gitc(workDir, 'rev-parse', 'HEAD').stdout.trim(), commit2);
  assert.notEqual(gitHead(liveEngine), commit1, 'live engine should advance after update');
});

test('existing broken source-clone (origin = live engine) is repaired before pull', () => {
  const { bare, remote, commit1, commit2 } = bareWithTwoCommits();
  const { h, env } = home();
  const aikHome = path.join(h, '.aik');
  fs.mkdirSync(aikHome, { recursive: true });
  const liveEngine = liveEngineLikeInstall({ aikHome, remote, commit1 });
  const workDir = path.join(aikHome, 'source-clone');
  assert.equal(gitc(liveEngine, 'clone', '--local', '--quiet', liveEngine, workDir).status, 0);
  assert.equal(gitc(workDir, 'remote', 'set-url', 'origin', path.resolve(liveEngine)).status, 0);
  const fullEnv = { ...env, AIK_REPO_URL: bare };
  syncGitSource({
    srcDir: workDir,
    repoUrl: bare,
    env: fullEnv,
    log: () => {},
    pullMain: true,
    managedSourceClone: true,
    liveEngine,
  });
  assert.ok(sameFileRemote(originOf(workDir), bare));
  assert.equal(gitHead(workDir), commit2);
});

test('AIK_SRC_DIR user clone origin is not rewritten', () => {
  const { bare, remote, commit1 } = bareWithTwoCommits();
  const { h, env } = home();
  const userClone = path.join(h, 'my-aik');
  assert.equal(gitc(remote.dir, 'clone', remote.url, userClone).status, 0);
  assert.equal(gitc(userClone, 'reset', '--hard', commit1).status, 0);
  const wrongOrigin = path.join(h, 'wrong-upstream');
  fs.mkdirSync(wrongOrigin);
  assert.equal(gitc(userClone, 'remote', 'set-url', 'origin', wrongOrigin).status, 0);
  const beforeOrigin = originOf(userClone);
  const fullEnv = { ...env, AIK_SRC_DIR: userClone, AIK_ENGINE_SOURCE: userClone, AIK_REPO_URL: bare };
  try {
    syncGitSource({
      srcDir: userClone,
      repoUrl: bare,
      env: fullEnv,
      log: () => {},
      pullMain: true,
      managedSourceClone: false,
    });
  } catch {
    /* pull may fail against wrong origin */
  }
  assert.equal(originOf(userClone), beforeOrigin);
  assert.equal(originOf(userClone), path.resolve(wrongOrigin));
  assert.equal(repoUrlFromEnv(fullEnv), bare);
});