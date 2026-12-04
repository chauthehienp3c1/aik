#!/usr/bin/env node
// Publish the knowledge base as a one-way copy: a Markdown bundle, a Docusaurus site (built locally to review, deployed to GitHub
// Pages only after a person confirms), or Confluence pages. Git stays the single source of truth; nothing published is ever read back.
//
// It refuses to run unless the knowledge base lints clean (secrets check included). `markdown` and `confluence` never push anything
// but their own output. `site` builds into a git-ignored folder and stops; `site --deploy` pushes the gh-pages branch, only at a terminal,
// only after the repository's name is typed, and never changes a repository setting.
import readline from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { loadConfig, resolveWorkspace } from './lib/workspace.mjs';
import { isMain } from './lib/fs-safe.mjs';
import { resolveProfile } from './lib/profile.mjs';
import {
  DEFAULT_INCLUDE, DEFAULT_EXCLUDE, gatherPages, lintGate, scanForSecrets, currentCommit, buildMarkdownBundle,
} from './lib/publish.mjs';
import {
  DEFAULT_SITE_DIR, convertPages, buildSidebar, siteSettings, parseChoice, choiceLabel, materialiseTemplate, assertTemplate,
  recordTemplate, siteDir, assembleSite, buildSite, buildWarnings, defaultRun,
  expandSplitPages,
} from './lib/site.mjs';
import { VISIBILITY_WARNING, needsTerminal, planDeploy, confirmationWord, pushSite, afterPush } from './lib/site-deploy.mjs';
import {
  resolveTemplateEnv, templateEnvJsonPayload, EXIT_SITE_TEMPLATE_ENV,
} from './lib/site-template-env.mjs';
import { ensureLocallyIgnored, lockWorkspace } from './lib/workspace-lock.mjs';
import { STATE_FILE, loadState, checkBaseUrl, planPages, diffPlan, applyPlan } from './lib/confluence.mjs';
import { cliUsage } from './lib/cli-hint.mjs';
import { renderStamp } from './lib/publish.mjs';
import { publishAttributionOptions, finalizePublication, writeConfluenceBundle } from './lib/provenance.mjs';
import { stagePublishPayload, runCustomSiteCommand } from './lib/site-custom-publish.mjs';
import {
  DEFAULT_HANDOVER_DIR,
  exportSiteHandover,
  formatHandoverLines,
  handoverAdapterActive,
  refuseHandoverIncompatibleFlags,
  assertHandoverAdapterUsable,
  resolvePublishSiteAdapter,
  siteConvertOpts,
} from './lib/site-publish-handover.mjs';
import { sidebarTreeLines } from './lib/site-sidebar.mjs';
import { SITE_PLAN_REL, loadSitePlan, placedRels } from './lib/site-plan.mjs';
import { ALL_PAGES_REL } from './lib/site-ux.mjs';

const USAGE = cliUsage(`Usage: node scripts/publish.mjs <target> [options]

Targets
  markdown      a plain Markdown copy of the pages                 -> _markdown/
  site          a Docusaurus website, built here to look at         -> ${DEFAULT_SITE_DIR}/build
  confluence    Confluence Cloud pages (shows a plan; sends only with --apply)

Options
  --out <dir>        output folder (markdown: inside the workspace; site: anywhere not holding other files)
  --template <what>  site template: "default", a GitHub repository (owner/name) or a folder; recorded in aik.config.yaml
  --serve            site: after building, serve it at http://localhost:3000 until you press Ctrl-C
  --deploy           site: push the build to the gh-pages branch of this workspace's remote (terminal only; you type the repository name)
  --apply            confluence: really create/update pages (without it nothing is sent)
  --overwrite        confluence: replace a page someone edited in Confluence
  --no-stamp         do not add the aik attribution stamp to published pages
  --json             site: with exit ${EXIT_SITE_TEMPLATE_ENV}, print unresolved template env vars as JSON
  --workspace <dir>  workspace root (default: the current folder)

Settings live in the "publish:" list of aik.config.yaml (include, exclude, template, out, and for
Confluence base_url, space, parent, title_prefix). With none, kb/** is published (not placeholders). Use exclude: to omit specific pages (for example kb/open-questions.md).
The site needs Node.js 20+ and npm on this machine; npm runs the template's code during the build.`);

