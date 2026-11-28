// aik uninstall: take aik off this machine, and nothing of yours.
//
// Removed (each only if it is ours):  the always-applied rule files (Cursor, Claude Code, Antigravity; the marked block in Codex's
// AGENTS.md), the /aik and /aik-<verb> Cursor commands that carry the aik marker, the `aik` command link that points at the installed
// engine, and the engine (<aik home>/engine) with the update scratch files next to it.
// Kept, always: every workspace folder, the exports and outputs in them, and your default knowledge folder. Kept by default: the
// record of workspaces (workspaces.json, defaults.json) and the code clones aik made under <aik home>/repos, so that installing
// aik again finds everything. `--forget-records` removes those two records and the clones; it never deletes a workspace folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { aikHome, isInstalledEngine, readRegistry, globalSkillState } from './home.mjs';
import { ENGINE_ROOT } from './managed.mjs';
import { removeGlobalRules, removeCodexRule, ruleFileState } from './globalrules.mjs';

/** An engine folder is ours only if it is an aik checkout: package.json named "aik" and a bin/aik. Anything else at that path is not deleted. */
export function isAikEngine(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).name === 'aik' && fs.statSync(path.join(dir, 'bin', 'aik')).isFile();
  } catch { return false; }
}

const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
const SCRATCH = [/^engine\.backup\./, /^engine\.new\./, /^stage-home\./, /^update-dl\./, /^source-clone$/, /^update-state\.json$/];
const RECORDS = ['workspaces.json', 'defaults.json'];

/** The `aik` links (symlinks to <engine>/bin/aik) in the usual places, and nothing else. */
export function findCommandLinks({ engine, env = process.env, home = os.homedir() } = {}) {
  const target = real(path.join(engine, 'bin', 'aik'));
  const dirs = new Set([
    ...String(env.PATH ?? '').split(':').filter(Boolean),
    env.AIK_BIN_DIR, path.join(home, '.local', 'bin'), path.join(home, 'bin'), '/opt/homebrew/bin', '/usr/local/bin',
  ].filter((d) => d && path.isAbsolute(d)));
  const links = [];
  for (const d of dirs) {
    const file = path.join(d, 'aik');
    try { if (fs.lstatSync(file).isSymbolicLink() && real(file) === target) links.push(file); } catch { /* none here */ }
  }
  return links;
}

/** Shell startup files that carry the installer's marked PATH line (aik does not edit them; it says where they are). */
export function startupFilesWithMarker(home = os.homedir()) {
  const names = ['.zshrc', '.bash_profile', '.bash_login', '.bashrc', '.profile', path.join('.config', 'fish', 'conf.d', 'aik.fish')];
  return names.map((n) => path.join(home, n)).filter((f) => { try { return fs.readFileSync(f, 'utf8').includes('# added by aik installer'); } catch { return false; } });
}

/**
 * What would be removed and kept, read only.
 * @returns {{ rules: object[], skills: string[], links: string[], engine: string|null, engineNote?: string, scratch: string[], records: string[], clones: string|null, kept: string[], workspaces: object[], pathLines: string[] }}
 */
export function planUninstall({ home = aikHome(), engineRoot = ENGINE_ROOT, env = process.env, userHome = os.homedir(), forgetRecords = false } = {}) {
  const engineDir = path.join(home, 'engine');
  const present = fs.existsSync(engineDir);
  const ours = present && isAikEngine(engineDir);
  const engine = ours ? engineDir : null;
  const installed = ours && isInstalledEngine(engineRoot, home).ok;
  // the rule folders come from the same `userHome` and `env` as everything else here, never from whatever the process happens to see
  const codexEnv = env.CODEX_HOME;
  const dirs = {
    cursorDir: path.join(userHome, '.cursor', 'rules'),
    claudeDir: path.join(userHome, '.claude', 'rules'),
    codexDir: codexEnv ? (path.isAbsolute(codexEnv) ? path.resolve(codexEnv) : null) : path.join(userHome, '.codex'),
    geminiDir: path.join(userHome, '.gemini', 'config', 'rules'),
  };
  const skillTargets = [
    { target: 'cursor', label: '~/.cursor/skills', dir: path.join(userHome, '.cursor', 'skills') },
    { target: 'claude', label: '~/.claude/skills', dir: path.join(userHome, '.claude', 'skills') },
    { target: 'codex', label: '~/.agents/skills', dir: path.join(userHome, '.agents', 'skills') },
    { target: 'antigravity', label: '~/.gemini/config/skills', dir: path.join(userHome, '.gemini', 'config', 'skills') },
  ];
  const plan = {
    rules: removeGlobalRules({ dryRun: true, ...dirs }).filter((r) => r.action === 'removed'),
    skillsDir: skillTargets[0].dir,
    skills: [],
    clientSkills: [],
    links: ours ? findCommandLinks({ engine: engineDir, env, home: userHome }) : [],
    engine,
    engineNote: !present ? `no installed engine at ${engineDir}` : !ours ? `${engineDir} exists but is not an aik engine (no package.json named "aik" with a bin/aik), so it was left alone` : installed ? undefined : `the aik running now is ${engineRoot}, not the installed engine`,
    scratch: [],
    records: [],
    clones: null,
    kept: [],
    workspaces: [],
    pathLines: startupFilesWithMarker(userHome),
  };
  // skills: read what is installed across all four clients without removing it (only folders carrying the aik marker)
  for (const st of skillTargets) {
    const found = [];
    try {
      for (const name of fs.readdirSync(st.dir).sort()) {
        if (name !== 'aik' && !/^aik-[a-z0-9-]+$/.test(name)) continue;
        const file = path.join(st.dir, name, 'SKILL.md');
        try { if (fs.readdirSync(path.join(st.dir, name)).length === 1 && fs.readFileSync(file, 'utf8').includes('aik-global-skill')) found.push(name); } catch { /* not ours */ }
      }
    } catch { /* no skills folder */ }
    if (st.target === 'cursor') plan.skills = found;
    if (found.length) plan.clientSkills.push({ target: st.target, label: st.label, dir: st.dir, names: found });
  }
  try { for (const n of fs.readdirSync(home)) if (SCRATCH.some((re) => re.test(n))) plan.scratch.push(path.join(home, n)); } catch { /* no aik home */ }
  for (const r of RECORDS) if (fs.existsSync(path.join(home, r))) (forgetRecords ? plan.records : plan.kept).push(path.join(home, r));
  const clones = path.join(home, 'repos');
  if (fs.existsSync(clones)) { if (forgetRecords) plan.clones = clones; else plan.kept.push(clones); }
  try { plan.workspaces = readRegistry(home).map((w) => ({ name: w.name, path: w.path })); } catch { /* unreadable record: kept as it is */ }
  return plan;
}

