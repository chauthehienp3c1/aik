// Nothing is set up without a yes to that one connector; and an upgrade, a config file or an environment variable cannot give it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { aik, tmp, write, readFile, ROOT, TEST_CURSOR_HOME } from './helpers.mjs';
import { upgradeWorkspace } from '../src/upgrade.mjs';
import { runAdapterStep, parseYesInstall, checkAdapterFlags } from '../src/adapters-step.mjs';
import { setAdapter, removeAdapter } from '../engine/scripts/adapters.mjs';
import { CONNECTORS, connectorById, connectorsFor, disclosure, parseAnswer, confirmConnector, installConnector, uninstallConnector, installPolicyNever } from '../engine/scripts/lib/connectors.mjs';
import { findSecrets, resolveAdapter } from '../engine/scripts/lib/adapters.mjs';

const ENV = { AIK_CURSOR_HOME: TEST_CURSOR_HOME, PATH: process.env.PATH };
const GIT = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' };
const git = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT } });

function initWs(name = 'team-x', extra = [], env) {
  const dir = path.join(tmp(), name);
  const r = aik(['init', name, dir, ...extra], env ? { env } : {});
  return { dir, ...r };
}
const cfg = (ws) => readFile(path.join(ws, 'aik.config.yaml'));
const mcpFile = (ws) => path.join(ws, '.cursor', 'mcp.json');
const hasAdaptersBlock = (ws) => /^adapters:/m.test(cfg(ws));
/** An asker that answers by what the question is about, and remembers every question. */
function asker(answers, fallback = '') {
  const asked = [];
  const ask = async (q) => { asked.push(q); const hit = Object.entries(answers).find(([re]) => new RegExp(re).test(q)); return hit ? hit[1] : fallback; };
  return { ask, asked };
}

// ---- the catalog and what a person is shown --------------------------------------------------------------------------------

