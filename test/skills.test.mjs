import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';
import { skillVerbs } from '../src/globalskills.mjs';
import { walk } from '../engine/scripts/lib/fs-safe.mjs';
import { parse } from '../engine/scripts/lib/yaml-lite.mjs';

const skillsDir = path.join(ROOT, 'engine', 'skills');
const skills = fs.readdirSync(skillsDir);

test('there is one skill folder per router verb, each a valid Cursor skill', () => {
  assert.deepEqual(skills.sort(), skillVerbs().map((v) => `aik-${v}`).sort());
  for (const s of skills) {
    const text = fs.readFileSync(path.join(skillsDir, s, 'SKILL.md'), 'utf8');
    const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
    assert.ok(m, `${s}: frontmatter`);
    const fm = parse(m[1]);
    assert.equal(fm.name, s);
    assert.match(fm.name, /^[a-z0-9-]{1,64}$/);
    assert.ok(fm.description.length > 40 && fm.description.length <= 1024, `${s}: description length`);
    assert.match(fm.description, /Use when/);
    assert.ok(text.split('\n').length < 500, `${s}: under 500 lines`);
    // supporting files are linked one level deep and exist
    for (const l of text.matchAll(/\]\(([^)#]+\.md)\)/g)) assert.ok(fs.existsSync(path.join(skillsDir, s, l[1])), `${s}: ${l[1]} exists`);
  }
});

test('skills, rules and READMEs only mention scripts and flags that exist', () => {
  const docs = [
    ...walk(skillsDir).map((f) => path.join(skillsDir, f)),
    path.join(ROOT, 'engine', 'AGENTS.md'),
    path.join(ROOT, 'engine', 'WORKING-AGREEMENT.md'),
    path.join(ROOT, 'docs', 'lifecycle.md'),
    path.join(ROOT, 'workspace-template', 'README.md'),
    path.join(ROOT, 'README.md'),
    ...walk(path.join(ROOT, 'engine', 'adapters')).map((f) => path.join(ROOT, 'engine', 'adapters', f)),
  ].filter((f) => f.endsWith('.md'));
  let checked = 0;
  for (const doc of docs) {
    const text = fs.readFileSync(doc, 'utf8');
    for (const m of text.matchAll(/node (?:\.\.\/)?(scripts\/[\w-]+\.mjs)([^\n`]*)/g)) {
      const src = path.join(ROOT, 'engine', m[1]);
      assert.ok(fs.existsSync(src), `${path.relative(ROOT, doc)} mentions missing ${m[1]}`);
      const code = fs.readFileSync(src, 'utf8');
      for (const f of m[2].matchAll(/--([a-z][\w-]*)/g)) {
        assert.ok(code.includes(f[1]), `${path.relative(ROOT, doc)}: ${m[1]} has no --${f[1]}`);
        checked++;
      }
    }
  }
  assert.ok(checked > 10);
});

test('each skill names a real playbook; check, refresh and reconcile use the six delta labels; menus list agreed options', () => {
  const std = path.join(ROOT, 'global', 'standards', 'professional-work', 'playbooks');
  for (const s of skills) {
    const text = fs.readFileSync(path.join(skillsDir, s, 'SKILL.md'), 'utf8');
    const m = /playbooks\/([a-z-]+)\/playbook\.md/.exec(text) ?? /\*\*Standards:\*\*[\s\S]*playbooks\/([a-z-]+)\//.exec(text);
    assert.ok(m, `${s}: Standards playbook`);
    assert.ok(fs.existsSync(path.join(std, m[1], 'playbook.md')), m[1]);
  }
  for (const verb of ['check-change', 'refresh', 'reconcile']) {
    const t = fs.readFileSync(path.join(skillsDir, `aik-${verb}`, 'SKILL.md'), 'utf8');
    for (const label of ['NEW', 'CHANGED', 'REMOVED', 'UNCHANGED', 'IMPACTED', 'OPEN']) assert.ok(t.includes(label), `${verb} ${label}`);
  }
  const learnMenu = fs.readFileSync(path.join(skillsDir, 'aik-learn/SKILL.md'), 'utf8');
  for (const opt of ['Get oriented', 'Explore questions', 'Document the code']) assert.ok(learnMenu.includes(opt), opt);
  const checkMenu = fs.readFileSync(path.join(skillsDir, 'aik-check/SKILL.md'), 'utf8');
  for (const opt of ['Compare a change with its item', 'Second opinion on one page', 'Update out-of-date pages', 'List where documents disagree']) assert.ok(checkMenu.includes(opt), opt);
});

test('every page template carries frontmatter and an Evidence section', () => {
  for (const f of walk(path.join(ROOT, 'engine', 'templates')).filter((x) => !x.includes('/'))) {
    const text = fs.readFileSync(path.join(ROOT, 'engine', 'templates', f), 'utf8');
    assert.match(text, /^## Evidence/m, `${f}: Evidence section`);
    assert.match(text, /^---\ntitle:/, `${f}: frontmatter`);
  }
});

test('skills infer the reader\'s field and role and say it in one line; none offers a fixed role list or writes a per-role reading-path file', () => {
  for (const verb of ['onboard', 'explore', 'ask', 'learn', 'learn-code', 'brief', 'prepare']) {
    const text = fs.readFileSync(path.join(skillsDir, `aik-${verb}`, 'SKILL.md'), 'utf8');
    assert.match(text, /state the inference in ONE line/i, `aik-${verb}: one-line inference instruction`);
    assert.match(text, /knowledge\.field|their own words|what (?:they|the person) (?:typed|said)/i, `aik-${verb}: infers from the person's words or the workspace`);
    assert.doesNotMatch(text, /One option per entry of `roles:`|ask once for the role id|\*\*Ask which role\*\*/, `aik-${verb}: no fixed role list`);
  }
  for (const f of walk(skillsDir).filter((x) => x.endsWith('.md'))) {
    const text = fs.readFileSync(path.join(skillsDir, f), 'utf8');
    assert.doesNotMatch(text, /roles\/<role>\.md|roles\/\$\{?role/, `${f}: no instruction to write roles/<role>.md`);
    assert.doesNotMatch(text, /(?:create|write)[^\n]{0,40}`roles\//i, `${f}: no instruction to create files under roles/`);
  }
  for (const f of ['global/skills/aik/SKILL.md', 'global/router.template.md']) {
    const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.match(text, /infer/i, `${f}: the front door leaves role inference to the workspace skill`);
    assert.doesNotMatch(text, /roles\/<role>\.md/, f);
  }
});

test('page templates are optional starting points: every one says so, none points at a per-role reading path, and start-here has no role section', () => {
  const dir = path.join(ROOT, 'engine', 'templates');
  for (const f of walk(dir).filter((x) => x.endsWith('.md') && !x.includes('/'))) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.match(text, /Optional starting point/, `${f}: says it is not a schema`);
    assert.doesNotMatch(text, /roles\/<role>|Reading path for/, `${f}: no per-role path`);
  }
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'start-here.md'), 'utf8'), /Your reading path/);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'service-depth.md'), 'utf8'), /Fill every section/);
});

test('the expert-writing standard exists, every writing skill and AGENTS.md point at it, aik-verify checks it, and the templates carry no "not found" placeholders', () => {
  const playbook = fs.readFileSync(path.join(ROOT, 'global', 'standards', 'professional-work', 'playbooks', 'knowledge-work', 'playbook.md'), 'utf8');
  const section = playbook.slice(playbook.indexOf('## 12. Write as an expert practitioner'));
  assert.ok(section.length > 500, 'section 12 exists');
  for (const part of ['### Who you are', '### Who reads', '### What good looks like', '### What to leave out', '### Voice', '### Before you save']) assert.ok(section.includes(part), part);
  assert.match(section, /grounding wins/i, 'grounding rules win over style');
  assert.match(section, /annotated source tree/i);
  assert.match(section, /ledger|flow of funds/i);
  assert.match(section, /control matrix/i);
  assert.match(section, /placeholder-content/);
  for (const skill of ['aik-learn', 'aik-learn-code', 'aik-onboard', 'aik-refresh', 'aik-ask', 'aik-publish', 'aik-verify']) {
    const text = fs.readFileSync(path.join(skillsDir, skill, 'SKILL.md'), 'utf8');
    assert.match(text, /\*\*Writing:\*\*[^\n]*Write as an expert practitioner[^\n]*playbooks\/knowledge-work\/playbook\.md[^\n]*section 12/, `${skill}: references the standard`);
  }
  const verify = fs.readFileSync(path.join(skillsDir, 'aik-verify', 'SKILL.md'), 'utf8');
  assert.match(verify, /placeholder-content/, 'verify checks the placeholder rule');
  assert.match(verify, /process talk/, 'verify checks for meta talk');
  assert.match(verify, /Whatever the removal empties goes too/, 'removing an unsupported statement does not leave a hollow row or heading');
  const agents = fs.readFileSync(path.join(ROOT, 'engine', 'AGENTS.md'), 'utf8');
  assert.match(agents, /Binding for every page, answer and document you write/);
  assert.match(agents, /knowledge-work\/playbook\.md`, section 12/);
  for (const f of walk(path.join(ROOT, 'engine', 'templates')).filter((x) => x.endsWith('.md'))) {
    const text = fs.readFileSync(path.join(ROOT, 'engine', 'templates', f), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    assert.doesNotMatch(text, /\bor "not found"|\bor unknown>|<none\b|\|\s*(?:not found|unknown|n\/a|none)\s*\|/i, `${f}: no filler placeholder`);
  }
});