/**
 * Do exactly what the plan says, and nothing it does not: each path is checked again as it is removed (a rule file or skill folder must
 * still carry its marker, a link must still be a link, the engine must still be an aik checkout). The engine goes last.
 */
export function applyUninstall(plan, { home = aikHome() } = {}) {
  const removed = [];
  for (const r of plan.rules) {
    if (r.target === 'codex') {
      // the user's own AGENTS.md: only the marked block goes, from the one file the plan named
      if (removeCodexRule(path.dirname(r.file)).action === 'removed') removed.push(r.file);
    } else if (ruleFileState(r.file) === 'ours') { fs.rmSync(r.file); removed.push(r.file); }
  }
  const groups = plan.clientSkills?.length
    ? plan.clientSkills
    : (plan.skills.length ? [{ dir: plan.skillsDir, names: plan.skills }] : []);
  for (const g of groups) {
    for (const name of g.names) {
      const dir = path.join(g.dir, name);
      if (globalSkillState(dir) === 'ours') { fs.rmSync(dir, { recursive: true }); removed.push(dir); }
    }
  }
  for (const l of plan.links) { try { if (fs.lstatSync(l).isSymbolicLink()) { fs.rmSync(l, { force: true }); removed.push(l); } } catch { /* already gone */ } }
  for (const s of plan.scratch) { fs.rmSync(s, { recursive: true, force: true }); removed.push(s); }
  for (const r of plan.records) { fs.rmSync(r, { force: true }); removed.push(r); }
  if (plan.clones) { fs.rmSync(plan.clones, { recursive: true, force: true }); removed.push(plan.clones); }
  if (plan.engine && isAikEngine(plan.engine)) { fs.rmSync(plan.engine, { recursive: true, force: true }); removed.push(plan.engine); }
  try { if (fs.readdirSync(home).length === 0) { fs.rmdirSync(home); removed.push(home); } } catch { /* not empty, or gone */ }
  return { removed };
}

/** The text of a plan, for the prompt and for --dry-run. */
export function describePlan(plan, { forgetRecords = false } = {}) {
  const out = [];
  out.push('aik uninstall will remove, from this machine:');
  const item = (label, list) => { if (list.length) out.push(`  ${label}`, ...list.map((x) => `      ${x}`)); };
  item('the always-applied rule (only files that carry the aik marker):', plan.rules.map((r) => r.file));
  const skillPaths = plan.clientSkills?.length
    ? plan.clientSkills.flatMap((g) => g.names.map((s) => `${g.label}/${s}`))
    : plan.skills.map((s) => `~/.cursor/skills/${s}`);
  item('the agent commands /aik and /aik-<verb> (only folders that carry the aik marker):', skillPaths);
  item('the aik command link:', plan.links);
  item('the engine and update scratch files:', [...(plan.engine ? [plan.engine] : []), ...plan.scratch]);
  if (plan.engineNote) out.push(`  note: ${plan.engineNote}`);
  if (forgetRecords) item('the record of workspaces and the code clones aik made (your workspace folders stay):', [...plan.records, ...(plan.clones ? [plan.clones] : [])]);
  out.push('It keeps, always: every workspace folder and the exports and outputs in them' + (plan.workspaces.length ? ':' : '.'));
  for (const w of plan.workspaces) out.push(`      ${w.name}  ${w.path}`);
  if (plan.kept.length) { out.push('It keeps, unless you pass --forget-records:', ...plan.kept.map((k) => `      ${k}`)); }
  if (plan.pathLines.length) out.push(`The installer's PATH line is not removed (aik does not edit your shell startup files). Delete the line and its "# added by aik installer" comment in: ${plan.pathLines.join(', ')}`);
  return out.join('\n');
}
