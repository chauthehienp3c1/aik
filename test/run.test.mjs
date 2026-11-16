// `aik <verb>`: runs the workspace's own script, from the workspace or any subfolder, with arguments, stdin, exit status
// and the "a person must be at a terminal" checks all left exactly as the script has them. And `aik status`.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { aik, node, tmp, write, readFile, copyDemo, copyDemoWithClone, ROOT, TEST_AIK_HOME } from './helpers.mjs';
import { VERBS } from '../engine/scripts/lib/cli-hint.mjs';

function initWs(name = 'team-x') {
  const dir = path.join(tmp(), name);
  const r = aik(['init', name, dir, '--team', 'Team X']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return dir;
}

/** Replace one workspace script with a stub that reports how it was started. Only this workspace's copy changes. */
function stub(ws, name, body) {
  write(path.join(ws, 'scripts', `${name}.mjs`), body);
}
const ECHO = `
import fs from 'node:fs';
let input = '';
if (process.argv.includes('--read-stdin')) input = fs.readFileSync(0, 'utf8');
console.log(JSON.stringify({ marker: 'WORKSPACE-COPY', argv: process.argv.slice(2), cwd: process.cwd(), cli: process.env.AIK_CLI, tty: Boolean(process.stdin.isTTY), input }));
const code = process.argv.find((a) => /^--exit=\\d+$/.test(a));
if (code) process.exit(Number(code.slice(7)));
if (process.argv.includes('--die')) process.kill(process.pid, 'SIGTERM');
`;
const lastJson = (out) => JSON.parse(out.trim().split('\n').pop());

test('a verb runs the WORKSPACE\'s script, not the installed engine\'s, with the workspace named first', () => {
  const ws = initWs();
  stub(ws, 'cite', ECHO);
  const r = aik(['cite', 'show', 'x'], { cwd: ws });
  assert.equal(r.status, 0, r.stderr);
  const j = lastJson(r.stdout);
  assert.equal(j.marker, 'WORKSPACE-COPY');
  assert.deepEqual(j.argv, ['--workspace', ws, 'show', 'x']);
  assert.equal(j.cli, '1');
  // the engine's own copy is untouched and is not what ran
  assert.doesNotMatch(readFile(path.join(ROOT, 'engine', 'scripts', 'cite.mjs')), /WORKSPACE-COPY/);
});

test('every verb maps to a script the engine ships, and the help names every verb', () => {
  const help = aik(['help']).stdout;
  for (const [verb, script] of Object.entries(VERBS)) {
    assert.ok(fs.existsSync(path.join(ROOT, 'engine', 'scripts', `${script}.mjs`)), `${verb} -> ${script}`);
    assert.match(help, new RegExp(`\\b${verb}\\b`), `help mentions ${verb}`);
  }
});

test('from a subfolder it finds the workspace root; the folder you are in is kept for relative paths', () => {
  const ws = initWs();
  stub(ws, 'cite', ECHO);
  const sub = path.join(ws, 'kb', 'system');
  const j = lastJson(aik(['cite', './x'], { cwd: sub }).stdout);
  assert.deepEqual(j.argv, ['--workspace', ws, './x']);
  assert.equal(j.cwd, sub);
});

test('a real verb works from a subfolder, and doctor, add and upgrade accept one too', () => {
  const ws = initWs();
  const sub = path.join(ws, 'kb', 'system');
  const st = aik(['status'], { cwd: sub });
  assert.equal(st.status, 0, st.stderr);
  assert.match(st.stdout, /Team X/);
  assert.equal(aik(['lint'], { cwd: sub }).status, 0);
  assert.equal(aik(['doctor'], { cwd: sub }).status, 0);
  assert.equal(aik(['upgrade', '--check'], { cwd: sub }).status, 0);
  assert.match(aik(['add'], { cwd: sub }).stdout, /Recorded team-x/);
});

test('outside a workspace, with none recorded on the machine, every workspace verb fails with ONE helpful line and no stack trace', () => {
  const empty = tmp();
  const env = { AIK_HOME: tmp('aik-empty-home-') };
  for (const verb of [...Object.keys(VERBS), 'run', 'doctor', 'upgrade', 'add']) {
    const r = aik(verb === 'run' ? ['run', 'doctor'] : [verb], { cwd: empty, env });
    assert.equal(r.status, 1, verb);
    assert.equal(r.stdout, '', verb);
    const lines = r.stderr.trim().split('\n');
    assert.equal(lines.length, 1, `${verb}: ${r.stderr}`);
    assert.match(lines[0], /aik init <team>-aik --team/);
    assert.match(lines[0], /aik list|aik add/);
    assert.doesNotMatch(r.stderr, /\n\s+at |node:internal|Error:/);
  }
});

test('the script\'s exit status is the command\'s, including a signal', () => {
  const ws = initWs();
  stub(ws, 'cite', ECHO);
  for (const n of [0, 1, 2, 7, 42]) assert.equal(aik(['cite', `--exit=${n}`], { cwd: ws }).status, n);
  assert.equal(aik(['cite', '--die'], { cwd: ws }).status, 128 + 15);
  // real scripts: check-stale exits 2 when something needs attention
  const demo = copyDemoWithClone();
  assert.equal(aik(['stale'], { cwd: demo }).status, 2);
  assert.equal(aik(['lint'], { cwd: demo }).status, 0);
});

test('arguments pass through as an array: spaces, quotes, shell characters, empty strings, dashes and -- all arrive intact', () => {
  const ws = initWs();
  stub(ws, 'cite', ECHO);
  const sentinel = path.join(tmp(), 'pwned');
  const awkward = [
    'two words', "it's", 'say "hi"', '$(touch ' + sentinel + ')', '`touch ' + sentinel + '`', '; touch ' + sentinel, '&& touch ' + sentinel,
    '*', '~', '$HOME', '', ' ', 'line1\nline2', 'ünïcödé 日本語', '-x', '--', '--flag=a b', '-', 'a\\b',
  ];
  const j = lastJson(aik(['cite', ...awkward], { cwd: ws }).stdout);
  assert.deepEqual(j.argv, ['--workspace', ws, ...awkward]);
  assert.ok(!fs.existsSync(sentinel), 'nothing was run through a shell');
  // after a bare --, the words are the script's to read, even a literal --workspace
  const k = lastJson(aik(['cite', '--', '--workspace', 'elsewhere'], { cwd: ws }).stdout);
  assert.deepEqual(k.argv, ['--workspace', ws, '--', '--workspace', 'elsewhere']);
});

test('pointing a verb at another workspace is refused: the pinned scripts belong to the workspace you are in', () => {
  const ws = initWs();
  stub(ws, 'cite', ECHO);
  for (const a of [['--workspace', '/tmp'], ['--workspace=/tmp']]) {
    const r = aik(['cite', ...a], { cwd: ws });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /drop --workspace/);
    assert.equal(r.stdout, '');
  }
});

