// The optional site plan (publish/site-plan.json): the menu and landing intro of the published site, written at publish time.
// Absent: the automatic grouping, unchanged. Present: validated by the schema and by code (paths exist and are published, no page twice,
// plain text); an invalid plan refuses to publish with the full list. npm is a stand-in script on PATH, as in test/site.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, tmp, write, readFile, copyDemo, node } from './helpers.mjs';
import { sitePlanProblems, loadSitePlan, placedRels, SITE_PLAN_REL } from '../engine/scripts/lib/site-plan.mjs';
import { buildPlanSidebar } from '../engine/scripts/lib/site-sidebar.mjs';
import { buildSiteNavbar } from '../engine/scripts/lib/site-ux.mjs';
import { buildHandoverBundle } from '../engine/scripts/lib/site-handover-bundle.mjs';
import { gatherPages } from '../engine/scripts/lib/publish.mjs';
import { loadConfig } from '../engine/scripts/lib/workspace.mjs';
import { workspaceStatus, renderStatus } from '../engine/scripts/status.mjs';
import * as kbSections from '../engine/scripts/lib/kb-sections.mjs';

const publish = (ws, args, opts = {}) => node([path.join(ws, 'scripts', 'publish.mjs'), '--workspace', ws, ...args], opts);
const git = (cwd, ...args) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };

function npmStub() {
  const bin = tmp('npm-bin-');
  const log = path.join(bin, 'npm.log');
  write(path.join(bin, 'npm'), `#!/bin/sh
printf '%s %s\\n' "$(pwd)" "$*" >> "${log}"
case "$1" in
  install) mkdir -p node_modules ;;
  run) case "$2" in
    build) mkdir -p build && echo '<html>built</html>' > build/index.html && cp aik-site.json build/aik-site.json && cp -R docs build/docs && cp sidebars.generated.json build/ ;;
  esac ;;
esac
`);
  fs.chmodSync(path.join(bin, 'npm'), 0o755);
  return { env: { PATH: `${bin}${path.delimiter}${process.env.PATH}` }, calls: () => (fs.existsSync(log) ? readFile(log).trim().split('\n') : []) };
}

const page = (rel, summary = `About ${rel}.`) => ({ rel, text: '', title: rel, data: { summary, evidence: 'documented-only' }, body: `# ${rel}\n` });

/** A workspace folder holding the given kb files, and the pages gatherPages would publish from it (placeholders are left out). */
function smallWs() {
  const ws = tmp('plan-');
  const pages = ['kb/index.md', 'kb/orientation.md', 'kb/system/map.md', 'kb/flows/checkout.md', 'kb/glossary.md', 'kb/open-questions.md'].map((rel) => {
    write(path.join(ws, rel), `# ${rel}\n`);
    return page(rel);
  });
  write(path.join(ws, 'kb', 'delivery', 'overview.md'), '# Delivery\n');
  const left = [{ rel: 'kb/delivery/overview.md', why: 'placeholder (not filled in yet)' }, { rel: 'kb/secret.md', why: 'excluded' }];
  write(path.join(ws, 'kb', 'secret.md'), '# Secret\n');
  return { ws, pages, left };
}

const goodPlan = () => ({
  version: 1,
  audience: 'new developers joining the checkout team',
  intro: 'How checkout works here. Start with the orientation, then the part you will change.',
  start_here: ['kb/orientation.md'],
  groups: [
    { label: 'How checkout works', pages: ['kb/flows/checkout.md', 'kb/system/map.md'] },
    { label: 'Words we use', pages: ['kb/glossary.md'] },
  ],
});

test('a plan that names published pages with plain text has no problems', () => {
  const { ws, pages, left } = smallWs();
  assert.deepEqual(sitePlanProblems(goodPlan(), { ws, pages, left }), []);
  assert.deepEqual(placedRels(goodPlan()), ['kb/orientation.md', 'kb/flows/checkout.md', 'kb/system/map.md', 'kb/glossary.md']);
});

