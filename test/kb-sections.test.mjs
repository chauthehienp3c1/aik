import test from 'node:test';
import assert from 'node:assert/strict';
import { sectionSummaryFromPages, newcomerSections, newcomerSectionOf } from '../engine/scripts/lib/kb-sections.mjs';

test('sectionSummaryFromPages uses real summaries only', () => {
  const text = sectionSummaryFromPages([
    { data: { summary: 'First topic.' } },
    { data: { summary: 'Not filled in yet. Waiting.' } },
    { data: { summary: 'Second.' } },
  ]);
  assert.match(text, /First topic/);
  assert.match(text, /Second/);
  assert.doesNotMatch(text, /Not filled in yet/);
});

test('newcomerSections: software keeps its labels, general is neutral, keys and order match', () => {
  const sw = newcomerSections('software');
  const gen = newcomerSections('general');
  assert.deepEqual(sw.map((s) => s.label), ['Start here', 'System and services', 'Business logic and flows', 'What the team is working on', 'Glossary and reference']);
  assert.deepEqual(gen.map((s) => s.label), ['Start here', 'How it is organised', 'How work flows', 'Current work', 'Reference']);
  assert.deepEqual(gen.map((s) => s.key), sw.map((s) => s.key));
  assert.deepEqual(newcomerSections(), sw);
  assert.equal(newcomerSectionOf('roles/developer.md'), null, 'roles/ is not a kb newcomer section');
});
