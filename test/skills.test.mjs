import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';
import { walk } from '../engine/scripts/lib/fs-safe.mjs';
import { parse } from '../engine/scripts/lib/yaml-lite.mjs';

const skillsDir = path.join(ROOT, 'engine', 'skills');
const skills = fs.readdirSync(skillsDir);

test('there are exactly the thirteen skills, each a valid Cursor skill', () => {
  assert.deepEqual(skills.sort(), ['aik-ask', 'aik-brief', 'aik-check', 'aik-explore', 'aik-ingest', 'aik-learn', 'aik-onboard', 'aik-own', 'aik-publish', 'aik-reconcile', 'aik-refresh', 'aik-shape', 'aik-verify']);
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

test('every page template carries frontmatter and an Evidence section', () => {
  for (const f of walk(path.join(ROOT, 'engine', 'templates')).filter((x) => !x.includes('/'))) {
    const text = fs.readFileSync(path.join(ROOT, 'engine', 'templates', f), 'utf8');
    assert.match(text, /^## Evidence/m, `${f}: Evidence section`);
    assert.match(text, /^---\ntitle:/, `${f}: frontmatter`);
  }
});
