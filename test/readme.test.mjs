import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, tmp, atlas, readFile, node } from './helpers.mjs';
import { renderReadme } from '../src/readme.mjs';
import { SHIPPED_DOCS } from '../src/managed.mjs';

// The READMEs are an index of tasks: a handful of one-line steps each, one link per task.
// Word budgets (before v0.5.0 they were 3540 and 1979 words).
const BUDGET = { engine: 450, workspace: 350 };
const words = (t) => t.trim().split(/\s+/).length;

const engineReadme = readFile(path.join(ROOT, 'README.md'));
const workspaceReadme = renderReadme(ROOT, { name: 'x-atlas', team: 'X' });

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

for (const [name, text] of [['engine README', engineReadme], ['workspace README', workspaceReadme]]) {
  test(`${name}: tasks in order, each a few numbered one-line steps, no tables or diagrams`, () => {
    const titles = sections(text).map((s) => s.title);
    const want = name === 'engine README' ? ['Install', 'Onboard to a team', 'Add your sources', 'Refresh', 'Publish'] : ['Get started', 'Add sources', 'Refresh', 'Publish'];
    assert.deepEqual(titles.slice(0, want.length), want);
    assert.doesNotMatch(text, /^\|.*\|$/m, 'no tables');
    assert.doesNotMatch(text, /```mermaid/);
    for (const s of sections(text).slice(0, want.length)) {
      const steps = s.lines.filter((l) => /^\d+\.\s/.test(l));
      assert.ok(steps.length >= 2 && steps.length <= 6, `${s.title}: ${steps.length} steps`);
      steps.forEach((l, i) => assert.ok(l.startsWith(`${i + 1}. `), `${s.title}: steps are numbered in order`));
      for (const l of steps) assert.ok(words(l) <= 32, `${s.title}: a step should be one short line: "${l}"`);
      const links = s.lines.join('\n').match(/\]\((?!https?:)[^)]*docs\/[^)]*\)/g) ?? [];
      assert.ok(links.length <= 1, `${s.title}: at most one link to a docs page`);
    }
  });
}

test('the three lines that must survive the cut are there, and in the right place', () => {
  for (const text of [engineReadme, workspaceReadme]) {
    const at = (re) => text.search(re);
    const note = at(/^> .*committed.*policy/m);
    assert.ok(note > 0, 'the sensitive-data note');
    assert.ok(note < at(/\/atlas-ingest|ingest\.mjs folder/), 'it comes before ingesting');
    const pub = at(/^> A GitHub Pages site is public on most plans, even for a private repository\.$/m);
    assert.ok(pub > 0, 'the public-site warning is one line');
    assert.ok(pub < at(/publish\.mjs/), 'it comes before publishing');
    assert.match(text, /\[What is and is not built\]\([^)]*status\.md\)/);
  }
});

test('engine README: every command and skill it names exists', () => {
  for (const text of [engineReadme, workspaceReadme]) {
    for (const m of text.matchAll(/node scripts\/([a-z-]+\.mjs)/g)) assert.ok(fs.existsSync(path.join(ROOT, 'engine', 'scripts', m[1])), m[1]);
    for (const m of text.matchAll(/\/(atlas-[a-z]+)/g)) assert.ok(fs.existsSync(path.join(ROOT, 'engine', 'skills', m[1], 'SKILL.md')), m[1]);
  }
  for (const sub of ['init', 'add', 'self-update', 'upgrade']) assert.match(engineReadme, new RegExp(`atlas ${sub}`));
  const help = node([path.join(ROOT, 'engine', 'scripts', 'ingest.mjs'), '--help']).stdout;
  for (const sub of ['folder', 'locate']) assert.match(help, new RegExp(`ingest\\.mjs ${sub}`));
  assert.match(node([path.join(ROOT, 'engine', 'scripts', 'publish.mjs'), '--help']).stdout, /markdown[\s\S]*pages[\s\S]*confluence/);
});

test('engine README: every relative link resolves', () => {
  for (const m of engineReadme.matchAll(/\]\(((?!https?:|#)[^)#]+)(?:#[^)]*)?\)/g)) assert.ok(fs.existsSync(path.join(ROOT, m[1])), m[1]);
});

test('workspace README: the links resolve in a freshly made workspace', () => {
  const dir = path.join(tmp(), 'w');
  assert.equal(atlas(['init', 'x-atlas', dir, '--team', 'X']).status, 0);
  const readme = readFile(path.join(dir, 'README.md'));
  for (const m of readme.matchAll(/\]\(((?!https?:|#)[^)#]+)(?:#[^)]*)?\)/g)) assert.ok(fs.existsSync(path.join(dir, m[1])), m[1]);
  for (const d of SHIPPED_DOCS) assert.ok(fs.existsSync(path.join(dir, '.atlas', 'docs', d)), d);
});

test('each task has a docs page that opens with its steps', () => {
  for (const [file, firstStep] of [['sources.md', /^> \*\*Sensitive data\.\*\*[\s\S]*?\n1\. /m], ['refresh.md', /^Four steps\.[\s\S]*?\n1\. /m], ['publishing.md', /^> \*\*A GitHub Pages site is public[\s\S]*?\n1\. /m]]) {
    const t = readFile(path.join(ROOT, 'docs', file));
    assert.match(t, firstStep, file);
    assert.ok(t.search(/\n1\. /) < 1500, `${file}: the steps come first`);
  }
});