function printLeft(left) {
  const excluded = left.filter((l) => l.why === 'excluded').map((l) => l.rel);
  const placeholders = left.filter((l) => l.why.startsWith('placeholder')).length;
  const other = left.filter((l) => l.why !== 'excluded' && !l.why.startsWith('placeholder'));
  if (excluded.length) console.log(`Left out on purpose: ${excluded.join(', ')} (exclude: in aik.config.yaml). Links to them show as plain text on the site.`);
  if (placeholders) console.log(`Left out: ${placeholders} page(s) not filled in yet.`);
  for (const o of other) console.log(`Left out: ${o.rel} (${o.why})`);
}

function printLinks(unresolved) {
  if (!unresolved.length) return;
  const targets = [...new Set(unresolved.map((u) => u.href.split('#')[0]))];
  console.log(`${unresolved.length} link(s) point at pages that are not published (${targets.slice(0, 4).join(', ')}${targets.length > 4 ? ', ...' : ''}); they show as plain text.`);
}

/** Which menu the site got (the site plan or the automatic grouping) and the sidebar tree. */
function printSidebar(sitePlan, pages, sidebar) {
  if (sitePlan) {
    const placed = new Set(placedRels(sitePlan));
    const inMenu = (p) => p.rel === 'kb/index.md' || p.rel === ALL_PAGES_REL || p.rel === 'kb/open-questions.md' || placed.has(p.rel);
    const only = pages.filter((p) => !inMenu(p)).length;
    console.log(`Site menu: ${SITE_PLAN_REL}, ${sitePlan.groups.length} group(s), ${placed.size} page(s) placed${only ? `; ${only} other published page(s) are in All pages only` : ''}.`);
  } else console.log(`Site menu: automatic grouping (no ${SITE_PLAN_REL}).`);
  const tree = sidebarTreeLines(sidebar);
  if (tree.length) {
    console.log('Site sidebar:');
    for (const line of tree) console.log(line);
  }
}

const tty = () => Boolean(process.stdin.isTTY && process.stdout.isTTY);
const askInTerminal = async (question) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try { return await rl.question(question); } finally { rl.close(); }
};

const PROMPT_TEMPLATE = `No site template is chosen for this workspace yet. aik can build the site with its bundled default, with a template from a GitHub repository (owner/name), or with a folder of your own.
A template is code: npm runs it while the site builds, so only use one you trust.
Template (Enter = the bundled default): `;

/**
 * `site`: build the Docusaurus site locally and stop; with --deploy, push it to gh-pages after the repository's name is typed.
 * `run` runs git and npm, `ask` asks a question, `isTty` says whether a person is at a terminal: tests replace all three.
 */