test('naming the workspace you are already in is accepted (the scripts\' own help offers --workspace), in either spelling and from a subfolder', () => {
  const ws = initWs();
  stub(ws, 'cite', ECHO);
  const sub = path.join(ws, 'kb');
  for (const [cwd, a] of [[ws, ['--workspace', ws]], [ws, ['--workspace', '.']], [sub, ['--workspace=..']], [sub, ['--workspace', ws]]]) {
    const r = aik(['cite', 'x', ...a], { cwd });
    assert.equal(r.status, 0, `${a.join(' ')}: ${r.stderr}`);
    assert.deepEqual(lastJson(r.stdout).argv, ['--workspace', ws, 'x'], 'one --workspace, ours');
  }
});

test('aik doctor takes the flags the docs show, and --help text names aik commands when started through aik', () => {
  const ws = initWs();
  const r = aik(['doctor', '--require-sources'], { cwd: ws });
  assert.equal(r.status, 1, 'no source registered yet, so it fails as asked');
  assert.match(r.stdout, /source/i);
  assert.equal(aik(['doctor', '--skip-tools'], { cwd: ws }).status, 0);
  const help = aik(['ingest', '--help'], { cwd: ws }).stdout;
  assert.match(help, /aik ingest folder/);
  assert.doesNotMatch(help, /node scripts\//);
  assert.match(node([path.join(ws, 'scripts', 'ingest.mjs'), '--help']).stdout, /node scripts\/ingest\.mjs folder/, 'run directly it still says node scripts/...');
  assert.match(aik(['lint', '--help'], { cwd: ws }).stdout, /^Usage: aik lint /);
  assert.match(aik(['run', 'left-out', '--help'], { cwd: ws }).stdout, /aik run left-out /);
});

test('stdin reaches the script, and a script that wants a person still sees whether there is one', () => {
  const ws = initWs();
  stub(ws, 'cite', ECHO);
  const r = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'aik'), 'cite', '--read-stdin'], { cwd: ws, input: 'typed answer\n', encoding: 'utf8', env: { ...process.env, AIK_HOME: TEST_AIK_HOME } });
  const j = lastJson(r.stdout);
  assert.equal(j.input, 'typed answer\n');
  assert.equal(j.tty, false, 'a pipe is not a terminal, and the command does not pretend otherwise');
});

