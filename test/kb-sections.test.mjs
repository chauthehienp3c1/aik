import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { copyDemo, write, tmp } from './helpers.mjs';
import { serviceFlowLinkGaps, sectionSummaryFromPages, newcomerSections, newcomerSectionOf } from '../engine/scripts/lib/kb-sections.mjs';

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

test('serviceFlowLinkGaps flags service pages without flow files', () => {
  const ws = tmp('flowgap-');
  write(path.join(ws, 'kb', 'system', 'api-gateway.md'), '---\ntitle: GW\nevidence: documented-only\n---\n# GW\nNo flow link.\n');
  write(path.join(ws, 'kb', 'system', 'map.md'), '---\ntitle: M\nevidence: documented-only\n---\n# M\n');
  const gaps = serviceFlowLinkGaps(ws).filter((g) => g.service === 'kb/system/api-gateway.md');
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].service, 'kb/system/api-gateway.md');
  assert.match(gaps[0].suggest, /api-gateway/);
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