test('every built-in connector is pinned, read-only by setting where aik can set it, holds no secret, and shows every fact before the question', () => {
  assert.deepEqual(CONNECTORS.map((c) => c.id), ['atlassian-remote', 'mcp-atlassian', 'ms-365', 'github-mcp-server']);
  assert.deepEqual(CONNECTORS.filter((c) => c.preferred).map((c) => c.id), ['atlassian-remote', 'ms-365', 'github-mcp-server']);
  assert.equal(connectorsFor('confluence')[0].id, 'atlassian-remote', 'the hosted Atlassian server is offered first');
  for (const c of CONNECTORS) {
    for (const f of ['name', 'package', 'version', 'source', 'license', 'runs', 'access', 'network', 'credentials', 'server', 'since']) assert.ok(c[f], `${c.id}.${f}`);
    assert.match(c.source, /^https:\/\/github\.com\/[\w-]+\/[\w.-]+$/);
    const text = disclosure(c);
    for (const f of ['package', 'version', 'source', 'license', 'runs', 'access', 'network']) assert.ok(text.includes(c[f]), `${c.id} shows ${f}`);
    assert.match(text, /\.cursor\/mcp\.json/);
    assert.match(text, /Version: /);
    const entry = c.entry();
    assert.deepEqual(findSecrets(entry, c.server), [], `${c.id} entry holds no secret-looking value`);
    for (const v of Object.values(entry.env ?? {})) assert.match(v, /^\$\{env:[A-Z_]+\}$|^(true|1)$/, `${c.id}: env values are references or flags`);
    const run = [entry.command, ...(entry.args ?? [])].join(' ');
    if (c.id !== 'atlassian-remote') {
      assert.match(run, /[@:]v?\d+\.\d+\.\d+/, `${c.id} pins an exact version`);
      assert.doesNotMatch(run, /latest|\^|~|\*/);
    } else assert.match(entry.url, /^https:\/\/mcp\.atlassian\.com\//);
    if (c.id === 'mcp-atlassian') assert.equal(entry.env.READ_ONLY_MODE, 'true');
    if (c.id === 'ms-365') assert.ok(entry.args.includes('--read-only'));
    if (c.id === 'github-mcp-server') assert.equal(entry.env.GITHUB_READ_ONLY, '1');
  }
  // the hosted one is honest that aik cannot make it read-only
  assert.match(connectorById('atlassian-remote').access, /cannot switch it to read-only/);
});

test('only a clear yes is a yes; the empty answer, "all" and anything else are no', async () => {
  for (const [text, want] of [['y', 'yes'], ['Y', 'yes'], [' yes ', 'yes'], ['YES', 'yes'], ['s', 'own'], ['own', 'own'], ['', 'no'], ['n', 'no'], ['N', 'no'], ['a', 'no'], ['all', 'no'], ['yes to all', 'no'], ['ok', 'no'], ['1', 'no'], [undefined, 'no']]) assert.equal(parseAnswer(text), want, JSON.stringify(text));
  const lines = [];
  const { ask, asked } = asker({}, '');
  assert.equal(await confirmConnector(connectorById('ms-365'), { ask, out: (l) => lines.push(l) }), 'no', 'pressing Enter is no');
  assert.equal(asked.length, 1);
  assert.match(asked[0], /\[y\/N\]/);
  assert.match(lines.join('\n'), /License: +MIT/);
});

test('there is no way to name "all": --yes-install takes one type with a connector, and each type at most once', () => {
  assert.deepEqual(parseYesInstall('confluence'), { key: 'confluence', id: 'atlassian-remote' });
  assert.deepEqual(parseYesInstall('confluence=mcp-atlassian'), { key: 'confluence', id: 'mcp-atlassian' });
  for (const bad of ['all', '*', 'confluence,onedrive', 'rally', 'transcript', 'confluence=ms-365', 'confluence=nope', 'confluence=a=b', '']) assert.throws(() => parseYesInstall(bad), undefined, bad);
  assert.throws(() => checkAdapterFlags({ yesInstall: ['confluence', 'confluence'] }), /twice/);
  assert.throws(() => checkAdapterFlags({ adapters: 'all' }), /--adapters is manual/);
  assert.throws(() => checkAdapterFlags({ adapters: 'manual', yesInstall: ['confluence'] }), /contradict/);
  assert.throws(() => checkAdapterFlags({ yesInstall: ['confluence'] }, { AIK_INSTALL_POLICY: 'never' }), /AIK_INSTALL_POLICY=never/);
  assert.deepEqual(checkAdapterFlags({ adapters: 'detect' }), []);
});

// ---- the gate on `aik adapters set` ------------------------------------------------------------------------------------------

test('set connector: without a terminal and without --yes-install nothing is set up; a config file cannot say yes', async () => {
  const { dir: ws } = initWs();
  await assert.rejects(() => setAdapter(ws, 'confluence', 'connector:atlassian-remote', { env: ENV, interactive: false }), /needs your confirmation/);
  assert.ok(!fs.existsSync(mcpFile(ws)));
  assert.ok(!hasAdaptersBlock(ws));
  const r = aik(['adapters', 'set', 'confluence', 'connector:atlassian-remote'], { cwd: ws });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /--yes-install confluence/);
  assert.ok(!fs.existsSync(mcpFile(ws)));
  // --yes-install must name THIS type
  const r2 = aik(['adapters', 'set', 'confluence', 'connector:atlassian-remote', '--yes-install', 'onedrive'], { cwd: ws });
  assert.equal(r2.status, 1);
  assert.ok(!fs.existsSync(mcpFile(ws)));
});

test('set connector, interactive: Enter does nothing; n does nothing; y sets up exactly that connector; s records "own, later"', async () => {
  const { dir: ws } = initWs();
  for (const answer of ['', 'n', 'N', 'all', 'maybe']) {
    const { ask } = asker({}, answer);
    const r = await setAdapter(ws, 'confluence', 'connector:atlassian-remote', { env: ENV, interactive: true, ask });
    assert.equal(r.changed, false, JSON.stringify(answer));
  }
  assert.ok(!fs.existsSync(mcpFile(ws)));
  assert.ok(!hasAdaptersBlock(ws));
  const own = await setAdapter(ws, 'rally', 'own', { env: ENV });
  assert.equal(own.changed, true);
  const { ask } = asker({}, 's');
  await setAdapter(ws, 'confluence', 'connector:atlassian-remote', { env: ENV, interactive: true, ask });
  assert.match(cfg(ws), /confluence: \{ use: own, todo: true \}/);
  assert.ok(!fs.existsSync(mcpFile(ws)), 'own-later installs nothing');
  const yes = asker({}, 'y');
  const r = await setAdapter(ws, 'onedrive', 'connector:ms-365', { env: ENV, interactive: true, ask: yes.ask, out: () => {} });
  assert.equal(yes.asked.length, 1);
  assert.match(r.lines.join('\n'), /Added "ms-365" to \.cursor\/mcp\.json/);
  assert.deepEqual(Object.keys(JSON.parse(readFile(mcpFile(ws))).mcpServers), ['ms-365']);
  assert.match(cfg(ws), /onedrive: \{ kind: mcp, server: ms-365 \}/);
  assert.equal(resolveAdapter(ws, 'github-pr', { env: ENV }).origin, 'default', 'a yes for one connector does not touch another');
});

