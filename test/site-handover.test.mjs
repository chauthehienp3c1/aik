import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { copyDemo, copyDemoWithClone, tmp, write, readFile, ROOT, node, edit } from './helpers.mjs';
import { buildHandoverBundle, HANDOVER_MARKER } from '../engine/scripts/lib/site-handover-bundle.mjs';
import {
  exportSiteHandover, refuseHandoverIncompatibleFlags, siteConvertOpts,
} from '../engine/scripts/lib/site-publish-handover.mjs';
import { resolveTeamSkillPath, expandUserPath } from '../engine/scripts/lib/adapters.mjs';
import { publishSite } from '../engine/scripts/publish.mjs';
import { loadConfig } from '../engine/scripts/lib/workspace.mjs';
import {
  DEFAULT_INCLUDE, DEFAULT_EXCLUDE, gatherPages, prepareOut,
} from '../engine/scripts/lib/publish.mjs';
import { convertPages, buildSidebar, assertConvertedDocLinks } from '../engine/scripts/lib/site.mjs';

const publish = (ws, args, opts = {}) => node([path.join(ws, 'scripts', 'publish.mjs'), '--workspace', ws, ...args], opts);

const page = (rel, body, data = null, title) => ({
  rel, text: '', data, body, title: title ?? /^#\s+(.+)$/m.exec(body)?.[1] ?? rel,
});

function setupHandoverWs() {
  const ws = copyDemoWithClone();
  write(path.join(ws, 'adapters', 'pub', 'SKILL.md'), '---\nname: pub\nprovides: [site.publish]\n---\n# pub\n');
  const localPath = path.join(ws, '.aik', 'local.yaml');
  const local = fs.existsSync(localPath) ? readFile(localPath).trimEnd() : '';
  write(localPath, `${local}\nadapters:\n  publish-site: { kind: skill, name: pub, path: adapters/pub }\n`);
  return ws;
}

test('handover page set and link resolution match the Docusaurus convertPages path', () => {
  const ws = copyDemoWithClone();
  const config = loadConfig(ws);
  const entry = config.publish?.find((e) => e.target === 'site') ?? { target: 'site' };
  const { pages, left } = gatherPages(ws, {
    include: entry.include ?? DEFAULT_INCLUDE,
    exclude: entry.exclude ?? DEFAULT_EXCLUDE,
  });
  const opts = siteConvertOpts(config, entry, { ws, commit: 'c0ffee', stamp: null, left });
  const site = convertPages(pages, opts);
  const bundle = buildHandoverBundle(ws, {
    pages, left, outRel: '_parity', team: config.team, commit: 'c0ffee', config,
    adapter: { provider: { kind: 'skill', name: 'x' }, origin: 'team', from: 'test' },
    entry, engineVersion: config.engine_version,
  });
  const handoverRels = bundle.handover.pages.map((p) => p.rel).sort();
  const siteRels = site.pages.map((p) => p.rel).sort();
  assert.deepEqual(handoverRels, siteRels);
  assert.equal(bundle.handover.counts.published, site.docs.length);
  assert.equal(bundle.handover.counts.unresolved_links, site.unresolved.length);
  assert.equal(bundle.unresolved.length, site.unresolved.length);
});

