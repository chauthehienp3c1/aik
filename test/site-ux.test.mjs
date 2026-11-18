import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, tmp, write, copyDemo } from './helpers.mjs';
import { convertPages, buildSidebar, assembleSite, findBrokenInternalLinks } from '../engine/scripts/lib/site.mjs';
import { hasSearchPlugin, ensureOfflineSearch, analyseTemplate } from '../engine/scripts/lib/site-template-adapt.mjs';
import { publishStats, buildSiteNavbar, buildLandingMarkdown, cataloguePageCount, buildAllPagesMarkdown } from '../engine/scripts/lib/site-ux.mjs';
import { resolvePageTitle } from '../engine/scripts/lib/publish.mjs';
import { buildHandoverBundle } from '../engine/scripts/lib/site-handover-bundle.mjs';
import { protectUrls } from '../engine/scripts/lib/site.mjs';

const page = (rel, body, data = null, title) => ({
  rel, text: '', data, body, title: title ?? /^#\s+(.+)$/m.exec(body)?.[1] ?? rel,
});

test('converted landing and all-pages keep resolvable markdown links and evidence labels', () => {
  const ws = copyDemo();
  const pages = [
    page('kb/index.md', '# Old index\n\nlong\n', { evidence: 'documented-only' }),
    page('kb/orientation.md', '# Ori\n', { evidence: 'documented-only', verified_at: { date: '2026-11-01' } }),
    page('kb/verified.md', '# V\n', { evidence: 'verified', verified_at: { date: '2026-11-02' } }),
    page('roles/developer.md', '# Dev\n', {}),
  ];
  const { docs, navbar } = convertPages(pages, {
    workspace: 'w', team: 'Team', commit: 'c', ws, siteUx: true, left: [{ rel: 'kb/missing.md', why: 'excluded' }],
  });
  const home = docs.find((d) => d.path === 'index.md').text;
  assert.match(home, /\]\(orientation\.md\)/);
  assert.match(home, /\]\(aik-all-pages\.md\)/);
  const all = docs.find((d) => d.path === 'aik-all-pages.md').text;
  assert.match(all, /\]\(verified\.md\)/);
  assert.match(all, /\| Verified \|/);
  assert.match(all, /\| Documented only \|/);
  assert.equal(findBrokenInternalLinks(docs).length, 0);
  assert.ok(!navbar.some((i) => /reading/i.test(i.label)), 'no reading-paths navbar item, even when roles/ pages are published');
  assert.doesNotMatch(home, /reading path/i);
});

test('open-questions count includes numbered table rows', () => {
  const ws = tmp('oq-');
  write(path.join(ws, 'kb', 'open-questions.md'), '---\ntitle: Q\n---\n| # | Question |\n| 1 | a |\n| 2 | b |\n');
  const stats = publishStats(ws, [], []);
  assert.equal(stats.openQuestions, 2);
});