test('AIK_INSTALL_POLICY=never: no question is asked, nothing is set up, even with --yes-install; existing providers still work', async () => {
  assert.equal(installPolicyNever({ AIK_INSTALL_POLICY: 'never' }), true);
  assert.equal(installPolicyNever({ AIK_INSTALL_POLICY: ' NEVER ' }), true);
  assert.equal(installPolicyNever({ AIK_INSTALL_POLICY: 'ask' }), false);
  assert.equal(installPolicyNever({}), false);
  const { dir: ws } = initWs();
  const never = { ...ENV, AIK_INSTALL_POLICY: 'never' };
  const { ask, asked } = asker({}, 'y');
  await assert.rejects(() => setAdapter(ws, 'confluence', 'connector:atlassian-remote', { env: never, interactive: true, ask, yesInstall: ['confluence'] }), /AIK_INSTALL_POLICY=never/);
  assert.equal(asked.length, 0);
  assert.throws(() => installConnector(ws, connectorById('ms-365'), { env: never }), /AIK_INSTALL_POLICY=never/);
  assert.ok(!fs.existsSync(mcpFile(ws)));
  const cli = aik(['adapters', 'set', 'onedrive', 'connector:ms-365', '--yes-install', 'onedrive'], { cwd: ws, env: { AIK_INSTALL_POLICY: 'never' } });
  assert.equal(cli.status, 1);
  assert.match(cli.stderr, /AIK_INSTALL_POLICY=never/);
  assert.ok(!fs.existsSync(mcpFile(ws)));
  // the table says so instead of offering
  assert.match(aik(['adapters'], { cwd: ws, env: { AIK_INSTALL_POLICY: 'never' } }).stdout, /AIK_INSTALL_POLICY=never is set/);
  assert.doesNotMatch(aik(['adapters'], { cwd: ws, env: { AIK_INSTALL_POLICY: 'never' } }).stdout, /Can be connected automatically/);
  // using something that exists is not an install, so it still works
  await setAdapter(ws, 'onedrive', 'mcp:ms-365', { env: never });
  assert.match(cfg(ws), /onedrive: \{ kind: mcp, server: ms-365 \}/);
});

// ---- aik init -----------------------------------------------------------------------------------------------------------------

test('init refuses contradictory or batch flags before it creates anything', () => {
  const base = tmp();
  for (const [args, env, re] of [
    [['--adapters', 'everything'], undefined, /--adapters is manual/],
    [['--yes-install', 'all'], undefined, /There is no "all"/],
    [['--yes-install', 'confluence', '--yes-install', 'confluence'], undefined, /twice/],
    [['--adapters', 'manual', '--yes-install', 'confluence'], undefined, /contradict/],
    [['--yes-install', 'rally'], undefined, /built-in connector/],
    [['--yes-install', 'confluence'], { AIK_INSTALL_POLICY: 'never' }, /AIK_INSTALL_POLICY=never/],
  ]) {
    const dir = path.join(base, `w${Math.random().toString(36).slice(2, 8)}`);
    const r = aik(['init', 'team-x', dir, ...args], env ? { env } : {});
    assert.equal(r.status, 1, args.join(' '));
    assert.match(r.stderr, re);
    assert.ok(!fs.existsSync(dir), `nothing was created for ${args.join(' ')}`);
  }
});

test('init without a terminal and without flags changes nothing about sources: manual, no adapters block, no MCP file', () => {
  const home = tmp('cursor-home-');
  write(path.join(home, 'mcp.json'), JSON.stringify({ mcpServers: { atlassian: { url: 'https://mcp.atlassian.com/v2/mcp' } } }));
  const { dir, status, stdout } = initWs('team-x', [], { AIK_CURSOR_HOME: home });
  assert.equal(status, 0, stdout);
  assert.match(stdout, /Sources: manual \(the default\)/);
  assert.ok(!hasAdaptersBlock(dir));
  assert.ok(!fs.existsSync(mcpFile(dir)));
  assert.ok(!fs.existsSync(path.join(dir, '.aik', 'local.yaml')));
  assert.equal(git(dir, 'check-ignore', '-q', '.cursor/mcp.json').status, 0, 'the template .gitignore covers the MCP file');
  const manual = initWs('team-y', ['--adapters', 'manual'], { AIK_CURSOR_HOME: home });
  assert.equal(manual.status, 0);
  assert.ok(!hasAdaptersBlock(manual.dir));
});

