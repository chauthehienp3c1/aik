// Which workspace a command acts on: the resolver's steps and their order, `--ws` and AIK_WORKSPACE, `aik use`,
// `aik resolve`, and what must not change (arguments, stdin and exit status pass through; the three commands that need a
// person still refuse). Everything runs in throwaway folders under a throwaway aik home and HOME.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { aik, tmp, write, readFile, copyDemo, copyDemoWithClone, edit, ROOT } from './helpers.mjs';
import { resolveWorkspaceChoice, resolveReport, usingLine, chooseInteractively, pickWorkspace, isAgentMode, WorkspaceChooseError, matchName, registeredWorkspaces, setDefault, clearDefault, defaultFor, readDefaults, discoverLocalWorkspaces, EXIT } from '../src/resolve.mjs';
import { takeWsFlag } from '../src/run.mjs';

// `aik init` takes about 0.6 seconds and `aik add` about 0.1, and most tests here make two or three workspaces. Each
// (name, team) pair is initialised once per test process; a test copies that workspace and registers the copy with `aik add`.
// A workspace holds no absolute path of its own, so the copy is the same workspace the resolver would see.
const templates = new Map();
function template(name, team) {
  const key = `${name}\0${team}`;
  if (!templates.has(key)) {
    const dir = path.join(tmp('aik-ws-template-'), name);
    const r = aik(['init', name, dir, '--team', team], { env: { AIK_HOME: tmp('aik-template-home-') } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    templates.set(key, dir);
  }
  return templates.get(key);
}

/** A fresh aik home and an umbrella folder; `ws(name, team, where)` creates and registers a workspace. */
function machine() {
  const home = tmp('aik-home-');
  const base = tmp('umbrella-');
  const env = { AIK_HOME: home };
  const ws = (name, team, parent = base) => {
    const dir = path.join(parent, name);
    fs.mkdirSync(parent, { recursive: true });
    fs.cpSync(template(name, team), dir, { recursive: true });
    const r = aik(['add', dir], { env });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return fs.realpathSync(dir);
  };
  const run = (args, opts = {}) => aik(args, { ...opts, env: { ...env, ...(opts.env ?? {}) } });
  return { home, base, env, ws, run };
}

const ECHO = `
import fs from 'node:fs';
let input = '';
if (process.argv.includes('--read-stdin')) input = fs.readFileSync(0, 'utf8');
console.log(JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd(), cli: process.env.AIK_CLI, input }));
const code = process.argv.find((a) => /^--exit=\\d+$/.test(a));
if (code) process.exit(Number(code.slice(7)));
`;
const stub = (wsDir, name = 'cite') => write(path.join(wsDir, 'scripts', `${name}.mjs`), ECHO);
const lastJson = (out) => JSON.parse(out.trim().split('\n').pop());
const resolve = (m, opts) => resolveWorkspaceChoice({ home: m.home, env: {}, ...opts });

// ---- the order of the steps ---------------------------------------------------------------------------------------------

test('step 2: a folder inside a workspace is that workspace, however deep, and nothing is announced', () => {
  const m = machine();
  const a = m.ws('alpha-aik', 'Alpha');
  m.ws('beta-aik', 'Beta');
  const deep = path.join(a, 'kb', 'system');
  fs.mkdirSync(deep, { recursive: true });
  const r = resolve(m, { cwd: deep });
  assert.equal(r.status, 'ok');
  assert.equal(r.how, 'context');
  assert.equal(r.workspace.path, a);
  assert.equal(usingLine(r), null, 'the cwd workspace is not announced');
});

test('step 2 also applies to an unregistered workspace (a fresh clone nobody ran aik add on)', () => {
  const m = machine();
  const a = m.ws('alpha-aik', 'Alpha');
  const clone = path.join(tmp('clone-'), 'alpha-clone');
  fs.cpSync(a, clone, { recursive: true });
  const r = resolve(m, { cwd: clone });
  assert.equal(r.how, 'context');
  assert.equal(r.workspace.path, fs.realpathSync(clone));
  assert.equal(r.workspace.team, 'Alpha');
});

test('step 1 beats step 2: --ws and AIK_WORKSPACE name a workspace even when the folder is inside another; the flag beats the variable', () => {
  const m = machine();
  const a = m.ws('alpha-aik', 'Alpha');
  const b = m.ws('beta-aik', 'Beta');
  let r = resolve(m, { cwd: a, name: 'beta' });
  assert.deepEqual([r.workspace.path, r.how, r.via], [b, 'named', '--ws']);
  assert.equal(usingLine(r), 'Using workspace: beta-aik (Beta)');
  r = resolve(m, { cwd: a, env: { AIK_WORKSPACE: 'beta' } });
  assert.deepEqual([r.workspace.path, r.how, r.via], [b, 'named', 'AIK_WORKSPACE']);
  r = resolve(m, { cwd: m.base, name: 'alpha', env: { AIK_WORKSPACE: 'beta' } });
  assert.equal(r.workspace.path, a, 'the flag wins over the variable');
  // naming the workspace you are in is not announced: it is simply the cwd workspace
  assert.equal(usingLine(resolve(m, { cwd: a, name: 'alpha-aik' })), null);
});

test('a saved default (3) beats an umbrella folder (3b); under the folder is never picked silently', () => {
  const m = machine();
  const umb = path.join(m.base, 'umb');
  const a = m.ws('alpha-aik', 'Alpha', umb);
  const b = m.ws('beta-aik', 'Beta', path.join(m.base, 'elsewhere'));
  setDefault(umb, b, m.home);
  let r = resolve(m, { cwd: umb });
  assert.deepEqual([r.workspace.path, r.how], [b, 'default'], 'a saved default wins over a sole workspace under the folder');
  clearDefault(umb, m.home);
  r = resolve(m, { cwd: umb });
  assert.equal(r.status, 'choose', 'one workspace under the folder and no default: still a choice');
  assert.deepEqual(r.candidates.filter((c) => c.under_folder).map((c) => c.name), ['alpha-aik']);
  // a second workspace under the folder: still choose until a default is set
  m.ws('gamma-aik', 'Gamma', umb);
  r = resolve(m, { cwd: umb });
  assert.equal(r.status, 'choose');
  assert.deepEqual(r.candidates.filter((c) => c.under_folder).map((c) => c.name).sort(), ['alpha-aik', 'gamma-aik']);
  assert.equal(r.candidates[2].name, 'beta-aik', 'the ones under the folder are listed first');
  setDefault(umb, b, m.home);
  r = resolve(m, { cwd: umb });
  assert.deepEqual([r.workspace.path, r.how], [b, 'default']);
});

test('discoverLocalWorkspaces finds an unregistered clone under an umbrella folder', () => {
  const m = machine();
  const umb = path.join(m.base, 'umb');
  const a = m.ws('alpha-aik', 'Alpha', umb);
  m.ws('beta-aik', 'Beta', path.join(m.base, 'elsewhere'));
  const clone = path.join(umb, 'gamma-clone');
  fs.cpSync(a, clone, { recursive: true });
  assert.ok(discoverLocalWorkspaces(umb).map((p) => fs.realpathSync(p)).includes(fs.realpathSync(clone)));
  const r = resolve(m, { cwd: umb });
  assert.equal(r.status, 'choose');
  assert.ok(r.candidates.some((c) => c.path === fs.realpathSync(clone)));
});

test('step 4: a default saved on an ancestor folder applies below it, the nearest one wins, and one whose workspace is gone is ignored', () => {
  const m = machine();
  const a = m.ws('alpha-aik', 'Alpha', path.join(m.base, 'x'));
  const b = m.ws('beta-aik', 'Beta', path.join(m.base, 'y'));
  const work = path.join(m.base, 'work');
  const deep = path.join(work, 'team', 'repo');
  fs.mkdirSync(deep, { recursive: true });
  setDefault(work, a, m.home);
  let r = resolve(m, { cwd: deep });
  assert.deepEqual([r.workspace.path, r.how, r.savedOn], [a, 'default', fs.realpathSync(work)]);
  setDefault(path.join(work, 'team'), b, m.home);
  assert.equal(resolve(m, { cwd: deep }).workspace.path, b, 'the nearest ancestor wins');
  assert.equal(resolve(m, { cwd: work }).workspace.path, a, 'a descendant folder does not leak upwards');
  assert.equal(resolve(m, { cwd: m.base }).status, 'choose', 'outside the folder the default does not apply');
  fs.rmSync(b, { recursive: true });
  r = resolve(m, { cwd: deep });
  assert.equal(r.status, 'ok', 'only alpha is left on the machine');
  assert.deepEqual([r.workspace.path, r.how], [a, 'only']);
  assert.ok(r.staleDefault, 'and the stale default is reported');
});

test('step 5: exactly one workspace on the machine is used from anywhere; none gives "none"; several give a choice', () => {
  const m = machine();
  const outside = tmp('elsewhere-');
  assert.equal(resolve(m, { cwd: outside }).status, 'none');
  const a = m.ws('alpha-aik', 'Alpha', path.join(m.base, 'x'));
  let r = resolve(m, { cwd: outside });
  assert.deepEqual([r.workspace.path, r.how], [a, 'only']);
  assert.equal(usingLine(r), 'Using workspace: alpha-aik (Alpha)');
  m.ws('beta-aik', 'Beta', path.join(m.base, 'y'));
  r = resolve(m, { cwd: outside });
  assert.equal(r.status, 'choose');
  assert.equal(r.candidates.length, 2);
  assert.ok(r.candidates.every((c) => c.name && c.team && c.path && c.engine_version), 'team, path and engine version for each, for the question card');
});

test('--from: a file the person has open decides like a folder does', () => {
  const m = machine();
  const a = m.ws('alpha-aik', 'Alpha', path.join(m.base, 'x'));
  m.ws('beta-aik', 'Beta', path.join(m.base, 'y'));
  const r = resolve(m, { cwd: tmp('elsewhere-'), from: path.join(a, 'kb', 'orientation.md') });
  assert.deepEqual([r.workspace.path, r.how], [a, 'context']);
});

// ---- names ---------------------------------------------------------------------------------------------------------------

test('a name is the registered name, that name without a known suffix, or the team, in any case; @ and a trailing colon are accepted', () => {
  const m = machine();
  const a = m.ws('pebble-aik', 'Pebble Pizza', path.join(m.base, 'x'));
  m.ws('payments-aik', 'Payments', path.join(m.base, 'y'));
  const pool = registeredWorkspaces(m.home);
  for (const n of ['pebble-aik', 'pebble', 'PEBBLE', 'Pebble Pizza', 'pebble pizza', '@pebble', '@pebble-aik', 'pebble:', '  pebble  ']) {
    assert.deepEqual(matchName(n, pool).map((w) => w.path), [a], JSON.stringify(n));
  }
  assert.deepEqual(matchName(a, pool).map((w) => w.path), [a], 'a workspace folder also names it');
  assert.deepEqual(matchName('peb', pool), [], 'no prefix guessing');
  assert.deepEqual(matchName('', pool), []);
});

test('a team name that holds a slash is still a name, and a folder that holds an unregistered workspace names it', () => {
  const m = machine();
  const a = m.ws('slash-aik', 'Pay/Billing', path.join(m.base, 'x'));
  const pool = registeredWorkspaces(m.home);
  assert.deepEqual(matchName('pay/billing', pool).map((w) => w.path), [a]);
  const unregistered = path.join(tmp('clone-'), 'fresh-aik');
  fs.cpSync(a, unregistered, { recursive: true });
  assert.deepEqual(matchName(unregistered, pool).map((w) => w.path), [fs.realpathSync(unregistered)]);
  assert.deepEqual(matchName(path.join(tmp('nothing-'), 'nope'), pool), []);
});

test('an unknown name and an ambiguous name are errors that list the choices; nothing is guessed', () => {
  const m = machine();
  m.ws('pebble-aik', 'Pebble', path.join(m.base, 'x'));
  m.ws('pebble-two-aik', 'Pebble', path.join(m.base, 'y'));
  let r = resolve(m, { cwd: m.base, name: 'nope' });
  assert.deepEqual([r.status, r.reason, r.via], ['bad-name', 'unknown', '--ws']);
  assert.equal(r.candidates.length, 2);
  r = resolve(m, { cwd: m.base, name: 'Pebble' });
  assert.deepEqual([r.status, r.reason], ['bad-name', 'ambiguous'], 'the team name matches both');
  assert.equal(r.candidates.length, 2);
  r = resolve(m, { cwd: m.base, env: { AIK_WORKSPACE: 'nope' } });
  assert.deepEqual([r.status, r.via], ['bad-name', 'AIK_WORKSPACE'], 'a bad variable is an error, not ignored');
  const cli = m.run(['status', '--ws', 'Pebble'], { cwd: m.base });
  assert.equal(cli.status, 1);
  assert.equal(cli.stdout, '');
  assert.match(cli.stderr, /"Pebble" \(--ws\) matches more than one workspace/);
  assert.match(cli.stderr, /pebble-aik[\s\S]*pebble-two-aik/);
});

// ---- the terminal prompt (step 6), through an injected answer: a real terminal is not available to the test suite ----------

test('the prompt takes a number or a name, can remember the pick for the folder, and refuses what is not a choice', () => {
  const m = machine();
  const a = m.ws('alpha-aik', 'Alpha', path.join(m.base, 'x'));
  const b = m.ws('beta-aik', 'Beta', path.join(m.base, 'y'));
  const cands = registeredWorkspaces(m.home);
  const answers = (...list) => () => list.shift() ?? '';
  const say = () => {};
  const folder = path.join(m.base, 'work');
  fs.mkdirSync(folder);
  let picked = chooseInteractively(cands, { folder, home: m.home, ask: answers('2', 'n'), say });
  assert.equal(picked.path, cands[1].path);
  assert.deepEqual(readDefaults(m.home), [], 'not remembered unless asked');
  picked = chooseInteractively(cands, { folder, home: m.home, ask: answers('beta', 'y'), say });
  assert.equal(picked.path, b);
  assert.equal(defaultFor(folder, m.home).workspace, b, 'remembered for the folder');
  assert.equal(chooseInteractively(cands, { folder, home: m.home, ask: answers(''), say }), null, 'Enter cancels');
  assert.equal(chooseInteractively(cands, { folder, home: m.home, ask: answers('9'), say }), null);
  assert.equal(chooseInteractively(cands, { folder, home: m.home, ask: answers('gamma'), say }), null);
  assert.ok(a);
});

// ---- the CLI ---------------------------------------------------------------------------------------------------------------

test('--ws and AIK_WORKSPACE run another workspace\'s own script with arguments, stdin and exit status intact; "Using workspace" goes to stderr', () => {
  const m = machine();
  const a = m.ws('alpha-aik', 'Alpha', path.join(m.base, 'x'));
  const b = m.ws('beta-aik', 'Beta', path.join(m.base, 'y'));
  stub(a);
  stub(b);
  const where = tmp('terminal-folder-');
  const awkward = ['two words', '$(touch x)', '; touch y', '*', '', '-x', 'line1\nline2', '--flag=a b'];
  for (const args of [['cite', ...awkward, '--ws', 'beta'], ['cite', '--ws=beta', ...awkward], ['--ws', 'beta', 'cite', ...awkward]]) {
    const r = m.run(args, { cwd: where });
    assert.equal(r.status, 0, r.stderr);
    const j = lastJson(r.stdout);
    assert.deepEqual(j.argv, ['--workspace', b, ...awkward], `${args.slice(0, 3).join(' ')}: --ws is aik's and is not passed on`);
    assert.equal(j.cwd, where, 'the folder you typed in is kept for relative paths');
    assert.equal(j.cli, '1');
    assert.equal(r.stderr.trim(), 'Using workspace: beta-aik (Beta)');
    assert.equal(r.stdout.trim().split('\n').length, 1, 'stdout is the script\'s alone, so piped output stays clean');
  }
  const viaEnv = m.run(['cite', 'x'], { cwd: where, env: { AIK_WORKSPACE: 'Alpha' } });
  assert.deepEqual(lastJson(viaEnv.stdout).argv, ['--workspace', a, 'x']);
  // a bare -- hands every word, even --ws, to the script
  const after = lastJson(m.run(['cite', '--', '--ws', 'beta'], { cwd: a }).stdout);
  assert.deepEqual(after.argv, ['--workspace', a, '--', '--ws', 'beta']);
  for (const n of [0, 2, 7]) assert.equal(m.run(['cite', `--exit=${n}`, '--ws', 'alpha'], { cwd: where }).status, n, 'exit status is the script\'s');
  const piped = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'aik'), 'cite', '--read-stdin', '--ws', 'alpha'], { cwd: where, input: 'typed answer\n', encoding: 'utf8', env: { ...process.env, AIK_HOME: m.home } });
  assert.equal(lastJson(piped.stdout).input, 'typed answer\n');
});

