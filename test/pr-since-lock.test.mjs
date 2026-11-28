// Three defects from a live onboarding run: `github-pr --since` returning nothing on private repositories, a skill registering a
// repository nobody asked for, and two agents writing to one workspace at the same time. `gh` is a stub script on PATH; the two
// service repositories are never contacted. Throwaway HOME and aik home.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { ROOT, tmp, write, aik, node, readFile, initWorkspaceCopy } from './helpers.mjs';
import { lockWorkspace, LOCK_FILE, STALE_MS, WorkspaceBusy } from '../engine/scripts/lib/workspace-lock.mjs';

function setup() {
  const base = tmp('pr-lock-');
  const env = { AIK_HOME: path.join(base, 'aik-home'), HOME: path.join(base, 'home') };
  const wsDir = path.join(base, 'team-aik');
  const r = initWorkspaceCopy('team-aik', wsDir, ['--team', 'Team'], { env });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const ws = fs.realpathSync(wsDir);
  return { base, env, ws };
}
const script = (ws, name, args = [], env = {}) => node([path.join(ws, 'scripts', `${name}.mjs`), '--workspace', ws, ...args], { env: { ...process.env, ...env } });

// ---- A. github-pr --since --------------------------------------------------------------------------------------------------

const PR = (number, extra = {}) => ({ number, title: `Change ${number}`, state: 'MERGED', author: { login: 'ada' }, createdAt: '2026-09-01T10:00:00Z', mergedAt: '2026-09-02T10:00:00Z', updatedAt: '2026-09-02T10:00:02Z', url: `https://github.com/o/r/pull/${number}`, labels: [], body: '', files: [], reviews: [], comments: [], ...extra });

