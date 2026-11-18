// The engine's own npm libraries (the Word, Excel, PDF and HTML readers in src/convert/), installed from package-lock.json with
// `npm ci --omit=dev`. install.sh and `aik update` run this; it needs network access to the npm registry.
// A stamp (the hash of package-lock.json) in node_modules says the installed libraries match the lock, so a second run costs nothing.
// AIK_SKIP_DEPS=1 skips the step ONLY together with AIK_TEST=1 (the tests set both; nothing else should): on a real machine the libraries
// are always installed or the command fails clearly. Workspaces never need these libraries: only `aik ingest <item...>` does.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { ENGINE_ROOT } from './managed.mjs';
import { aikHome } from './home.mjs';
import { isMain } from '../engine/scripts/lib/fs-safe.mjs';
import { ALL_INGEST_TYPES, writeDepsStatus, depsFixLine } from './deps-status.mjs';

const STAMP = path.join('node_modules', '.aik-deps-stamp');

const lockHash = (root) => {
  try { return createHash('sha256').update(fs.readFileSync(path.join(root, 'package-lock.json'))).digest('hex'); } catch { return null; }
};

/** 'none' (the engine declares no libraries), 'current', 'degraded', or 'missing'. Reads only. */
export function engineDepsState(engineRoot = ENGINE_ROOT, { home = aikHome() } = {}) {
  let pkg;
  try { pkg = JSON.parse(fs.readFileSync(path.join(engineRoot, 'package.json'), 'utf8')); } catch { return 'none'; }
  if (!Object.keys(pkg.dependencies ?? {}).length) return 'none';
  const want = lockHash(engineRoot);
  try {
    const stamp = fs.readFileSync(path.join(engineRoot, STAMP), 'utf8').trim();
    if (want && stamp === want) return 'current';
    if (stamp.startsWith('degraded:')) return 'degraded';
  } catch { /* no stamp */ }
  try {
    const st = JSON.parse(fs.readFileSync(path.join(home, 'update-state.json'), 'utf8'));
    if (st.depsStatus === 'degraded') return 'degraded';
  } catch { /* no state */ }
  return 'missing';
}

/**
 * Install the libraries if they are missing or stale.
 * @returns {{ status: 'none'|'current'|'installed'|'skipped'|'failed', message?: string }}
 */
export function installEngineDeps({ engineRoot = ENGINE_ROOT, env = process.env, run = spawnSync, home = aikHome() } = {}) {
  if (String(env.AIK_SKIP_DEPS ?? '') === '1' && String(env.AIK_TEST ?? '') === '1') return { status: 'skipped', message: 'AIK_SKIP_DEPS=1 with AIK_TEST=1' };
  const requireDeps = String(env.AIK_REQUIRE_DEPS ?? '') === '1';
  const state = engineDepsState(engineRoot, { home });
  if (state === 'none' || state === 'current') {
    if (state === 'current') writeDepsStatus(home, { status: 'installed' });
    return { status: state };
  }
  if (!fs.existsSync(path.join(engineRoot, 'package-lock.json'))) {
    const message = `${engineRoot} has no package-lock.json, so the libraries cannot be installed from a fixed list`;
    return { status: 'failed', message };
  }
  const r = run('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: engineRoot, encoding: 'utf8', env: { ...env, npm_config_update_notifier: 'false' }, timeout: 600_000 });
  if (r.error || r.status !== 0) {
    const tail = String(r.error?.code === 'ENOENT' ? 'npm is not installed (it comes with Node.js)' : `${r.stderr ?? ''}${r.stdout ?? ''}`).trim().split('\n').filter(Boolean).slice(-3).join(' | ').replace(/(https?:\/\/)[^/@\s]+@/g, '$1');
    const base = `could not install aik's document libraries with \`npm ci --omit=dev\` (it needs network access to the npm registry).${tail ? ` npm said: ${tail}` : ''}`;
    const fix = depsFixLine(engineRoot);
    if (requireDeps) return { status: 'failed', message: `${base} ${fix}` };
    const degraded = { status: 'degraded', disabledTypes: ALL_INGEST_TYPES, message: `${base} Ingest of .docx, .xlsx, .pdf, .html and .zip is disabled until libraries install. ${fix}` };
    fs.mkdirSync(path.join(engineRoot, 'node_modules'), { recursive: true });
    const want = lockHash(engineRoot);
    fs.writeFileSync(path.join(engineRoot, STAMP), `degraded:${want ?? 'unknown'}\n`);
    writeDepsStatus(home, { status: 'degraded', disabledTypes: ALL_INGEST_TYPES });
    return degraded;
  }
  fs.mkdirSync(path.join(engineRoot, 'node_modules'), { recursive: true });
  fs.writeFileSync(path.join(engineRoot, STAMP), `${lockHash(engineRoot)}\n`);
  writeDepsStatus(home, { status: 'installed' });
  return { status: 'installed' };
}

function main(argv) {
  const cmd = argv[0];
  if (cmd !== 'install' && cmd !== 'status') { console.error('usage: node engine-deps.mjs install | status'); return 2; }
  if (cmd === 'status') { console.log(`libraries=${engineDepsState()}`); return 0; }
  const r = installEngineDeps();
  if (r.status === 'failed') { console.error(`aik: ${r.message}`); return 1; }
  if (r.status === 'degraded') { console.log('libraries=degraded'); return 0; }
  console.log(`libraries=${r.status}${r.message ? ` (${r.message})` : ''}`);
  return 0;
}

if (isMain(import.meta.url)) {
  try { process.exit(main(process.argv.slice(2))); } catch (e) { console.error(`aik: ${e.message}`); process.exit(1); }
}
