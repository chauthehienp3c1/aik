#!/usr/bin/env node
// Publish the knowledge base as a one-way copy: a Markdown bundle, a static site (for GitHub
// Pages or any web host), or Confluence pages. Git stays the single source of truth; nothing
// published is ever read back.
//
// It refuses to run unless the knowledge base lints clean (secrets check included), builds
// into a folder inside the workspace and stops. It does not push anything, switch on GitHub
// Pages or change a repository setting.
import { parseArgs } from 'node:util';
import { loadConfig, resolveWorkspace } from './lib/workspace.mjs';
import { isMain } from './lib/fs-safe.mjs';
import {
  DEFAULT_INCLUDE, DEFAULT_EXCLUDE, gatherPages, lintGate, scanForSecrets, currentCommit,
  buildMarkdownBundle, buildSite, loadTemplate, startTemplate,
} from './lib/publish.mjs';
import { STATE_FILE, loadState, checkBaseUrl, planPages, diffPlan, applyPlan } from './lib/confluence.mjs';
import { cliUsage } from './lib/cli-hint.mjs';

const USAGE = cliUsage(`Usage: node scripts/publish.mjs <target> [options]

Targets
  markdown      a plain Markdown copy of the pages           -> _markdown/
  pages         a static website (default or your template)  -> _site/
  confluence    Confluence Cloud pages (shows a plan; sends only with --apply)
  template <name>   start your own site template in publish/<name>/ (a copy of the default)

Options
  --out <dir>        output folder inside the workspace (markdown, pages)
  --template <name>  site template: "default" or a folder under publish/ (pages)
  --apply            confluence: really create/update pages (without it nothing is sent)
  --overwrite        confluence: replace a page someone edited in Confluence
  --workspace <dir>  workspace root (default: the current folder)

Settings live in the "publish:" list of atlas.config.yaml (include, exclude, template, out, and for
Confluence base_url, space, parent, title_prefix). With none, the cautious defaults below apply.
By default ${DEFAULT_EXCLUDE.join(' and ')} are left out.`);

const PUBLIC_NOTE = 'NOTE: on most GitHub plans a GitHub Pages site is public even when the repository is private. Check who can see it before you turn Pages on.';

function printLeft(left) {
  const excluded = left.filter((l) => l.why === 'excluded').map((l) => l.rel);
  const placeholders = left.filter((l) => l.why.startsWith('placeholder')).length;
  const other = left.filter((l) => l.why !== 'excluded' && !l.why.startsWith('placeholder'));
  if (excluded.length) console.log(`Left out on purpose: ${excluded.join(', ')}. By default these are not published because they name colleagues and hold disagreements nobody has settled. To include one, change "include"/"exclude" under publish: in atlas.config.yaml (see .atlas/docs/publishing.md).`);
  if (placeholders) console.log(`Left out: ${placeholders} page(s) not filled in yet.`);
  for (const o of other) console.log(`Left out: ${o.rel} (${o.why})`);
}

function printLinks(unresolved) {
  if (!unresolved.length) return;
  const targets = [...new Set(unresolved.map((u) => u.href.split('#')[0]))];
  console.log(`${unresolved.length} link(s) point at pages that are not published (${targets.slice(0, 4).join(', ')}${targets.length > 4 ? ', ...' : ''}); they show as plain text.`);
}

