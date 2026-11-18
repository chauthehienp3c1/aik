import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSidebar } from '../engine/scripts/lib/site.mjs';
import { buildNewcomerSidebar, sidebarTreeLines } from '../engine/scripts/lib/site-sidebar.mjs';
import { kbSectionGaps, newcomerSectionOf } from '../engine/scripts/lib/kb-sections.mjs';
import { copyDemo, tmp, write } from './helpers.mjs';
import path from 'node:path';

const page = (rel, body, data = {}) => ({
  rel, body, text: '', data: { title: rel, evidence: 'documented-only', ...data },
});

test('newcomer sidebar order hides overview duplicates and flattens current/', () => {
  const pages = [
    page('kb/index.md', '# Home\n'),
    page('kb/orientation.md', '# Ori\n', { summary: 'Ten-minute overview.' }),
    page('kb/glossary.md', '# G\n', { summary: 'Terms.' }),
    page('kb/system/map.md', '# Map\n'),
    page('kb/system/api-gateway.md', '# GW\n'),
    page('kb/flows/overview.md', '# Flows\n', { summary: 'Flow index.' }),
    page('kb/flows/gateway-auth-verify.md', '# F1\n'),
    page('kb/flows/config-bootstrap.md', '# F2\n'),
    page('kb/current/overview.md', '# Current\n'),
    page('kb/delivery/local-setup.md', '# Local\n'),
    page('kb/delivery/health.md', '# H\n'),
    page('kb/decisions/overview.md', '# Dec\n', { summary: 'ADR index.' }),
    page('kb/decisions/0001-x.md', '# D1\n'),
    page('kb/decisions/0002-y.md', '# D2\n'),
    page('roles/developer.md', '# Dev\n'),
    page('kb/aik-all-pages.md', '# All\n'),
  ];
  const sidebar = buildNewcomerSidebar(pages);
  assert.deepEqual(sidebar.slice(0, 2), ['index', 'aik-all-pages']);
  const labels = sidebar.filter((x) => typeof x === 'object').map((x) => x.label);
  assert.deepEqual(labels.slice(0, 5), [
    'Start here',
    'System and services',
    'Business logic and flows',
    'What the team is working on',
    'Glossary and reference',
  ]);
  const flows = sidebar.find((x) => x.label === 'Business logic and flows');
  assert.ok(flows);
  assert.deepEqual(flows.items.sort(), ['flows/config-bootstrap', 'flows/gateway-auth-verify']);
  const work = sidebar.find((x) => x.label === 'What the team is working on');
  assert.ok(work.items.includes('current/overview'));
  assert.ok(!work.items.includes('decisions/overview'));
  assert.ok(work.items.includes('decisions/0001-x'));
  const tree = sidebarTreeLines(sidebar);
  assert.ok(tree.some((l) => l.includes('[Start here]')));
  assert.ok(!sidebar.some((x) => typeof x === 'object' && /reading/i.test(x.label)), 'no Reading paths category');
  assert.ok(!tree.some((l) => /reading paths/i.test(l)));
});

test('roles/ listed in include renders as a normal Roles folder, after the kb sections', () => {
  const pages = [
    page('kb/index.md', '# Home\n'),
    page('kb/orientation.md', '# Ori\n'),
    page('roles/developer.md', '# Dev\n'),
    page('roles/qa.md', '# QA\n'),
    page('work/PEB-1/story.md', '# S\n'),
  ];
  const sidebar = buildNewcomerSidebar(pages);
  const labels = sidebar.filter((x) => typeof x === 'object').map((x) => x.label);
  assert.deepEqual(labels, ['Start here', 'Work', 'Roles']);
  const roles = sidebar.find((x) => x.label === 'Roles');
  assert.deepEqual(roles, { type: 'category', label: 'Roles', collapsed: true, items: ['roles/developer', 'roles/qa'] });
});

test('general profile uses neutral section labels; section keys and order are unchanged', () => {
  const pages = [
    page('kb/index.md', '# Home\n'),
    page('kb/orientation.md', '# Ori\n'),
    page('kb/system/map.md', '# Map\n'),
    page('kb/flows/intake.md', '# F\n'),
    page('kb/current/overview.md', '# C\n'),
    page('kb/glossary.md', '# G\n'),
  ];
  const labels = (profile) => buildNewcomerSidebar(pages, { profile }).filter((x) => typeof x === 'object').map((x) => x.label);
  assert.deepEqual(labels('general'), ['Start here', 'How it is organised', 'How work flows', 'Current work', 'Reference']);
  assert.deepEqual(labels('software'), ['Start here', 'System and services', 'Business logic and flows', 'What the team is working on', 'Glossary and reference']);
  assert.deepEqual(labels(undefined), labels('software'), 'software is the default');
  assert.equal(buildSidebar(pages, { siteUx: true, profile: 'general' })[1].label, 'Start here');
  const combined = JSON.stringify(buildNewcomerSidebar(pages, { profile: 'general' }));
  assert.doesNotMatch(combined, /System and services|Business logic/);
});

test('buildSidebar uses legacy tree without siteUx', () => {
  const pages = [
    page('kb/index.md', '# Home\n\n- [Glossary](glossary.md)\n'),
    page('kb/glossary.md', '# G\n'),
    page('roles/developer.md', '# D\n'),
  ];
  const legacy = buildSidebar(pages);
  assert.equal(legacy[1].label, 'Knowledge base');
});

test('buildSidebar uses newcomer path with siteUx', () => {
  const pages = [page('kb/index.md', '# H\n'), page('kb/orientation.md', '# O\n')];
  const s = buildSidebar(pages, { siteUx: true });
  assert.equal(s[1].label, 'Start here');
});

test('kbSectionGaps lists empty topics with ingest hints', () => {
  const ws = tmp('kbgap-');
  write(path.join(ws, 'kb', 'domain', 'overview.md'), '---\ntitle: D\nsummary: Not filled in yet.\nstatus: placeholder\n---\n# D\n');
  write(path.join(ws, 'sources', 'manifest.yaml'), 'sources: []\n');
  write(path.join(ws, 'aik.config.yaml'), 'schema_version: 4\nworkspace: t\nteam: T\nengine_version: "0.15.0"\n');
  const gaps = kbSectionGaps(ws);
  const domain = gaps.find((g) => g.topic === 'domain');
  assert.ok(domain);
  assert.match(domain.hint, /onboard|domain/i);
});

test('newcomerSectionOf maps glossary to reference not start', () => {
  assert.equal(newcomerSectionOf('kb/glossary.md'), 'reference');
  assert.equal(newcomerSectionOf('kb/orientation.md'), 'start');
});