test('handover bundle layout, neutral front matter, landing, all-pages, shipped sidebar', () => {
  const ws = copyDemo();
  const skillDir = path.join(ws, 'adapters', 'site-pub');
  fs.mkdirSync(skillDir, { recursive: true });
  write(path.join(skillDir, 'SKILL.md'), '---\nname: site-pub\nprovides: [site.publish]\n---\n# pub\n');
  const pages = [
    page('kb/index.md', '# Home\n\nSee [ori](orientation.md).\n', { evidence: 'documented-only' }),
    page('kb/orientation.md', '# Ori\n', { evidence: 'documented-only' }),
  ];
  const config = loadConfig(ws);
  const entry = { target: 'site' };
  const left = [];
  const outRel = '_handover-test';
  const sidebarBefore = buildSidebar(
    convertPages(pages, siteConvertOpts(config, entry, { ws, commit: 'abc', stamp: null, left })).pages,
    { siteUx: true },
  );
  const bundle = buildHandoverBundle(ws, {
    pages, left, outRel, team: 'T', workspace: 'w', commit: 'abc', config: { workspace: 'w', roles: [] },
    adapter: { provider: { kind: 'skill', name: 'site-pub' }, origin: 'team', from: 'test' },
    entry, engineVersion: '0.15.1',
    teamSkillPath: path.join(skillDir, 'SKILL.md'),
  });
  assert.ok(fs.existsSync(path.join(ws, outRel, HANDOVER_MARKER)));
  assert.ok(fs.existsSync(path.join(ws, outRel, 'handover.json')));
  assert.ok(fs.existsSync(path.join(ws, outRel, 'pages/kb/index.md')));
  assert.ok(fs.existsSync(path.join(ws, outRel, 'pages/kb/aik-all-pages.md')));
  const handover = JSON.parse(fs.readFileSync(path.join(ws, outRel, 'handover.json'), 'utf8'));
  assert.equal(handover.schema_version, 1);
  assert.equal(handover.kind, 'aik-publish-handover');
  assert.ok(handover.engine_version);
  assert.ok(handover.generated_at);
  assert.ok(handover.workspace_name);
  assert.ok(handover.adapter?.key === 'publish-site');
  assert.ok(Array.isArray(handover.pages) && handover.pages.length >= 2);
  assert.ok(Array.isArray(handover.nav));
  assert.ok(Array.isArray(handover.sidebar));
  assert.ok(handover.landing?.path);
  assert.ok(handover.all_pages?.path);
  assert.deepEqual(JSON.parse(readFile(path.join(ws, outRel, 'sidebars.generated.json'))), handover.sidebar);
  assert.deepEqual(JSON.parse(readFile(path.join(ws, outRel, 'sidebars/docusaurus.json'))), handover.sidebar);
  assert.deepEqual(handover.sidebar, sidebarBefore);
  assert.ok(handover.pages.every((x) => x.kind !== 'role'), 'no role kind in the page index');
  const landing = fs.readFileSync(path.join(ws, outRel, 'pages/kb/index.md'), 'utf8');
  assert.match(landing, /\]\(orientation\.md\)/);
  assert.doesNotMatch(landing, /^id:/m);
  assert.doesNotMatch(landing, /^sidebar_position:/m);
  assert.doesNotMatch(landing, /^slug:/m);
  const legacy = JSON.parse(readFile(path.join(ws, outRel, 'aik-publish-index.json')));
  assert.deepEqual(legacy.sidebar, handover.sidebar);
});

test('handover landing and handover.json counts match site-path coverage and inventory status', () => {
  const ws = copyDemoWithClone();
  fs.mkdirSync(path.join(ws, 'sources', 'inventory'), { recursive: true });
  write(path.join(ws, 'sources/inventory', 'api-gateway.json'), JSON.stringify({
    items: [{ kind: 'http-endpoint', path: 'README.md', start: 1, end: 1, name: 'ping', repo: 'api-gateway', commit: 'a'.repeat(40) }],
  }));
  const config = loadConfig(ws);
  const { pages, left } = gatherPages(ws, { include: DEFAULT_INCLUDE, exclude: DEFAULT_EXCLUDE });
  buildHandoverBundle(ws, {
    pages, left, outRel: '_cov-handover', team: config.team, commit: 'abc', config, entry: { target: 'site' },
    adapter: { provider: { kind: 'skill', name: 'x' }, origin: 'team', from: 't' },
    engineVersion: config.engine_version,
  });
  const landing = readFile(path.join(ws, '_cov-handover', 'pages/kb/index.md'));
  assert.match(landing, /Citation coverage:/);
  assert.match(landing, /Inventory totals/);
  const handover = JSON.parse(readFile(path.join(ws, '_cov-handover', 'handover.json')));
  assert.equal(typeof handover.counts.doc_citation_pct, 'number');
  assert.equal(typeof handover.counts.inventory_citation_pct, 'number');
  assert.ok(handover.counts.inventory_repos >= 1);
});