test('isAgentMode is true for AIK_AGENT=1 and CURSOR_AGENT=1, false otherwise', () => {
  assert.equal(isAgentMode({ AIK_AGENT: '1' }), true);
  assert.equal(isAgentMode({ CURSOR_AGENT: '1' }), true);
  assert.equal(isAgentMode({ AIK_AGENT: '0', CURSOR_AGENT: '' }), false);
});

test('pickWorkspace asks interactively for a person at a terminal, never when an agent runs aik', () => {
  const m = machine();
  const a = m.ws('alpha-aik', 'Alpha', path.join(m.base, 'x'));
  m.ws('beta-aik', 'Beta', path.join(m.base, 'y'));
  const where = tmp('elsewhere-');
  let asked = false;
  const picked = pickWorkspace('status', {
    cwd: where, home: m.home, env: {}, interactive: true,
    ask: () => { asked = true; return '1'; }, say: () => {},
  });
  assert.ok(asked);
  assert.equal(picked, a);
  assert.throws(
    () => pickWorkspace('status', { cwd: where, home: m.home, env: { AIK_AGENT: '1' }, interactive: true }),
  (e) => e instanceof WorkspaceChooseError && e.report.status === 'choose' && e.report.candidates.length === 2,
  'agent mode never blocks on the terminal picker',
  );
});