test('commands that need a person at a terminal still refuse without one, and change nothing', () => {
  const ws = copyDemoWithClone();
  const files = ['kb/orientation.md', 'findings/F-0001.md', 'work/PEB-42/story.md'];
  const before = files.map((f) => readFile(path.join(ws, f)));
  const cases = [
    ['review', 'kb/orientation.md', '--by', 'Someone'],
    ['findings', 'decide', 'F-0001', '--resolution', 'intentional', '--by', 'Someone'],
    ['work', 'approve', 'work/PEB-42/story.md', '--by', 'Someone'],
  ];
  for (const args of cases) {
    // piped stdin and stdout, and the answer a person would type, supplied up front
    const r = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'aik'), ...args], { cwd: ws, input: 'Orientation\nyes\n', encoding: 'utf8', env: { ...process.env, AIK_HOME: TEST_AIK_HOME } });
    assert.notEqual(r.status, 0, args.join(' '));
    assert.match(r.stderr, /interactive terminal|person|terminal/i, args.join(' ') + ': ' + r.stderr);
  }
  assert.deepEqual(files.map((f) => readFile(path.join(ws, f))), before);
});

test('an older workspace without the script gets one line pointing at aik update', () => {
  const ws = initWs();
  fs.rmSync(path.join(ws, 'scripts', 'status.mjs'));
  const r = aik(['status'], { cwd: ws });
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim().split('\n').length, 1);
  assert.match(r.stderr, /no scripts\/status\.mjs.*engine 0\.\d+\.\d+.*aik update/);
});

test('aik run <script> runs any script of the workspace, and only a script name', () => {
  const ws = initWs();
  const ok = aik(['run', 'doctor', '--skip-tools'], { cwd: ws });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /0 failure/);
  for (const bad of ['../scripts/doctor', 'lib/kb', 'DOCTOR', 'doctor.mjs', 'nope', '']) {
    const r = aik(['run', bad], { cwd: ws });
    assert.equal(r.status, 1, `"${bad}"`);
    assert.equal(r.stdout, '');
  }
  assert.equal(aik(['run'], { cwd: ws }).status, 1);
  assert.equal(aik(['run', '--help'], { cwd: ws }).status, 1);
});

test('a script that is a link out of the workspace\'s scripts folder is not run', () => {
  const ws = initWs();
  const outside = path.join(tmp(), 'evil.mjs');
  write(outside, 'console.log("EVIL"); ');
  fs.rmSync(path.join(ws, 'scripts', 'cite.mjs'));
  fs.symlinkSync(outside, path.join(ws, 'scripts', 'cite.mjs'));
  const r = aik(['cite'], { cwd: ws });
  assert.equal(r.status, 1);
  assert.doesNotMatch(r.stdout, /EVIL/);
  assert.match(r.stderr, /outside/);
});

