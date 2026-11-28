// `aik ingest repo <repo> [<repo> ...]`: several code repositories in one command, ids from the repository names, URLs cloned into a
// machine-local folder under the aik home. Only local git repositories are used: paths, and file:// URLs of bare repositories under a
// temp folder. No real remote is cloned or fetched. HOME and AIK_HOME are throwaway.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp, write, aik, readFile, ROOT, initWorkspaceCopy } from './helpers.mjs';
import { aikVerb } from './helpers-verb.mjs';
import { isRepoUrl, repoIdFromInput, repoKey, cloneDir } from '../engine/scripts/lib/repo-ingest.mjs';
import { parse } from '../engine/scripts/lib/yaml-lite.mjs';

const g = (cwd, ...args) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};

/** A small repository with one commit, at <parent>/<name>. */
function makeRepo(parent, name, extra = {}) {
  const dir = path.join(parent, name);
  fs.mkdirSync(dir, { recursive: true });
  g(dir, 'init', '-q');
  write(path.join(dir, 'README.md'), `# ${name}\n`);
  for (const [f, t] of Object.entries(extra)) write(path.join(dir, f), t);
  g(dir, 'add', '-A');
  g(dir, 'commit', '-q', '-m', `first commit of ${name}`);
  return dir;
}

/** A bare copy of `repo`, standing in for a remote: returns its file:// URL. */
function makeRemote(repo, bareName) {
  const bare = path.join(tmp('bare-'), bareName);
  g(path.dirname(bare), 'clone', '-q', '--bare', repo, bare);
  return `file://${bare}`;
}

function setup() {
  const base = tmp('repo-ingest-');
  const ah = path.join(base, 'aik-home');
  const env = { AIK_HOME: ah, HOME: path.join(base, 'home') };
  const wsDir = path.join(base, 'team-aik');
  const r = initWorkspaceCopy('team-aik', wsDir, ['--team', 'Team', '--no-git'], { env });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const ws = fs.realpathSync(wsDir);
  const code = path.join(base, 'code');
  fs.mkdirSync(code);
  const ingest = (args, opts = {}) => aikVerb('ingest', args, { cwd: ws, env, ...opts });
  const manifest = () => parse(readFile(path.join(ws, 'sources/manifest.yaml'))).sources ?? [];
  const local = () => parse(readFile(path.join(ws, '.aik/local.yaml')));
  return { base, ah, env, ws, code, ingest, manifest, local };
}

test('ids come from the repository name: .git stripped, lowercased, reduced to the id characters; every URL form and a path', () => {
  assert.equal(repoIdFromInput('git@github.com:Acme/Pebble_API.git'), 'pebble-api', 'scp-style');
  assert.equal(repoIdFromInput('git@host.example:name.git'), 'name', 'scp-style without an organisation');
  assert.equal(repoIdFromInput('https://github.com/acme/Pebble-Web.git'), 'pebble-web');
  assert.equal(repoIdFromInput('https://github.com/acme/pebble-web/'), 'pebble-web', 'trailing slash');
  assert.equal(repoIdFromInput('ssh://git@host.example:2222/acme/ledger.git'), 'ledger');
  assert.equal(repoIdFromInput('file:///tmp/remotes/Core.Lib.git'), 'core-lib');
  assert.equal(repoIdFromInput('~/code/socket.io'), 'socket-io', 'a dot in the name is not an extension');
  assert.equal(repoIdFromInput('/work/My Repo/'), 'my-repo');
  assert.equal(repoIdFromInput(`/work/${'x'.repeat(80)}`).length, 63);
  assert.throws(() => repoIdFromInput('/work/___'), /cannot make an id from/);
  assert.throws(() => repoIdFromInput('https://host.example/.git'), /cannot make an id from/);
});