test('with AIK_AGENT=1, aik ingest repo without --ws exits 3 with choose JSON and runs no script', () => {
  const m = machine();
  const a = m.ws('alpha-aik', 'Alpha', path.join(m.base, 'x'));
  m.ws('beta-aik', 'Beta', path.join(m.base, 'y'));
  const repo = tmp('repo-');
  spawnSync('git', ['init', repo], { encoding: 'utf8' });
  const sentinel = path.join(a, 'sources', 'normalized', 'agent-choose-probe');
  fs.mkdirSync(path.dirname(sentinel), { recursive: true });
  write(path.join(a, 'scripts', 'ingest.mjs'), `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(sentinel)}, 'ran'); console.log('ran ingest');`);
  const r = m.run(['ingest', 'repo', repo], { cwd: m.base, env: { AIK_AGENT: '1' } });
  assert.equal(r.status, 3, r.stderr + r.stdout);
  const j = JSON.parse(r.stdout.trim());
  assert.equal(j.status, 'choose');
  assert.equal(j.candidates.length, 2);
  assert.ok(!fs.existsSync(sentinel), 'no workspace script ran');
  assert.equal(r.stderr.trim(), '');
});

test('with several workspaces and nothing naming one, a non-interactive run lists them, prints the exact --ws / aik use hints, exits non-zero, and runs nothing', () => {
  const m = machine();
  const a = m.ws('alpha-aik', 'Alpha', path.join(m.base, 'x'));
  m.ws('beta-aik', 'Beta', path.join(m.base, 'y'));
  const sentinel = path.join(tmp(), 'ran');
  write(path.join(a, 'scripts', 'cite.mjs'), `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(sentinel)}, 'ran');`);
  const r = m.run(['cite'], { cwd: tmp('elsewhere-') });
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /More than one workspace is known on this machine/);
  assert.match(r.stderr, /alpha-aik {2}\(Alpha\).*engine \d+\.\d+\.\d+/);
  assert.match(r.stderr, /beta-aik {2}\(Beta\)/);
  assert.match(r.stderr, /--ws <name>.*AIK_WORKSPACE=<name>/);
  assert.match(r.stderr, /aik use <name>/);
  assert.ok(!fs.existsSync(sentinel), 'no script ran');
});