test('every kind of problem is reported, each naming its field, in one list', () => {
  const { ws, pages, left } = smallWs();
  const plan = {
    version: 2,
    audience: 'readers\nof the site',
    intro: 'See [the docs](https://example.invalid/x) and <b>this</b>.',
    start_here: ['kb/orientation.md', 'kb/index.md', 'kb/ghost.md'],
    groups: [
      { label: 'A label that is far longer than forty characters allows', pages: ['kb/system/map.md', 'kb/orientation.md'] },
      { label: 'Start here', pages: ['kb/delivery/overview.md', 'kb/secret.md'] },
      { label: 'ok', pages: ['../outside.md', 'kb/aik-all-pages.md'], extra: true },
      { label: 'OK', pages: [] },
      { label: '<i>x</i>', pages: ['kb/system/map.md'] },
    ],
    unknown: 1,
  };
  const problems = sitePlanProblems(plan, { ws, pages, left }).join('\n');
  assert.match(problems, /version: must be 1/);
  assert.match(problems, /audience: must be one line of plain text/);
  assert.match(problems, /intro: must be plain text: no links, addresses, HTML or code/);
  assert.match(problems, /start_here\[1\]: kb\/index\.md is the landing page/);
  assert.match(problems, /start_here\[2\]: kb\/ghost\.md does not exist/);
  assert.match(problems, /groups\[0\]\.label: too long \(\d+ > 40 characters\)/);
  assert.match(problems, /groups\[0\]\.pages\[1\]: kb\/orientation\.md is already listed at start_here\[0\]/);
  assert.match(problems, /groups\[1\]\.label: "Start here" is a name the site menu already uses/);
  assert.match(problems, /groups\[1\]\.pages\[0\]: kb\/delivery\/overview\.md is not published \(placeholder \(not filled in yet\)\)/);
  assert.match(problems, /groups\[1\]\.pages\[1\]: kb\/secret\.md is not published \(excluded\)/);
  assert.match(problems, /groups\[2\]\.pages\[0\]: "\.\.\/outside\.md" is not a workspace-relative path/);
  assert.match(problems, /groups\[2\]\.pages\[1\]: kb\/aik-all-pages\.md is generated/);
  assert.match(problems, /groups\[2\]\.extra: unknown field/);
  assert.match(problems, /groups\[3\]\.label: "OK" repeats the label of groups\[2\]/);
  assert.match(problems, /groups\[3\]\.pages: needs at least 1 item\(s\)/);
  assert.match(problems, /groups\[4\]\.label: must be plain text/);
  assert.match(problems, /groups\[4\]\.pages\[0\]: kb\/system\/map\.md is already listed at groups\[0\]\.pages\[0\]/);
  assert.match(problems, /unknown: unknown field/);
});

test('a page listed in two groups, or in start_here and a group, is refused', () => {
  const { ws, pages, left } = smallWs();
  const plan = goodPlan();
  plan.groups[1].pages.push('kb/system/map.md');
  assert.deepEqual(sitePlanProblems(plan, { ws, pages, left }), ['groups[1].pages[1]: kb/system/map.md is already listed at groups[0].pages[1]; a page appears once in the menu']);
});

test('required fields and wrong types are reported, and a non-object plan is refused', () => {
  const { ws, pages, left } = smallWs();
  const problems = sitePlanProblems({ version: 1, audience: 3, groups: 'x' }, { ws, pages, left }).join('\n');
  assert.match(problems, /intro: required field is missing/);
  assert.match(problems, /start_here: required field is missing/);
  assert.match(problems, /audience: expected string, got integer/);
  assert.match(problems, /groups: expected array, got string/);
  assert.deepEqual(sitePlanProblems([], { ws, pages, left }), ['(root): expected object, got array']);
});

test('loadSitePlan: no file is null; bad JSON and an invalid plan throw with every problem; a good plan is returned', () => {
  const { ws, pages, left } = smallWs();
  assert.equal(loadSitePlan(ws, { pages, left }), null);
  write(path.join(ws, SITE_PLAN_REL), '{ nope');
  assert.throws(() => loadSitePlan(ws, { pages, left }), /Not publishing: publish\/site-plan\.json is not valid \(1 problem\)[\s\S]*not valid JSON/);
  write(path.join(ws, SITE_PLAN_REL), JSON.stringify({ ...goodPlan(), start_here: ['kb/ghost.md'], intro: '<b>x</b>' }));
  assert.throws(() => loadSitePlan(ws, { pages, left }), (e) => /\(2 problems\)/.test(e.message) && /kb\/ghost\.md does not exist/.test(e.message) && /intro: must be plain text/.test(e.message) && /delete it to use the automatic menu/.test(e.message));
  write(path.join(ws, SITE_PLAN_REL), JSON.stringify(goodPlan()));
  assert.deepEqual(loadSitePlan(ws, { pages, left }), goodPlan());
});