test('init --adapters detect uses what is already on the machine and installs nothing', () => {
  const home = tmp('cursor-home-');
  write(path.join(home, 'mcp.json'), JSON.stringify({ mcpServers: { atlassian: { url: 'https://mcp.atlassian.com/v2/mcp' }, github: { command: 'docker', args: ['run', 'ghcr.io/github/github-mcp-server'] }, other: { command: 'x' } } }));
  const { dir, status, stdout } = initWs('team-x', ['--adapters', 'detect'], { AIK_CURSOR_HOME: home });
  assert.equal(status, 0, stdout);
  assert.match(cfg(dir), /\nadapters:\n {2}confluence: \{ kind: mcp, server: atlassian \}\n {2}github-pr: \{ kind: mcp, server: github \}\n/);
  assert.doesNotMatch(cfg(dir), /^ {2}(other|onedrive|rally):/m);
  assert.ok(!fs.existsSync(mcpFile(dir)), 'detect never writes an MCP file');
  assert.ok(!fs.existsSync(path.join(dir, '.aik', 'local.yaml')) || !/connectors/.test(readFile(path.join(dir, '.aik', 'local.yaml'))));
  assert.match(stdout, /Saved in aik\.config\.yaml/);
  assert.equal(aik(['doctor', dir]).status, 0);
});

test('init --yes-install sets up exactly the named type, once, workspace-locally, with no secret', () => {
  const { dir, status, stdout } = initWs('team-x', ['--yes-install', 'onedrive']);
  assert.equal(status, 0, stdout);
  assert.match(stdout, /Softeria ms-365-mcp-server {3}for onedrive/);
  assert.match(stdout, /Version: +0\.185\.0 \(pinned\)/);
  const mcp = JSON.parse(readFile(mcpFile(dir)));
  assert.deepEqual(Object.keys(mcp.mcpServers), ['ms-365']);
  assert.match(cfg(dir), /onedrive: \{ kind: mcp, server: ms-365 \}/);
  assert.doesNotMatch(cfg(dir), /^ {2}(confluence|github-pr|rally):/m);
  assert.equal(git(dir, 'check-ignore', '-q', '.cursor/mcp.json').status, 0);
  assert.equal(git(dir, 'status', '--porcelain', '--', '.cursor/mcp.json').stdout.trim(), '', 'nothing for git to commit');
  assert.deepEqual(findSecrets(mcp), []);
  assert.match(readFile(path.join(dir, '.aik', 'local.yaml')), /connectors:\n {2}onedrive:\n {4}id: ms-365/);
  assert.equal(aik(['doctor', dir]).status, 0);
  assert.equal(aik(['lint'], { cwd: dir }).status, 0);
});

test('init step, interactive: Enter at every question changes nothing; one yes sets up one connector; there is one question per connector', async () => {
  const base = tmp();
  const make = (name) => { const d = path.join(base, name); assert.equal(aik(['init', name, d, '--adapters', 'manual']).status, 0); return d; };

  const a = make('team-a');
  const enter = asker({}, '');
  const r = await runAdapterStep(a, { interactive: true, ask: enter.ask, out: () => {}, env: ENV });
  assert.deepEqual(r.chosen, []);
  assert.equal(enter.asked.length, 4, 'one question for each of the four connectors, none for "all"');
  assert.ok(!hasAdaptersBlock(a));
  assert.ok(!fs.existsSync(mcpFile(a)));
  assert.ok(!fs.existsSync(path.join(a, '.aik', 'local.yaml')));

  const b = make('team-b');
  const all = asker({}, 'all');
  await runAdapterStep(b, { interactive: true, ask: all.ask, out: () => {}, env: ENV });
  assert.ok(!fs.existsSync(mcpFile(b)), '"all" is not a yes');

  const c = make('team-c');
  const mix = asker({ 'Atlassian Remote': 'n', 'mcp-atlassian': 'y', 'ms-365': '', 'GitHub MCP': 's' });
  const out = [];
  const res = await runAdapterStep(c, { interactive: true, ask: mix.ask, out: (l) => out.push(l), env: ENV });
  assert.equal(mix.asked.length, 4);
  assert.deepEqual(res.chosen, [{ key: 'confluence', how: 'installed mcp-atlassian' }, { key: 'github-pr', how: 'own, later' }]);
  assert.deepEqual(Object.keys(JSON.parse(readFile(mcpFile(c))).mcpServers), ['mcp-atlassian']);
  assert.match(cfg(c), /\nadapters:\n {2}confluence: \{ kind: mcp, server: mcp-atlassian \}\n {2}github-pr: \{ use: own, todo: true \}\n/);
  assert.doesNotMatch(cfg(c), /^ {2}onedrive:/m);
  assert.match(out.join('\n'), /Source: +https:\/\/github\.com\/sooperset\/mcp-atlassian/);
});