export async function publishSite(ws, config, entry, args, { out, run = defaultRun, ask = askInTerminal, isTty = tty }) {
  const deploy = Boolean(args.values.deploy);
  const terminal = isTty();
  if (deploy && !terminal) throw needsTerminal();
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
  const sitePlan = loadSitePlan(ws, { pages, left }); // absent: automatic menu; present and wrong: refuse, listing every problem
  const commit = currentCommit(ws);
  const attr = publishAttributionOptions(config, { noStamp: Boolean(args.values['no-stamp']) });
  const aikVersion = config.engine_version;
  const stampOpts = attr.stamp ? { version: aikVersion, team: config.team } : null;
  const siteStamp = stampOpts ? renderStamp('site', stampOpts) : null;

  const siteAdapter = resolvePublishSiteAdapter(ws, { config });
  if (handoverAdapterActive(siteAdapter)) {
    refuseHandoverIncompatibleFlags(args);
    assertHandoverAdapterUsable(ws, siteAdapter);
    const handoverOut = args.values.out ?? entry.handover_out ?? DEFAULT_HANDOVER_DIR;
    const result = exportSiteHandover(ws, {
      pages,
      left,
      outRel: handoverOut,
      team: config.team,
      commit,
      stamp: stampOpts,
      config,
      adapter: siteAdapter,
      entry,
      siteStamp,
      engineVersion: aikVersion,
      sitePlan,
    });
    finalizePublication(result.abs, { target: 'site', version: aikVersion, signing: attr.signing, key: attr.key, warn: out });
    out(`Exported ${result.pageCount} page(s) in handover bundle v1 for your team publisher (${result.outRel}/handover.json).`);
    printLeft(left);
    for (const line of formatHandoverLines(result, ws)) out(line);
    return 0;
  }

  const siteConvertOptsVal = siteConvertOpts(config, entry, { ws, commit, stamp: siteStamp, left, sitePlan });
  const customCommand = typeof entry.command === 'string' ? entry.command.trim() : '';
  if (customCommand) {
    const { docs, pages: all, unresolved, navbar, splits } = convertPages(pages, siteConvertOptsVal);
    const sidebar = expandSplitPages(buildSidebar(all, { siteUx: true, profile: resolveProfile(config), plan: sitePlan }), splits);
    const remote = run('git', ['-C', ws, 'config', '--get', 'remote.origin.url']);
    const remoteUrl = remote.status === 0 ? remote.stdout.trim() : '';
    const common = { team: config.team, workspace: config.workspace, commit, remote: remoteUrl };
    const settings = siteSettings({ ...common, mode: 'local', navbar });
    const workdir = siteDir(ws, args.values.out ?? entry.out);
    const relWork = workdir.startsWith(`${ws}/`) ? workdir.slice(ws.length + 1) : null;
    if (relWork) ensureLocallyIgnored(ws, `${relWork}/`, 'aik site build folder (added by aik)');
    const paths = stagePublishPayload(workdir, { docs, sidebar, settings });
    finalizePublication(workdir, { target: 'site', version: aikVersion, signing: attr.signing, key: attr.key, warn: out });
    const buildEnv = entry.env && typeof entry.env === 'object' ? { ...entry.env } : {};
    let built;
    try {
      built = runCustomSiteCommand(workdir, customCommand, paths, { run, buildEnv });
    } catch (e) {
      out('The site was not published: the custom publish command failed.');
      throw e;
    }
    out(`Built ${docs.length} page(s) into ${paths.out} with your publish command (staged under ${workdir}). Each page has a one-line review status (details collapsed) and its footnotes as a Sources section.`);
    printLeft(left);
    printLinks(unresolved);
    for (const w of buildWarnings(built.output)) out(`Publish: ${w}`);
    out(`To look at it: open the files under ${paths.out} (or follow your command's own serve instructions).`);
    out('This is a local preview only: nothing was pushed and no repository setting was changed.');
    return 0;
  }

  // which template: the flag, else the one recorded, else ask once at a terminal (without one: the bundled default, not recorded)
  let choice;
  let record = false;
  if (args.values.template !== undefined) { choice = parseChoice(args.values.template, ws); record = true; }
  else if (entry.template !== undefined) choice = entry.template;
  else if (terminal) { choice = parseChoice(await ask(PROMPT_TEMPLATE), ws); record = true; }
  else { choice = 'default'; out('note: no site template is chosen for this workspace, so the bundled default is used. Choose one with --template (default, owner/name, or a folder); it is then recorded in aik.config.yaml.'); }
  const materialised = materialiseTemplate(ws, choice, { run, tty: terminal });
  assertTemplate(materialised.dir, choice === 'default' ? 'the bundled default template' : choiceLabel(materialised.choice));
  if (materialised.choice !== 'default') out(`Template: ${choiceLabel(materialised.choice)}. A template is code: npm runs it while the site builds, so only use one you trust.`);
  if (record) {
    const release = lockWorkspace(ws, 'publish site');
    try { recordTemplate(ws, materialised.choice); } finally { release(); }
    out(`Recorded the template (${choiceLabel(materialised.choice)}) in aik.config.yaml.`);
  }

  const { docs, pages: all, unresolved, navbar, splits } = convertPages(pages, siteConvertOptsVal);
  const sidebar = expandSplitPages(buildSidebar(all, { siteUx: true, profile: resolveProfile(config), plan: sitePlan }), splits);
  const remote = run('git', ['-C', ws, 'config', '--get', 'remote.origin.url']);
  const remoteUrl = remote.status === 0 ? remote.stdout.trim() : '';
  const common = { team: config.team, workspace: config.workspace, commit, remote: remoteUrl, navbar };

  let plan = null;
  let settings = siteSettings({ ...common, mode: 'local' });
  if (deploy) {
    plan = planDeploy(ws, { run, tty: terminal });
    settings = siteSettings({ ...common, mode: 'deploy' });
    for (const l of VISIBILITY_WARNING) out(l);
    out(`This will push the built site to the gh-pages branch of ${plan.repo}${plan.existing ? ' (replacing an earlier aik publish there)' : ' (a new branch)'}. No repository setting is changed.`);
    const answer = (await ask(`Type the repository name (${confirmationWord(plan)}) to publish, or anything else to stop: `)).trim();
    if (answer.toLowerCase() !== confirmationWord(plan).toLowerCase()) { out('Not confirmed: nothing was built for deployment and nothing was pushed.'); return 1; }
  }

  const workdir = siteDir(ws, args.values.out ?? entry.out);
  const relWork = workdir.startsWith(`${ws}/`) ? workdir.slice(ws.length + 1) : null;
  if (relWork) ensureLocallyIgnored(ws, `${relWork}/`, 'aik site build folder (added by aik)');
  assembleSite(workdir, materialised.dir, { docs, sidebar, settings });
  finalizePublication(workdir, { target: 'site', version: aikVersion, signing: attr.signing, key: attr.key, warn: out });
  const envPlan = resolveTemplateEnv({
    workdir,
    ws,
    config,
    entry,
    settings,
    templateDir: materialised.dir,
    choice: materialised.choice,
    run,
  });
  for (const line of envPlan.lines) out(line);
  if (!envPlan.ok) {
    out('Not building: the site template needs environment variables aik could not set confidently.');
    out('Nothing was published: no build ran and nothing was pushed.');
    if (args.values.json) out(JSON.stringify(templateEnvJsonPayload(envPlan)));
    return EXIT_SITE_TEMPLATE_ENV;
  }
  let built;
  try {
    built = buildSite(workdir, { run, log: out, buildEnv: envPlan.env });
  } catch (e) {
    out('The site was not published: the build failed.');
    throw e;
  }
  out(`Built ${docs.length} page(s) into ${workdir}/build with Docusaurus${materialised.choice === 'default' ? ' (the bundled default template)' : ''}. Each page has a one-line review status (details collapsed) and its footnotes as a Sources section.`);
  printLeft(left);
  printSidebar(sitePlan, pages, sidebar);
  printLinks(unresolved);
  for (const w of buildWarnings(built.output)) out(`Docusaurus: ${w}`);

  if (deploy) {
    const pushed = pushSite(`${workdir}/build`, plan, { run, tty: terminal, message: `Publish the knowledge base (aik, commit ${commit})`, identity: gitIdentity(ws, run) });
    for (const l of afterPush(plan, `${settings.url}${settings.baseUrl}`)) out(l);
    if (pushed.unchanged) out('The gh-pages branch already held exactly this site.');
    return 0;
  }
  out(`To look at it: cd ${workdir} && npm run serve   (then open http://localhost:3000), or run: aik publish site --serve`);
  out('This is a local preview only: nothing was pushed and no repository setting was changed. When you are happy with it, `aik publish site --deploy` asks you to confirm before it publishes anything.');
  out(`NOTE: ${VISIBILITY_WARNING[1].trim().replace(/^- /, '')}`);
  if (args.values.serve) {
    out('Serving at http://localhost:3000 (press Ctrl-C to stop)...');
    run('npm', ['run', 'serve', '--', '--port', '3000', '--no-open'], { cwd: workdir, stdio: 'inherit' });
  }
  return 0;
}

