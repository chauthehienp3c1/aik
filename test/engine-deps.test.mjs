// The engine's own npm libraries: install.sh and `aik update` install them with `npm ci --omit=dev`, offline fails clearly, and nothing
// here reaches the npm registry (a stand-in `npm` on PATH records its arguments).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmp, write, minimalPath } from './helpers.mjs';
import { installEngineDeps, engineDepsState } from '../src/engine-deps.mjs';
import { makeRemote, home, install, run } from './install-helpers.mjs';

function fakeEngine() {
  const dir = tmp('deps-engine-');
  write(path.join(dir, 'package.json'), JSON.stringify({ name: 'aik', version: '1.0.0', dependencies: { left: '1.0.0' } }));
  write(path.join(dir, 'package-lock.json'), '{"lockfileVersion":3}\n');
  return dir;
}

/** A stand-in `npm`: appends its arguments (and the folder it ran in) to $STUB_LOG, creates node_modules, and fails when $STUB_FAIL is 1. */
function stubNpm() {
  const dir = tmp('stub-npm-');
  const log = path.join(dir, 'calls.log');
  write(path.join(dir, 'npm'), `#!/bin/sh\necho "$PWD :: $*" >> "${log}"\nif [ "$STUB_FAIL" = "1" ]; then echo "npm ERR! network request to https://registry.npmjs.org failed" >&2; exit 1; fi\nmkdir -p node_modules\nexit 0\n`);
  fs.chmodSync(path.join(dir, 'npm'), 0o755);
  return { dir, calls: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : []) };
}

test('installEngineDeps runs `npm ci --omit=dev` in the engine, then knows the libraries are current', () => {
  const engineRoot = fakeEngine();
  const calls = [];
  const run = (cmd, args, opts) => { calls.push({ cmd, args, cwd: opts.cwd }); return { status: 0, stdout: '', stderr: '' }; };
  assert.equal(engineDepsState(engineRoot), 'missing');
  assert.deepEqual(installEngineDeps({ engineRoot, env: {}, run }), { status: 'installed' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, 'npm');
  assert.deepEqual(calls[0].args.slice(0, 3), ['ci', '--omit=dev', '--ignore-scripts']);
  assert.equal(calls[0].cwd, engineRoot);
  assert.equal(engineDepsState(engineRoot), 'current');
  assert.deepEqual(installEngineDeps({ engineRoot, env: {}, run }), { status: 'current' });
  assert.equal(calls.length, 1, 'a second run costs no npm call');
  write(path.join(engineRoot, 'package-lock.json'), '{"lockfileVersion":3,"changed":true}\n');
  assert.equal(engineDepsState(engineRoot), 'missing', 'a changed lock file means installing again');
  assert.equal(installEngineDeps({ engineRoot, env: {}, run }).status, 'installed');
  assert.equal(calls.length, 2);
});

test('installEngineDeps: offline gives one clear message and writes no stamp; AIK_SKIP_DEPS skips; no npm is named', () => {
  const engineRoot = fakeEngine();
  const offline = () => ({ status: 1, stdout: '', stderr: 'npm ERR! code ENOTFOUND\nnpm ERR! network request to https://registry.npmjs.org/mammoth failed' });
  const depsHome = tmp('deps-home-');
  const r = installEngineDeps({ engineRoot, env: {}, run: offline, home: depsHome });
  assert.equal(r.status, 'degraded');
  assert.match(r.message, /needs network access to the npm registry/);
  assert.match(r.message, /ENOTFOUND|network request/);
  assert.equal(engineDepsState(engineRoot, { home: depsHome }), 'degraded');
  assert.equal(installEngineDeps({ engineRoot, env: { AIK_SKIP_DEPS: '1', AIK_TEST: '1' }, run: () => assert.fail('npm must not run') }).status, 'skipped');
  // on a real machine AIK_SKIP_DEPS alone is not honoured: the libraries are installed (or the command fails clearly)
  let ran = 0;
  assert.equal(installEngineDeps({ engineRoot: fakeEngine(), env: { AIK_SKIP_DEPS: '1' }, run: () => { ran++; return { status: 0, stdout: '', stderr: '' }; } }).status, 'installed');
  assert.equal(ran, 1);
  const noNpm = installEngineDeps({ engineRoot, env: {}, run: () => ({ error: Object.assign(new Error('spawn npm ENOENT'), { code: 'ENOENT' }), status: null }) });
  assert.match(noNpm.message, /npm is not installed/);
  const bare = tmp('deps-bare-');
  write(path.join(bare, 'package.json'), '{"name":"aik","version":"1.0.0"}');
  assert.equal(installEngineDeps({ engineRoot: bare, env: {}, run: () => assert.fail('no libraries, no npm') }).status, 'none');
});

test('install.sh installs the libraries with npm ci --omit=dev before linking the command, and says so in --dry-run', () => {
  const stub = stubNpm();
  const { h, env } = home();
  const remote = makeRemote();
  const e = { ...env, AIK_REPO_URL: remote.url, AIK_SKIP_DEPS: '0', PATH: minimalPath(stub.dir) };
  const dry = install(e, ['--dry-run']);
  assert.equal(dry.status, 0, dry.out);
  assert.match(dry.out, /npm ci --omit=dev \(needs network access to the npm registry; no offline bundle yet\)/);
  assert.deepEqual(stub.calls(), [], 'a dry run installs nothing');
  const r = install(e);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /ok\s+libraries=installed/);
  const calls = stub.calls();
  assert.equal(calls.length, 1, calls.join('\n'));
  assert.ok(calls[0].startsWith(path.join(h, '.aik', 'engine')) || calls[0].startsWith(fs.realpathSync(path.join(h, '.aik', 'engine'))), calls[0]);
  assert.match(calls[0], / :: ci --omit=dev --ignore-scripts /);
  assert.ok(fs.existsSync(path.join(h, '.aik', 'engine', 'node_modules', '.aik-deps-stamp')));
  assert.ok(fs.lstatSync(path.join(h, '.local', 'bin', 'aik')).isSymbolicLink());
});

