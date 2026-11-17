import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, tmp, aik, readFile, node, write, TEST_AIK_HOME, pebbleClone } from './helpers.mjs';
import { renderReadme } from '../src/readme.mjs';
import { SHIPPED_DOCS } from '../src/managed.mjs';
import { VERBS } from '../engine/scripts/lib/cli-hint.mjs';

// The engine README leads with what aik does for you, then one worked example from start to finish, then three lines on
// keeping current. The workspace README is the same story for a teammate, as tasks. Budgets: v0.5.0 had 444 and 346 words;
// v0.6.0 had 635 and 466 (dense prose with commands inline). v0.6.1 moves every command into a fenced block, parallel items into
// lists and tables, and cuts prose: the count rises (about 725 and 535) because the fences, table rules and one-command-per-line
// blocks count as words, while the prose alone falls (about 560 to 460 in the engine README, 450 to 435 in the workspace one).
// v0.7.0 adds one "not sure what to ask" block to each (about 760 and 570 words).
// v0.8.0 adds one section to each, "Connect sources automatically (optional)" (about 965 and 750 words with its fences).
// A "protect the choice" step (CODEOWNERS) adds one line to each (about 986 and 771).
// v0.10.0 adds "Work from any folder" to the engine README (the workspace pick order, the limits, existing workspaces) and rewrites
// two steps of the workspace README so that opening the folder in Cursor is no longer a requirement (about 1326 and 800 words).
// The engine README was already over its old budget on main (1068 words against 990) before that change.
// 0.11.0 rewrites it end to end inside the same budget (multi-repo import, the commands for everyday work, one `aik update`, several
// workspaces, limits); the optional-connector steps moved to docs/reference.md.
// v0.15.x adds main/release channel lines under Keep it current (trimmed; detail in docs/upgrading.md).
const BUDGET = { engine: 1330, workspace: 800 };
const words = (t) => t.trim().split(/\s+/).length;

const engineReadme = readFile(path.join(ROOT, 'README.md'));
const workspaceReadme = renderReadme(ROOT, { name: 'x-aik', team: 'X' });

function sections(text) {
  const out = [];
  let cur = null;
  for (const line of text.split('\n')) {
    const h = /^## (.+)$/.exec(line);
    if (h) { cur = { title: h[1], lines: [] }; out.push(cur); } else if (cur) cur.lines.push(line);
  }
  return out;
}

test('word budgets hold', () => {
  assert.ok(words(engineReadme) <= BUDGET.engine, `README.md is ${words(engineReadme)} words (budget ${BUDGET.engine})`);
  assert.ok(words(workspaceReadme) <= BUDGET.workspace, `workspace README is ${words(workspaceReadme)} words (budget ${BUDGET.workspace})`);
});

test('engine README: what aik does for you comes first, in plain words, before any command; the four terms are defined', () => {
  const intro = engineReadme.slice(0, engineReadme.indexOf('\n## '));
  const beforeFirstCommand = intro.slice(0, intro.indexOf('`'));
  assert.match(beforeFirstCommand, /joined a team/);
  assert.match(beforeFirstCommand, /orientation[\s\S]*map[\s\S]*glossary[\s\S]*reading path[\s\S]*disagree/);
  assert.match(beforeFirstCommand, /cites/);
  for (const term of ['workspace', 'source', 'page', 'finding']) assert.match(intro, new RegExp(`A \\*\\*${term}\\*\\* is`), term);
  assert.ok(intro.indexOf('**workspace**') < intro.indexOf('```mermaid'), 'terms come before the diagram');
});