/** A `gh` that answers like GitHub did for the private repositories: the plain list works, and ANY search returns an empty list. */
function stubGh({ prs, failWith } = {}) {
  const bin = tmp('gh-bin-');
  const log = path.join(bin, 'gh.log');
  write(path.join(bin, 'prs.json'), JSON.stringify(prs ?? []));
  write(path.join(bin, 'gh'), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${log}"\n${failWith ? `echo "${failWith}" >&2\nexit 1\n` : `case "$*" in *--search*) echo '[]'; exit 0;; esac\ncat "${path.join(bin, 'prs.json')}"\n`}`);
  fs.chmodSync(path.join(bin, 'gh'), 0o755);
  return { env: { PATH: `${bin}${path.delimiter}${process.env.PATH}` }, log: () => (fs.existsSync(log) ? readFile(log) : '') };
}

test('--since keeps the pull requests updated on or after the date, from a plain list, even where GitHub search returns nothing', () => {
  const { ws, env } = setup();
  const gh = stubGh({ prs: [PR(5, { updatedAt: '2026-09-07T16:16:31Z', mergedAt: '2026-09-07T16:16:29Z' }), PR(4, { updatedAt: '2026-09-07T02:20:44Z' }), PR(3, { updatedAt: '2026-09-06T22:57:04Z' }), PR(1, { createdAt: '2026-08-01T10:00:00Z', mergedAt: '2026-08-02T10:00:00Z', updatedAt: '2026-08-03T10:00:00Z' })] });
  const r = script(ws, 'ingest', ['github-pr', 'o/r', '--id', 'r-prs', '--since', '2026-09-07'], gh.env);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const text = readFile(path.join(ws, 'sources/normalized/r-prs.md'));
  assert.match(text, /## #5 Change 5/);
  assert.match(text, /## #4 Change 4/);
  assert.doesNotMatch(text, /## #3 Change 3|## #1 Change 1/, 'updated before the date: left out');
  assert.doesNotMatch(gh.log(), /--search|updated:>=/, 'GitHub search is not asked');
  assert.match(gh.log(), /pr list --repo o\/r --state merged --limit 30 --json number,title,state,author,createdAt,updatedAt,/);
  // a PR created long ago but updated after the date is in; the date is inclusive
  const again = script(ws, 'ingest', ['github-pr', 'o/r', '--id', 'r-prs2', '--since', '2026-09-06'], stubGh({ prs: [PR(3, { updatedAt: '2026-09-06T00:00:00Z' }), PR(2, { updatedAt: '2026-09-05T23:59:59Z' })] }).env);
  assert.equal(again.status, 0, again.stderr);
  assert.match(readFile(path.join(ws, 'sources/normalized/r-prs2.md')), /## #3 Change 3/);
  assert.doesNotMatch(readFile(path.join(ws, 'sources/normalized/r-prs2.md')), /## #2 Change 2/);
  // without --since nothing is filtered
  assert.equal(script(ws, 'ingest', ['github-pr', 'o/r', '--id', 'all-prs'], gh.env).status, 0);
  assert.match(readFile(path.join(ws, 'sources/normalized/all-prs.md')), /## #1 Change 1/);
});

test('pull requests exist but the date filter drops them all: said plainly, never "no pull requests"', () => {
  const { ws } = setup();
  const gh = stubGh({ prs: [PR(5, { updatedAt: '2026-09-07T16:16:31Z' }), PR(3, { updatedAt: '2026-09-05T06:39:16Z' })] });
  const r = script(ws, 'ingest', ['github-pr', 'o/r', '--id', 'late', '--since', '2026-12-01'], gh.env);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /note: NOTHING MATCHED: o\/r has 2 merged pull request\(s\), but none was updated on or after 2026-12-01 \(the newest was updated 2026-09-07\)\. This is the date filter, not a failed fetch/);
  const text = readFile(path.join(ws, 'sources/normalized/late.md'));
  assert.match(text, /No pull requests were updated on or after 2026-12-01; 2 fetched were older\./);
  assert.doesNotMatch(text, /_No pull requests matched\._/);
});

test('gh lists nothing at all: the note says to check the name and access; gh failing is an error with gh\'s message and a non-zero exit', () => {
  const { ws } = setup();
  const empty = script(ws, 'ingest', ['github-pr', 'o/r', '--id', 'empty', '--since', '2026-01-01'], stubGh({ prs: [] }).env);
  assert.equal(empty.status, 0, empty.stderr);
  assert.match(empty.stdout, /note: gh listed no merged pull requests for o\/r: check the owner\/name, and that the account `gh` is logged in with can see the repository/);
  const bad = script(ws, 'ingest', ['github-pr', 'o/r', '--id', 'broken', '--since', '2026-01-01'], stubGh({ failWith: 'GraphQL: Could not resolve to a Repository with the name \'o/r\'.' }).env);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /gh pr list .*failed: GraphQL: Could not resolve to a Repository/);
  assert.ok(!fs.existsSync(path.join(ws, 'sources/normalized/broken.md')), 'nothing is registered from a failed fetch');
  const badDate = script(ws, 'ingest', ['github-pr', 'o/r', '--id', 'x', '--since', '2026-13-45'], stubGh({ prs: [] }).env);
  assert.equal(badDate.status, 1);
  assert.match(badDate.stderr, /--since must be a real date/);
});

test('the ingest skill and the adapter doc say how --since works and what its notes mean', () => {
  const skill = readFile(path.join(ROOT, 'engine/skills/aik-ingest/SKILL.md'));
  assert.match(skill, /`--since` keeps what was updated on or after the date, out of the newest `--limit` pull requests\. Read the notes it prints: `NOTHING MATCHED` means pull requests exist and the date filter dropped them/);
  assert.match(skill, /never report "no pull requests" from an empty source/);
  assert.match(readFile(path.join(ROOT, 'engine/adapters/github-pr.md')), /filtered on their `updatedAt` here \(GitHub's own search is not used: on some private repositories it returns nothing at all\)/);
  assert.doesNotMatch(readFile(path.join(ROOT, 'engine/scripts/adapters/github-pr.mjs')), /'--search'/);
});

// ---- B. a repository nobody asked for --------------------------------------------------------------------------------------

test('onboard Stage 1 and the ingest skill: a claim that needs an unregistered repository is "cannot verify", the repository is listed and asked about once, never registered unasked', () => {
  const onboard = readFile(path.join(ROOT, 'engine/skills/aik-onboard/SKILL.md'));
  const stage1 = onboard.slice(onboard.indexOf('## Stage 1'), onboard.indexOf('## Stage 2'));
  assert.match(stage1, /\*\*A claim that can only be checked against a repository that is not registered\*\*/);
  assert.match(stage1, /is \*\*not checked, and the repository is not registered for you\*\*: the person chose which repositories to bring in/);
  assert.match(stage1, /Do not register it, do not mark the claim as checked, and do not use it as evidence for a verdict or a finding\. Record it as "cannot verify: needs `<repo>`"/);
  assert.match(stage1, /list each such repository with the claims that depend on it, and ask once, in one Cursor question card with the same pattern as the intake/);
  assert.match(stage1, /\*\*register now\*\*, and \*\*leave for later\*\*\. For the ones they pick, ONE `node scripts\/ingest\.mjs repo <repo> <repo> \.\.\.` call/);
  assert.match(stage1, /with the "cannot verify: needs `<repo>`" claims and the repositories they point at/);
  const ingest = readFile(path.join(ROOT, 'engine/skills/aik-ingest/SKILL.md'));
  assert.match(ingest, /## Do not widen what the person chose\n\nRegister only the repositories and documents the person named\./);
  assert.match(ingest, /Until then those claims are "cannot verify: needs `<repo>`", never findings and never evidence for a reliability verdict\./);
});

// ---- C. one writer at a time -----------------------------------------------------------------------------------------------

/** A second process that takes the lock and holds it until told to stop (stdin closes) or killed. Resolves once it holds it. */
function holder(ws, command = 'ingest repo ../api') {
  const code = `import { lockWorkspace } from ${JSON.stringify(path.join(ROOT, 'engine/scripts/lib/workspace-lock.mjs'))};\nlockWorkspace(${JSON.stringify(ws)}, ${JSON.stringify(command)});\nconsole.log('held ' + process.pid);\nprocess.stdin.resume();`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['pipe', 'pipe', 'inherit'] });
  const closed = new Promise((resolve) => child.on('close', (code, signal) => resolve({ code, signal })));
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => { out += d; if (out.includes('held')) resolve({ child, pid: child.pid, closed }); });
    child.on('error', reject);
    child.on('close', () => reject(new Error(`the holder ended before it held the lock: ${out}`)));
  });
}
const lockPath = (ws) => path.join(ws, LOCK_FILE);

test('a second writer is refused while the first holds the lock: the message names the holder and how long ago it started, exit 1, nothing changed', async () => {
  const { ws, base } = setup();
  const h = await holder(ws, 'ingest repo ../api');
  try {
    const before = readFile(path.join(ws, 'sources/manifest.yaml'));
    write(path.join(ws, 'sources/exports/a.md'), '# A\n\ntext\n');
    const r = script(ws, 'ingest', ['markdown', path.join(ws, 'sources/exports/a.md'), '--id', 'a']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, new RegExp(`another aik command is writing to this workspace: "ingest repo \\.\\./api" \\(pid ${h.pid} on ${os.hostname().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}, started \\d+ seconds? ago, \\d{4}-\\d{2}-\\d{2}T`));
    assert.match(r.stderr, /Two writers overwrite each other's work, so this one stopped and changed nothing\. Do not retry in a loop: tell the person that another agent or terminal is working here/);
    assert.match(r.stderr, /delete \.aik\/write\.lock in the workspace/);
    assert.equal(readFile(path.join(ws, 'sources/manifest.yaml')), before);
    assert.ok(!fs.existsSync(path.join(ws, 'sources/normalized/a.md')));
    // through the aik command, from another folder
    const viaAik = aik(['ingest', 'folder', '--ws', 'team'], { cwd: base, env: { AIK_HOME: path.join(base, 'aik-home') } });
    assert.equal(viaAik.status, 1);
    assert.match(viaAik.stderr, /another aik command is writing to this workspace/);
  } finally {
    h.child.kill('SIGKILL');
    await h.closed;
  }
});

test('every script that writes kb/, findings/, sources/, the manifest or the progress file takes the lock, and refuses while another holds it', async () => {
  const { ws } = setup();
  const h = await holder(ws);
  try {
    const writers = [
      ['ingest', ['folder']], ['ingest', ['mark', 'x', '--reliability', 'reliable']], ['ingest', ['locate', 'x', ws]],
      ['findings', ['index']], ['findings', ['new', '--title', 't']],
      ['build-index', []], ['sync-status', []], ['sync-sources', []],
      ['explore', ['role', 'developer']], ['explore', ['mode', 'guided']], ['explore', ['reset']],
      ['work', ['new', 'story', 'S-1']], ['own', ['place']], ['own', ['index']],
      ['adapters', ['set', 'confluence', 'manual']],
    ];
    for (const [name, args] of writers) {
      const r = script(ws, name, args);
      assert.equal(r.status, 1, `${name} ${args.join(' ')}: ${r.stdout}${r.stderr}`);
      assert.match(r.stderr, /another aik command is writing to this workspace/, `${name} ${args.join(' ')}`);
    }
  } finally {
    h.child.kill('SIGKILL');
    await h.closed;
  }
});

test('read-only commands never take the lock: status, lint, doctor, cite, findings list, explore status, ingest scan, the --check forms and aik resolve all run while another writer holds it', async () => {
  const { ws, env, base } = setup();
  const h = await holder(ws);
  try {
    const ok = (name, args) => { const r = script(ws, name, args); assert.equal(r.status, 0, `${name} ${args.join(' ')}: ${r.stdout}${r.stderr}`); assert.doesNotMatch(r.stderr, /another aik command/); };
    ok('status', []);
    ok('lint-kb', []);
    ok('doctor', ['--skip-tools']);
    ok('findings', ['list']);
    ok('explore', ['status']);
    ok('ingest', ['scan']);
    ok('build-index', ['--check']);
    ok('sync-status', ['--check']);
    ok('check-stale', []);
    ok('own', ['due', '--by', 'Ada Example']);
    const resolved = aik(['resolve', '--ws', 'team'], { cwd: base, env });
    assert.equal(resolved.status, 0, resolved.stderr);
    assert.equal(aik(['status', '--ws', 'team'], { cwd: base, env }).status, 0);
    // the holder is untouched by all that
    assert.ok(fs.existsSync(lockPath(ws)));
    assert.equal(JSON.parse(readFile(lockPath(ws))).pid, h.pid);
  } finally {
    h.child.kill('SIGKILL');
    await h.closed;
  }
});

test('the lock is released when the command ends: on success, on an error, and on Ctrl-C (SIGINT) or SIGTERM of the holder', async () => {
  const { ws } = setup();
  write(path.join(ws, 'sources/exports/a.md'), '# A\n\ntext\n');
  assert.equal(script(ws, 'ingest', ['markdown', path.join(ws, 'sources/exports/a.md'), '--id', 'a']).status, 0);
  assert.ok(!fs.existsSync(lockPath(ws)), 'released after success');
  const bad = script(ws, 'ingest', ['markdown', path.join(ws, 'sources/exports/missing.md'), '--id', 'b']);
  assert.equal(bad.status, 1);
  assert.ok(!fs.existsSync(lockPath(ws)), 'released after an error');
  for (const sig of ['SIGINT', 'SIGTERM']) {
    const h = await holder(ws);
    assert.ok(fs.existsSync(lockPath(ws)));
    h.child.kill(sig);
    const end = await h.closed;
    assert.equal(end.code, sig === 'SIGINT' ? 130 : 143, `${sig} exits with its conventional status`);
    assert.ok(!fs.existsSync(lockPath(ws)), `released on ${sig}`);
  }
  // a command that is killed outright leaves a lock whose process is gone: the next writer takes it over (next test)
  const next = script(ws, 'ingest', ['folder']);
  assert.equal(next.status, 0, next.stderr);
});

test('a stale lock is taken over with a one-line notice: its process is gone, or it is older than any command runs; a fresh lock from another host is respected', () => {
  const { ws } = setup();
  const dead = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' });
  const deadPid = Number(dead.stdout);
  const put = (info) => write(lockPath(ws), `${JSON.stringify(info)}\n`);
  put({ pid: deadPid, host: os.hostname(), started: new Date().toISOString(), command: 'ingest repo ../api' });
  const a = script(ws, 'ingest', ['folder']);
  assert.equal(a.status, 0, a.stderr);
  assert.match(a.stderr, new RegExp(`note: took over a stale write lock \\(its process \\(pid ${deadPid}\\) is gone\\); it was held by "ingest repo \\.\\./api"\\.`));
  assert.equal(a.stderr.trim().split('\n').filter((l) => /stale write lock/.test(l)).length, 1, 'one line');
  assert.ok(!fs.existsSync(lockPath(ws)));
  // older than the limit, on another host, even with a pid that looks alive
  put({ pid: process.pid, host: 'another-machine.example', started: new Date(Date.now() - STALE_MS - 60000).toISOString(), command: 'sync-sources' });
  const b = script(ws, 'ingest', ['folder']);
  assert.equal(b.status, 0, b.stderr);
  assert.match(b.stderr, /took over a stale write lock \(it was started 3\d minutes ago, longer than any aik command runs\)/);
  // the limit is thirty minutes: 29 minutes old on another host is still respected, 31 is taken over
  assert.equal(STALE_MS, 30 * 60 * 1000);
  put({ pid: 1, host: 'another-machine.example', started: new Date(Date.now() - 29 * 60000).toISOString(), command: 'ingest repo ../api' });
  const young = script(ws, 'ingest', ['folder']);
  assert.equal(young.status, 1);
  assert.match(young.stderr, /started 29 minutes ago/);
  put({ pid: 1, host: 'another-machine.example', started: new Date(Date.now() - 31 * 60000).toISOString(), command: 'ingest repo ../api' });
  assert.equal(script(ws, 'ingest', ['folder']).status, 0);
  // fresh, other host: cannot be checked, so respected
  put({ pid: 1, host: 'another-machine.example', started: new Date().toISOString(), command: 'work new story S-1' });
  const c = script(ws, 'ingest', ['folder']);
  assert.equal(c.status, 1);
  assert.match(c.stderr, /"work new story S-1" \(pid 1 on another-machine\.example, started \d+ seconds? ago/);
  assert.ok(fs.existsSync(lockPath(ws)), 'a lock that is respected is left alone');
  // an unreadable lock file is not a reason to write: it is treated as old, and taken over
  write(lockPath(ws), 'not json');
  const d = script(ws, 'ingest', ['folder']);
  assert.equal(d.status, 0, d.stderr);
  assert.match(d.stderr, /took over a stale write lock/);
});

test('the lock API: re-entrant inside one process, WorkspaceBusy carries the holder, and a script the holder starts passes through', async () => {
  const { ws } = setup();
  const release1 = lockWorkspace(ws, 'first', { notice: () => {} });
  const release2 = lockWorkspace(ws, 'second', { notice: () => {} });
  assert.equal(JSON.parse(readFile(lockPath(ws))).command, 'first');
  release2();
  assert.ok(fs.existsSync(lockPath(ws)), 'still held by the first');
  release1();
  assert.ok(!fs.existsSync(lockPath(ws)));
  // a holder in another process, and this one refused with the holder attached
  const h = await holder(ws, 'explore add');
  try {
    assert.throws(() => lockWorkspace(ws, 'ingest folder'), (e) => e instanceof WorkspaceBusy && e.holder.command === 'explore add' && e.holder.pid === h.pid);
    // a command the holder started inherits its pid in AIK_LOCK_HOLDER and is let through (upgrade runs sync-status and build-index)
    const child = script(ws, 'build-index', [], { AIK_LOCK_HOLDER: String(h.pid) });
    assert.equal(child.status, 0, child.stderr);
    assert.ok(fs.existsSync(lockPath(ws)), 'and it did not release the holder\'s lock');
  } finally {
    h.child.kill('SIGKILL');
    await h.closed;
  }
});

test('the lock file is kept out of git: new workspaces list it in .gitignore, an older workspace gets a local exclude, and upgrade runs with the lock and leaves .git alone', () => {
  const { ws } = setup();
  assert.match(readFile(path.join(ws, '.gitignore')), /^\.aik\/write\.lock$/m);
  const git = (...a) => spawnSync('git', ['-C', ws, ...a], { encoding: 'utf8' });
  assert.equal(git('check-ignore', '-q', LOCK_FILE).status, 0);
  // a workspace from before this release: .gitignore does not know the file
  fs.writeFileSync(path.join(ws, '.gitignore'), readFile(path.join(ws, '.gitignore')).replace(/^\.aik\/write\.lock\n/m, ''));
  assert.equal(git('check-ignore', '-q', LOCK_FILE).status, 1);
  write(path.join(ws, 'sources/exports/a.md'), '# A\n\ntext\n');
  const r = script(ws, 'ingest', ['markdown', path.join(ws, 'sources/exports/a.md'), '--id', 'a']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(git('check-ignore', '-q', LOCK_FILE).status, 0, 'this clone now ignores it');
  assert.match(readFile(path.join(ws, '.git/info/exclude')), /\/\.aik\/write\.lock/);
  assert.equal(git('status', '--porcelain', '--', LOCK_FILE).stdout, '');
  // the AGENTS.md every workspace carries, and the two skills, tell an agent what a refusal means
  const agents = readFile(path.join(ROOT, 'engine/AGENTS.md'));
  assert.match(agents, /\*\*One writer at a time\.\*\* Before writing, check whether another agent is working in this workspace/);
  for (const skill of ['aik-onboard', 'aik-ingest']) assert.match(readFile(path.join(ROOT, `engine/skills/${skill}/SKILL.md`)), /another aik command is writing to this workspace[^\n]*stop and tell the person, do not retry/i, skill);
});