test('init step, interactive: an existing server is offered for USE (default No), and is never installed over', async () => {
  const home = tmp('cursor-home-');
  write(path.join(home, 'mcp.json'), JSON.stringify({ mcpServers: { atlassian: { url: 'https://mcp.atlassian.com/v2/mcp' } } }));
  const env = { ...ENV, AIK_CURSOR_HOME: home };
  const d = path.join(tmp(), 'team-a');
  assert.equal(aik(['init', 'team-a', d, '--adapters', 'manual']).status, 0);
  const q = asker({ 'Found MCP server "atlassian"': '' });
  await runAdapterStep(d, { interactive: true, ask: q.ask, out: () => {}, env });
  assert.match(q.asked[0], /Found MCP server "atlassian" .*Nothing is installed\. \[y\/N\]/);
  assert.ok(!hasAdaptersBlock(d) && !fs.existsSync(mcpFile(d)), 'Enter: not used, not installed');
  const yes = asker({ 'Found MCP server "atlassian"': 'y' }, 'n');
  const res = await runAdapterStep(d, { interactive: true, ask: yes.ask, out: () => {}, env });
  assert.deepEqual(res.chosen, [{ key: 'confluence', how: 'uses mcp atlassian' }]);
  assert.ok(!fs.existsSync(mcpFile(d)), 'using what exists installs nothing');
  assert.match(cfg(d), /confluence: \{ kind: mcp, server: atlassian \}/);
  assert.equal(yes.asked.filter((x) => /Atlassian Remote|mcp-atlassian/.test(x)).length, 0, 'a used provider is not followed by an offer of another');
});

test('init step with AIK_INSTALL_POLICY=never asks no install question at all', async () => {
  const d = path.join(tmp(), 'team-a');
  assert.equal(aik(['init', 'team-a', d, '--adapters', 'manual']).status, 0);
  const q = asker({}, 'y');
  const res = await runAdapterStep(d, { interactive: true, ask: q.ask, out: () => {}, env: { ...ENV, AIK_INSTALL_POLICY: 'never' } });
  assert.equal(q.asked.length, 0);
  assert.deepEqual(res.chosen, []);
  assert.ok(!fs.existsSync(mcpFile(d)));
  await assert.rejects(() => runAdapterStep(d, { yesInstall: [{ key: 'confluence', id: 'atlassian-remote' }], env: { ...ENV, AIK_INSTALL_POLICY: 'never' } }), /AIK_INSTALL_POLICY=never/);
});

// ---- config, environment and upgrade cannot install --------------------------------------------------------------------------

test('a config file, an environment variable and every read-only command can name a connector but never set one up', async () => {
  const { dir: ws } = initWs();
  fs.appendFileSync(path.join(ws, 'aik.config.yaml'), '\nadapters:\n  confluence: { kind: mcp, server: atlassian-remote, approved_by: "Ada Example" }\n  onedrive: { kind: mcp, server: ms-365 }\n  github-pr: { kind: mcp, server: github, write: false }\n');
  const env = { AIK_ADAPTER_CONFLUENCE: 'mcp:mcp-atlassian', AIK_ADAPTER_ONEDRIVE: 'mcp:ms-365', AIK_INSTALL_POLICY: '' };
  for (const args of [['status'], ['adapters'], ['lint'], ['doctor'], ['upgrade', '--check'], ['sync'], ['stale'], ['index']]) aik(args, { cwd: ws, env });
  assert.ok(!fs.existsSync(mcpFile(ws)), 'no .cursor/mcp.json was created');
  assert.ok(!fs.existsSync(path.join(ws, '.aik', 'local.yaml')) || !/connectors/.test(readFile(path.join(ws, '.aik', 'local.yaml'))));
  const s = aik(['adapters'], { cwd: ws, env: {} }).stdout;
  assert.match(s, /^confluence +mcp:atlassian-remote +team +MCP server "atlassian-remote" is not in \.cursor\/mcp\.json/m, 'the team chose it; this machine has not, and says so');
  // a clone of the same workspace on another machine gets the same: a nudge, not a server
  const clone = path.join(tmp(), 'clone');
  git(ws, 'add', '-A'); git(ws, 'commit', '-qm', 'x');
  assert.equal(spawnSync('git', ['clone', '-q', ws, clone], { encoding: 'utf8' }).status, 0);
  assert.ok(!fs.existsSync(mcpFile(clone)));
});