function gitIdentity(ws, run) {
  const get = (k) => { const r = run('git', ['-C', ws, 'config', k]); return r.status === 0 ? r.stdout.trim() : ''; };
  return { name: get('user.name'), email: get('user.email') };
}

export async function runPublish(argv, { out = (s) => console.log(s), fetchImpl, run, ask, isTty } = {}) {
  const args = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      workspace: { type: 'string' }, out: { type: 'string' }, template: { type: 'string' }, serve: { type: 'boolean' }, deploy: { type: 'boolean' },
      apply: { type: 'boolean' }, overwrite: { type: 'boolean' }, help: { type: 'boolean' }, 'no-stamp': { type: 'boolean' }, json: { type: 'boolean' },
    },
  });
  if (args.values.help || args.positionals.length === 0) { out(USAGE); return 0; }
  const [target] = args.positionals;
  if (!['markdown', 'site', 'confluence'].includes(target)) throw new Error(`Unknown target "${target}". Use markdown, site or confluence.\n\n${USAGE}`);
  const ws = resolveWorkspace(args.values.workspace);

  const config = loadConfig(ws);
  const entry = (config.publish ?? []).find((e) => e.target === target) ?? { target };
  if (target === 'site') return publishSite(ws, config, entry, args, { out, run, ask, isTty });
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
  const attr = publishAttributionOptions(config, { noStamp: Boolean(args.values['no-stamp']) });
  const aikVersion = config.engine_version;
  const stampOpts = attr.stamp ? { version: aikVersion, team: config.team } : null;

  if (target === 'markdown') {
    const r = buildMarkdownBundle(ws, {
      pages, left, outRel: args.values.out ?? entry.out ?? '_markdown', team: config.team, commit, stamp: stampOpts,
    });
    finalizePublication(r.abs, { target: 'markdown', version: aikVersion, signing: attr.signing, key: attr.key, warn: out });
    out(`Wrote ${pages.length} page(s) to ${r.out}/ (plus a README). Each page keeps its review banner.`);
    printLeft(left);
    out(`Nothing was pushed or sent anywhere. The folder is a generated copy: add ${r.out}/ to .gitignore unless you mean to commit it.`);
    return 0;
  }

  // confluence
  if (!entry.base_url || !entry.space) throw new Error('Confluence needs base_url and space. Add them to the confluence entry under publish: in aik.config.yaml (see .aik/docs/publishing.md).');
  const base = checkBaseUrl(entry.base_url);
  const state = loadState(ws);
  if (state.base_url && (state.base_url !== base || state.space !== entry.space) && Object.keys(state.pages).length) {
    throw new Error(`${STATE_FILE} records pages in ${state.base_url} space ${state.space}, but the settings now say ${base} space ${entry.space}. Pages are only updated where they were created; use a new state file by hand if you really are moving.`);
  }
  const { planned, unresolved } = planPages(ws, pages, {
    titlePrefix: entry.title_prefix ?? '', team: config.team, workspaceName: config.workspace, stamp: stampOpts,
  });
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
  if (!result.stopped && (result.created.length || result.updated.length)) {
    const bundleDir = writeConfluenceBundle(ws, planned);
    finalizePublication(bundleDir, { target: 'confluence', version: aikVersion, signing: attr.signing, key: attr.key, warn: out });
  }
  return result.skipped.length || result.failed.length ? 2 : 0;
}

if (isMain(import.meta.url)) {
  runPublish(process.argv.slice(2)).then((code) => process.exit(code), (e) => {
    console.error(`error: ${e.message}`);
    process.exit(1);
  });
}