test('what counts as a URL: https, ssh, scp-style and file://, never a path that exists or an option', () => {
  for (const u of ['https://github.com/a/b.git', 'ssh://git@h.example/a/b.git', 'git@github.com:a/b.git', 'deploy@h.example:a/b', 'file:///tmp/x.git']) assert.ok(isRepoUrl(u), u);
  for (const u of ['./b', '/tmp/b', 'C:/b', '--upload-pack=x', 'http://insecure.example/a/b', 'ext::sh -c x', 'name']) assert.ok(!isRepoUrl(u), u);
  const dir = tmp('scp-like-');
  const odd = path.join(dir, 'a@b:c');
  fs.mkdirSync(odd);
  assert.ok(!isRepoUrl(odd), 'an absolute path is a path');
  assert.ok(!isRepoUrl('git@h.example:a/b', () => true), 'something on disk with that exact name is a path');
  assert.equal(repoKey('git@GitHub.com:Acme/Pebble.git'), repoKey('https://github.com/acme/pebble'), 'the ssh and https forms of one repository are one');
  assert.equal(repoKey('https://tok@github.com/acme/pebble.git'), 'github.com/acme/pebble', 'credentials never take part');
  assert.notEqual(repoKey('https://github.com/acme/a'), repoKey('https://github.com/acme/b'));
  assert.equal(cloneDir('Team-AIK', 'api', { AIK_HOME: '/tmp/ah' }), '/tmp/ah/repos/team-aik/api');
});

test('several local clones: one line each, ids from their names, the clone paths kept on this machine only, exit 0', () => {
  const t = setup();
  makeRepo(t.code, 'pebble-api');
  makeRepo(t.code, 'Pebble_Web');
  const r = t.ingest(['repo', path.join(t.code, 'pebble-api'), path.join(t.code, 'Pebble_Web')]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /pebble-api: ingested as pebble-api at [0-9a-f]{7}/);
  assert.match(r.stdout, /Pebble_Web: ingested as pebble-web at [0-9a-f]{7}/);
  assert.match(r.stdout, /2 ingested, 0 already registered, 0 failed\./);
  assert.deepEqual(t.manifest().map((s) => s.id), ['pebble-api', 'pebble-web']);
  const loc = t.local().repo_paths;
  assert.equal(loc['pebble-api'], fs.realpathSync(path.join(t.code, 'pebble-api')));
  assert.equal(loc['pebble-web'], fs.realpathSync(path.join(t.code, 'Pebble_Web')));
  assert.ok(fs.existsSync(path.join(t.ws, 'sources/normalized/pebble-web.md')));
  assert.ok(!readFile(path.join(t.ws, 'sources/manifest.yaml')).includes(t.base), 'no machine path in the committed manifest');
});

