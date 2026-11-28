// Defects found by a live check of the released 0.11.0: the onboard path "sources first", the workspace token in chat, name matching,
// what ingest leaves to the agent (CHANGELOG line, secret scan, author names), page counts that disagree, and a warning repeated
// on every `aik status`. Throwaway HOME and aik home; only local git repositories.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, tmp, write, aik, readFile, copyDemo, node, initWorkspaceCopy } from './helpers.mjs';
import { aikVerb } from './helpers-verb.mjs';
import { renderRouter, skillVerbs } from '../src/globalskills.mjs';
import { matchName } from '../src/resolve.mjs';
import { noteUnreleased } from '../engine/scripts/lib/changelog.mjs';

const g = (cwd, ...args) => {
  const r = spawnSync('git', ['-c', 'user.name=Grace Hopper', '-c', 'user.email=grace@example.invalid', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};

function setup() {
  const base = tmp('live-check-');
  const env = { AIK_HOME: path.join(base, 'aik-home'), HOME: path.join(base, 'home') };
  const wsDir = path.join(base, 'team-aik');
  const r = initWorkspaceCopy('team-aik', wsDir, ['--team', 'Team', '--no-git'], { env });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const ws = fs.realpathSync(wsDir);
  return { base, env, ws, ingest: (args) => aikVerb('ingest', args, { cwd: ws, env }), changelog: () => readFile(path.join(ws, 'CHANGELOG.md')) };
}

function repoWith(parent, name, subject = 'first commit') {
  const dir = path.join(parent, name);
  fs.mkdirSync(dir, { recursive: true });
  g(dir, 'init', '-q');
  write(path.join(dir, 'README.md'), `# ${name}\n`);
  g(dir, 'add', '-A');
  g(dir, 'commit', '-q', '-m', subject);
  return dir;
}

// ---- 1. onboard: sources first ---------------------------------------------------------------------------------------------

test('onboard Step 0 has a case for "sources registered, every page still a placeholder", and the intake asks once whether the registered repositories are all of them', () => {
  const t = readFile(path.join(ROOT, 'engine/skills/aik-onboard/SKILL.md'));
  const step0 = t.slice(t.indexOf('## Step 0'), t.indexOf('3. Check the tools'));
  assert.match(step0, /\*\*Empty knowledge base\*\*: every page under `kb\/` has `status: placeholder`, and the manifest has no sources/);
  assert.match(step0, /\*\*Sources registered, every page still a placeholder\*\*: the normal path when sources were ingested first \(`aik status` recommends it\)\. Treat it as an empty knowledge base whose sources are already registered: do not ingest them again[^\n]*go to the intake, then inventory and coverage \(below\), then Stage 1/);
  assert.match(step0, /\*\*Knowledge base has content\*\*/);
  const intake = t.slice(t.indexOf('## Intake'), t.indexOf('## Inventory and coverage'));
  assert.match(intake, /When the manifest already lists code repositories, name them and ask once whether that is \*\*every\*\* code repository the team has: offer "these are all for now" and "I will add more"; for "I will add more", take one pasted list \(paths or URLs\) for a \*\*single\*\* `node scripts\/ingest\.mjs repo <repo> <repo> \.\.\.` call/);
});

// ---- 2 and 3. the workspace token in chat, and how a name matches -----------------------------------------------------------

test('every router and the /aik front door carry the same token rule: only the first word names a workspace, bare names only, everything else untouched', () => {
  const door = readFile(path.join(ROOT, 'global/skills/aik/SKILL.md'));
  assert.match(door, /Only the first word of the input can name a workspace \(`@pebble`, `pebble:`, or `--ws pebble` as the first two words\), and only as a bare name of letters, digits, `-` and `_`/);
  assert.match(door, /Everything else is the request, untouched: a git or web address \(`git@github\.com:org\/name\.git`\), a Cursor mention such as `@api-gateway\/README\.md`, an opening word like `Note:`/);
  for (const verb of skillVerbs()) {
    const t = renderRouter(verb);
    assert.match(t, /Only its \*\*first word\*\* can name a workspace, and only as `@pebble`, `@pebble-aik`, `pebble:` or `--ws pebble` \(the name after `--ws` is the second word\)\. The name is bare: letters, digits, `-` and `_`, with no `\/`, `\.` or `@` inside\./, verb);
    assert.match(t, /Everything else is the request and goes on untouched: a later `@word`, a git or web address \(`git@github\.com:org\/name\.git`, `https:\/\/github\.com\/org\/name`\), a Cursor mention of a file or folder such as `@api-gateway\/README\.md`, and a first word like `Note:`/, verb);
    assert.match(t, /when that path is a workspace's own folder, it names that workspace \(`--ws <that path>`\); when it is a file or folder inside one, it is not a name but a place \(`--from <that path>` below\)/, verb);
    assert.doesNotMatch(t, /wherever it stands|`--ws pebble` anywhere/, verb);
  }
});

test('how a name matches a workspace: registered name, short name (suffix stripped), or team; whole, any case; never a prefix; ambiguity is reported', () => {
  const pool = [
    { name: 'pebble-aik', team: 'Pebble Pizza', path: '/w/pebble-aik' },
    { name: 'ledger-aik', team: 'Ledger', path: '/w/ledger-aik' },
    { name: 'ledger-two-aik', team: 'Ledger', path: '/w/ledger-two-aik' },
  ];
  const ids = (raw) => matchName(raw, pool).map((w) => w.name);
  assert.deepEqual(ids('pebble-aik'), ['pebble-aik'], 'the registered name');
  assert.deepEqual(ids('pebble'), ['pebble-aik'], 'the name without -aik');
  assert.deepEqual(ids('Pebble Pizza'), ['pebble-aik'], 'the team name');
  assert.deepEqual(ids('PEBBLE'), ['pebble-aik'], 'any case');
  assert.deepEqual(ids('@pebble'), ['pebble-aik'], 'a leading @ is the chat form');
  assert.deepEqual(ids('pebble:'), ['pebble-aik'], 'a trailing colon is the chat form');
  assert.deepEqual(ids('peb'), [], 'no prefix matching');
  assert.deepEqual(ids('pebble-ai'), [], 'no prefix matching of the full name either');
  assert.deepEqual(ids('ledger'), ['ledger-aik', 'ledger-two-aik'], 'a team shared by two workspaces is ambiguous, never guessed');
  assert.deepEqual(ids('ledger-two'), ['ledger-two-aik']);
  assert.deepEqual(ids('/w/pebble-aik'), ['pebble-aik'], 'the folder of a workspace');
  assert.deepEqual(ids('/w/pebble-aik/README.md'), [], 'a file inside a workspace is a place, not a name');
});

test('the matching rule is stated in the router, in `aik help`, in `aik resolve --help` and in docs/reference.md, and `peb` really matches nothing from the command line', () => {
  assert.match(renderRouter('ask'), /the whole name, in any case, never a prefix \(`pebble` and `pebble-aik` match `pebble-aik`; `peb` matches nothing\)/);
  const help = aik(['help']).stdout;
  assert.match(help, /<name> = workspace name, short name \(-aik\/-workspace\/-kb\/-knowledge\), or team: whole, any case/);
  const lines = help.trimEnd().split('\n');
  assert.ok(lines.length <= 35 && Math.max(...lines.map((l) => l.length)) <= 100, 'the help screen cap holds');
  const r = aik(['resolve', '--help']);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /matches a registered workspace by its name, that name\nwithout suffix -aik, -workspace, -kb, or -knowledge, or its team name: the whole name, in any case\. There is no prefix matching/);
  assert.match(readFile(path.join(ROOT, 'docs/reference.md')), /\*\*There is no prefix matching\*\* \(`pebble` matches `pebble-aik`, `peb` matches nothing/);
  const t = setup();
  const miss = aik(['resolve', '--ws', 'tea'], { cwd: t.base, env: t.env });
  assert.equal(miss.status, 4);
  const hit = aik(['resolve', '--ws', 'team', '--json'], { cwd: t.base, env: t.env });
  assert.equal(hit.status, 0, hit.stderr);
  assert.equal(JSON.parse(hit.stdout).workspace.name, 'team-aik');
});

// ---- 4a. the CHANGELOG line ----------------------------------------------------------------------------------------------

test('ingest writes its own line under "## Unreleased", in the CHANGELOG\'s style, once; a refresh says so with the commit; a repeat adds nothing', () => {
  const t = setup();
  const code = path.join(t.base, 'code');
  const api = repoWith(code, 'pebble-api');
  assert.equal(t.ingest(['repo', api]).status, 0);
  const section = (text) => /## Unreleased\n([\s\S]*?)\n## /.exec(text)[1].trim().split('\n').filter(Boolean);
  assert.deepEqual(section(t.changelog()), ['- Added source pebble-api (repo)']);
  // the same ingest again: nothing new, nothing rewritten
  const once = t.changelog();
  assert.equal(t.ingest(['repo', api]).status, 0);
  assert.equal(t.changelog(), once);
  // a new commit: a refresh line with the short commit, once
  write(path.join(api, 'x.txt'), 'x\n');
  g(api, 'add', '-A');
  g(api, 'commit', '-q', '-m', 'second');
  assert.equal(t.ingest(['repo', api]).status, 0);
  assert.equal(t.ingest(['repo', api]).status, 0);
  const head = g(api, 'rev-parse', '--short=7', 'HEAD');
  assert.deepEqual(section(t.changelog()), ['- Added source pebble-api (repo)', `- Refreshed source pebble-api (repo) at ${head}`]);
  // files: one line per new file, none on a repeat
  write(path.join(t.ws, 'sources/exports/ordering.md'), '# Ordering\n\nText.\n');
  assert.equal(t.ingest(['folder']).status, 0);
  const afterFolder = t.changelog();
  assert.match(afterFolder, /- Added source ordering \(markdown\)/);
  assert.equal(t.ingest(['folder']).status, 0);
  assert.equal(t.changelog(), afterFolder);
  assert.equal((afterFolder.match(/Added source ordering/g) ?? []).length, 1);
  // the older entries below it are untouched
  assert.match(afterFolder, /## \d{4}-\d{2}-\d{2} - workspace created/);
  // the skill no longer asks the agent to write it
  const skill = readFile(path.join(ROOT, 'engine/skills/aik-ingest/SKILL.md'));
  assert.doesNotMatch(skill, /Add a line under `## Unreleased`/);
  assert.match(skill, /Do not edit `CHANGELOG\.md` for the source: ingest already added its `Added source <id> \(<type>\)`/);
});

test('the CHANGELOG helper creates the Unreleased heading when a workspace has none, keeps other lines, and leaves a workspace without a CHANGELOG alone', () => {
  const dir = tmp('changelog-');
  assert.equal(noteUnreleased(dir, 'Added source a (repo)'), false, 'no CHANGELOG.md: nothing written');
  write(path.join(dir, 'CHANGELOG.md'), '# Changelog\n\nIntro.\n\n## 2026-11-01 - refresh\n\n- Old entry\n');
  assert.equal(noteUnreleased(dir, 'Added source a (repo)'), true);
  assert.equal(noteUnreleased(dir, 'Added source a (repo)'), false);
  assert.equal(noteUnreleased(dir, 'Added source b (pdf)'), true);
  assert.equal(readFile(path.join(dir, 'CHANGELOG.md')), '# Changelog\n\nIntro.\n\n## Unreleased\n\n- Added source a (repo)\n- Added source b (pdf)\n\n## 2026-11-01 - refresh\n\n- Old entry\n');
});

// ---- 4b. the secret scan ---------------------------------------------------------------------------------------------------

test('`aik ingest scan` reports file:line and the kind of a secret-shaped string, never the value, exits 1 on a hit, 0 when clean, and reuses lint-kb\'s patterns', () => {
  const t = setup();
  const code = path.join(t.base, 'code');
  assert.equal(t.ingest(['repo', repoWith(code, 'clean-repo')]).status, 0);
  const clean = t.ingest(['scan']);
  assert.equal(clean.status, 0, clean.stderr + clean.stdout);
  assert.match(clean.stdout, /Nothing found in 1 normalized source file\(s\): no secret-shaped strings, e-mail addresses or phone numbers\. This looks for common shapes only: read the files too\./);
  // a repository whose commit subject holds a token ends up in its snapshot
  const token = `ghp_${'a1B2c3D4e5'.repeat(4)}`;
  const leaky = repoWith(code, 'leaky-repo', `deploy with ${token}`);
  assert.equal(t.ingest(['repo', leaky]).status, 0);
  const snap = readFile(path.join(t.ws, 'sources/normalized/leaky-repo.md'));
  const line = snap.split('\n').findIndex((l) => l.includes(token)) + 1;
  assert.ok(line > 0);
  const hit = t.ingest(['scan', 'leaky-repo']);
  assert.equal(hit.status, 1);
  assert.match(hit.stdout, new RegExp(`^sources/normalized/leaky-repo\\.md:${line} {2}GitHub token$`, 'm'));
  assert.ok(!hit.stdout.includes(token) && !hit.stderr.includes(token), 'the value is never printed');
  assert.match(hit.stdout, /1 finding\(s\) in 1 file\(s\) \(values not shown\): 1 secret-shaped, 0 personal data\./);
  assert.equal(t.ingest(['scan', 'clean-repo']).status, 0, 'one id at a time');
  assert.equal(t.ingest(['scan']).status, 1, 'every source when none is named');
  const unknown = t.ingest(['scan', 'nope']);
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /No source "nope" in sources\/manifest\.yaml/);
  // one list of patterns, shared
  assert.match(readFile(path.join(ROOT, 'engine/scripts/lib/source-scan.mjs')), /import \{ SECRET_PATTERNS \} from '\.\/secrets\.mjs'/);
  assert.doesNotMatch(readFile(path.join(ROOT, 'engine/scripts/lib/source-scan.mjs')), /AKIA|ghp_|BEGIN/);
  const skill = readFile(path.join(ROOT, 'engine/skills/aik-ingest/SKILL.md'));
  assert.match(skill, /\*\*Run `node scripts\/ingest\.mjs scan <id> \.\.\.`\*\*/);
  assert.match(skill, /\*\*A hit is reported to the person, who decides\*\*[^\n]*never edit a normalized file yourself/);
});

// ---- 4c. no author names in a repository snapshot -------------------------------------------------------------------------

test('a repository snapshot keeps hash, date and subject of the recent commits and leaves out the authors', () => {
  const t = setup();
  const repo = repoWith(path.join(t.base, 'code'), 'api', 'fix: retry the charge once');
  assert.equal(t.ingest(['repo', repo]).status, 0);
  const snap = readFile(path.join(t.ws, 'sources/normalized/api.md'));
  const short = g(repo, 'rev-parse', '--short', 'HEAD');
  assert.match(snap, new RegExp(`- ${short} \\d{4}-\\d{2}-\\d{2}: fix: retry the charge once`));
  assert.doesNotMatch(snap, /Grace Hopper|grace@example/);
  assert.match(snap, /author names are left out \(personal data\)/);
  assert.match(readFile(path.join(ROOT, 'docs/sources.md')), /\*\*Author names are left out\*\*/);
});

// ---- 5. one count of pages ---------------------------------------------------------------------------------------------------

test('status, lint-kb and kb/index.md count the same pages, and each names the generated one', () => {
  const ws = copyDemo();
  const env = { AIK_HOME: tmp('ah-') };
  const status = aik(['status', '--ws', ws], { env }).stdout;
  const m = /Pages\s+(\d+) written, (\d+) still placeholders, (\d+) generated;/.exec(status);
  assert.ok(m, status);
  const [written, placeholders, generated] = m.slice(1).map(Number);
  assert.equal(generated, 1, 'kb/doc-vs-code.md is generated from findings/');
  const lint = node([path.join(ws, 'scripts/lint-kb.mjs'), '--workspace', ws]).stdout;
  const l = /lint-kb: (\d+) page\(s\) checked \((\d+) generated\)/.exec(lint);
  assert.ok(l, lint);
  assert.equal(Number(l[1]), written + placeholders + generated, 'lint counts every page, generated ones named');
  assert.equal(Number(l[2]), generated);
  const index = readFile(path.join(ws, 'kb/index.md'));
  const i = /(\d+) page\(s\) \((\d+) generated\): (\d+) verified, (\d+) documented only, (\d+) inferred, (\d+) not filled in yet\./.exec(index);
  assert.ok(i, index);
  assert.equal(Number(i[1]), written + placeholders + generated, 'the index total is the same number');
  assert.equal(Number(i[2]), generated);
  assert.equal(Number(i[6]), placeholders);
  assert.equal(Number(i[3]) + Number(i[4]) + Number(i[5]), written, 'the breakdown adds up to the written pages');
  assert.equal(node([path.join(ws, 'scripts/build-index.mjs'), '--workspace', ws, '--check']).status, 0);
  // a fresh workspace, the case seen live: 0 written + 11 placeholders + the generated doc-vs-code page = 12 everywhere
  const t = setup();
  assert.match(aik(['status', '--ws', t.ws], { env: t.env }).stdout, /Pages\s+0 written, 11 still placeholders, 1 generated;/);
  assert.match(node([path.join(t.ws, 'scripts/lint-kb.mjs'), '--workspace', t.ws]).stdout, /lint-kb: 12 page\(s\) checked \(1 generated\)/);
  assert.match(readFile(path.join(t.ws, 'kb/index.md')), /12 page\(s\) \(1 generated\): 0 verified, 0 documented only, 0 inferred, 11 not filled in yet\./);
});

// ---- 6. the CODEOWNERS warning moved out of status -------------------------------------------------------------------------

test('status never prints the CODEOWNERS placeholder warning; doctor does, until the owner is set', () => {
  const t = setup();
  assert.doesNotMatch(aik(['status', '--ws', t.ws], { env: t.env }).stdout, /CODEOWNERS/);
  const d = aik(['doctor', '--skip-tools', '--ws', t.ws], { env: t.env });
  assert.match(d.stdout, /warn {2}\.github\/CODEOWNERS still has the placeholder owner @<team>\/aik-owners/);
  const file = path.join(t.ws, '.github/CODEOWNERS');
  fs.writeFileSync(file, readFile(file).replace(/@<team>\/aik-owners/g, '@acme/aik-owners'));
  assert.doesNotMatch(aik(['doctor', '--skip-tools', '--ws', t.ws], { env: t.env }).stdout, /CODEOWNERS/);
});

// ---- 7. the onboard intake is one question card ------------------------------------------------------------------------------

test('the onboard intake infers the field and role (one line to correct), offers no role list, and is ONE Cursor question card for what is left, with every answer combined with its free text', () => {
  const t = readFile(path.join(ROOT, 'engine/skills/aik-onboard/SKILL.md'));
  const intake = t.slice(t.indexOf('## Intake'), t.indexOf('## Stage 1'));
  assert.match(intake, /Infer the field and role as described above and state it in one line; that replaces a role question/);
  assert.doesNotMatch(intake, /\*\*Role\*\*|One option per entry of `roles:`/, 'no role question and no option list built from config roles');
  assert.match(intake, /once, in ONE Cursor question card\*\* \(the `AskQuestion` tool, several questions on the one card\), not as a list of open questions in chat/);
  assert.match(intake, /If the card is not available, put the same questions in chat as a numbered list with lettered options, answered like `1 A,C  2 B/);
  assert.match(intake, /\*\*Combine\*\* what was picked with what was typed, never drop either/);
  assert.match(intake, /1\. \*\*Background\*\* \(multi-select\)[^\n]*`## File types` of each repository snapshot[^\n]*"the business domain", "similar systems" and "new to all of it"/);
  assert.match(intake, /2\. \*\*First task or area\*\*[^\n]*"none yet \/ skip"/);
  assert.match(intake, /3\. \*\*Time available\*\* \(single choice: half a day, 1 day, 3 days, 1 week, 2 weeks or more\)/);
  assert.match(intake, /4\. \*\*Other code repositories\*\*[^\n]*"these are all for now" and "I will add more"[^\n]*single\*\* `node scripts\/ingest\.mjs repo <repo> <repo> \.\.\.` call/);
  assert.match(intake, /5\. \*\*Sources outside the code\*\* \(multi-select\): Confluence, OneDrive or SharePoint, Jira or Rally, meeting recordings or transcripts, shared drives, "I will provide them later", "none"/);
  assert.match(intake, /a recorded persona is not asked again[^\n]*a kind of source that is already in it is not asked about/);
  assert.match(intake, /`node scripts\/explore\.mjs role "<the role in their words>" --first-task/);
  assert.doesNotMatch(intake, /Ask these before starting, in one message/);
  // the same pattern as aik-own, which it mirrors
  assert.match(readFile(path.join(ROOT, 'engine/skills/aik-own/SKILL.md')), /one Cursor question card, with "Not sure" as a choice \(a numbered list in chat if the card is unavailable/);
  // stage 3 adapts examples to the person: no dispatch on role names, no per-role reading-path file
  assert.match(t, /\*\*to adapt, not to look up by role name\*\*/);
  assert.match(t, /Do not write a reading-path file for the person's role\. When they want a path, generate it in chat from the `kb\/` pages that exist/);
  const guides = readFile(path.join(ROOT, 'engine/skills/aik-onboard/role-guides.md'));
  assert.match(guides, /illustrations, not a dispatch table/);
  for (const field of ['Software', 'Operations', 'Finance', 'Manufacturing', 'Policy or compliance']) assert.match(guides, new RegExp(`^## ${field}`, 'm'), `${field} example`);
  assert.doesNotMatch(guides, /^## (Developer|Tech lead|QA|Designer|Engineering manager|Stakeholder)$/m, 'no per-role dispatch sections');
  assert.ok(guides.split('\n').length < 60, 'short examples, not a catalogue');
  const explore = readFile(path.join(ROOT, 'engine/skills/aik-explore/SKILL.md'));
  assert.match(explore, /persona `\/aik-onboard` recorded \(free text, in the person's words\)/);
  assert.match(explore, /`node scripts\/explore\.mjs role "<the role in their words>"/);
});