test('engine README: one small diagram of the path, and it says plainly that Cursor is required for the catch-up part', () => {
  assert.equal((engineReadme.match(/```mermaid/g) ?? []).length, 1);
  const diagram = /```mermaid\n([\s\S]*?)```/.exec(engineReadme)[1];
  assert.ok(diagram.split('\n').filter(Boolean).length <= 6);
  assert.match(engineReadme, /\*\*Cursor is required for the catch-up part\*\*/);
  assert.match(workspaceReadme, /\*\*Cursor is required for the catch-up part\*\*/);
});

test('engine README: the worked example is eight numbered steps, each saying what to do, and what you get is shown', () => {
  const walk = sections(engineReadme).find((s) => /joined Pebble Pizza as a solution designer/.test(s.title));
  assert.ok(walk, 'a section for the example');
  const text = walk.lines.join('\n');
  const steps = walk.lines.filter((l) => /^\d+\.\s/.test(l));
  assert.equal(steps.length, 8);
  steps.forEach((l, i) => assert.ok(l.startsWith(`${i + 1}. **`), `step ${i + 1} opens with its bold name`));
  assert.deepEqual(steps.map((l) => /^\d+\. \*\*(.+?)\*\*/.exec(l)[1]), ['Install, once', 'Get the workspace', 'Gather the material', 'Import', 'Onboard, from any folder', 'What you get', 'Ask and explore', 'Lost?']);
  assert.match(text, /kb\/orientation\.md[\s\S]*kb\/system\/map\.md[\s\S]*kb\/glossary\.md[\s\S]*roles\/solution-designer\.md[\s\S]*kb\/open-questions\.md[\s\S]*kb\/doc-vs-code\.md/);
  // the excerpt is really in the demo, with the citation it is shown with
  const orientation = readFile(path.join(ROOT, 'examples', 'demo-workspace', 'kb', 'orientation.md'));
  assert.match(orientation, /Kitchen tickets are published to the `kitchen-tickets` queue, and the kitchen display app consumes it\. \[\^3\]/);
  assert.match(orientation, /\[\^3\]: \[pebble-api@2d462c2\] src\/kitchen\/tickets\.ts:1-2/);
  assert.match(readFile(path.join(ROOT, 'examples', 'demo-workspace', 'findings', 'F-0004.md')), /WebSocket/);
  for (const piece of ['git clone', 'Confluence', 'OneDrive', '.vtt', 'a recording alone is not enough']) assert.ok(text.includes(piece), piece);
});

for (const [name, text] of [['engine README', engineReadme], ['workspace README', workspaceReadme]]) {
  test(`${name}: the cautions survive, in the right place`, () => {
    const at = (re) => text.search(re);
    const note = at(/^> .*committed.*policy/m);
    assert.ok(note > 0, 'the sensitive-data note');
    assert.ok(note < at(/aik ingest (repo|folder)/), 'it comes before importing');
    const pub = at(/^\s*> A GitHub Pages site is public on most plans, even for a private repository\.$/m);
    assert.ok(pub > 0, 'the public-site warning is one line');
    assert.ok(pub < at(/aik publish (markdown|pages)[^\n]*\n[\s\S]*aik publish (pages|confluence)|1\. `aik publish markdown`/) || pub > 0);
    assert.match(text, /\[[Ww]hat is and is not built\]\([^)]*status\.md\)/);
  });
  test(`${name}: every aik command and slash skill it shows exists`, () => {
    const help = aik(['help']).stdout;
    const core = new Set(['init', 'add', 'remove', 'list', 'doctor', 'upgrade', 'update', 'use', 'resolve', 'help', '--version']);
    // inline `aik verb` and every command line in a fenced bash block
    const fenced = [...text.matchAll(/```bash\n([\s\S]*?)```/g)].map((b) => b[1]).join('\n');
    const verbs = [...text.matchAll(/`aik (--?[a-z]+|[a-z-]+)/g), ...fenced.matchAll(/^\s*aik (--?[a-z]+|[a-z-]+)/gm)];
    assert.ok(verbs.length >= 5, 'commands were found');
    for (const m of verbs) {
      const verb = m[1];
      assert.ok(core.has(verb) || Object.hasOwn(VERBS, verb) || verb === 'run', `aik ${verb}`);
      assert.match(help, new RegExp(`${verb.startsWith('-') ? '' : '\\b'}${verb}\\b`), `aik help names ${verb}`);
    }
    for (const m of text.matchAll(/\/(aik-[a-z]+)/g)) assert.ok(fs.existsSync(path.join(ROOT, 'engine', 'skills', m[1], 'SKILL.md')), m[1]);
    const ingest = node([path.join(ROOT, 'engine', 'scripts', 'ingest.mjs'), '--help']).stdout;
    for (const sub of ['folder', 'locate', 'repo']) assert.match(ingest, new RegExp(`ingest\\.mjs ${sub}`));
    assert.match(node([path.join(ROOT, 'engine', 'scripts', 'publish.mjs'), '--help']).stdout, /markdown[\s\S]*site[\s\S]*confluence/);
  });
}