test('handover pages keep resolved internal links and citation footnotes', () => {
  const ws = copyDemoWithClone();
  const config = loadConfig(ws);
  const entry = { target: 'site', clickable_citations: true };
  const { pages, left } = gatherPages(ws, { include: DEFAULT_INCLUDE, exclude: DEFAULT_EXCLUDE });
  buildHandoverBundle(ws, {
    pages, left, outRel: '_cite', team: config.team, commit: 'abc', config, entry,
    adapter: { provider: { kind: 'skill', name: 'x' }, origin: 'team', from: 't' },
    engineVersion: config.engine_version,
  });
  const landing = readFile(path.join(ws, '_cite', 'pages/kb/index.md'));
  assert.match(landing, /\]\([^)]+\.md/);
  const map = readFile(path.join(ws, '_cite', 'pages/kb/system/map.md'));
  assert.match(map, /\[\^1\]: \[pebble-api@2d462c2\]/);
});

test('handover refuses docusaurus-only flags', () => {
  for (const [vals, re] of [
    [{ deploy: true }, /deploy/],
    [{ template: 'default' }, /template/],
    [{ serve: true }, /serve/],
  ]) {
    assert.throws(() => refuseHandoverIncompatibleFlags({ values: vals }), re);
  }
});

test('publish site handover does not call npm or prompt for template', async () => {
  const ws = setupHandoverWs();
  let npmCalls = 0;
  let asked = 0;
  const lines = [];
  await publishSite(ws, loadConfig(ws), { target: 'site' }, { values: {} }, {
    out: (l) => lines.push(l),
    run: (cmd) => { if (cmd === 'npm' || String(cmd).includes('npm')) npmCalls++; return { status: 0, stdout: '', stderr: '' }; },
    ask: async () => { asked++; return 'default'; },
    isTty: () => true,
  });
  assert.equal(npmCalls, 0);
  assert.equal(asked, 0);
  assert.ok(lines.some((l) => l.includes('Handover:')));
  assert.ok(lines.some((l) => l.includes('unresolved link')));
  assert.ok(fs.existsSync(path.join(ws, '_site-handover', 'handover.json')));
});

test('cli publish site handover refuses deploy template serve', () => {
  const ws = setupHandoverWs();
  for (const extra of [['--deploy'], ['--template', 'default'], ['--serve']]) {
    const r = publish(ws, ['site', ...extra]);
    assert.equal(r.status, 1, extra.join(' '));
    assert.match(r.stderr + r.stdout, /publish-site adapter|template|deploy|serve/i);
  }
});

test('link check failure throws Not publishing (same gate as site path)', () => {
  assert.throws(
    () => assertConvertedDocLinks([{ path: 'index.md', text: 'See [x](missing/secret.md).\n' }]),
    /Not publishing:/,
  );
  const ws = copyDemo();
  const fakePat = ['ghp_', 'abcdefghijklmnopqrstuvwxyz', '0123456789ABCD'].join('');
  edit(ws, 'kb/glossary.md', '# Glossary', `# Glossary\n\nA token: ${fakePat}\n`);
  write(path.join(ws, 'adapters', 'pub', 'SKILL.md'), '---\nprovides: [site.publish]\n---\n');
  write(path.join(ws, '.aik', 'local.yaml'), 'adapters:\n  publish-site: { kind: skill, name: pub, path: adapters/pub }\n');
  const r = publish(ws, ['site']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /does not lint clean|Not publishing:/);
});

test('idempotent re-run and refuse wiping folder without handover marker', () => {
  const ws = copyDemo();
  const pages = [page('kb/index.md', '# Home\n'), page('kb/orientation.md', '# Ori\n')];
  const cfg = { workspace: 'w', roles: [] };
  const opts = {
    pages, left: [], outRel: '_idem', team: 'T', commit: 'abc', config: cfg, entry: { target: 'site' },
    adapter: { provider: { kind: 'skill', name: 'x' }, origin: 'team', from: 't' }, engineVersion: '0.15.1',
  };
  buildHandoverBundle(ws, opts);
  write(path.join(ws, '_idem', 'pages/kb/index.md'), 'stale');
  buildHandoverBundle(ws, { ...opts, commit: 'def' });
  assert.match(readFile(path.join(ws, '_idem', 'pages/kb/index.md')), /^---/);
  assert.ok(readFile(path.join(ws, '_idem', 'handover.json')).includes('"def"'));
  write(path.join(ws, 'precious', 'keep.txt'), 'yes');
  assert.throws(() => prepareOut(ws, 'precious', { marker: HANDOVER_MARKER }), /did not create/);
});