test('git URLs are cloned under the aik home, never into the workspace; the manifest records the remote, .aik/local.yaml the clone; no credential anywhere', () => {
  const t = setup();
  const a = makeRepo(t.code, 'ledger');
  const b = makeRepo(t.code, 'Billing.Service');
  const urlA = makeRemote(a, 'ledger.git');
  const urlB = makeRemote(b, 'Billing.Service.git');
  const r = t.ingest(['repo', urlA, urlB]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const clones = { ledger: path.join(t.ah, 'repos', 'team-aik', 'ledger'), 'billing-service': path.join(t.ah, 'repos', 'team-aik', 'billing-service') };
  assert.match(r.stdout, new RegExp(`ingested as ledger at [0-9a-f]{7} \\(cloned at ${clones.ledger.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)`));
  for (const dir of Object.values(clones)) assert.ok(fs.existsSync(path.join(dir, '.git')), `${dir} is a clone`);
  const entries = Object.fromEntries(t.manifest().map((s) => [s.id, s]));
  assert.equal(entries.ledger.location, urlA);
  assert.equal(entries.ledger.commit, g(clones.ledger, 'rev-parse', 'HEAD'));
  assert.equal(t.local().repo_paths.ledger, fs.realpathSync(clones.ledger));
  assert.equal(t.local().repo_paths['billing-service'], fs.realpathSync(clones['billing-service']));
  // outside the workspace, and the machine-local file is not committed
  assert.ok(!fs.readdirSync(t.ws, { recursive: true }).some((f) => /(^|[\\/])(ledger|billing-service)[\\/]\.git/.test(String(f))), 'no clone inside the workspace');
  g(t.ws, 'init', '-q');
  assert.equal(g(t.ws, 'check-ignore', '.aik/local.yaml'), '.aik/local.yaml');
  g(t.ws, 'add', '-A');
  const staged = g(t.ws, 'diff', '--cached', '--name-only');
  assert.ok(!staged.includes('.aik/local.yaml'));
  assert.ok(!fs.readFileSync(path.join(t.ws, 'sources/manifest.yaml'), 'utf8').includes(t.ah));
  assert.ok(!fs.readFileSync(path.join(clones.ledger, '.git/config'), 'utf8').match(/@[^\s]*:|password|token/i), 'no credential in the clone\'s config');
});

test('paths and URLs mixed in one command', () => {
  const t = setup();
  makeRepo(t.code, 'alpha');
  const beta = makeRepo(t.code, 'beta');
  const r = t.ingest(['repo', path.join(t.code, 'alpha'), makeRemote(beta, 'beta.git')]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.deepEqual(t.manifest().map((s) => s.id), ['alpha', 'beta']);
  assert.match(r.stdout, /ingested as alpha at [0-9a-f]{7}\n/);
  assert.match(r.stdout, /ingested as beta at [0-9a-f]{7} \(cloned at /);
});

test('--id names exactly one repository; with several it is an error and nothing is registered', () => {
  const t = setup();
  makeRepo(t.code, 'one');
  makeRepo(t.code, 'two');
  const both = [path.join(t.code, 'one'), path.join(t.code, 'two')];
  const r = t.ingest(['repo', ...both, '--id', 'x']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /--id names one repository: with several, leave it out/);
  assert.deepEqual(t.manifest(), []);
  const ok = t.ingest(['repo', both[0], '--id', 'main-service']);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /ingested as main-service/);
  assert.deepEqual(t.manifest().map((s) => s.id), ['main-service']);
});

test('two repos in one command that get the same id both fail with the hint; the others are still ingested; exit 1', () => {
  const t = setup();
  makeRepo(path.join(t.code, 'x'), 'api');
  makeRepo(path.join(t.code, 'y'), 'api');
  makeRepo(t.code, 'web');
  const r = t.ingest(['repo', path.join(t.code, 'x', 'api'), path.join(t.code, 'web'), path.join(t.code, 'y', 'api')]);
  assert.equal(r.status, 1);
  assert.equal((r.stdout.match(/failed, another repository in this command also gets the id "api"; run them one at a time with --id <id>/g) ?? []).length, 2);
  assert.match(r.stdout, /ingested as web/);
  assert.match(r.stdout, /1 ingested, 0 already registered, 2 failed\./);
  assert.deepEqual(t.manifest().map((s) => s.id), ['web']);
  // singly, with --id, each works
  assert.equal(t.ingest(['repo', path.join(t.code, 'x', 'api'), '--id', 'api-x']).status, 0);
  assert.equal(t.ingest(['repo', path.join(t.code, 'y', 'api'), '--id', 'api-y']).status, 0);
});

test('a generated id used by a DIFFERENT source fails that repo and leaves the existing source as it was', () => {
  const t = setup();
  makeRepo(path.join(t.code, 'x'), 'api');
  makeRepo(path.join(t.code, 'y'), 'api');
  makeRepo(t.code, 'web');
  assert.equal(t.ingest(['repo', path.join(t.code, 'x', 'api')]).status, 0);
  const before = readFile(path.join(t.ws, 'sources/normalized/api.md'));
  const manifestBefore = readFile(path.join(t.ws, 'sources/manifest.yaml'));
  const r = t.ingest(['repo', path.join(t.code, 'y', 'api'), path.join(t.code, 'web')]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /y\/api: failed, the id "api" is already used by a different source \(repo, \(local only\) api\); run this one singly with --id <other id>/);
  assert.match(r.stdout, /web: ingested as web/);
  assert.equal(readFile(path.join(t.ws, 'sources/normalized/api.md')), before, 'the existing snapshot is untouched');
  assert.notEqual(readFile(path.join(t.ws, 'sources/manifest.yaml')), manifestBefore);
  assert.equal(t.manifest().find((s) => s.id === 'api').commit, g(path.join(t.code, 'x', 'api'), 'rev-parse', 'HEAD'));
  // a source of another type under that id is also a different source
  write(path.join(t.ws, 'sources/exports/web2.md'), '# a document\n');
  assert.equal(t.ingest(['markdown', 'sources/exports/web2.md', '--id', 'docs']).status, 0);
  makeRepo(t.code, 'docs');
  const r2 = t.ingest(['repo', path.join(t.code, 'docs')]);
  assert.equal(r2.status, 1);
  assert.match(r2.stdout, /the id "docs" is already used by a different source \(markdown,/);
});

test('the same repository again: what re-ingesting an existing source does today; an unchanged commit writes nothing, a new commit refreshes the snapshot; the https and ssh forms are one repository', () => {
  const t = setup();
  const url = makeRemote(makeRepo(t.code, 'ledger'), 'ledger.git');
  const local = makeRepo(t.code, 'local-lib');
  // a clone already on this machine for an scp-style remote, so nothing is fetched
  const dest = path.join(t.ah, 'repos', 'team-aik', 'pebble');
  makeRepo(path.dirname(dest), 'pebble');
  g(dest, 'remote', 'add', 'origin', 'git@github.com:Acme/Pebble.git');
  assert.equal(t.ingest(['repo', url, local, 'git@github.com:Acme/Pebble.git']).status, 0);
  const snap = { ledger: readFile(path.join(t.ws, 'sources/normalized/ledger.md')), manifest: readFile(path.join(t.ws, 'sources/manifest.yaml')) };
  const second = t.ingest(['repo', url, local, 'git@github.com:Acme/Pebble.git']);
  assert.equal(second.status, 0, second.stderr + second.stdout);
  assert.match(second.stdout, /ledger.git: already registered as ledger; unchanged at [0-9a-f]{7} \(clone kept at /);
  assert.match(second.stdout, /local-lib: already registered as local-lib; unchanged at /);
  assert.match(second.stdout, /0 ingested, 3 already registered, 0 failed\./);
  assert.equal(readFile(path.join(t.ws, 'sources/normalized/ledger.md')), snap.ledger);
  assert.equal(readFile(path.join(t.ws, 'sources/manifest.yaml')), snap.manifest);
  // the https form of the same remote is the same repository (no collision, and the clone that is there is reused)
  const https = t.ingest(['repo', 'https://github.com/acme/pebble.git']);
  assert.equal(https.status, 0, https.stderr + https.stdout);
  assert.match(https.stdout, /already registered as pebble; unchanged/);
  // a new commit in the clone is picked up by the next run, as for any re-ingest (the snapshot pages cite is replaced)
  write(path.join(local, 'new.txt'), 'x\n');
  g(local, 'add', '-A');
  g(local, 'commit', '-q', '-m', 'second');
  const third = t.ingest(['repo', local]);
  assert.match(third.stdout, /local-lib: already registered as local-lib; refreshed at /);
  assert.equal(t.manifest().find((s) => s.id === 'local-lib').commit, g(local, 'rev-parse', 'HEAD'));
});

test('one failing repo does not stop the others: the reason is on its line, exit 1, no half-made clone left behind', () => {
  const t = setup();
  makeRepo(t.code, 'good');
  const missing = path.join(t.code, 'nope');
  const notGit = path.join(t.code, 'plain');
  write(path.join(notGit, 'f.txt'), 'x\n');
  const badUrl = `file://${path.join(t.base, 'no-such-remote.git')}`;
  const r = t.ingest(['repo', missing, path.join(t.code, 'good'), notGit, badUrl, 'https://user:secret@example.invalid/a/b.git']);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /nope: failed, .*nope is not a folder/);
  assert.match(r.stdout, /good: ingested as good/);
  assert.match(r.stdout, /plain: failed, .* is not inside a git repository/);
  assert.match(r.stdout, /no-such-remote\.git: failed, git clone --quiet failed: .*(does not exist|not a git repository|does not appear)/i);
  assert.match(r.stdout, /b\.git: failed, the URL carries a user name, password or token; aik never stores one/);
  assert.ok(!r.stdout.includes('secret') && !r.stderr.includes('secret'), 'the password is never printed');
  assert.match(r.stdout, /1 ingested, 0 already registered, 4 failed\./);
  assert.deepEqual(t.manifest().map((s) => s.id), ['good']);
  assert.ok(!fs.existsSync(path.join(t.ah, 'repos', 'team-aik', 'no-such-remote')), 'a failed clone leaves nothing behind');
  assert.ok(!fs.existsSync(path.join(t.ah, 'repos', 'team-aik', 'b')), 'a refused URL is never cloned');
});

test('a clone folder that holds a different repository is not reused', () => {
  const t = setup();
  const a = makeRepo(t.code, 'core');
  const other = makeRepo(path.join(t.base, 'elsewhere'), 'core');
  const dest = path.join(t.ah, 'repos', 'team-aik', 'core');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  g(path.dirname(dest), 'clone', '-q', other, dest);
  const r = t.ingest(['repo', makeRemote(a, 'core.git')]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /already holds a different repository/);
  assert.deepEqual(t.manifest(), []);
});

test('from another folder with --ws, and a scp-style URL is not mistaken for a workspace token or option', () => {
  const t = setup();
  const elsewhere = path.join(t.base, 'umbrella');
  fs.mkdirSync(elsewhere);
  makeRepo(t.code, 'alpha');
  // a clone that is already on this machine for an scp-style remote: nothing is fetched, and git@host:... reaches the script intact
  const dest = path.join(t.ah, 'repos', 'team-aik', 'pebble');
  makeRepo(path.dirname(dest), 'pebble');
  g(dest, 'remote', 'add', 'origin', 'git@example.invalid:Acme/Pebble.git');
  const r = aik(['ingest', 'repo', path.join(t.code, 'alpha'), 'git@example.invalid:Acme/Pebble.git', '--ws', 'team'], { cwd: elsewhere, env: t.env });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /ingested as alpha/);
  assert.match(r.stdout, /Pebble\.git: ingested as pebble at [0-9a-f]{7} \(clone kept at /);
  assert.deepEqual(t.manifest().map((s) => s.id), ['alpha', 'pebble']);
  assert.equal(t.manifest().find((s) => s.id === 'pebble').location, 'git@example.invalid:Acme/Pebble.git');
  // AIK_WORKSPACE works the same way
  makeRepo(t.code, 'beta');
  const e = aik(['ingest', 'repo', path.join(t.code, 'beta')], { cwd: elsewhere, env: { ...t.env, AIK_WORKSPACE: 'team' } });
  assert.equal(e.status, 0, e.stderr + e.stdout);
  assert.deepEqual(t.manifest().map((s) => s.id), ['alpha', 'beta', 'pebble']);
});

test('the other ingest kinds already take an optional id (folder takes none); repo ingest with --url keeps its two forms', () => {
  const t = setup();
  write(path.join(t.ws, 'sources/exports/design-notes.md'), '# Design\n\nA note.\n');
  const r = t.ingest(['markdown', 'sources/exports/design-notes.md']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Registered source "design-notes"/);
  const repo = makeRepo(t.code, 'solo');
  const two = t.ingest(['repo', repo, makeRepo(t.code, 'duo'), '--url', 'https://example.invalid/a/b.git']);
  assert.equal(two.status, 1);
  assert.match(two.stderr, /--url names one remote: give one repo with it/);
  const one = t.ingest(['repo', repo, '--url', 'https://example.invalid/acme/solo.git']);
  assert.equal(one.status, 0, one.stderr);
  assert.equal(t.manifest().find((s) => s.id === 'solo').location, 'https://example.invalid/acme/solo.git');
});

test('the ingest and onboard skills hand several repositories to ONE command, and the front door and routers keep git addresses out of the workspace token', () => {
  const ingest = readFile(path.join(ROOT, 'engine/skills/aik-ingest/SKILL.md'));
  assert.match(ingest, /node scripts\/ingest\.mjs repo ~\/code\/pebble-api https:\/\/github\.com\/acme\/pebble-web\.git git@github\.com:acme\/ledger\.git/);
  assert.match(ingest, /are \*\*one\*\* command/);
  assert.match(ingest, /`--id` is only for one repository/);
  assert.match(ingest, /If the person gave nothing, ask what to bring in, and for code ask for the paths or URLs of every repository/);
  assert.match(ingest, /skip step 5 for it/, 'the spot-check rules for other kinds are kept');
  const onboard = readFile(path.join(ROOT, 'engine/skills/aik-onboard/SKILL.md'));
  assert.match(onboard, /Other code repositories\*\*[\s\S]*every\*\* code repository of the team/);
  assert.match(onboard, /single\*\* `node scripts\/ingest\.mjs repo <repo> <repo> \.\.\.` call/);
  assert.doesNotMatch(onboard + ingest, /ingest\.mjs repo [^\n]*--id [^\n]*(\.\.\/|~\/)[^\n]*(\.\.\/|~\/)/);
  const door = readFile(path.join(ROOT, 'global/skills/aik/SKILL.md'));
  assert.match(door, /Everything else is the request, untouched: a git or web address \(`git@github\.com:org\/name\.git`\)/);
});
