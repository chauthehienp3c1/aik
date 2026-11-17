import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { copyDemo, write, tmp } from './helpers.mjs';
import { serviceFlowLinkGaps, sectionSummaryFromPages } from '../engine/scripts/lib/kb-sections.mjs';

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