test('landing and all-pages are generated with stats and a compact catalogue table', () => {
  const ws = copyDemo();
  fs.mkdirSync(path.join(ws, 'sources', 'inventory'), { recursive: true });
  write(path.join(ws, 'sources', 'inventory', 'api-gateway.json'), JSON.stringify({ items: [{}, {}] }));
  write(path.join(ws, 'sources', 'inventory', 'broken.json'), 'not json');
  const pages = [
    page('kb/index.md', '# Old index\n\nlong\n'),
    page('kb/orientation.md', '# Ori\n', { evidence: 'documented-only', verified_at: { date: '2026-11-01' } }),
    page('roles/developer.md', '# Dev\n'),
  ];
  const { docs } = convertPages(pages, { workspace: 'w', team: 'Team', commit: 'c', ws, siteUx: true, left: [] });
  const home = docs.find((d) => d.path === 'index.md').text;
  assert.match(home, /## Start here/);
  assert.match(home, /## Status/);
  assert.match(home, /Inventory totals/);
  assert.doesNotMatch(home, /NOT human-reviewed/);
  const all = docs.find((d) => d.path === 'aik-all-pages.md').text;
  assert.match(all, /\| Page \| Section \| Evidence \| Checked \| Human reviewed \|/);
  const stats = publishStats(ws, pages, []);
  assert.equal(stats.inventory.find((r) => r.id === 'api-gateway')?.total, 2);
});

test('landing status lists citation coverage and marks truncated inventories', () => {
  const ws = copyDemo();
  fs.mkdirSync(path.join(ws, 'sources', 'inventory'), { recursive: true });
  write(path.join(ws, 'sources', 'inventory', 'api-gateway.json'), JSON.stringify({
    items: [{ kind: 'readme-heading', path: 'README.md', start: 1, end: 1, name: 'h', repo: 'api-gateway', commit: 'a'.repeat(40) }],
    truncated: [{ what: 'files', reason: 'max_items_per_repo', limit: 1, dropped: 2 }],
  }));
  const pages = [page('kb/index.md', '# Home\n'), page('kb/orientation.md', '# Ori\n', { evidence: 'documented-only' })];
  const byRel = new Map(pages.map((p) => [p.rel, p]));
  const stats = publishStats(ws, pages, []);
  const home = buildLandingMarkdown({ team: 'T', pages, byRel, stats });
  assert.match(home, /Citation coverage:/);
  assert.match(home, /truncated/);
  assert.ok(stats.inventory.find((r) => r.id === 'api-gateway')?.truncated);
});

test('navbar has no role-based item when roles/ pages are published', () => {
  const pages = [
    page('kb/index.md', '# Home\n', {}),
    page('kb/orientation.md', '# Ori\n', {}),
    page('roles/ba-product.md', '# BA\n', {}),
    page('roles/developer.md', '# Dev\n', {}),
  ];
  const nav = buildSiteNavbar(pages);
  assert.deepEqual(nav.map((i) => i.label), ['Start here']);
});

test('landing is role-neutral: Ask in Cursor block, no reading paths, field-aware intro', () => {
  const ws = copyDemo();
  const pages = [page('kb/index.md', '# Home\n'), page('kb/orientation.md', '# Ori\n', { evidence: 'documented-only' })];
  const byRel = new Map(pages.map((p) => [p.rel, p]));
  const stats = publishStats(ws, pages, []);
  const base = { team: 'T', pages, byRel, stats };

  const sw = buildLandingMarkdown(base);
  assert.match(sw, /## Ask in Cursor\n\nRun `\/aik ask <your question>` in Cursor for an answer written for your field and role, with citations to the sources; run `\/aik learn` to get oriented\./);
  assert.ok(sw.indexOf('## Start here') < sw.indexOf('## Ask in Cursor') && sw.indexOf('## Ask in Cursor') < sw.indexOf('## Status'));
  assert.match(sw, /architecture, flows, and decisions\./);
  assert.doesNotMatch(sw, /reading path|by role/i);

  const general = buildLandingMarkdown({ ...base, profile: 'general' });
  assert.match(general, /how things are organised, how work flows, and what was decided\./);

  const field = buildLandingMarkdown({ ...base, profile: 'general', field: 'retail banking operations' });
  assert.match(field, /generated copy of the team knowledge base for retail banking operations\./);
});

test('landing catalogue count matches All pages table rows', () => {
  const pages = [
    page('kb/index.md', '# Home\n'),
    page('kb/orientation.md', '# Ori\n', { evidence: 'documented-only' }),
    page('kb/verified.md', '# V\n', { evidence: 'verified' }),
    page('roles/developer.md', '# Dev\n'),
  ];
  const { docs } = convertPages(pages, { workspace: 'w', team: 'Team', commit: 'c', ws: tmp('cat-'), siteUx: true, left: [] });
  const home = docs.find((d) => d.path === 'index.md').text;
  const all = docs.find((d) => d.path === 'aik-all-pages.md').text;
  const tableRows = (all.match(/^\| \[/gm) ?? []).length;
  const n = cataloguePageCount(pages);
  assert.equal(tableRows, n);
  assert.match(home, new RegExp(`\\*\\*Pages in catalogue:\\*\\* ${n}`));
});

test('protectUrls does not autolink URLs inside citation quotes', () => {
  const line = '[^2]: [config-repo@7b2ae17] config/api-gateway/api-gateway.yml:586-586 "verify-url: ${AUTH_VERIFY_URL:http://auth:8088/api/auth/verify}"';
  const { text, escaped } = protectUrls(line);
  assert.match(text, /http\\:\/\/auth:8088\/api\/auth\/verify/);
  assert.ok(escaped >= 1);
});

test('navbar omits open questions when excluded; sidebar lists all-pages; search is not duplicated', () => {
  const pages = [
    page('kb/index.md', '# Home\n', {}),
    page('kb/orientation.md', '# Ori\n', {}),
    page('kb/open-questions.md', '# Q\n', {}),
  ];
  const published = pages.filter((p) => p.rel !== 'kb/open-questions.md');
  const wsNav = tmp('ws-nav-');
  const { navbar } = convertPages(published, {
    workspace: 'w', team: 'T', commit: 'c', ws: wsNav, siteUx: true, left: [{ rel: 'kb/open-questions.md', why: 'excluded' }],
  });
  assert.ok(navbar.some((i) => i.label === 'Start here'));
  assert.ok(!navbar.some((i) => i.label === 'Open questions'));
  const sidebar = buildSidebar(published.concat([{ rel: 'kb/aik-all-pages.md', title: 'All pages', body: '', data: {} }]));
  assert.deepEqual(sidebar.slice(0, 2), ['index', 'aik-all-pages']);
});

test('ensureOfflineSearch does not duplicate an existing search dependency', () => {
  const tpl = tmp('tpl-search-');
  write(path.join(tpl, 'package.json'), JSON.stringify({ name: 't', scripts: { build: 'x' }, dependencies: { '@docusaurus/core': '3.10.2', '@easyops-cn/docusaurus-search-local': '0.55.3' } }));
  write(path.join(tpl, 'docusaurus.config.js'), `module.exports = { plugins: [[require.resolve('@easyops-cn/docusaurus-search-local'), {}]], presets: [['classic', { docs: { sidebarPath: './sidebars.js' } }]] };\n`);
  write(path.join(tpl, 'sidebars.js'), 'module.exports = {};\n');
  const analysis = analyseTemplate(tpl);
  const out = tmp('wd-search-');
  fs.cpSync(tpl, out, { recursive: true });
  const before = Object.keys(JSON.parse(fs.readFileSync(path.join(out, 'package.json'), 'utf8')).dependencies);
  ensureOfflineSearch(out, analysis);
  const after = Object.keys(JSON.parse(fs.readFileSync(path.join(out, 'package.json'), 'utf8')).dependencies);
  assert.deepEqual(after, before);
  assert.ok(hasSearchPlugin(fs.readFileSync(path.join(ROOT, 'engine', 'publishers', 'docusaurus', 'default', 'docusaurus.config.js'), 'utf8')));
});

test('convertPages tolerates listPages-style objects without .title', () => {
  const ws = tmp('notitle-');
  const pages = [
    { rel: 'kb/index.md', text: '', data: { title: 'Home', summary: 's', roles: ['all'] }, body: '# Home\n\nbody\n' },
    { rel: 'kb/orientation.md', text: '', data: { title: 'Orientation', summary: 's', roles: ['all'] }, body: '# Ori\n' },
    { rel: 'roles/developer.md', text: '', data: { title: 'Developer', summary: 's', roles: ['all'] }, body: '# Dev\n' },
  ];
  assert.doesNotThrow(() => convertPages(pages, {
    workspace: 'w', team: 'Team', commit: 'c', ws, siteUx: true, left: [],
  }));
});

test('resolvePageTitle falls back to H1 then file name', () => {
  assert.equal(resolvePageTitle({ rel: 'kb/x.md', data: {}, body: '# Heading one\n' }), 'Heading one');
  assert.equal(resolvePageTitle({ rel: 'kb/no-head.md', data: {}, body: 'plain\n' }), 'no-head');
  const table = buildAllPagesMarkdown([
    { rel: 'kb/from-h1.md', data: {}, body: '# From heading\n' },
    { rel: 'kb/bare.md', data: {}, body: 'No heading\n' },
  ]);
  assert.match(table, /From heading/);
  assert.match(table, /bare/);
});

test('handover bundle succeeds for pages missing .title when front matter has title', () => {
  const ws = tmp('ho-notitle-');
  const pages = [
    { rel: 'kb/index.md', text: '', data: { title: 'Home', summary: 's', roles: ['all'] }, body: '# Home\n' },
    { rel: 'kb/orientation.md', text: '', data: { title: 'Orientation', summary: 's', roles: ['all'] }, body: '# Ori\n' },
  ];
  const bundle = buildHandoverBundle(ws, {
    pages, left: [], outRel: '_h', team: 'T', workspace: 'w', commit: 'c', stamp: null,
    config: { team: 'T', workspace: 'w', engine_version: '0.0.0' },
    adapter: { provider: { kind: 'skill', name: 'x' }, origin: 'team', from: 'test' },
    entry: {}, engineVersion: '0.0.0',
  });
  assert.equal(bundle.handover.counts.published, 3);
});

test('adapted staging folder gains search dependency when the template had none', () => {
  const docs = [{ path: 'index.md', text: '---\nid: "index"\n---\n# Home\n' }];
  const settings = { title: 'T', tagline: 'tg', url: 'http://localhost:3000', baseUrl: '/', organizationName: 'o', projectName: 'p', footer: 'f', workspace: 'w', team: 't', commit: 'c', generated: '2026-11-17', navbar: [] };
  const tpl = tmp('tpl-vanilla-');
  write(path.join(tpl, 'package.json'), JSON.stringify({
    name: 'v', scripts: { build: 'docusaurus build' },
    dependencies: { '@docusaurus/core': '3.10.2', '@docusaurus/preset-classic': '3.10.2' },
  }));
  write(path.join(tpl, 'docusaurus.config.js'), "module.exports = { presets: [['classic', { docs: { sidebarPath: './sidebars.js', routeBasePath: 'docs' }, blog: false }]], markdown: { format: 'mdx' } };\n");
  write(path.join(tpl, 'sidebars.js'), 'module.exports = { x: [] };\n');
  const out = tmp('staging-');
  assembleSite(out, tpl, { docs, sidebar: ['index'], settings });
  const pkg = JSON.parse(fs.readFileSync(path.join(out, 'package.json'), 'utf8'));
  assert.equal(pkg.dependencies['@easyops-cn/docusaurus-search-local'], '0.55.3');
  const wrapped = fs.readFileSync(path.join(out, 'docusaurus.config.js'), 'utf8');
  assert.match(wrapped, /docusaurus-search-local/);
});