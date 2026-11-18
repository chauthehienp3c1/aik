// Three additions of 0.12.1: exact resume for /aik-onboard (a per-person progress file and `aik onboard`), the site-preview offer at the end
// of onboarding, and the global /aik-publish verb. Throwaway HOME and aik home; second writers are real processes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { ROOT, tmp, write, aik, node, readFile, copyDemo } from './helpers.mjs';
import {
  STATE_FILE, loadProgress, mark, resetProgress, realityCheck, nextStep, siteSignal, claimedPages, emptyProgress, saveProgress, recordedPerson,
} from '../engine/scripts/lib/onboard-state.mjs';
import { renderRouter, skillVerbs, installGlobalSkills } from '../src/globalskills.mjs';
import { resolveReport } from '../src/resolve.mjs';
import { AIK_VERBS } from '../engine/scripts/lib/skill-layout.mjs';
import { LOCK_FILE } from '../engine/scripts/lib/workspace-lock.mjs';

const run = (ws, name, args = [], env = {}) => node([path.join(ws, 'scripts', `${name}.mjs`), '--workspace', ws, ...args], { env: { ...process.env, ...env } });
const onboard = (ws, ...args) => run(ws, 'onboard', args);
const stateOf = (ws) => JSON.parse(readFile(path.join(ws, STATE_FILE)));
const lockPath = (ws) => path.join(ws, LOCK_FILE);

function gitWs() {
  const ws = copyDemo();
  spawnSync('git', ['init', '-q'], { cwd: ws });
  return ws;
}

async function holdLock(ws, command = 'ingest folder') {
  const code = `import { lockWorkspace } from ${JSON.stringify(path.join(ROOT, 'engine/scripts/lib/workspace-lock.mjs'))};lockWorkspace(${JSON.stringify(ws)}, ${JSON.stringify(command)});process.stdout.write('held');setTimeout(()=>{}, 30000);`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve) => child.stdout.on('data', resolve));
  return child;
}

// ---- 1. the progress file ----------------------------------------------------------------------------------------------------------