test('upgrade leaves adapters:, adapters/ and .cursor/mcp.json exactly as they were, and enables and installs nothing', async () => {
  const { dir } = initWs();
  const skillDir = path.join(dir, 'adapters', 'conf-export');
  write(path.join(skillDir, 'SKILL.md'), '---\nname: conf-export\ndescription: x\nprovides: [docs.fetch]\n---\nmine\n');
  write(path.join(skillDir, 'fetch.mjs'), '// mine\n');
  await setAdapter(dir, 'confluence', 'skill:conf-export', { env: ENV });
  await setAdapter(dir, 'rally', 'own', { env: ENV });
  await setAdapter(dir, 'onedrive', 'connector:ms-365', { env: ENV, yesInstall: ['onedrive'], out: () => {} });
  await setAdapter(dir, 'transcript.zoom', 'off', { env: ENV, personal: true });
  const snap = () => ({
    adapters: cfg(dir).slice(cfg(dir).indexOf('\nadapters:')),
    local: readFile(path.join(dir, '.aik', 'local.yaml')),
    mcp: readFile(mcpFile(dir)),
    skill: readFile(path.join(skillDir, 'SKILL.md')) + readFile(path.join(skillDir, 'fetch.mjs')),
  });
  const before = snap();

  // a newer engine: a copy of this one at 9.0.0 whose adapter files differ
  const engineRoot = tmp('fake-engine-');
  for (const d of ['engine', 'workspace-template', 'docs']) fs.cpSync(path.join(ROOT, d), path.join(engineRoot, d), { recursive: true });
  fs.cpSync(path.join(ROOT, 'src'), path.join(engineRoot, 'src'), { recursive: true });
  const pkg = JSON.parse(readFile(path.join(ROOT, 'package.json')));
  pkg.version = '9.0.0';
  write(path.join(engineRoot, 'package.json'), JSON.stringify(pkg));
  fs.appendFileSync(path.join(engineRoot, 'engine', 'adapters', 'README.md'), '\nNEW ENGINE TEXT\n');
  fs.appendFileSync(path.join(engineRoot, 'engine', 'scripts', 'lib', 'adapters.mjs'), '\n// new engine code\n');
  const logs = [];
  const r = await upgradeWorkspace(dir, { engineRoot, log: (m) => logs.push(m) });
  assert.equal(r.applied, true);
  assert.match(readFile(path.join(dir, '.aik', 'adapters', 'README.md')), /NEW ENGINE TEXT/, 'engine-owned adapter docs were updated');
  assert.match(readFile(path.join(dir, 'scripts', 'lib', 'adapters.mjs')), /new engine code/);
  assert.deepEqual(snap(), before, 'the team\'s and the person\'s adapter choices, the team skill and the MCP file are byte-for-byte the same');
  assert.match(cfg(dir), /engine_version: "9\.0\.0"/);
  assert.equal(JSON.parse(readFile(path.join(dir, '.aik', 'engine.lock.json'))).files['adapters/conf-export/SKILL.md'], undefined, 'a team skill is never listed as engine-owned');
  assert.equal(resolveAdapter(dir, 'confluence', { env: ENV }).provider.name, 'conf-export');
  assert.equal(aik(['lint'], { cwd: dir }).status, 0);
});