test('doctor and upgrade --check take --ws; a folder and --ws together, a missing value, and --ws on a command that has no workspace are refused', () => {
  const m = machine();
  const a = m.ws('alpha-aik', 'Alpha', path.join(m.base, 'x'));
  m.ws('beta-aik', 'Beta', path.join(m.base, 'y'));
  const where = tmp('elsewhere-');
  assert.equal(m.run(['doctor', '--skip-tools', '--ws', 'alpha'], { cwd: where }).status, 0);
  assert.equal(m.run(['upgrade', '--check', '--ws', 'beta'], { cwd: where }).status, 0);
  let r = m.run(['doctor', a, '--ws', 'alpha'], { cwd: where });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /give a folder or --ws, not both/);
  r = m.run(['status', '--ws'], { cwd: where });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /--ws needs a workspace name/);
  for (const args of [['list', '--ws', 'alpha'], ['--ws', 'alpha', 'list'], ['init', 'x-aik', '--ws', 'alpha']]) {
    r = m.run(args, { cwd: where });
    assert.notEqual(r.status, 0, args.join(' '));
  }
  assert.match(m.run(['--ws', 'alpha', 'list'], { cwd: where }).stderr, /--ws applies to the commands that act on a workspace/);
});

test('naming the folder with --workspace still works when it is the chosen workspace, and is refused for any other', () => {
  const m = machine();
  const a = m.ws('alpha-aik', 'Alpha', path.join(m.base, 'x'));
  const b = m.ws('beta-aik', 'Beta', path.join(m.base, 'y'));
  stub(a);
  const where = tmp('elsewhere-');
  const ok = m.run(['cite', 'x', '--workspace', a, '--ws', 'alpha'], { cwd: where });
  assert.equal(ok.status, 0, ok.stderr);
  assert.deepEqual(lastJson(ok.stdout).argv, ['--workspace', a, 'x']);
  const bad = m.run(['cite', '--workspace', b, '--ws', 'alpha'], { cwd: where });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /drop --workspace/);
});