export async function runPublish(argv, { out = (s) => console.log(s), fetchImpl } = {}) {
  const args = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      workspace: { type: 'string' }, out: { type: 'string' }, template: { type: 'string' },
      apply: { type: 'boolean' }, overwrite: { type: 'boolean' }, help: { type: 'boolean' },
    },
  });
  if (args.values.help || args.positionals.length === 0) { out(USAGE); return 0; }
  const [target, extra] = args.positionals;
  if (!['markdown', 'pages', 'confluence', 'template'].includes(target)) throw new Error(`Unknown target "${target}". Use markdown, pages, confluence or template.\n\n${USAGE}`);
  const ws = resolveWorkspace(args.values.workspace);

  if (target === 'template') {
    if (!extra) throw new Error('Give the template a name: node scripts/publish.mjs template <name>');
    const dir = startTemplate(ws, extra);
    out(`Created ${dir.slice(ws.length + 1)}/ from the default template. Edit template.html, style.css and settings.yaml, then set "template: ${extra}" on the pages entry under publish: in atlas.config.yaml. Commit the folder: it is yours and "atlas upgrade" never touches it.`);
    return 0;
  }

  const config = loadConfig(ws);
  const entry = (config.publish ?? []).find((e) => e.target === target) ?? { target };
  const include = entry.include ?? DEFAULT_INCLUDE;
  const exclude = entry.exclude ?? DEFAULT_EXCLUDE;

  out('Checking the knowledge base first (lint-kb, including the secrets check)...');
  const gate = lintGate(ws);
  if (!gate.ok) {
    out(gate.output.split('\n').slice(-40).join('\n'));
    throw new Error('Not publishing: the knowledge base does not lint clean. Fix the problems above, then run this again.');
  }
  const { pages, left } = gatherPages(ws, { include, exclude });
  if (pages.length === 0) throw new Error('Nothing to publish: no pages matched the include/exclude settings (placeholders are never published).');
  const secrets = scanForSecrets(pages);
  if (secrets.length) throw new Error(`Not publishing: secret-shaped text in ${secrets.join('; ')}`);
  const commit = currentCommit(ws);

  if (target === 'markdown') {
    const r = buildMarkdownBundle(ws, { pages, left, outRel: args.values.out ?? entry.out ?? '_markdown', team: config.team, commit });
    out(`Wrote ${pages.length} page(s) to ${r.out}/ (plus a README). Each page keeps its review banner.`);
    printLeft(left);
    out(`Nothing was pushed or sent anywhere. The folder is a generated copy: add ${r.out}/ to .gitignore unless you mean to commit it.`);
    return 0;
  }

  if (target === 'pages') {
    const name = args.values.template ?? entry.template ?? 'default';
    const template = loadTemplate(ws, name);
    const r = buildSite(ws, { pages, left, outRel: args.values.out ?? entry.out ?? '_site', template, team: config.team, commit });
    out(`Built ${r.written} page(s) into ${r.out}/ with the ${name === 'default' ? 'default' : `"${name}"`} template. Each page keeps its review banner.`);
    printLeft(left);
    printLinks(r.unresolved);
    out(PUBLIC_NOTE);
    out(`Nothing was pushed, and no repository setting was changed. To put the site online see .atlas/docs/publishing.md (an optional workflow is in .atlas/publishers/pages-workflow.yml).`);
    return 0;
  }

  // confluence
  if (!entry.base_url || !entry.space) throw new Error('Confluence needs base_url and space. Add them to the confluence entry under publish: in atlas.config.yaml (see .atlas/docs/publishing.md).');
  const base = checkBaseUrl(entry.base_url);
  const state = loadState(ws);
  if (state.base_url && (state.base_url !== base || state.space !== entry.space) && Object.keys(state.pages).length) {
    throw new Error(`${STATE_FILE} records pages in ${state.base_url} space ${state.space}, but the settings now say ${base} space ${entry.space}. Pages are only updated where they were created; use a new state file by hand if you really are moving.`);
  }
  const { planned, unresolved } = planPages(ws, pages, { titlePrefix: entry.title_prefix ?? '', team: config.team, workspaceName: config.workspace });
  const plan = diffPlan(planned, state);
  const count = (a) => plan.rows.filter((r) => r.action === a).length;
  out(`Confluence plan for ${base}, space ${entry.space}: ${count('create')} to create, ${count('update')} to update, ${count('unchanged')} unchanged.`);
  for (const r of plan.rows.filter((x) => x.action !== 'unchanged')) out(`  ${r.action.padEnd(7)} ${r.rel}  ->  "${r.title}"`);
  for (const r of plan.retired) out(`  no longer published: "${r.title}" (page ${r.id}); it stays in Confluence, delete it there if you want it gone`);
  printLeft(left);
  printLinks(unresolved);
  out('Diagrams are written as code blocks holding the Mermaid source (Confluence has no built-in Mermaid).');
  if (!args.values.apply) {
    out('Dry run: nothing was sent. Run again with --apply to create and update these pages.');
    return 0;
  }
  const email = process.env.CONFLUENCE_EMAIL;
  const token = process.env.CONFLUENCE_API_TOKEN;
  if (!email || !token) throw new Error('Set CONFLUENCE_EMAIL and CONFLUENCE_API_TOKEN in your environment (an Atlassian API token); they are never written to any file.');
  const result = await applyPlan(ws, plan, { base, space: entry.space, parent: entry.parent, email, token, overwrite: Boolean(args.values.overwrite), state, fetchImpl, log: out });
  out(`Done: ${result.created.length} created, ${result.updated.length} updated, ${result.unchanged.length} unchanged, ${result.skipped.length} skipped, ${result.failed.length} failed.`);
  for (const s of result.skipped) out(`  skipped ${s.rel}: ${s.why}`);
  for (const f of result.failed) out(`  failed  ${f.rel}: ${f.why}`);
  if (result.stopped) { out(`Stopped early: ${result.stopped}`); return 1; }
  return result.skipped.length || result.failed.length ? 2 : 0;
}

if (isMain(import.meta.url)) {
  runPublish(process.argv.slice(2)).then((code) => process.exit(code), (e) => {
    console.error(`error: ${e.message}`);
    process.exit(1);
  });
}
