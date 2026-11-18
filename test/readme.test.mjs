import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, tmp, aik, readFile, node, TEST_AIK_HOME } from './helpers.mjs';
import { renderReadme } from '../src/readme.mjs';
import { SHIPPED_DOCS } from '../src/managed.mjs';
import { VERBS } from '../engine/scripts/lib/cli-hint.mjs';

// Engine README: short plain intro, get-started commands, two cheatsheets (Cursor + terminal).
// Workspace README: task-oriented template (unchanged contract).
const BUDGET = { engine: 1050, workspace: 800 };
const ENGINE_LINE_BUDGET = 200;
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

test('engine README: line budget and plain intro before commands', () => {
  const lineCount = engineReadme.split('\n').length;
  assert.ok(lineCount <= ENGINE_LINE_BUDGET, `README.md is ${lineCount} lines (budget ${ENGINE_LINE_BUDGET})`);
  const intro = engineReadme.slice(0, engineReadme.indexOf('\n## '));
  const beforeFirstCommand = intro.slice(0, intro.indexOf('`'));
  assert.match(beforeFirstCommand, /knowledge base/i);
  assert.match(beforeFirstCommand, /cites/i);
  assert.doesNotMatch(engineReadme, /^## Limits/m);
});

test('engine README: one diagram from material to share', () => {
  assert.equal((engineReadme.match(/```mermaid/g) ?? []).length, 1);
  const diagram = /```mermaid\n([\s\S]*?)```/.exec(engineReadme)[1];
  assert.ok(diagram.split('\n').filter(Boolean).length <= 12);
  assert.match(diagram, /Material/);
  assert.match(diagram, /Workspace/);
  assert.match(diagram, /Share/);
  assert.match(engineReadme, /\*\*Cursor is required for catch-up/);
  assert.match(workspaceReadme, /\*\*Cursor is required for the catch-up part\*\*/);
});

test('engine README: get started names install, workspace, ingest, learn, ask, update', () => {
  const start = sections(engineReadme).find((s) => s.title === 'Get started');
  assert.ok(start, 'Get started section');
  const text = start.lines.join('\n');
  assert.match(text, /git clone.*aik\.git/);
  assert.match(text, /aik --version/);
  assert.match(text, /aik init/);
  assert.match(text, /--profile general/);
  assert.match(text, /aik ingest/);
  assert.match(text, /\/aik add/);
  assert.match(text, /\/aik learn/);
  assert.match(text, /git clone.*aik\.git/);
  assert.match(text, /bin\/install/);
  assert.match(text, /aik update/);
  assert.match(text, /aik update --release/);
  assert.match(text, /aik update --to vX\.Y\.Z/);
});

test('engine README: seven everyday words and advanced names', () => {
  const cheat = sections(engineReadme).find((s) => s.title.startsWith('Cheatsheet — Cursor'));
  assert.ok(cheat, 'Cursor cheatsheet');
  const text = cheat.lines.join('\n');
  for (const w of ['add', 'learn', 'ask', 'prepare', 'check', 'handover', 'share']) {
    assert.match(text, new RegExp(`\\*\\*${w}\\*\\*`), w);
  }
  for (const verb of ['ingest', 'onboard', 'explore', 'learn-code', 'shape', 'brief', 'check-change', 'verify', 'refresh', 'reconcile', 'own', 'publish']) {
    assert.ok(text.includes(`/aik-${verb}`), `/aik-${verb}`);
  }
});

test('engine README: any-field note and license', () => {
  const field = sections(engineReadme).find((s) => s.title === 'Works for any field');
  assert.ok(field, 'Works for any field');
  const text = field.lines.join('\n');
  assert.match(text, /knowledge\.profile/);
  assert.match(text, /knowledge\.field/);
  assert.match(text, /knowledge\.audience/);
  assert.match(text, /examples\/demo-workspace/);
  assert.match(text, /examples\/general-demo/);
  assert.match(engineReadme, /Apache License/i);
  assert.match(engineReadme, /CONTRIBUTING\.md/);
  assert.match(engineReadme, /CLA\.md/);
});

for (const [name, text] of [['engine README', engineReadme], ['workspace README', workspaceReadme]]) {
  test(`${name}: the cautions survive, in the right place`, () => {
    const at = (re) => text.search(re);
    const note = at(/^> .*committed.*policy/m);
    assert.ok(note > 0, 'the sensitive-data note');
    assert.ok(note < at(/aik ingest (repo|folder)/), 'it comes before importing');
    const pub = at(/^\s*> A GitHub Pages site is public on most plans, even for a private repository\.$/m);
    assert.ok(pub > 0, 'the public-site warning is one line');
    assert.match(text, /\[[Ww]hat is and is not built\]\([^)]*status\.md\)/);
  });
  test(`${name}: every aik command and slash skill it shows exists`, () => {
    const help = aik(['help']).stdout;
    const core = new Set(['init', 'add', 'remove', 'list', 'doctor', 'upgrade', 'update', 'use', 'resolve', 'help', 'uninstall', '--version']);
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

test('engine README: nothing stale; core commands and docs link stay', () => {
  assert.doesNotMatch(engineReadme, /self-update/);
  assert.doesNotMatch(engineReadme, /--id\b/);
  assert.doesNotMatch(engineReadme, /open (the|this|that|your) (workspace|folder)|open the folder that holds|File > Open Folder/i);
  for (const piece of ['aik update', 'aik use', 'aik list', 'docs/status.md', 'aik init', 'aik ingest', '/aik add', 'docs/']) {
    assert.ok(engineReadme.includes(piece), piece);
  }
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