test('the commands that need a person at a terminal still refuse when reached through --ws from another folder, and change nothing', () => {
  const m = machine();
  const demo = copyDemoWithClone();
  assert.equal(m.run(['add', demo]).status, 0);
  m.ws('other-aik', 'Other', path.join(m.base, 'y'));
  const files = ['kb/orientation.md', 'findings/F-0001.md', 'work/PEB-42/story.md'];
  const before = files.map((f) => readFile(path.join(demo, f)));
  const name = JSON.parse(readFile(path.join(m.home, 'workspaces.json'))).workspaces.find((w) => w.path === fs.realpathSync(demo)).name;
  const cases = [
    ['review', 'kb/orientation.md', '--by', 'Someone'],
    ['findings', 'decide', 'F-0001', '--resolution', 'intentional', '--by', 'Someone'],
    ['work', 'approve', 'work/PEB-42/story.md', '--by', 'Someone'],
  ];
  for (const args of cases) {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'aik'), ...args, '--ws', name], { cwd: tmp('elsewhere-'), input: 'Orientation\nyes\n', encoding: 'utf8', env: { ...process.env, AIK_HOME: m.home } });
    assert.notEqual(r.status, 0, args.join(' '));
    assert.match(r.stderr, /interactive terminal|person|terminal/i, `${args.join(' ')}: ${r.stderr}`);
  }
  assert.deepEqual(files.map((f) => readFile(path.join(demo, f))), before);
});