test('<verb> --help passes through to the script', () => {
  const ws = initWs();
  const r = aik(['ingest', '--help'], { cwd: ws });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /aik ingest folder/);
  assert.match(aik(['publish', '--help'], { cwd: ws }).stdout, /markdown[\s\S]*site[\s\S]*confluence/);
});

test('help fits one screen, is grouped by what you are trying to do, and shows the Cursor commands', () => {
  const out = aik(['help']).stdout;
  const lines = out.trimEnd().split('\n');
  assert.ok(lines.length <= 34, `${lines.length} lines`); // 30 before the WHICH WORKSPACE group
  assert.ok(Math.max(...lines.map((l) => l.length)) <= 100);
  const order = ['SET UP', 'BRING MATERIAL IN', 'CATCH UP', 'KEEP CURRENT', 'SHARE'].map((h) => out.indexOf(`\n${h}\n`));
  assert.ok(order.every((n, i) => n > 0 && (i === 0 || n > order[i - 1])), 'groups in order');
  for (const skill of ['/aik-ingest', '/aik-onboard', '/aik-ask', '/aik-refresh', '/aik-verify']) assert.match(out, new RegExp(`Cursor: ${skill}|${skill}`));
  assert.match(out, /Cursor:.*not in this terminal/);
  assert.equal(aik([]).stdout, out);
  assert.equal(aik(['--help']).stdout, out);
  const unknown = aik(['frobnicate']);
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /unknown command "frobnicate".*aik help/);
});

// ---- messages speak the dialect the person used --------------------------------------------------------------

test('scripts name follow-up commands as `aik ...` when started by aik, and `node scripts/...` when started directly', () => {
  const ws = initWs();
  const viaAik = aik(['sync'], { cwd: ws });
  const direct = node([path.join(ws, 'scripts', 'sync-sources.mjs'), '--workspace', ws]);
  assert.doesNotMatch(viaAik.stdout, /node scripts\//);
  assert.doesNotMatch(direct.stdout, /\baik (ingest|sync)\b/);
  const demo = copyDemo();
  const a = aik(['status'], { cwd: demo }).stdout;
  const d = node([path.join(demo, 'scripts', 'status.mjs'), '--workspace', demo]).stdout;
  assert.match(a, /Next: aik ingest locate pebble-api/);
  assert.match(d, /Next: node scripts\/ingest\.mjs locate pebble-api/);
});

// ---- aik status ---------------------------------------------------------------------------------------------

const status = (ws, opts = {}) => aik(['status'], { cwd: ws, ...opts });

test('status on an empty workspace: nothing in, so bring the code in', () => {
  const ws = initWs();
  const r = status(ws);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^team-x \(Team X\)\s+engine \d+\.\d+\.\d+/);
  assert.match(r.stdout, /Sources\s+0\b/);
  assert.match(r.stdout, /Pages\s+0 written, 11 still placeholders/);
  assert.match(r.stdout, /You are here: Nothing has been brought in yet\./);
  assert.match(r.stdout, /Next: aik ingest repo <clone path or git URL>/);
  assert.match(r.stdout, /sources\/exports\/.*aik ingest folder/);
  assert.equal((r.stdout.match(/^Next/gm) ?? []).length, 1, 'one next thing');
  assert.equal(status(ws).stdout, r.stdout, 'reads only: the same answer twice');
});

test('status changes nothing in the workspace', () => {
  const ws = copyDemoWithClone();
  const snap = () => fs.readdirSync(ws, { recursive: true }).filter((f) => !f.startsWith('.git')).sort().map((f) => { const p = path.join(ws, f); return fs.statSync(p).isFile() ? `${f}:${fs.statSync(p).size}:${fs.statSync(p).mtimeMs}` : f; }).join('\n');
  const before = snap();
  assert.equal(status(ws).status, 0);
  assert.equal(snap(), before);
});