test('plan sidebar: Start here, the groups in the plan order, then All pages and Open questions unless the plan places it', () => {
  const pages = [...['kb/index.md', 'kb/orientation.md', 'kb/system/map.md', 'kb/flows/checkout.md', 'kb/glossary.md', 'kb/open-questions.md', 'kb/aik-all-pages.md'].map((rel) => page(rel))];
  const sidebar = buildPlanSidebar(pages, goodPlan());
  assert.deepEqual(sidebar.map((x) => (typeof x === 'string' ? x : x.label)), ['index', 'Start here', 'How checkout works', 'Words we use', 'aik-all-pages', 'open-questions']);
  assert.deepEqual(sidebar[1].items, ['orientation']);
  assert.deepEqual(sidebar[2].items, ['flows/checkout', 'system/map']);
  assert.equal(sidebar[2].link.type, 'generated-index');
  assert.match(sidebar[2].link.description, /About kb\/flows\/checkout\.md; About kb\/system\/map\.md/);
  const placed = goodPlan();
  placed.groups[1].pages.push('kb/open-questions.md');
  assert.ok(!buildPlanSidebar(pages, placed).includes('open-questions'), 'not repeated when the plan places it');
  const noStart = { ...goodPlan(), start_here: [] };
  assert.deepEqual(buildPlanSidebar(pages, noStart).map((x) => (typeof x === 'string' ? x : x.label)), ['index', 'How checkout works', 'Words we use', 'aik-all-pages', 'open-questions']);
});

test('navbar: the first start_here page when there is a plan, no fixed page assumed', () => {
  const pages = ['kb/index.md', 'kb/orientation.md', 'kb/system/map.md', 'kb/aik-all-pages.md', 'kb/open-questions.md'].map((rel) => page(rel));
  const plan = { ...goodPlan(), start_here: ['kb/system/map.md'] };
  assert.deepEqual(buildSiteNavbar(pages, { plan }).map((i) => [i.label, i.to]), [['Start here', '/system/map'], ['All pages', '/aik-all-pages'], ['Open questions', '/open-questions']]);
  assert.deepEqual(buildSiteNavbar(pages, { plan: { ...plan, start_here: [] } }).map((i) => i.label), ['All pages', 'Open questions']);
  assert.deepEqual(buildSiteNavbar(pages).map((i) => i.label), ['Start here', 'All pages', 'Open questions'], 'without a plan the navbar is as before');
});