test('several real verbs work from a folder that is not in the workspace', () => {
  const m = machine();
  const a = m.ws('alpha-aik', 'Alpha', path.join(m.base, 'x'));
  const where = tmp('elsewhere-');
  write(path.join(where, 'notes', 'design.md'), '# Design\n\nThe service has a queue.\n');
  const st = m.run(['status'], { cwd: where });
  assert.equal(st.status, 0, st.stderr);
  assert.match(st.stdout, /^alpha-aik \(Alpha\)/);
  assert.match(st.stderr, /Using workspace: alpha-aik \(Alpha\)/);
  assert.equal(m.run(['lint'], { cwd: where }).status, 0);
  assert.equal(m.run(['run', 'doctor', '--skip-tools'], { cwd: where }).status, 0);
  const ing = m.run(['ingest', 'folder', 'notes'], { cwd: where });
  assert.equal(ing.status, 0, ing.stderr + ing.stdout);
  assert.match(ing.stdout, /added\s+design\.md/, 'a relative path means relative to the folder you typed in');
  assert.ok(fs.existsSync(path.join(a, 'sources', 'normalized', 'design.md')));
});

// ---- aik use and aik list -------------------------------------------------------------------------------------------------

test('aik use saves, shows, inherits and clears a per-folder default under the aik home, and aik list marks the one that applies', () => {
  const m = machine();
  const a = m.ws('alpha-aik', 'Alpha', path.join(m.base, 'x'));
  m.ws('beta-aik', 'Beta', path.join(m.base, 'y'));
  const work = path.join(tmp('work-'), 'umb');
  const deep = path.join(work, 'sub', 'deeper');
  fs.mkdirSync(deep, { recursive: true });
  assert.match(m.run(['use'], { cwd: work }).stdout, /No default workspace is saved/);
  let r = m.run(['use', 'alpha'], { cwd: work });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Saved: in .*umb and the folders below it, aik uses alpha-aik \(Alpha\)/);
  const file = path.join(m.home, 'defaults.json');
  assert.ok(fs.existsSync(file), 'stored under the aik home, next to workspaces.json');
  assert.equal(fs.statSync(file).mode & 0o077, 0, 'private to the user');
  assert.deepEqual(JSON.parse(readFile(file)).defaults, [{ folder: fs.realpathSync(work), workspace: a }]);
  assert.ok(!fs.existsSync(path.join(work, '.aik')) && !fs.existsSync(path.join(a, 'defaults.json')), 'nothing is written into a repository');
  assert.match(m.run(['use'], { cwd: deep }).stdout, /Default workspace for .*deeper: alpha-aik \(Alpha\), saved for .*umb/, 'a descendant sees it');
  const list = m.run(['list'], { cwd: deep }).stdout;
  assert.match(list, /alpha-aik .*<- default for this folder \(saved for .*umb\)/);
  assert.doesNotMatch(list, /beta-aik .*<- default/);
  assert.doesNotMatch(m.run(['list'], { cwd: m.base }).stdout, /<- default/, 'outside the folder nothing is marked');
  // the default is what a verb uses from below that folder
  r = m.run(['status'], { cwd: deep });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /Using workspace: alpha-aik/);
  // replace, then clear: from a descendant it points at the folder that holds it
  assert.equal(m.run(['use', 'Beta'], { cwd: work }).status, 0);
  assert.match(m.run(['status'], { cwd: deep }).stderr, /Using workspace: beta-aik/);
  r = m.run(['use', '--clear'], { cwd: deep });
  assert.match(r.stdout, /No default is saved for .*deeper\. The one that applies here was saved for .*umb.*--clear --folder/);
  r = m.run(['use', '--clear'], { cwd: work });
  assert.match(r.stdout, /Cleared the default workspace for/);
  assert.match(m.run(['use', '--clear'], { cwd: work }).stdout, /nothing to clear/);
  assert.deepEqual(JSON.parse(readFile(file)).defaults, []);
  // --folder names the folder explicitly (what the skills use)
  assert.equal(m.run(['use', 'alpha', '--folder', work], { cwd: m.base }).status, 0);
  assert.equal(readDefaults(m.home)[0].folder, fs.realpathSync(work));
});