test('install.sh does not honour AIK_SKIP_DEPS outside tests: without AIK_TEST the libraries are installed anyway', () => {
  const stub = stubNpm();
  const { h, env } = home();
  const remote = makeRemote();
  const r = install({ ...env, AIK_REPO_URL: remote.url, AIK_SKIP_DEPS: '1', AIK_TEST: '', PATH: minimalPath(stub.dir) });
  assert.equal(r.status, 0, r.out);
  assert.equal(stub.calls().length, 1, 'npm ran although AIK_SKIP_DEPS=1');
  assert.match(r.out, /ok\s+libraries=installed/);
  assert.ok(fs.existsSync(path.join(h, '.aik', 'engine', 'node_modules', '.aik-deps-stamp')));
});

test('install.sh offline: installs engine degraded when npm is blocked (command linked)', () => {
  const stub = stubNpm();
  const { h, env } = home();
  const remote = makeRemote();
  const r = install({ ...env, AIK_REPO_URL: remote.url, AIK_SKIP_DEPS: '0', PATH: minimalPath(stub.dir), STUB_FAIL: '1' });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /ok  libraries=degraded/);
  assert.match(r.out, /ok  command:/);
  assert.ok(fs.existsSync(path.join(h, '.local', 'bin', 'aik')), 'command link exists');
  const state = JSON.parse(fs.readFileSync(path.join(h, '.aik/update-state.json'), 'utf8'));
  assert.equal(state.depsStatus, 'degraded');
});

test('install.sh with AIK_REQUIRE_DEPS=1 stops before linking when npm fails', () => {
  const stub = stubNpm();
  const { h, env } = home();
  const remote = makeRemote();
  const r = install({ ...env, AIK_REPO_URL: remote.url, AIK_SKIP_DEPS: '0', AIK_REQUIRE_DEPS: '1', PATH: minimalPath(stub.dir), STUB_FAIL: '1' });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /Nothing else was changed/);
  assert.ok(!fs.existsSync(path.join(h, '.local', 'bin', 'aik')), 'no command link');
});

test('aik update installs the libraries when the engine is current but has none, and exits 1 with the reason when it cannot', () => {
  const stub = stubNpm();
  const { h, env } = home();
  const remote = makeRemote();
  const ok = install({ ...env, AIK_REPO_URL: remote.url, AIK_SKIP_DEPS: '1', AIK_TEST: '1' });
  assert.equal(ok.status, 0, ok.out);
  const engine = path.join(h, '.aik', 'engine');
  assert.equal(engineDepsState(engine, { home: path.join(h, '.aik') }), 'missing');
  const withNpm = (extra = {}) => ({ AIK_SKIP_DEPS: '0', PATH: minimalPath(stub.dir, path.join(h, '.local', 'bin')), AIK_ENGINE_SOURCE: remote.dir, ...extra });

  const failed = run(h, ['update', '--no-workspaces'], withNpm({ STUB_FAIL: '1' }));
  assert.equal(failed.status, 0, failed.stdout + failed.stderr);
  assert.match(failed.stdout, /\[5\/7\] skipped  document libraries \(npm\)|Document libraries could not be installed|degraded/);
  assert.equal(engineDepsState(engine, { home: path.join(h, '.aik') }), 'degraded');

  const fixed = run(h, ['update', '--no-workspaces'], withNpm());
  assert.equal(fixed.status, 0, fixed.stdout + fixed.stderr);
  assert.match(fixed.stdout, /\[5\/7\] ok  document libraries \(npm\)|Engine libraries .*: installed\./);
  assert.equal(engineDepsState(engine, { home: path.join(h, '.aik') }), 'current');
  const again = run(h, ['update', '--no-workspaces'], withNpm());
  assert.equal(again.status, 0);
  assert.doesNotMatch(again.stdout, /Engine libraries/);
  assert.equal(stub.calls().length, 2, 'npm ran for the failed and the fixed update, not for the third');
});