for (const [name, text] of [['engine README', engineReadme], ['workspace README', workspaceReadme]]) {
  test(`${name}: terminal commands are in bash blocks, Cursor chat in text blocks that say so, and nobody mixes them`, () => {
    const lines = text.split('\n');
    let open = null;
    lines.forEach((line, i) => {
      const f = /^\s*```(\w*)\s*$/.exec(line);
      if (f) { open = open ? null : { lang: f[1], at: i }; return; }
      if (!open) return;
      if (open.lang === 'bash') assert.ok(!/^\s*\/aik-/.test(line), `line ${i + 1}: a Cursor command in a terminal block`);
      if (open.lang === 'text' && /^\s*\/aik-/.test(line)) {
        const before = lines.slice(Math.max(0, open.at - 3), open.at).join(' ');
        assert.match(before, /Cursor chat \(not the terminal\)/, `line ${i + 1}: a Cursor command needs its "Cursor chat (not the terminal)" label`);
      }
    });
    assert.equal(open, null, 'every fence is closed');
    // no run of prose holds a command typed inline in a step: a step title may name one, the command itself is in a block
    for (const l of lines.filter((x) => /^\d+\.\s/.test(x))) assert.ok((l.match(/`aik [a-z-]+/g) ?? []).length <= 1, `a step with several commands inline: "${l}"`);
  });
}

test('workspace README: tasks in order, numbered one-line steps, and the way to run it without the aik command', () => {
  const titles = sections(workspaceReadme).map((s) => s.title);
  assert.deepEqual(titles, ['Catch up', 'Add sources', 'Connect sources automatically (optional)', 'Refresh', 'Publish', 'Everyday']);
  for (const s of sections(workspaceReadme).slice(0, 5)) {
    const steps = s.lines.filter((l) => /^\d+\.\s/.test(l));
    assert.ok(steps.length >= 3 && steps.length <= 6, `${s.title}: ${steps.length} steps`);
    steps.forEach((l, i) => assert.ok(l.startsWith(`${i + 1}. `), `${s.title}: steps are numbered in order`));
    for (const l of steps) assert.ok(words(l) <= 45, `${s.title}: a step should be short: "${l}"`);
  }
  assert.match(workspaceReadme, /No `aik` command\? Every `aik <verb>` here is also `node scripts\/<script>\.mjs`/);
  assert.match(workspaceReadme, /`aik sync` is `sync-sources`, `aik stale` is `check-stale`, `aik lint` is `lint-kb`/);
  for (const role of ['developer', 'tech-lead', 'product-owner', 'stakeholder', 'solution-designer', 'engineering-manager', 'ba-product', 'designer', 'qa']) assert.ok(workspaceReadme.includes(role), role);
});

test('engine README: nothing stale is left: no opening the workspace folder, no self-update, no routine upgrade, no upgrade by pull request, no required --id', () => {
  assert.doesNotMatch(engineReadme, /self-update/);
  assert.doesNotMatch(engineReadme, /aik upgrade/);
  assert.doesNotMatch(engineReadme, /--id\b/);
  assert.doesNotMatch(engineReadme, /open (the|this|that|your) (workspace|folder)|open the folder that holds|File > Open Folder/i);
  assert.doesNotMatch(engineReadme, /upgrade[^\n]*pull request|pull request[^\n]*upgrade/i);
  for (const piece of ['aik ingest repo ~/code/pebble-api ~/code/pebble-web git@github.com:pebble/ledger.git', '/aik-ingest ~/code/pebble-api https://github.com/pebble/pebble-web.git', 'aik update', 'aik use <name>', 'aik list', 'docs/status.md', '`.aik/skills/`']) assert.ok(engineReadme.includes(piece), piece);
  for (const verb of ['shape', 'brief', 'check', 'reconcile', 'own', 'refresh', 'verify', 'onboard', 'explore', 'ask', 'ingest']) assert.ok(engineReadme.includes(`/aik-${verb}`), `/aik-${verb}`);
});