test('resolveTeamSkillPath H4: workspace folder, SKILL.md path, ~, missing, wrong provides', () => {
  const ws = tmp('skill-path-');
  const ext = tmp('ext-skill-');
  write(path.join(ws, 'adapters/x/SKILL.md'), '---\nprovides: [site.publish]\n---\n');
  const w = resolveTeamSkillPath(ws, { kind: 'skill', name: 'x', path: 'adapters/x' });
  assert.ok(w.ok);
  assert.equal(w.path, path.join(ws, 'adapters/x/SKILL.md'));
  write(path.join(ws, 'adapters/folder/SKILL.md'), '---\nprovides: [site.publish]\n---\n');
  const folder = resolveTeamSkillPath(ws, { kind: 'skill', name: 'folder', path: 'adapters/folder' });
  assert.ok(folder.ok);
  write(path.join(ext, 'SKILL.md'), '---\nprovides: [site.publish]\n---\n');
  const e = resolveTeamSkillPath(ws, { kind: 'skill', name: 'ext', path: ext });
  assert.ok(e.ok);
  assert.equal(e.path, path.join(ext, 'SKILL.md'));
  const homeRel = `.aik-test-skill-${process.pid}`;
  const homeSkill = path.join(os.homedir(), homeRel);
  fs.mkdirSync(homeSkill, { recursive: true });
  write(path.join(homeSkill, 'SKILL.md'), '---\nprovides: [site.publish]\n---\n');
  const tilde = resolveTeamSkillPath(ws, { kind: 'skill', name: 'h', path: `~/${homeRel}` });
  assert.ok(tilde.ok);
  fs.rmSync(homeSkill, { recursive: true, force: true });
  const miss = resolveTeamSkillPath(ws, { kind: 'skill', name: 'nope', path: '/tmp/no-such-aik-skill-dir-404' });
  assert.equal(miss.ok, false);
  assert.match(miss.problem, /not exist|not readable/i);
  write(path.join(ws, 'adapters/nopub/SKILL.md'), '---\nprovides: [docs.fetch]\n---\n');
  const nop = resolveTeamSkillPath(ws, { kind: 'skill', name: 'nopub', path: 'adapters/nopub' });
  assert.equal(nop.ok, false);
  assert.match(nop.problem, /site\.publish/);
  const trav = resolveTeamSkillPath(ws, { kind: 'skill', name: 't', path: '../../../etc' });
  assert.equal(trav.ok, false);
});

test('aik-publish skill: handover section before template; zero further aik questions', () => {
  const text = readFile(path.join(ROOT, 'engine', 'skills', 'aik-publish', 'SKILL.md'));
  const handover = text.indexOf('## 1. Publish-site adapter first');
  const template = text.indexOf('## 2. The site template');
  const what = text.indexOf('## 2. What do they want?');
  assert.ok(handover >= 0 && handover < template, 'handover before template');
  assert.ok(handover < what, 'handover before website choice');
  assert.match(text, /zero further aik questions/i);
  assert.match(text, /handover/);
  const handoverBody = text.slice(handover, template > 0 ? template : what);
  assert.doesNotMatch(handoverBody, /ask in \*\*one Cursor question card\*\*/);
});

test('full publish site handover on demo workspace', () => {
  const ws = setupHandoverWs();
  const r = publish(ws, ['site']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const handover = JSON.parse(readFile(path.join(ws, '_site-handover', 'handover.json')));
  assert.equal(handover.counts.published, handover.pages.length);
  assert.ok(fs.existsSync(path.join(ws, '_site-handover', 'pages/kb/aik-all-pages.md')));
});