test('aik publish site with a plan: the sidebar groups, landing intro and start-here list are the plan\'s; unlisted pages stay published and in All pages', () => {
  const ws = copyDemo();
  git(ws, 'init', '-q');
  const plan = {
    version: 1,
    audience: 'new developers joining the Pebble ordering team',
    intro: 'How an order is placed and what the team decided about it. Start with the orientation.',
    start_here: ['kb/orientation.md'],
    groups: [
      { label: 'How an order flows', pages: ['kb/flows/place-order.md', 'kb/domain/order-lifecycle.md'] },
      { label: 'Parts and decisions', pages: ['kb/system/map.md', 'kb/decisions/0001-kitchen-tickets-via-queue.md'] },
    ],
  };
  write(path.join(ws, SITE_PLAN_REL), `${JSON.stringify(plan, null, 2)}\n`);
  const npm = npmStub();
  const r = publish(ws, ['site'], { env: { ...process.env, ...npm.env } });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const dir = path.join(ws, '.aik', 'site');
  const sidebar = JSON.parse(readFile(path.join(dir, 'sidebars.generated.json')));
  assert.deepEqual(sidebar.map((x) => (typeof x === 'string' ? x : x.label)), ['index', 'Start here', 'How an order flows', 'Parts and decisions', 'aik-all-pages', 'open-questions']);
  assert.deepEqual(sidebar[1].items, ['orientation']);
  assert.deepEqual(sidebar[2].items, ['flows/place-order', 'domain/order-lifecycle']);
  assert.deepEqual(sidebar[3].items, ['system/map', 'decisions/0001-kitchen-tickets-via-queue']);
  const home = readFile(path.join(dir, 'docs', 'index.md'));
  assert.match(home, /How an order is placed and what the team decided about it\. Start with the orientation\./);
  assert.match(home, /\*\*Written for:\*\* new developers joining the Pebble ordering team/);
  assert.match(home, /## Start here\n\n- \[[^\]]+\]\(orientation\.md\)\n- \[All pages\]\(aik-all-pages\.md\)/);
  assert.doesNotMatch(home, /This site is a generated copy of the team knowledge base/);
  assert.doesNotMatch(home, /glossary/i, 'the landing lists only the plan\'s start pages');
  assert.match(home, /## Ask in Cursor/);
  const settings = JSON.parse(readFile(path.join(dir, 'aik-site.json')));
  assert.deepEqual(settings.navbar.map((n) => n.label), ['Start here', 'All pages', 'Open questions']);
  assert.equal(settings.navbar[0].to, '/orientation');
  // pages the plan leaves out are still published and listed in All pages
  assert.ok(fs.existsSync(path.join(dir, 'docs', 'glossary.md')));
  assert.match(readFile(path.join(dir, 'docs', 'aik-all-pages.md')), /\[[^\]]*\]\(glossary\.md\)/);
  assert.match(r.stdout, /Site menu: publish\/site-plan\.json, 2 group\(s\), 5 page\(s\) placed; \d+ other published page\(s\) are in All pages only\./);
  assert.match(r.stdout, /Site sidebar:\nindex\n\[Start here\]\n {2}orientation\n\[How an order flows\]/);
  assert.doesNotMatch(r.stdout, /KB gaps|KB sections with no published content|Service pages without a linked/);
});

test('aik publish site with an invalid plan builds nothing and prints every problem', () => {
  const ws = copyDemo();
  git(ws, 'init', '-q');
  write(path.join(ws, SITE_PLAN_REL), JSON.stringify({ ...goodPlan(), start_here: ['kb/orientation.md', 'kb/not-there.md'], groups: [{ label: 'Delivery', pages: ['kb/delivery/overview.md'] }] }));
  const npm = npmStub();
  const r = publish(ws, ['site'], { env: { ...process.env, ...npm.env } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Not publishing: publish\/site-plan\.json is not valid \(2 problems\)/);
  assert.match(r.stderr, /start_here\[1\]: kb\/not-there\.md does not exist/);
  assert.match(r.stderr, /groups\[0\]\.pages\[0\]: kb\/delivery\/overview\.md is not published \(placeholder \(not filled in yet\)\)/);
  assert.deepEqual(npm.calls(), [], 'npm never ran');
  assert.ok(!fs.existsSync(path.join(ws, '.aik', 'site', 'build')));
});

test('aik publish site without a plan keeps the automatic grouping and prints no fixed-section hints', () => {
  const ws = copyDemo();
  git(ws, 'init', '-q');
  const npm = npmStub();
  const r = publish(ws, ['site'], { env: { ...process.env, ...npm.env } });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const sidebar = JSON.parse(readFile(path.join(ws, '.aik', 'site', 'sidebars.generated.json')));
  assert.deepEqual(sidebar.filter((x) => typeof x === 'object').map((x) => x.label).slice(0, 3), ['Start here', 'System and services', 'Business logic and flows']);
  assert.match(r.stdout, /Site menu: automatic grouping \(no publish\/site-plan\.json\)\./);
  assert.doesNotMatch(r.stdout, /KB gaps|KB sections with no published content|Service pages without a linked/);
  const home = readFile(path.join(ws, '.aik', 'site', 'docs', 'index.md'));
  assert.match(home, /This site is a generated copy of the team knowledge base/);
  assert.doesNotMatch(home, /Written for/);
});

test('the handover bundle carries the plan as site_plan and its sidebar follows it; null without one', () => {
  const ws = copyDemo();
  const config = loadConfig(ws);
  const { pages, left } = gatherPages(ws, {});
  const plan = { ...goodPlan(), start_here: ['kb/orientation.md'], groups: [{ label: 'Flows', pages: ['kb/flows/place-order.md'] }] };
  const base = { pages, left, team: config.team, commit: 'c0ffee', config, adapter: { provider: { kind: 'skill', name: 'x' }, origin: 'team', from: 'test' }, entry: {}, engineVersion: config.engine_version };
  const withPlan = buildHandoverBundle(ws, { ...base, outRel: '_plan', sitePlan: plan });
  assert.deepEqual(withPlan.handover.site_plan, plan);
  assert.deepEqual(withPlan.handover.sidebar.map((x) => (typeof x === 'string' ? x : x.label)), ['index', 'Start here', 'Flows', 'aik-all-pages', 'open-questions']);
  const without = buildHandoverBundle(ws, { ...base, outRel: '_noplan' });
  assert.equal(without.handover.site_plan, null);
  assert.ok(without.handover.sidebar.some((x) => x.label === 'System and services'), 'the automatic grouping is unchanged');
});

test('aik status no longer nudges about empty fixed sections or missing service-to-flow pages', () => {
  const ws = copyDemo();
  const s = workspaceStatus(ws);
  assert.ok(!('kbGaps' in s) && !('flowGaps' in s));
  assert.doesNotMatch(renderStatus(s), /KB gaps|Service pages without a linked/);
  for (const name of ['kbSectionGaps', 'serviceFlowLinkGaps', 'formatKbSectionGaps', 'formatServiceFlowGaps']) assert.ok(!(name in kbSections), `${name} is gone from kb-sections.mjs`);
});

test('the aik-publish skill asks one audience question, writes the plan from the material, never invents pages, and never deploys', () => {
  const skill = readFile(path.join(ROOT, 'engine', 'skills', 'aik-publish', 'SKILL.md'));
  assert.match(skill, /publish\/site-plan\.json/);
  assert.match(skill, /Who will read this site and what do they need first\?/);
  assert.match(skill, /§ 5 of `standards_dir\/playbooks\/knowledge-work\/playbook\.md` \(structure from the material, no fixed groups, skip empty layers\)/);
  assert.match(skill, /never invent a page/i);
  assert.match(skill, /never delete it to get past the refusal/);
  assert.doesNotMatch(skill, /node scripts\/publish\.mjs site --deploy/);
});
