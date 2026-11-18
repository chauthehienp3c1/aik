// aik upgrade: bring ONE workspace's engine-managed files up to the engine checkout being run (`aik update` does it for every recorded workspace).
// Replaces only files listed in .aik/engine.lock.json (and only under the managed prefixes),
// runs schema migrations, restamps the version pin. Never touches sources/, roles/ or the team's own values
// in aik.config.yaml, and touches kb/ only to refresh a placeholder page nobody has edited (see placeholders.mjs).
// It never touches the `adapters:` block, the root adapters/ folder or .cursor/mcp.json, and never turns on or sets up a connector:
// when this release has one the workspace has not met, it says so and stops there.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { safeJoin, sha256File, writeFileEnsured } from '../engine/scripts/lib/fs-safe.mjs';
import { LOCK_PATH, readLock, isManagedPath } from '../engine/scripts/lib/lock.mjs';
import { loadConfig, setTopLevelScalar } from '../engine/scripts/lib/workspace.mjs';
import { ENGINE_ROOT, engineInfo, managedFileMap, managedHashes, compareVersions } from './managed.mjs';
import { planPlaceholderRefresh, applyPlaceholderRefresh, recordPlaceholders, templateKbPages, textHash } from './placeholders.mjs';
import { planReadmeRefresh, applyReadmeRefresh, recordRendered } from './readme.mjs';
import { CONNECTORS } from '../engine/scripts/lib/connectors.mjs';
import { lockWorkspace } from '../engine/scripts/lib/workspace-lock.mjs';

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