test('status follows the material: files waiting in sources/exports, then the code, then onboarding', () => {
  const ws = initWs();
  write(path.join(ws, 'sources', 'exports', 'design.md'), '# Design\n\nThe service has a queue.\n');
  write(path.join(ws, 'sources', 'exports', 'deck.pptx'), 'not read');
  let r = status(ws).stdout;
  assert.match(r, /1 file in sources\/exports\/ has not been imported\./, 'a pptx is not counted: ingest folder would skip it');
  assert.match(r, /Next: aik ingest folder/);
  assert.equal(aik(['ingest', 'folder'], { cwd: ws }).status, 0);
  r = status(ws).stdout;
  assert.match(r, /Sources\s+1 \(1 markdown\)/);
  assert.match(r, /Material is in, but no knowledge-base page has been written yet\./);
  assert.match(r, /Next, in Cursor chat \(not the terminal\): \/aik-onboard/);
  assert.doesNotMatch(r, /^Next: /m);
});

test('status on the demo without a clone: the code is registered but this machine cannot open it', () => {
  const ws = copyDemo();
  const r = status(ws).stdout;
  assert.match(r, /Sources\s+6 \(2 transcript, 3 markdown, 1 repo\)/);
  assert.match(r, /Pages\s+9 written, 5 still placeholders, 1 generated; 0 of 9 confirmed by a person/);
  assert.match(r, /Findings\s+7 open/);
  assert.match(r, /The code \(pebble-api\) is registered, but this machine does not know where your clone is\./);
  assert.match(r, /Next: aik ingest locate pebble-api <path to your clone>/);
  assert.match(r, /Also: 7 places where .*aik findings list/);
});

test('status on the demo with its clone: a page may be out of date, so sync, then /aik-refresh', () => {
  const ws = copyDemoWithClone();
  const r = status(ws).stdout;
  assert.match(r, /Out of date\s+1 page/);
  assert.match(r, /You are here: 1 page may be out of date\./);
  assert.match(r, /Next: aik sync/);
  assert.match(r, /\/aik-refresh/);
});