test('upgrade from before 0.8.0 says a connector exists, once, and changes nothing about adapters', async () => {
  const { dir } = initWs();
  const lockFile = path.join(dir, '.aik', 'engine.lock.json');
  const lock = JSON.parse(readFile(lockFile));
  lock.engine_version = '0.7.0';
  fs.writeFileSync(lockFile, JSON.stringify(lock));
  fs.writeFileSync(path.join(dir, 'aik.config.yaml'), cfg(dir).replace(/engine_version: "[^"]+"/, 'engine_version: "0.7.0"'));
  const logs = [];
  await upgradeWorkspace(dir, { log: (m) => logs.push(m) });
  assert.match(logs.join('\n'), /new in this release \(optional, off, nothing was enabled or installed\): confluence, onedrive, github-pr can be connected automatically\. See: aik adapters/);
  assert.ok(!hasAdaptersBlock(dir));
  assert.ok(!fs.existsSync(mcpFile(dir)));
  assert.ok(!fs.existsSync(path.join(dir, '.aik', 'local.yaml')));
  const again = [];
  await upgradeWorkspace(dir, { log: (m) => again.push(m) });
  assert.doesNotMatch(again.join('\n'), /new in this release/, 'already on this version: nothing new to mention');
});

// ---- the one file aik writes, and taking it back ------------------------------------------------------------------------------

test('installConnector never overwrites an entry that is there, and uninstall removes only what aik wrote and nobody changed', async () => {
  const { dir: ws } = initWs();
  write(mcpFile(ws), JSON.stringify({ mcpServers: { mine: { command: 'x' }, 'ms-365': { command: 'hand-written' } } }, null, 2));
  const c = connectorById('ms-365');
  assert.equal(installConnector(ws, c, { env: ENV }).status, 'present');
  assert.equal(JSON.parse(readFile(mcpFile(ws))).mcpServers['ms-365'].command, 'hand-written');
  assert.ok(!fs.existsSync(path.join(ws, '.aik', 'local.yaml')), 'nothing recorded: aik wrote nothing');
  assert.deepEqual(uninstallConnector(ws, 'onedrive'), { removed: false });
  assert.equal(JSON.parse(readFile(mcpFile(ws))).mcpServers['ms-365'].command, 'hand-written');

  fs.rmSync(mcpFile(ws));
  await setAdapter(ws, 'onedrive', 'connector:ms-365', { env: ENV, yesInstall: ['onedrive'], out: () => {} });
  const written = JSON.parse(readFile(mcpFile(ws)));
  written.mcpServers.mine = { command: 'x' };
  fs.writeFileSync(mcpFile(ws), JSON.stringify(written));
  const rm = removeAdapter(ws, 'onedrive', { env: ENV });
  assert.match(rm.lines.join('\n'), /stays in \.cursor\/mcp\.json because built-in connector \(ms-365\) still uses it/);
  assert.deepEqual(Object.keys(JSON.parse(readFile(mcpFile(ws))).mcpServers).sort(), ['mine', 'ms-365'].sort(), 'built-in connector tier keeps ms-365');
  // an entry somebody edited after aik wrote it is theirs now
  await setAdapter(ws, 'onedrive', 'connector:ms-365', { env: ENV, yesInstall: ['onedrive'], out: () => {} });
  const edited = JSON.parse(readFile(mcpFile(ws)));
  edited.mcpServers['ms-365'].args.push('--org-mode');
  fs.writeFileSync(mcpFile(ws), JSON.stringify(edited));
  const rm2 = removeAdapter(ws, 'onedrive', { env: ENV });
  assert.match(rm2.lines.join('\n'), /was changed after aik wrote it, so it was left alone/);
  assert.ok(JSON.parse(readFile(mcpFile(ws))).mcpServers['ms-365']);
  // a file that held only what aik wrote is removed with it
  const { dir: ws2 } = initWs('team-y');
  await setAdapter(ws2, 'github-pr', 'connector:github-mcp-server', { env: ENV, yesInstall: ['github-pr'], out: () => {} });
  assert.ok(fs.existsSync(mcpFile(ws2)));
  const rmGh = removeAdapter(ws2, 'github-pr', { env: ENV });
  const ghAfter = resolveAdapter(ws2, 'github-pr', { env: ENV });
  if (ghAfter.origin === 'connector') {
    assert.match(rmGh.lines.join('\n'), /stays in \.cursor\/mcp\.json/);
    assert.ok(fs.existsSync(mcpFile(ws2)), 'built-in connector tier keeps the MCP entry');
  } else {
    assert.ok(!fs.existsSync(mcpFile(ws2)));
  }
  assert.doesNotMatch(cfg(ws2), /^ {2}github-pr:/m);
});

test('a still-used connector stays: remove only takes out an entry nothing else points at', async () => {
  const { dir: ws } = initWs();
  await setAdapter(ws, 'onedrive', 'connector:ms-365', { env: ENV, yesInstall: ['onedrive'], out: () => {} });
  await setAdapter(ws, 'onedrive', 'mcp:ms-365', { env: ENV, personal: true });
  const r = removeAdapter(ws, 'onedrive', { env: ENV });
  assert.match(r.lines.join('\n'), /still ms-365|still mcp:ms-365/);
  assert.match(r.lines.join('\n'), /stays in \.cursor\/mcp\.json because (\.aik\/local\.yaml|built-in connector \(ms-365\)) still uses it/);
  assert.ok(JSON.parse(readFile(mcpFile(ws))).mcpServers['ms-365']);
});

test('aik will not edit an MCP file git tracks, will not write through invalid JSON, and ignores an unignored one in this clone only', async () => {
  const { dir: ws } = initWs();
  // tracked: a team file
  write(mcpFile(ws), JSON.stringify({ mcpServers: {} }));
  git(ws, 'add', '-f', '.cursor/mcp.json'); git(ws, 'commit', '-qm', 'team mcp');
  const before = readFile(mcpFile(ws));
  await assert.rejects(() => setAdapter(ws, 'onedrive', 'connector:ms-365', { env: ENV, yesInstall: ['onedrive'], out: () => {} }), /is committed in this repository/);
  assert.equal(readFile(mcpFile(ws)), before);
  assert.doesNotMatch(cfg(ws), /^ {2}onedrive:/m, 'nothing was saved either');
  // invalid JSON
  const { dir: ws2 } = initWs('team-y');
  write(mcpFile(ws2), '{ not json');
  await assert.rejects(() => setAdapter(ws2, 'onedrive', 'connector:ms-365', { env: ENV, yesInstall: ['onedrive'], out: () => {} }), /not valid JSON/);
  assert.equal(readFile(mcpFile(ws2)), '{ not json');
  // an older workspace whose .gitignore lacks the line
  const { dir: ws3 } = initWs('team-z');
  fs.writeFileSync(path.join(ws3, '.gitignore'), readFile(path.join(ws3, '.gitignore')).replace('.cursor/mcp.json\n', ''));
  assert.notEqual(git(ws3, 'check-ignore', '-q', '.cursor/mcp.json').status, 0);
  const r = await setAdapter(ws3, 'onedrive', 'connector:ms-365', { env: ENV, yesInstall: ['onedrive'], out: () => {} });
  assert.match(r.lines.join('\n'), /this clone now ignores it \(\.git\/info\/exclude\)/);
  assert.equal(git(ws3, 'check-ignore', '-q', '.cursor/mcp.json').status, 0);
  assert.doesNotMatch(readFile(path.join(ws3, '.gitignore')), /mcp\.json/, '.gitignore stays the team\'s');
});

// ---- CODEOWNERS ------------------------------------------------------------------------------------------------------------------

test('a new workspace has a CODEOWNERS that covers the adapter files with a placeholder owner, and doctor warns until it is replaced (status never does)', () => {
  const { dir } = initWs();
  const file = path.join(dir, '.github', 'CODEOWNERS');
  const rules = readFile(file).split('\n').filter((l) => l.trim() && !l.startsWith('#'));
  assert.deepEqual(rules.map((l) => l.split(/\s+/)[0]), ['/adapters/', '/aik.config.yaml', '/.cursor/mcp.json']);
  for (const l of rules) assert.match(l, / @<team>\/aik-owners$/);
  assert.match(readFile(file), /Require review from Code Owners/);
  assert.doesNotMatch(aik(['status'], { cwd: dir }).stdout, /CODEOWNERS/, 'status does not repeat it on every call');
  assert.match(aik(['doctor', '--skip-tools'], { cwd: dir }).stdout, /warn {2}\.github\/CODEOWNERS still has the placeholder owner @<team>\/aik-owners/);
  fs.writeFileSync(file, readFile(file).replace(/@<team>\/aik-owners/g, '@acme/aik-owners'));
  assert.doesNotMatch(aik(['doctor', '--skip-tools'], { cwd: dir }).stdout, /CODEOWNERS/);
  // an older workspace with no CODEOWNERS is the team's business: no warning
  fs.rmSync(file);
  assert.doesNotMatch(aik(['doctor', '--skip-tools'], { cwd: dir }).stdout, /CODEOWNERS/);
  assert.doesNotMatch(aik(['status'], { cwd: dir }).stdout, /CODEOWNERS/);
});

test('upgrade leaves a team\'s CODEOWNERS alone', async () => {
  const { dir } = initWs();
  const file = path.join(dir, '.github', 'CODEOWNERS');
  fs.writeFileSync(file, '/adapters/ @acme/leads\n');
  await upgradeWorkspace(dir, { log() {} });
  assert.equal(readFile(file), '/adapters/ @acme/leads\n');
});