export async function upgradeWorkspace(wsArg, { check = false, force = false, log = console.log, engineRoot = ENGINE_ROOT } = {}) {
  const ws = path.resolve(wsArg ?? '.');
  const cfgFile = path.join(ws, 'aik.config.yaml');
  if (!fs.existsSync(cfgFile)) throw new Error(`${ws} is not an aik workspace (no aik.config.yaml)`);
  const lock = readLock(ws);
  if (!lock) throw new Error(`${LOCK_PATH} is missing: this workspace was not created by \`aik init\`, so the engine files cannot be told apart from team files`);
  const info = engineInfo(engineRoot);
  const cfg = loadConfig(ws, { check: false });
  const pinned = lock.engine_version;

  if (compareVersions(info.version, pinned) < 0) {
    throw new Error(`The engine you are running is ${info.version} but the workspace is already on ${pinned}. Check out the newer engine tag (git -C ${engineRoot} checkout v${pinned} or later) and run again; downgrades are not supported.`);
  }
  const wsSchema = Number(cfg.schema_version ?? 1);
  if (wsSchema > info.schemaVersion) throw new Error(`Workspace schema_version ${wsSchema} is newer than this engine's ${info.schemaVersion}.`);

  const next = managedFileMap(engineRoot);
  const nextHashes = managedHashes(engineRoot);
  const plan = { add: [], update: [], same: [], remove: [], edited: [] };
  for (const [rel] of next) {
    const abs = safeJoin(ws, rel);
    if (!fs.existsSync(abs)) { plan.add.push(rel); continue; }
    const disk = sha256File(abs);
    if (disk === nextHashes.get(rel)) { plan.same.push(rel); continue; }
    plan.update.push(rel);
    if (rel in lock.files && disk !== lock.files[rel]) plan.edited.push(rel);
    if (!(rel in lock.files)) plan.edited.push(rel); // exists but was never engine-written
  }
  const skipped = [];
  for (const rel of Object.keys(lock.files)) {
    if (next.has(rel)) continue;
    if (!isManagedPath(rel)) { skipped.push(rel); continue; }
    if (fs.existsSync(safeJoin(ws, rel))) plan.remove.push(rel);
  }
  for (const rel of plan.remove) if (sha256File(safeJoin(ws, rel)) !== lock.files[rel]) plan.edited.push(rel);

  const migrations = [];
  for (let v = wsSchema; v < info.schemaVersion; v++) {
    const dir = path.join(engineRoot, 'engine', 'schema', 'migrations');
    const hit = fs.existsSync(dir) ? fs.readdirSync(dir).find((f) => new RegExp(`^\\d{4}-from-${v}-to-${v + 1}\\.mjs$`).test(f)) : null;
    if (!hit) throw new Error(`No migration from schema ${v} to ${v + 1} in this engine checkout`);
    migrations.push(path.join(dir, hit));
  }

  let placeholders = planPlaceholderRefresh(ws, engineRoot, lock);
  let readme = planReadmeRefresh(ws, engineRoot, lock, cfg);

  if (force) {
    for (const rel of plan.same) plan.update.push(rel);
    plan.same = [];
    plan.edited = [];
    if (readme.action === 'left-alone') readme = { ...readme, action: 'refresh' };
    const extra = [];
    for (const rel of placeholders.leftAlone) {
      const abs = safeJoin(ws, rel);
      if (!fs.existsSync(abs)) continue;
      const tpl = templateKbPages(engineRoot).get(rel);
      if (tpl) extra.push({ rel, from: textHash(fs.readFileSync(abs, 'utf8')), to: tpl.hash });
    }
    if (extra.length) placeholders = { refresh: [...placeholders.refresh, ...extra], leftAlone: [] };
    else placeholders = { ...placeholders, leftAlone: [] };
  }

  const versionChange = pinned !== info.version || cfg.engine_version !== info.version;
  let changes = plan.add.length + plan.update.length + plan.remove.length + migrations.length + skipped.length + placeholders.refresh.length + (readme.action === 'refresh' ? 1 : 0) + (versionChange ? 1 : 0);
  log(`Engine ${info.version} (workspace pinned to ${pinned}, schema ${wsSchema} -> ${info.schemaVersion})`);
  log(`  engine files: ${plan.add.length} to add, ${plan.update.length} to update, ${plan.remove.length} to remove, ${plan.same.length} unchanged`);
  const movesSkills = plan.remove.some((r) => r.startsWith('.cursor/skills/aik-')) && plan.add.some((r) => r.startsWith('.aik/skills/'));
  if (movesSkills) log('  skills move from .cursor/skills/aik-* to .aik/skills/ (Cursor does not scan it): the /aik-<verb> commands are the machine-wide ones, installed by `aik update`; other skills in .cursor/skills/ are not touched');
  if (!force) for (const rel of plan.edited) log(`  edited by hand (will be backed up to .aik/backup/ first): ${rel}`);
  else if (plan.update.length) log('  force: every engine-managed file will be rewritten (no backup)');
  for (const rel of skipped) log(`  ignoring lock entry outside the managed area: ${rel}`);
  if (placeholders.refresh.length) log(`  placeholder pages to refresh (unedited since the engine shipped them): ${placeholders.refresh.map((p) => p.rel).join(', ')}`);
  if (placeholders.leftAlone.length) log(`  placeholder pages left alone (their text is not a version the engine shipped, so someone has edited them): ${placeholders.leftAlone.join(', ')}`);
  if (readme.action === 'refresh') log('  README.md to refresh (it is still exactly what an engine release wrote, so nobody has edited it)');
  if (readme.action === 'left-alone') log('  README.md left alone (it has been edited, so it is the team\'s; the engine\'s current one is workspace-template/README.md in the engine checkout)');
  if (migrations.length) log(`  schema migrations to run: ${migrations.map((m) => path.basename(m)).join(', ')}`);
  // Connectors that appeared since the version this workspace is pinned to: a mention, never a switch.
  const fresh = CONNECTORS.filter((c) => compareVersions(c.since, pinned) > 0 && compareVersions(c.since, info.version) <= 0);
  if (fresh.length) log(`  new in this release (optional, off, nothing was enabled or installed): ${[...new Set(fresh.map((c) => c.key))].join(', ')} can be connected automatically. See: aik adapters`);
  if (fs.existsSync(path.join(ws, '.git'))) {
    try { // read-only: GIT_OPTIONAL_LOCKS=0 stops git refreshing the index, so nothing in the workspace's .git is written
      const dirty = execFileSync('git', ['status', '--porcelain'], { cwd: ws, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }).trim();
      if (dirty) log('  warning: the workspace has uncommitted changes; commit or stash first so the upgrade diff is easy to review');
    } catch { /* not a usable repo */ }
  }
  try {
    const dirtyEngine = execFileSync('git', ['status', '--porcelain', '--', 'engine', 'workspace-template', 'package.json'], { cwd: engineRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const tag = execFileSync('git', ['describe', '--tags', '--exact-match'], { cwd: engineRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (dirtyEngine) log('  warning: the engine checkout has uncommitted changes, so this is not exactly a released version');
    log(`  engine checkout is at tag ${tag}`);
  } catch {
    log('  note: the engine checkout is not at a release tag; the pin will say ' + info.version + ' but may not match the published release');
  }

  if (check) {
    log(changes === 0 ? 'Workspace is up to date.' : force ? 'Workspace files would be forced from the engine.' : 'Workspace is NOT up to date. Run `aik upgrade` to apply.');
    return { changes, plan, placeholders, applied: false, force };
  }
  if (changes === 0) { log('Nothing to do.'); return { changes, plan, placeholders, applied: false, force }; }

  // one writer at a time: taken only now, so the lock file does not show up as an uncommitted change in the checks above; .git is not touched
  const release = lockWorkspace(ws, 'upgrade', { ignore: false });
  try {
    let backupDir;
    if (!force && plan.edited.length) {
      backupDir = path.join(ws, '.aik', 'backup', stamp());
      for (const rel of new Set(plan.edited)) {
        const dest = safeJoin(backupDir, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(safeJoin(ws, rel), dest);
      }
    }
    for (const rel of [...plan.add, ...plan.update]) {
      const dest = safeJoin(ws, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(next.get(rel), dest);
    }
    for (const rel of plan.remove) {
      const abs = safeJoin(ws, rel);
      fs.rmSync(abs);
      let dir = path.dirname(abs);
      while (dir !== ws && fs.readdirSync(dir).length === 0 && isManagedPath(path.relative(ws, dir) + '/')) { fs.rmdirSync(dir); dir = path.dirname(dir); }
    }
    applyPlaceholderRefresh(ws, engineRoot, placeholders.refresh);
    applyReadmeRefresh(ws, readme);
    const actions = [];
    for (const m of migrations) {
      const mod = await import(pathToFileURL(m).href);
      actions.push(...(await mod.migrate({ workspace: ws })));
    }
    let cfgText = fs.readFileSync(cfgFile, 'utf8');
    cfgText = setTopLevelScalar(cfgText, 'engine_version', info.version);
    cfgText = setTopLevelScalar(cfgText, 'schema_version', info.schemaVersion);
    fs.writeFileSync(cfgFile, cfgText);
    const files = Object.fromEntries([...nextHashes.entries()].sort(([a], [b]) => a.localeCompare(b)));
    writeFileEnsured(safeJoin(ws, LOCK_PATH), JSON.stringify({ engine_version: info.version, schema_version: info.schemaVersion, files, placeholders: recordPlaceholders(ws, engineRoot), rendered: recordRendered(ws, engineRoot, cfg) }, null, 2) + '\n');
    for (const script of ['sync-status.mjs', 'build-index.mjs']) {
      if (fs.existsSync(path.join(ws, 'scripts', script))) execFileSync(process.execPath, [path.join(ws, 'scripts', script), '--workspace', ws], { stdio: 'pipe' });
    }
    for (const a of actions) log(`  migration: ${a}`);
    log(force ? `Forced engine ${info.version} files into the workspace (no backup). The changed files are uncommitted: review them with \`git diff\` and commit them when convenient (git was not touched).` : `Upgraded to ${info.version}. The changed files are uncommitted: review them with \`git diff\` and commit them when convenient (git was not touched).`);
    if (!force && backupDir && plan.edited.length) log(`Hand-edited engine files were saved under ${path.relative(ws, backupDir)}/ (git-ignored).`);
    return { changes, plan, placeholders, applied: true, force };
  } finally {
    release();
  }
}
