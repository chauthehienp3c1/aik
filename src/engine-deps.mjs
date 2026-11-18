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
import { isMain } from '../engine/scripts/lib/fs-safe.mjs';

const STAMP = path.join('node_modules', '.aik-deps-stamp');

const lockHash = (root) => {
  try { return createHash('sha256').update(fs.readFileSync(path.join(root, 'package-lock.json'))).digest('hex'); } catch { return null; }
};

/** 'none' (the engine declares no libraries), 'current', or 'missing' (never installed, or the lock changed since). Reads only. */
export function engineDepsState(engineRoot = ENGINE_ROOT) {
  let pkg;
  try { pkg = JSON.parse(fs.readFileSync(path.join(engineRoot, 'package.json'), 'utf8')); } catch { return 'none'; }
  if (!Object.keys(pkg.dependencies ?? {}).length) return 'none';
  const want = lockHash(engineRoot);
  try { if (want && fs.readFileSync(path.join(engineRoot, STAMP), 'utf8').trim() === want) return 'current'; } catch { /* no stamp */ }
  return 'missing';
}

/**
 * Install the libraries if they are missing or stale.
 * @returns {{ status: 'none'|'current'|'installed'|'skipped'|'failed', message?: string }}
 */
export function installEngineDeps({ engineRoot = ENGINE_ROOT, env = process.env, run = spawnSync } = {}) {
  if (String(env.AIK_SKIP_DEPS ?? '') === '1' && String(env.AIK_TEST ?? '') === '1') return { status: 'skipped', message: 'AIK_SKIP_DEPS=1 with AIK_TEST=1' };
  const state = engineDepsState(engineRoot);
  if (state === 'none' || state === 'current') return { status: state };
  if (!fs.existsSync(path.join(engineRoot, 'package-lock.json'))) return { status: 'failed', message: `${engineRoot} has no package-lock.json, so the libraries cannot be installed from a fixed list` };
  const r = run('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: engineRoot, encoding: 'utf8', env: { ...env, npm_config_update_notifier: 'false' }, timeout: 600_000 });
  if (r.error || r.status !== 0) {
    const tail = String(r.error?.code === 'ENOENT' ? 'npm is not installed (it comes with Node.js)' : `${r.stderr ?? ''}${r.stdout ?? ''}`).trim().split('\n').filter(Boolean).slice(-3).join(' | ').replace(/(https?:\/\/)[^/@\s]+@/g, '$1');
    return { status: 'failed', message: `could not install aik's document libraries with \`npm ci --omit=dev\` (it needs network access to the npm registry; there is no offline bundle yet, so on a machine without internet access install on a connected one first). Connect to the internet and run this again.${tail ? ` npm said: ${tail}` : ''}` };
  }
  fs.mkdirSync(path.join(engineRoot, 'node_modules'), { recursive: true });
  fs.writeFileSync(path.join(engineRoot, STAMP), `${lockHash(engineRoot)}\n`);
  return { status: 'installed' };
}

function main(argv) {
  const cmd = argv[0];
  if (cmd !== 'install' && cmd !== 'status') { console.error('usage: node engine-deps.mjs install | status'); return 2; }
  if (cmd === 'status') { console.log(`libraries=${engineDepsState()}`); return 0; }
  const r = installEngineDeps();
  if (r.status === 'failed') { console.error(`aik: ${r.message}`); return 1; }
  console.log(`libraries=${r.status}${r.message ? ` (${r.message})` : ''}`);
  return 0;
}

if (isMain(import.meta.url)) {
  try { process.exit(main(process.argv.slice(2))); } catch (e) { console.error(`aik: ${e.message}`); process.exit(1); }
}