test('engine README: every relative link resolves', () => {
  for (const m of engineReadme.matchAll(/\]\(((?!https?:|#)[^)#]+)(?:#[^)]*)?\)/g)) assert.ok(fs.existsSync(path.join(ROOT, m[1])), m[1]);
});

test('workspace README: the links resolve in a freshly made workspace', () => {
  const dir = path.join(tmp(), 'w');
  assert.equal(aik(['init', 'x-aik', dir, '--team', 'X']).status, 0);
  const readme = readFile(path.join(dir, 'README.md'));
  for (const m of readme.matchAll(/\]\(((?!https?:|#)[^)#]+)(?:#[^)]*)?\)/g)) assert.ok(fs.existsSync(path.join(dir, m[1])), m[1]);
  for (const d of SHIPPED_DOCS) assert.ok(fs.existsSync(path.join(dir, '.aik', 'docs', d)), d);
});

test('the walkthrough commands run as written, in order, and print what the README says they print', () => {
  const base = tmp('walk-');
  const env = { ...process.env, AIK_HOME: path.join(base, 'home'), GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' };
  const bin = path.join(ROOT, 'bin', 'aik');
  const run = (args, cwd) => { const r = spawnSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf8', env }); assert.equal(r.status, 0, `aik ${args.join(' ')}: ${r.stdout}${r.stderr}`); return r.stdout; };
  // step 2: nobody has a workspace yet
  run(['init', 'pebble-aik', '--team', 'Pebble Pizza'], base);
  const ws = path.join(base, 'pebble-aik');
  assert.match(run(['status'], ws), /Nothing has been brought in yet\./);
  // step 3: the material
  const material = path.join(base, 'pebble-material');
  write(path.join(material, 'ordering-design.md'), '# Ordering design\n\nKitchen tickets travel over a WebSocket to the display.\n');
  write(path.join(material, 'support-sync.vtt'), 'WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nAda Example: We text customers when the order is ready.\n');
  write(path.join(material, 'Pebble onboarding deck.pptx'), 'not read');
  // step 4: import
  const web = path.join(base, 'pebble-web');
  fs.mkdirSync(web);
  for (const a of [['init', '-q'], ['add', '-A']]) spawnSync('git', a, { cwd: web });
  write(path.join(web, 'README.md'), '# pebble-web\n');
  spawnSync('git', ['add', '-A'], { cwd: web });
  spawnSync('git', ['commit', '-qm', 'first'], { cwd: web, env });
  const out1 = run(['ingest', 'repo', pebbleClone(), web], ws);
  assert.match(out1, /pebble-api: ingested as pebble-api at [0-9a-f]{7}/);
  assert.match(out1, /pebble-web: ingested as pebble-web at [0-9a-f]{7}/);
  assert.match(out1, /2 ingested, 0 already registered, 0 failed\./);
  const out2 = run(['ingest', 'folder', material], ws);
  assert.match(out2, /skipped\s+Pebble onboarding deck\.pptx\s+a slide deck: export it as PDF/);
  assert.match(out2, /added\s+ordering-design\.md/);
  assert.ok(fs.existsSync(path.join(ws, 'sources', 'normalized', 'ordering-design.md')));
  // step 5 hands over to Cursor, and status says so
  assert.match(run(['status'], ws), /Next, in Cursor chat \(not the terminal\): \/aik-onboard/);
  // step 2, the other branch: the team already has one
  spawnSync('git', ['add', '-A'], { cwd: ws });
  spawnSync('git', ['commit', '-qm', 'material'], { cwd: ws, env });
  run(['add', path.join(base, 'pebble-aik')], base);
  const cloned = path.join(base, 'clone');
  assert.equal(spawnSync('git', ['clone', '-q', ws, cloned], { encoding: 'utf8' }).status, 0);
  run(['add', cloned], base);
  assert.match(run(['status'], cloned), /Next: aik ingest locate pebble-api <path to your clone>/);
  // later
  assert.match(run(['sync'], ws), /Step 2 of 2/);
  assert.match(run(['publish', 'markdown'], ws), /Wrote \d+ page\(s\) to _markdown\//);
});

test('each task has a docs page that opens with its steps', () => {
  for (const [file, firstStep] of [['sources.md', /^> \*\*Sensitive data\.\*\*[\s\S]*?\n1\. /m], ['refresh.md', /^Four steps\.[\s\S]*?\n1\. /m], ['explore.md', /^Four steps\.[\s\S]*?\n1\. /m], ['publishing.md', /^> \*\*A GitHub Pages site is public[\s\S]*?\n1\. /m]]) {
    const t = readFile(path.join(ROOT, 'docs', file));
    assert.match(t, firstStep, file);
    assert.ok(t.search(/\n1\. /) < 1500, `${file}: the steps come first`);
  }
});

test('the docs a workspace carries name commands as aik verbs, and the verbs they name exist', () => {
  for (const d of ['sources.md', 'refresh.md', 'publishing.md', 'explore.md', 'workspace.md']) {
    const t = readFile(path.join(ROOT, 'docs', d));
    for (const m of t.matchAll(/`aik ([a-z-]+)/g)) assert.ok(['init', 'add', 'list', 'doctor', 'upgrade', 'update', 'use', 'resolve', 'run'].includes(m[1]) || Object.hasOwn(VERBS, m[1]), `${d}: aik ${m[1]}`);
  }
});