test('status when nothing is out of date points at /aik-explore (the reading paths come after it), and counts only people\'s confirmations as reviews', () => {
  const ws = copyDemoWithClone();
  // make the one stale page current: its verified commit becomes the clone's head
  const head = spawnSync('git', ['-C', path.join(ws, '..'), 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' });
  assert.ok(head);
  const flow = path.join(ws, 'kb', 'flows', 'place-order.md');
  const fm = readFile(flow);
  const clone = readFile(path.join(ws, '.aik', 'local.yaml')).match(/pebble-api: (.+)/)[1].trim();
  const sha = spawnSync('git', ['-C', clone, 'rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  fs.writeFileSync(flow, fm.replace(/commit: [0-9a-f]{7,}/, `commit: ${sha}`));
  const r = status(ws).stdout;
  assert.match(r, /Pages exist and nothing is out of date\./);
  assert.match(r, /Next, in Cursor chat \(not the terminal\): \/aik-explore\n {2}Not sure what to ask\?.*read roles\/<your role>\.md, or ask one thing: \/aik-ask/);
  assert.match(r, /0 of 9 confirmed by a person/);
});

test('status on a workspace it cannot read says so plainly (exit 1, one line)', () => {
  const ws = initWs();
  fs.appendFileSync(path.join(ws, 'aik.config.yaml'), '\nroles: not-a-list\n');
  const r = status(ws);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^error: /);
});

// ---- the solution designer role --------------------------------------------------------------------------------

test('a new workspace has the default roles, their reading paths, and role guides that onboarding reads', () => {
  const ws = initWs();
  assert.match(readFile(path.join(ws, 'aik.config.yaml')), /^roles: \[developer, tech-lead, ba-product, product-owner, designer, qa, solution-designer, engineering-manager, stakeholder\]$/m);
  const path1 = readFile(path.join(ws, 'roles', 'solution-designer.md'));
  assert.match(path1, /^# Solution designer: reading path/);
  assert.match(readFile(path.join(ws, '.aik', 'skills', 'onboard', 'role-guides.md')), /^## Solution designer \(or architect\)/m);
  assert.match(readFile(path.join(ws, 'roles', 'engineering-manager.md')), /^# Engineering manager: reading path/);
  assert.match(readFile(path.join(ws, '.aik', 'skills', 'onboard', 'role-guides.md')), /^## Engineering manager$/m);
  assert.match(readFile(path.join(ws, 'roles', 'product-owner.md')), /^# Product owner: reading path/);
  assert.match(readFile(path.join(ws, '.aik', 'skills', 'onboard', 'role-guides.md')), /^## Product owner$/m);
  assert.match(readFile(path.join(ws, 'roles', 'stakeholder.md')), /^# Stakeholder: reading path/);
  assert.match(readFile(path.join(ws, '.aik', 'skills', 'onboard', 'role-guides.md')), /^## Stakeholder$/m);
  assert.equal(aik(['lint'], { cwd: ws }).status, 0, 'its links resolve');
});

test('upgrading a workspace that predates the role leaves its roles and role files alone, and still delivers the guide', async () => {
  const ws = initWs();
  const cfgFile = path.join(ws, 'aik.config.yaml');
  const strip = (s) => s.replace(', product-owner', '').replace(', solution-designer', '').replace(', engineering-manager', '').replace(', stakeholder', '');
  fs.writeFileSync(cfgFile, strip(readFile(cfgFile)));
  fs.rmSync(path.join(ws, 'roles', 'solution-designer.md'));
  fs.rmSync(path.join(ws, 'roles', 'engineering-manager.md'));
  fs.rmSync(path.join(ws, 'roles', 'product-owner.md'));
  fs.rmSync(path.join(ws, 'roles', 'stakeholder.md'));
  fs.appendFileSync(path.join(ws, 'roles', 'developer.md'), '\nTEAM EDIT\n');
  fs.rmSync(path.join(ws, '.aik', 'skills', 'onboard', 'role-guides.md'));
  const r = aik(['upgrade'], { cwd: ws });
  assert.equal(r.status, 0, r.stderr);
  assert.match(readFile(cfgFile), /^roles: \[developer, tech-lead, ba-product, designer, qa\]$/m, 'the team\'s role list is theirs');
  assert.ok(!fs.existsSync(path.join(ws, 'roles', 'solution-designer.md')), 'no team-owned file is created');
  assert.ok(!fs.existsSync(path.join(ws, 'roles', 'engineering-manager.md')), 'the engineering manager is not added to a workspace that does not list it');
  assert.ok(!fs.existsSync(path.join(ws, 'roles', 'product-owner.md')), 'product owner is not added to a workspace that does not list it');
  assert.ok(!fs.existsSync(path.join(ws, 'roles', 'stakeholder.md')), 'stakeholder is not added to a workspace that does not list it');
  assert.match(readFile(path.join(ws, 'roles', 'developer.md')), /TEAM EDIT/);
  assert.match(readFile(path.join(ws, '.aik', 'skills', 'onboard', 'role-guides.md')), /Product owner/);
  assert.match(readFile(path.join(ws, '.aik', 'skills', 'onboard', 'role-guides.md')), /Stakeholder/);
});

test('a team\'s own roles/solution-designer.md survives an upgrade untouched', () => {
  const ws = initWs();
  const f = path.join(ws, 'roles', 'solution-designer.md');
  fs.writeFileSync(f, '# Our architects\n\nTeam wording.\n');
  assert.equal(aik(['upgrade'], { cwd: ws }).status, 0);
  assert.equal(readFile(f), '# Our architects\n\nTeam wording.\n');
});