test('aik use refuses an unknown or ambiguous name, a name with --clear, and saves nothing', () => {
  const m = machine();
  m.ws('alpha-aik', 'Same', path.join(m.base, 'x'));
  m.ws('beta-aik', 'Same', path.join(m.base, 'y'));
  const where = tmp('work-');
  let r = m.run(['use', 'nope'], { cwd: where });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /no workspace on this machine answers to "nope"/);
  r = m.run(['use', 'same'], { cwd: where });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /matches more than one workspace/);
  assert.equal(m.run(['use', 'alpha', '--clear'], { cwd: where }).status, 1);
  assert.equal(m.run(['use', 'a', 'b'], { cwd: where }).status, 1);
  assert.deepEqual(readDefaults(m.home), []);
});

// ---- aik resolve -----------------------------------------------------------------------------------------------------------

test('resolveReport knowledge: team default offers handover; individual audience omits it', () => {
  const m = machine();
  const teamWs = m.ws('team-aik', 'TeamWs');
  const teamRep = resolveReport({ cwd: teamWs, home: m.home, env: {} });
  assert.equal(teamRep.status, 'ok');
  assert.equal(teamRep.knowledge.profile, 'software');
  assert.equal(teamRep.knowledge.audience, 'team');
  assert.deepEqual(teamRep.knowledge.everyday_words, ['add', 'learn', 'ask', 'prepare', 'check', 'handover', 'share']);
  const indWs = copyDemo();
  edit(indWs, 'aik.config.yaml', 'publish: []', 'publish: []\nknowledge:\n  audience: individual\n');
  const indRep = resolveReport({ cwd: indWs, env: {} });
  assert.equal(indRep.status, 'ok');
  assert.equal(indRep.knowledge.audience, 'individual');
  assert.deepEqual(indRep.knowledge.everyday_words, ['add', 'learn', 'ask', 'prepare', 'check', 'share']);
});

