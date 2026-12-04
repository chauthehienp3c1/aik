#!/usr/bin/env node
// Check that a workspace is healthy: config valid, engine files present and matching the
// pinned version, manifest valid, .gitignore keeps raw exports out, and the tools the
// adapters need are installed.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadConfig, loadManifest, engineSchemaVersion, resolveWorkspace } from './lib/workspace.mjs';
import { readLock, isManagedPath } from './lib/lock.mjs';
import { legacyNestedSkills } from './lib/skill-layout.mjs';
import { sha256File, isInside, isMain } from './lib/fs-safe.mjs';
import { COMMAND_TIMEOUT_MS, commandStatus, run } from './lib/git.mjs';
const USAGE = `Usage: node scripts/doctor.mjs [--workspace <dir>] [--skip-tools] [--require-sources]
  --skip-tools       do not check for git/gh/pdftotext/mmdc (used in CI, where adapters are not run)
  --require-sources  fail unless at least one source is registered (the skills run this first: no sources, no knowledge pages)
Exit status: 0 healthy (warnings allowed), 1 at least one failure.`;

/**
 * @param {string} ws workspace root
 * @param {{version:string, hashes:Map<string,string>}} [engine] supplied by bin/aik when run from an engine checkout
 */
export function runDoctor(ws, engine, { skipTools = false, requireSources = false } = {}) {
  const checks = [];
  const ok = (m) => checks.push({ level: 'ok', msg: m });
  const warn = (m) => checks.push({ level: 'warn', msg: m });
  const fail = (m) => checks.push({ level: 'fail', msg: m });

  let config = null;
  try { config = loadConfig(ws); ok('aik.config.yaml is valid against the config schema'); } catch (e) { fail(e.message); }

  let manifest = null;
  try { manifest = loadManifest(ws); ok(`sources/manifest.yaml is valid (${manifest.sources.length} source(s))`); } catch (e) { fail(e.message); }

  for (const d of ['kb', 'sources/normalized']) {
    if (fs.existsSync(path.join(ws, d))) ok(`${d}/ exists`); else fail(`${d}/ is missing`);
  }

  // engine files
  let lock = null;
  try { lock = readLock(ws); } catch (e) { fail(e.message); }
  if (!lock) fail('.aik/engine.lock.json is missing: this does not look like a workspace created by `aik init`');
  else {
    if (config && lock.engine_version !== config.engine_version) {
      fail(`aik.config.yaml pins engine ${config.engine_version} but the installed engine files are ${lock.engine_version}; run \`aik update\``);
    } else ok(`engine files are version ${lock.engine_version}, matching the pin`);
    if (config) {
      const have = engineSchemaVersion();
      if (config.schema_version !== have) fail(`config schema_version is ${config.schema_version} but the installed engine files use ${have}; run \`aik update\``);
    }
    let missing = 0; let edited = 0; let unsafe = 0;
    for (const [rel, hash] of Object.entries(lock.files)) {
      if (!isManagedPath(rel)) { unsafe++; fail(`lock lists a path outside the engine-managed area: ${rel}`); continue; }
      const abs = path.join(ws, rel);
      if (!isInside(ws, abs) || !fs.existsSync(abs)) { missing++; fail(`engine file missing: ${rel}`); continue; }
      if (sha256File(abs) !== hash) { edited++; warn(`engine file was edited by hand: ${rel} (the next update will back it up and overwrite it)`); }
    }
    if (!missing && !edited && !unsafe) ok(`all ${Object.keys(lock.files).length} engine-managed files are present and unmodified`);
    if (engine) {
      if (engine.version !== lock.engine_version) {
        warn(`the engine you ran this from is ${engine.version}, workspace is pinned to ${lock.engine_version}. Run \`aik update\` to move the workspace forward`);
      } else {
        let drift = 0;
        for (const [rel, h] of engine.hashes) if (lock.files[rel] !== h) drift++;
        if (drift) warn(`${drift} installed engine file(s) differ from the engine ${engine.version} checkout you are running`);
        else ok(`installed engine files match the ${engine.version} checkout you are running`);
      }
    }
  }

  // Skills that Cursor would show next to (and instead of) the global /aik-* commands of the same name
  const nested = legacyNestedSkills(ws);
  if (nested.length) warn(`skills still in .cursor/skills/ (${nested.join(', ')}): Cursor shows them instead of the global /aik-* commands of the same name. \`aik update\` moves the engine's copies to .aik/skills/`);

  // CODEOWNERS ships with a placeholder owner; until a team fills it in, nobody is required to review adapters/ or the config.
  try {
    if (/^[^#\n]*@<[^>\n]*>/m.test(fs.readFileSync(path.join(ws, '.github', 'CODEOWNERS'), 'utf8'))) warn('.github/CODEOWNERS still has the placeholder owner @<team>/aik-owners, so nobody is required to review changes to adapters/ or aik.config.yaml. Put your team there, then turn on "Require review from Code Owners" for the default branch');
  } catch { /* no CODEOWNERS: the team's choice */ }

  // .gitignore
  const gi = path.join(ws, '.gitignore');
  const giText = fs.existsSync(gi) ? fs.readFileSync(gi, 'utf8') : '';
  if (/^\/?sources\/exports\/?\*{0,2}\s*$/m.test(giText)) ok('.gitignore keeps sources/exports/ out of git');
  else fail('.gitignore does not exclude sources/exports/ - raw exports could be committed');
  if (/^\/?\.aik\/local\.yaml\s*$/m.test(giText)) ok('.gitignore keeps .aik/local.yaml (machine-local paths) out of git');
  else warn('.gitignore does not exclude .aik/local.yaml');

  // config vs manifest
  if (config && manifest) {
    const declared = new Set(config.sources.map((s) => s.id));
    const ingested = new Set(manifest.sources.map((s) => s.id));
    for (const id of declared) if (!ingested.has(id)) warn(`source "${id}" is declared in aik.config.yaml but not ingested (no manifest entry)`);
    for (const id of ingested) if (!declared.has(id)) warn(`source "${id}" is in the manifest but not declared in aik.config.yaml`);
    for (const s of manifest.sources) {
      if (s.normalized && !fs.existsSync(path.join(ws, s.normalized))) warn(`normalized file for "${s.id}" is missing: ${s.normalized} (re-ingest it)`);
    }
    if (!declared.size && !ingested.size) ok('no sources registered yet (expected for a new workspace)');
  }
  if (requireSources && manifest && manifest.sources.length === 0) {
    fail('no sources are registered, so there is nothing the knowledge base could be written from. Ingest sources first (the aik-ingest skill): a code repo, documents, meeting transcripts or pull requests. Do not write knowledge pages without them.');
  }

  // tools
  if (skipTools) {
    checks.push({ level: 'info', msg: 'tool checks skipped (--skip-tools)' });
    return { checks, failed: checks.some((c) => c.level === 'fail') };
  }
  const major = Number(process.versions.node.split('.')[0]);
  if (major >= 18) ok(`node ${process.versions.node}`); else fail(`node ${process.versions.node} is too old; need 18 or newer`);
  // true when it answered, false when it is not there; null when it was too slow to tell (a warning, never "not installed")
  const present = (name, args = ['--version']) => {
    const status = commandStatus(name, args);
    if (status === 'slow') {
      warn(`${name} did not answer within ${COMMAND_TIMEOUT_MS / 1000} s, so it could not be checked; it may be installed but slow. Run \`${name} ${args.join(' ')}\` to check`);
      return null;
    }
    return status === 'ok';
  };
  const git = present('git');
  if (git) ok('git is installed'); else if (git === false) fail('git is not installed (needed by the repo adapter and check-stale)');
  const used = new Set([...(manifest?.sources ?? []).map((s) => s.type), ...(config?.sources ?? []).map((s) => s.type)]);
  const tool = (name, args, adapter, how) => {
    const needed = used.has(adapter);
    const found = present(name, args);
    if (found) ok(`${name} is installed (for the ${adapter} adapter)`);
    else if (found === false) (needed ? fail : warn)(`${name} not found: the ${adapter} adapter ${needed ? 'is in use here and ' : ''}needs it. ${how}`);
  };
  tool('pdftotext', ['-v'], 'pdf', 'Install poppler (macOS: brew install poppler; Debian/Ubuntu: apt install poppler-utils).');
  const gh = present('gh');
  if (gh) {
    try { run('gh', ['auth', 'status'], { timeout: 15000 }); ok('gh is installed and logged in (for the github-pr adapter)'); } catch { warn('gh is installed but not logged in; run `gh auth login` before using the github-pr adapter'); }
  } else if (gh === false) (used.has('github-pr') ? fail : warn)('gh not found: the github-pr adapter needs the GitHub CLI (https://cli.github.com).');
  const mmdc = present('mmdc');
  if (mmdc) ok('mmdc (Mermaid CLI) is installed: lint-kb --mermaid-cli can fully parse diagrams');
  else if (mmdc === false) checks.push({ level: 'info', msg: 'mmdc (Mermaid CLI) not installed: optional; lint-kb checks diagrams structurally only' });

  // the Docusaurus site is built with the person's own Node and npm: only a warning, and only when the site is in use
  if ((config?.publish ?? []).some((e) => e.target === 'site')) {
    if (major >= 20) ok(`node ${process.versions.node} can build the Docusaurus site`); else warn(`node ${process.versions.node} is too old to build the Docusaurus site (aik publish site); it needs Node 20 or newer`);
    const npm = present('npm');
    if (npm) ok('npm is installed (for aik publish site)'); else if (npm === false) warn('npm not found: aik publish site builds the Docusaurus site with it. Install Node.js 20 or newer (https://nodejs.org).');
  }

  for (const t of ['confluence', 'onedrive', 'rally']) if (used.has(t)) fail(`source type "${t}" is registered but its adapter is not implemented in this engine version (see .aik/adapters/${t}.md)`);
  return { checks, failed: checks.some((c) => c.level === 'fail') };
}

export function printDoctor(result) {
  const sym = { ok: 'ok  ', warn: 'warn', fail: 'FAIL', info: 'info' };
  for (const c of result.checks) console.log(`${sym[c.level]}  ${c.msg}`);
  const n = (l) => result.checks.filter((c) => c.level === l).length;
  console.log(`\ndoctor: ${n('ok')} ok, ${n('warn')} warning(s), ${n('fail')} failure(s).`);
}

function main() {
  let args;
  try { args = parseArgs({ options: { workspace: { type: 'string' }, 'skip-tools': { type: 'boolean' }, 'require-sources': { type: 'boolean' }, help: { type: 'boolean' } }, strict: true }); } catch (e) { console.error(`${e.message}\n\n${USAGE}`); process.exit(1); }
  if (args.values.help) { console.log(USAGE); return; }
  const ws = resolveWorkspace(args.values.workspace);
  const r = runDoctor(ws, undefined, { skipTools: args.values['skip-tools'], requireSources: args.values['require-sources'] });
  printDoctor(r);
  process.exit(r.failed ? 1 : 0);
}

if (isMain(import.meta.url)) {
  try { main(); } catch (e) { console.error(`error: ${e.message}`); process.exit(1); }
}