test('progress is recorded, read and reset: dates, numbers and page paths only, the persona and first task read from the explore record and not stored twice', () => {
  const ws = gitWs();
  assert.match(onboard(ws, 'status').stdout, /No onboarding progress is recorded on this clone yet\./);
  assert.ok(!fs.existsSync(path.join(ws, STATE_FILE)), 'reading writes nothing');
  assert.equal(onboard(ws, 'mark', 'intake', '--answered', 'background,repos').status, 0);
  assert.equal(run(ws, 'explore', ['role', 'solution designer who owns tickets', 'tech-lead', '--first-task', 'Own the ticket flow']).status, 0);
  assert.equal(onboard(ws, 'mark', 'stage', '1', '--pages', 'kb/orientation.md').status, 0);
  assert.equal(onboard(ws, 'mark', 'stage', '2', '--pages', 'kb/glossary.md,kb/system/map.md').status, 0);
  assert.equal(onboard(ws, 'mark', 'topic', 'how a ticket reaches the kitchen', '--pages', 'kb/system/map.md').status, 0);
  const raw = stateOf(ws);
  assert.deepEqual(raw.intake.answered, ['background', 'repos']);
  assert.deepEqual(Object.keys(raw.stages), ['1', '2']);
  assert.deepEqual(raw.stages['2'].pages, ['kb/glossary.md', 'kb/system/map.md']);
  assert.deepEqual(raw.topics, { 'how a ticket reaches the kitchen': { done: raw.topics['how a ticket reaches the kitchen'].done, pages: ['kb/system/map.md'] } });
  assert.deepEqual(raw.chunks, {}, 'stage 3 is tracked by topic, not by role and guide chunk');
  const text = readFile(path.join(ws, STATE_FILE));
  assert.doesNotMatch(text, /Own the ticket flow|tech-lead|solution designer|"roles"|"first_task"/, 'the persona and the first task live in the explore record only');
  const s = onboard(ws, 'status');
  assert.equal(s.status, 0, s.stderr);
  assert.match(s.stdout, /Intake {4}asked \d{4}-\d{2}-\d{2} \(background, repos\)/);
  assert.match(s.stdout, /Stage 1 {3}stopped .*wrote kb\/orientation\.md/);
  assert.match(s.stdout, /Stage 3 {3}in progress; topics done: how a ticket reaches the kitchen/);
  assert.match(s.stdout, /Roles {5}solution designer who owns tickets \+ tech-lead \(from \/aik-explore's record\)/);
  assert.match(s.stdout, /Next: stage 3 \(depth topics\): 1 topic done so far; take the next one, or close the stage when the person's time is used/);
  assert.doesNotMatch(s.stdout, /chunk|guide/);
  const j = JSON.parse(onboard(ws, 'status', '--json').stdout);
  assert.deepEqual(j.roles, ['solution designer who owns tickets', 'tech-lead']);
  assert.equal(j.first_task, 'Own the ticket flow');
  assert.deepEqual(j.next, { kind: 'stage', stage: 3, note: '1 topic done so far; take the next one, or close the stage when the person\'s time is used' });
  // start a stage again: later steps are forgotten, earlier ones kept
  assert.equal(onboard(ws, 'reset', '--stage', '2').status, 0);
  const again = stateOf(ws);
  assert.deepEqual(Object.keys(again.stages), ['1']);
  assert.deepEqual(again.topics, {});
  assert.deepEqual(again.chunks, {});
  assert.equal(again.intake.done, raw.intake.done);
  assert.match(onboard(ws, 'status').stdout, /Next: stage 2 \(the orientation\)/);
  // start over
  assert.equal(onboard(ws, 'reset').status, 0);
  assert.ok(!fs.existsSync(path.join(ws, STATE_FILE)));
  assert.equal(onboard(ws, 'reset').status, 0, 'resetting nothing is fine');
});

test('coverage and verify marks are validated and stored', () => {
  const ws = gitWs();
  assert.equal(onboard(ws, 'mark', 'intake').status, 0);
  const snap = path.join(ws, 'snap.json');
  write(snap, JSON.stringify({ total: { doc_pct: 1, inventory_pct: 2, doc_lines_cited: 0, doc_lines_total: 1, inventory_items_cited: 0, inventory_items_total: 1 }, sources: [] }));
  const cov = onboard(ws, 'mark', 'coverage', 'baseline', '--file', snap);
  assert.equal(cov.status, 0, cov.stderr || cov.stdout);
  assert.equal(onboard(ws, 'mark', 'verify', 'skipped', '--reason', 'no second agent').status, 0);
  const p = stateOf(ws);
  assert.equal(p.coverage.baseline.doc_pct, 1);
  assert.equal(p.verify.status, 'skipped');
});

test('a step is checked before it is recorded: unknown questions, stages, topics and page paths are refused and nothing is written', () => {
  const ws = gitWs();
  for (const args of [['mark', 'intake', '--answered', 'shoe-size'], ['mark', 'stage', '5'], ['mark', 'stage', 'x'], ['mark', 'topic'], ['mark', 'topic', 'x'.repeat(81)], ['mark', 'topic', 'ok', '--pages', '../secrets.md'], ['mark', 'chunk', 'qa', '1'], ['mark', 'stage', '1', '--pages', '../secrets.md'], ['mark', 'stage', '1', '--pages', 'sources/exports/x.md'], ['mark', 'site', 'maybe'], ['mark', 'dance'], ['mark'], ['reset', '--stage', '9'], ['frobnicate']]) {
    const r = onboard(ws, ...args);
    assert.equal(r.status, 1, args.join(' '));
  }
  assert.ok(!fs.existsSync(path.join(ws, STATE_FILE)));
  write(path.join(ws, STATE_FILE), '{ not json');
  assert.match(onboard(ws, 'status').stderr, /\.aik\/onboard\/progress\.json: /);
});

const p0 = () => emptyProgress();

test('the resume point: intake, inventory, stage 1, stage 2, stage 3 by topic (the person\'s time closes it), stage 4 only with a first task, finish, the site question, complete', () => {
  const ctx = (extra = {}) => ({ firstTask: null, ...extra });
  const p = p0();
  assert.deepEqual(nextStep(p, ctx()), { kind: 'intake' });
  p.intake.done = '2026-11-16';
  assert.deepEqual(nextStep(p, ctx()), { kind: 'inventory' });
  p.inventory = { done: '2026-11-16' };
  assert.deepEqual(nextStep(p, ctx()), { kind: 'stage', stage: 1 });
  p.stages[1] = { done: 'd', pages: [] };
  assert.deepEqual(nextStep(p, ctx()), { kind: 'stage', stage: 2 });
  p.stages[2] = { done: 'd', pages: [] };
  assert.deepEqual(nextStep(p, ctx()), { kind: 'stage', stage: 3 }, 'no role, no chunk list: stage 3 is one step');
  p.topics['month-end close'] = { done: 'd', pages: [] };
  p.topics['approval limits'] = { done: 'd', pages: [] };
  const mid = nextStep(p, ctx());
  assert.equal(mid.stage, 3);
  assert.match(mid.note, /^2 topics done so far/);
  p.stages[3] = { done: 'd', pages: [] };
  assert.deepEqual(nextStep(p, ctx()), { kind: 'finish' }, 'no first task: no stage 4');
  assert.deepEqual(nextStep(p, ctx({ firstTask: 'Own tickets' })), { kind: 'stage', stage: 4 });
  p.stages[4] = { done: 'd', pages: [] };
  assert.deepEqual(nextStep(p, ctx({ firstTask: 'Own tickets' })), { kind: 'finish' });
  p.finished = '2026-11-16';
  assert.deepEqual(nextStep(p, ctx()), { kind: 'site' });
  p.site = 'later';
  assert.deepEqual(nextStep(p, ctx()), { kind: 'complete' });
  // the person closed Stage 3 early (their time was used): no topic is asked for
  const early = p0();
  early.intake.done = 'd'; early.inventory = { done: 'd' }; early.stages[1] = { done: 'd', pages: [] }; early.stages[2] = { done: 'd', pages: [] }; early.stages[3] = { done: 'd', pages: [] };
  assert.deepEqual(nextStep(early, ctx()), { kind: 'finish' });
});

test('a progress file from an engine that tracked Stage 3 per role and guide chunk still reads: its chunks count as done work and its pages are still checked', () => {
  const ws = gitWs();
  write(path.join(ws, STATE_FILE), JSON.stringify({
    version: 1, started: '2026-11-01', updated: '2026-11-02',
    intake: { done: '2026-11-01', answered: ['role', 'background'] },
    stages: { 1: { done: '2026-11-01', pages: [] }, 2: { done: '2026-11-01', pages: [] } },
    chunks: { 'solution-designer': { 1: { done: '2026-11-02', pages: ['kb/system/map.md'] }, 2: { done: '2026-11-02', pages: ['kb/system/integrations.md'] } } },
    finished: null, site: null, pace: null,
  }));
  const p = loadProgress(ws);
  assert.deepEqual(p.topics, {}, 'a missing topics key reads as none');
  assert.equal(Object.keys(p.chunks['solution-designer']).length, 2);
  const s = onboard(ws, 'status');
  assert.equal(s.status, 0, s.stderr);
  assert.match(s.stdout, /Intake {4}asked 2026-11-01 \(role, background\)/);
  assert.match(s.stdout, /chunks done \(earlier engine\): solution-designer 1,2/);
  assert.match(s.stdout, /No longer true: kb\/system\/integrations\.md \(a placeholder again\), written in stage 3 chunk 2 for solution-designer/);
  assert.match(s.stdout, /Next: redo stage 3, solution-designer, chunk 2: kb\/system\/integrations\.md a placeholder again/);
  // new work is recorded as topics next to the old chunks, and reset forgets both
  assert.equal(onboard(ws, 'mark', 'topic', 'who owns what', '--pages', 'kb/system/ownership.md').status, 0);
  const raw = stateOf(ws);
  assert.deepEqual(Object.keys(raw.topics), ['who owns what']);
  assert.equal(Object.keys(raw.chunks).length, 1);
  assert.equal(onboard(ws, 'reset', '--stage', '3').status, 0);
  assert.deepEqual([stateOf(ws).topics, stateOf(ws).chunks], [{}, {}]);
});

test('after intake, status names inventory and coverage until mark inventory', () => {
  const ws = copyDemo();
  assert.equal(onboard(ws, 'mark', 'intake').status, 0);
  const s = onboard(ws, 'status').stdout;
  assert.match(s, /Inventory not yet/);
  assert.match(s, /Next: inventory and coverage before stage 1/);
  assert.equal(onboard(ws, 'mark', 'inventory').status, 0);
  assert.match(onboard(ws, 'status').stdout, /Inventory done/);
  assert.match(onboard(ws, 'status').stdout, /Next: stage 1/);
});

test('what the progress claims is checked against the files: a page that is gone, a placeholder again or out of date is redone first, and only that', () => {
  const ws = copyDemo();
  const p = p0();
  p.intake.done = '2026-11-16';
  p.inventory = { done: 'd' };
  p.stages[1] = { done: 'd', pages: ['kb/orientation.md'] };
  p.stages[2] = { done: 'd', pages: ['kb/glossary.md', 'kb/flows/vanished.md'] };
  p.topics['boundaries and integrations'] = { done: 'd', pages: ['kb/system/integrations.md'] };
  p.topics['the system map'] = { done: 'd', pages: ['kb/system/map.md'] };
  const redo = realityCheck(ws, p, { 'kb/system/map.md': 'stale', 'kb/orientation.md': 'aging' });
  assert.deepEqual(redo.map((r) => [r.page, r.stage, r.why]), [
    ['kb/flows/vanished.md', 2, 'missing'],
    ['kb/system/integrations.md', 3, 'a placeholder again'],
    ['kb/system/map.md', 3, 'out of date (stale)'],
  ], 'aging is not a reason to redo');
  const n = nextStep(p, { redo });
  assert.deepEqual([n.kind, n.stage, n.pages], ['redo', 2, ['kb/flows/vanished.md']], 'the earliest step first');
  assert.deepEqual(realityCheck(ws, p, {}).map((r) => r.page), ['kb/flows/vanished.md', 'kb/system/integrations.md']);
  assert.equal(claimedPages(p).length, 5);
  // through the command: the same, in words
  const ws2 = copyDemo();
  onboard(ws2, 'mark', 'intake');
  onboard(ws2, 'mark', 'stage', '1');
  onboard(ws2, 'mark', 'stage', '2', '--pages', 'kb/glossary.md,kb/flows/vanished.md');
  const s = onboard(ws2, 'status').stdout;
  assert.match(s, /No longer true: kb\/flows\/vanished\.md \(missing\), written in stage 2/);
  assert.match(s, /Next: redo stage 2 \(the orientation\): kb\/flows\/vanished\.md missing/);
});

test('recording takes the workspace write lock and refuses while another writer holds it; reading never does', async () => {
  const ws = gitWs();
  assert.equal(onboard(ws, 'mark', 'intake').status, 0);
  assert.ok(!fs.existsSync(lockPath(ws)), 'released after the write');
  const child = await holdLock(ws);
  try {
    for (const args of [['mark', 'stage', '1'], ['reset']]) {
      const r = onboard(ws, ...args);
      assert.equal(r.status, 1, args.join(' '));
      assert.match(r.stderr, /another aik command is writing to this workspace: "ingest folder"/);
    }
    assert.equal(stateOf(ws).stages['1'], undefined, 'nothing was recorded');
    const read = onboard(ws, 'status');
    assert.equal(read.status, 0, read.stderr);
    assert.match(read.stdout, /Next: inventory and coverage before stage 1/);
    assert.equal(onboard(ws, 'status', '--json').status, 0);
  } finally { child.kill('SIGKILL'); }
});

test('the progress file stays out of git: new workspaces list .aik/onboard/, an older clone gets a local exclude on the first record', () => {
  const t = tmp('onboard-new-');
  const wsDir = path.join(t, 'team-aik');
  assert.equal(aik(['init', 'team-aik', wsDir, '--team', 'T'], { env: { AIK_HOME: path.join(t, 'ah') } }).status, 0);
  assert.match(readFile(path.join(wsDir, '.gitignore')), /^\.aik\/onboard\/$/m);
  const ws = fs.realpathSync(wsDir);
  const ignored = (dir) => spawnSync('git', ['-C', dir, 'check-ignore', '-q', '.aik/onboard/progress.json']).status === 0;
  assert.equal(onboard(ws, 'mark', 'intake').status, 0);
  assert.ok(ignored(ws));
  // an older workspace: .gitignore does not know the folder
  const old = gitWs();
  assert.ok(!/\.aik\/onboard\//.test(readFile(path.join(old, '.gitignore'))));
  assert.equal(spawnSync('git', ['-C', old, 'check-ignore', '-q', '.aik/onboard/progress.json']).status, 1);
  assert.equal(onboard(old, 'mark', 'intake').status, 0);
  assert.ok(ignored(old), 'this clone now ignores it');
  assert.match(readFile(path.join(old, '.git', 'info', 'exclude')), /\/\.aik\/onboard\//);
  assert.equal(spawnSync('git', ['-C', old, 'status', '--porcelain', '--', '.aik/onboard'], { encoding: 'utf8' }).stdout, '');
  assert.deepEqual(recordedPerson(old), { roles: [], firstTask: null });
});

test('the onboard skill resumes from the progress file with one card, records at every stop point, and keeps the "already has content" fallback', () => {
  const t = readFile(path.join(ROOT, 'engine/skills/aik-onboard/SKILL.md'));
  const step0 = t.slice(t.indexOf('## Step 0'), t.indexOf('1. Read `aik.config.yaml`'));
  assert.match(step0, /\*\*Resume first\.\*\*[\s\S]*`node scripts\/onboard\.mjs status`/);
  assert.match(step0, /say in one line where they stopped[\s\S]*ask in \*\*one question card\*\*[\s\S]*\*\*continue from there\*\* \(Recommended\)[\s\S]*\*\*start a stage again\*\*[\s\S]*`node scripts\/onboard\.mjs reset --stage N`[\s\S]*\*\*start over\*\* \(`node scripts\/onboard\.mjs reset`\)/);
  assert.match(step0, /a `No longer true:` line names a page the progress says was written that is now missing, a placeholder again, or out of date; say so and redo only those pages/);
  assert.match(step0, /With no progress file \(a first session, or a teammate who cloned a workspace that already has content\), go on with the three situations below\./);
  assert.match(t, /\*\*Empty knowledge base\*\*[\s\S]*\*\*Knowledge base has content\*\*/);
  assert.match(t, /`mark intake --answered background,first-task,time,repos,outside-sources`/);
  assert.match(t, /`mark inventory`/);
  assert.match(t, /Record it: `node scripts\/onboard\.mjs mark stage 1`\./);
  assert.match(t, /Record it: `node scripts\/onboard\.mjs mark stage 2 --pages <the pages you wrote>`\./);
  assert.match(t, /`node scripts\/onboard\.mjs mark topic "<short name>" --pages <the pages it wrote>`/);
  assert.doesNotMatch(t, /mark chunk|chunk <role>/, 'stage 3 is tracked by topic, not by role and guide chunk');
  assert.match(t, /`node scripts\/onboard\.mjs mark stage 3`/);
  assert.match(t, /When it is done record it: `node scripts\/onboard\.mjs mark stage 4`\./);
  assert.match(t, /Run `node scripts\/onboard\.mjs mark finish`\./);
  assert.match(t, /mark verify done/);
  const agents = readFile(path.join(ROOT, 'engine/AGENTS.md'));
  assert.match(agents, /`scripts\/onboard\.mjs`/);
});

// ---- 2. the site preview at the end of onboarding -------------------------------------------------------------------------------------

test('the site signal is read from what `aik publish site` leaves: nothing, a chosen template, a build, or a gh-pages branch this clone knows', () => {
  const ws = gitWs();
  assert.deepEqual(siteSignal(ws), { state: 'never', why: 'no site template is chosen and no build exists' });
  const cfg = path.join(ws, 'aik.config.yaml');
  const base = readFile(cfg);
  fs.writeFileSync(cfg, base.replace('publish: []', 'publish:\n  - target: site\n    template: default'));
  assert.equal(siteSignal(ws).state, 'configured');
  write(path.join(ws, '.aik', 'site', 'build', 'index.html'), '<html></html>');
  assert.deepEqual([siteSignal(ws).state, siteSignal(ws).why], ['previewed', 'a site was built in .aik/site/build']);
  fs.rmSync(path.join(ws, '.aik', 'site'), { recursive: true });
  fs.writeFileSync(cfg, base.replace('publish: []', 'publish:\n  - target: site\n    out: preview-folder'));
  write(path.join(ws, 'preview-folder', 'build', 'index.html'), '<html></html>');
  assert.equal(siteSignal(ws).state, 'previewed', 'the folder the site entry names counts');
  write(path.join(ws, '.git', 'refs', 'remotes', 'origin', 'gh-pages'), '0'.repeat(40) + '\n');
  assert.equal(siteSignal(ws).state, 'published');
  assert.equal(siteSignal(ws, { gitRef: () => false }).state, 'previewed', 'the ref lookup is replaceable');
  // the command reports it, and writes nothing
  const before = fs.readdirSync(path.join(ws, '.aik')).sort();
  onboard(ws, 'mark', 'intake');
  const j = JSON.parse(onboard(ws, 'status', '--json').stdout);
  assert.equal(j.site.state, 'published');
  assert.deepEqual(fs.readdirSync(path.join(ws, '.aik')).filter((f) => f !== 'onboard').sort(), before);
});

test('the site answer is recorded once (built, later or already) so a re-run does not ask again, and onboarding never deploys', () => {
  const ws = gitWs();
  for (const answer of ['built', 'later', 'already']) {
    assert.equal(onboard(ws, 'mark', 'site', answer).status, 0, answer);
    assert.equal(stateOf(ws).site, answer);
  }
  assert.match(onboard(ws, 'status').stdout, /Site {6}never; asked, answer: already \(no site template is chosen and no build exists\)/);
  const t = readFile(path.join(ROOT, 'engine/skills/aik-onboard/SKILL.md'));
  assert.match(t, /\*\*Offer a site preview, once\.\*\* Run `node scripts\/onboard\.mjs status --json` and read `site\.state` and `progress\.site`\./);
  assert.match(t, /If `progress\.site` is already set, or the site was already started \(`site\.state` is `published`, `previewed` or `configured`\), say so in one line[\s\S]*and do not ask; run `node scripts\/onboard\.mjs mark site already`\./);
  assert.match(t, /ask in \*\*one question card\*\*: \*\*build a site preview now\*\* \/ \*\*later\*\*\./);
  assert.match(t, /follow the `aik-publish` skill \(`\.aik\/skills\/publish\/SKILL\.md`\): if `publish-site`/);
  assert.match(t, /section 1 \(Publish-site adapter first \(handover\)\)/);
  assert.match(t, /sections 2–4/);
  assert.match(t, /`mark site built`/);
  assert.match(t, /`mark site later`: it is not asked again unless the person asks for it\./);
  assert.match(t, /\*\*Never deploy from onboarding\*\*: deploying is the person's own terminal step \(`aik publish site --deploy`\)\./);
  assert.doesNotMatch(t.slice(t.indexOf('## Finish')), /publish\.mjs site --deploy/);
});

// ---- 3. /aik-publish ----------------------------------------------------------------------------------------------------------------------

test('publish is a verb: a skill the workspace carries, a router generated from the same template, in every list that names the verbs', () => {
  assert.ok(skillVerbs().includes('publish') && AIK_VERBS.includes('publish'));
  assert.equal(skillVerbs().length, 19);
  assert.deepEqual([...AIK_VERBS].sort(), skillVerbs());
  const router = renderRouter('publish');
  assert.match(router, /^---\nname: aik-publish\ndescription: Publishes the team knowledge base as a website preview/);
  assert.match(router, /disable-model-invocation: true/);
  assert.match(router, /aik resolve --json --verb publish/);
  assert.match(router, /Only its \*\*first word\*\* can name a workspace/, 'the same workspace pick as every router');
  assert.match(router, /aik-global-skill/);
  const skill = readFile(path.join(ROOT, 'engine/skills/aik-publish/SKILL.md'));
  assert.match(skill, /Never run `--deploy`/);
  assert.match(readFile(path.join(ROOT, 'engine/AGENTS.md')), /\| `publish` \| `\.aik\/skills\/publish\/SKILL\.md` \|/);
  const ws = copyDemo();
  assert.ok(fs.existsSync(path.join(ws, '.aik', 'skills', 'publish', 'SKILL.md')), 'a workspace carries the skill');
  assert.ok(JSON.parse(readFile(path.join(ws, '.aik', 'engine.lock.json'))).files['.aik/skills/publish/SKILL.md'], 'and it is an engine-managed file');
  const dir = tmp('skills-');
  const rows = installGlobalSkills({ skillsDir: dir });
  assert.equal(rows.length, skillVerbs().length + 1);
  assert.ok(fs.existsSync(path.join(dir, 'aik-publish', 'SKILL.md')));
});

test('learn is a menu skill with learn-code carrying the code job; lists stay aligned with skillVerbs', () => {
  assert.ok(skillVerbs().includes('learn') && AIK_VERBS.includes('learn'));
  assert.ok(skillVerbs().includes('learn-code'));
  assert.deepEqual([...AIK_VERBS].sort(), skillVerbs());
  const router = renderRouter('learn');
  assert.match(router, /^---\nname: aik-learn\ndescription:/);
  assert.match(router, /standards_dir/);
  const menu = readFile(path.join(ROOT, 'engine/skills/aik-learn/SKILL.md'));
  assert.match(menu, /Get oriented/);
  assert.match(readFile(path.join(ROOT, 'engine/skills/aik-learn-code/SKILL.md')), /learn\.mjs facts/);
  const dir = tmp('skills-');
  const rows = installGlobalSkills({ skillsDir: dir });
  assert.equal(rows.length, skillVerbs().length + 1);
  assert.ok(fs.existsSync(path.join(dir, 'aik-learn', 'SKILL.md')));
});

test('`aik resolve --verb publish` returns the workspace\'s skill; a workspace whose engine has none is told to run aik update, and nothing is done', () => {
  const ws = copyDemo();
  const home = tmp('ah-');
  assert.equal(aik(['add', ws], { env: { AIK_HOME: home } }).status, 0);
  const ok = JSON.parse(aik(['resolve', '--json', '--verb', 'publish'], { cwd: ws, env: { AIK_HOME: home } }).stdout);
  assert.deepEqual([ok.skill.layout, path.relative(ws, ok.skill.file)], ['current', path.join('.aik', 'skills', 'publish', 'SKILL.md')]);
  fs.rmSync(path.join(ws, '.aik', 'skills', 'publish'), { recursive: true });
  const r = aik(['resolve', '--json', '--verb', 'publish'], { cwd: ws, env: { AIK_HOME: home } });
  assert.equal(r.status, 0, 'the workspace was found; the skill file is what is missing');
  const old = JSON.parse(r.stdout);
  assert.deepEqual([old.skill.layout, old.skill.file], ['missing', null]);
  assert.match(old.skill.message, /\(it is on engine [\d.]+\) has no publish skill: its engine predates the publish skill\. Run `aik update`, then try again\. Nothing was done\./);
  assert.doesNotMatch(old.skill.message, /predates \.aik\/skills\//);
  const report = resolveReport({ cwd: ws, home, env: {}, verb: 'publish' });
  assert.equal(report.skill.layout, 'missing');
  // and the update brings it back
  assert.equal(aik(['upgrade', ws], { env: { AIK_HOME: home } }).status, 0);
  assert.ok(fs.existsSync(path.join(ws, '.aik', 'skills', 'publish', 'SKILL.md')));
});

test('explore first-task none skips stage 4 in onboard status', () => {
  const ws = gitWs();
  assert.equal(onboard(ws, 'mark', 'intake').status, 0);
  assert.equal(onboard(ws, 'mark', 'inventory').status, 0);
  for (const n of [1, 2, 3]) assert.equal(onboard(ws, 'mark', 'stage', String(n)).status, 0);
  assert.equal(run(ws, 'explore', ['role', 'developer', '--first-task', 'none']).status, 0);
  const out = onboard(ws, 'status').stdout;
  assert.match(out, /Next: finish/);
  assert.doesNotMatch(out, /Next: stage 4/);
});

test('the docs and README list /aik-publish, and the front door points at it', () => {
  const readme = readFile(path.join(ROOT, 'README.md'));
  assert.match(readme, /`\/aik-publish`/, 'the README lists it among the advanced names');
  const door = readFile(path.join(ROOT, 'global/skills/aik/SKILL.md'));
  assert.match(door, /\| \*\*share\*\* \| preview or publish a one-way copy \|/, 'the front door sends publishing through the share word');
  assert.match(readFile(path.join(ROOT, 'engine/skills/aik-share/SKILL.md')), /Follow `\.aik\/skills\/publish\/SKILL\.md`[\s\S]*Never deploy/, 'and share hands the job to the publish skill');
  assert.match(readFile(path.join(ROOT, 'docs/install.md')), /\| `~\/\.cursor\/skills\/aik-<verb>\/SKILL\.md` \(19\) \|/);
  assert.match(readFile(path.join(ROOT, 'docs/reference.md')), /\| `\/aik-publish` \|/);
  assert.match(readFile(path.join(ROOT, 'docs/publishing.md')), /`\/aik-publish`/);
});