test('aik resolve: distinct exit codes and one JSON shape for chosen, choose, unknown name, ambiguous name and none; read-only', () => {
  const m = machine();
  const elsewhere = tmp('elsewhere-');
  let r = m.run(['resolve', '--json'], { cwd: elsewhere });
  assert.equal(r.status, EXIT.none);
  assert.equal(JSON.parse(r.stdout).status, 'none');
  const a = m.ws('alpha-aik', 'Same', path.join(m.base, 'x'));
  r = m.run(['resolve', '--json'], { cwd: elsewhere });
  assert.equal(r.status, EXIT.ok);
  let j = JSON.parse(r.stdout);
  assert.deepEqual([j.status, j.how, j.workspace.path, j.workspace.name, j.workspace.team], ['ok', 'only', a, 'alpha-aik', 'Same']);
  assert.match(j.workspace.engine_version, /^\d+\.\d+\.\d+/);
  assert.equal(j.using_line, 'Using workspace: alpha-aik (Same)');
  m.ws('beta-aik', 'Same', path.join(m.base, 'y'));
  r = m.run(['resolve', '--json'], { cwd: elsewhere });
  assert.equal(r.status, EXIT.choose);
  j = JSON.parse(r.stdout);
  assert.equal(j.status, 'choose');
  assert.equal(j.candidates.length, 2);
  assert.match(j.remember, /^aik use <name> --folder /);
  r = m.run(['resolve', '--json', '--ws', 'nope'], { cwd: elsewhere });
  assert.equal(r.status, EXIT.badName);
  assert.equal(JSON.parse(r.stdout).status, 'unknown-name');
  r = m.run(['resolve', '--json', '--ws', 'same'], { cwd: elsewhere });
  assert.equal(r.status, EXIT.badName);
  assert.equal(JSON.parse(r.stdout).status, 'ambiguous-name');
  r = m.run(['resolve', '--json', '--ws', 'beta', '--verb', 'onboard'], { cwd: elsewhere });
  assert.equal(r.status, 0);
  j = JSON.parse(r.stdout);
  assert.equal(j.skill.layout, 'current');
  assert.ok(j.skill.file.endsWith(path.join('.aik', 'skills', 'onboard', 'SKILL.md')) && fs.existsSync(j.skill.file));
  assert.equal(j.skill.message, null);
  const human = m.run(['resolve', '--ws', 'beta'], { cwd: elsewhere });
  assert.match(human.stdout, /^Workspace: beta-aik \(Same\)\n {2}path +.*\n {2}engine +\d/);
  assert.equal(m.run(['resolve', '--json', '--verb', 'frobnicate', '--ws', 'beta'], { cwd: elsewhere }).status, 1);
  const registry = readFile(path.join(m.home, 'workspaces.json'));
  m.run(['resolve', '--json'], { cwd: elsewhere });
  assert.equal(readFile(path.join(m.home, 'workspaces.json')), registry, 'resolve reads only');
  assert.ok(!fs.existsSync(path.join(m.home, 'defaults.json')), 'and saves no default');
});

test('takeWsFlag removes --ws in both spellings, only before a bare --, and rejects a missing value', () => {
  assert.deepEqual(takeWsFlag(['a', '--ws', 'x', 'b']), { name: 'x', args: ['a', 'b'] });
  assert.deepEqual(takeWsFlag(['--ws=x', 'a']), { name: 'x', args: ['a'] });
  assert.deepEqual(takeWsFlag(['a', '--', '--ws', 'x']), { name: undefined, args: ['a', '--', '--ws', 'x'] });
  assert.deepEqual(takeWsFlag(['a']), { name: undefined, args: ['a'] });
  for (const bad of [['--ws'], ['--ws='], ['--ws', '--verb']]) assert.throws(() => takeWsFlag(bad), /--ws needs a workspace name/);
});
