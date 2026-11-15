import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEMO = path.join(ROOT, 'examples', 'demo-workspace');

export function tmp(prefix = 'atlas-test-') {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

export function copyDemo() {
  const dir = path.join(tmp(), 'ws');
  fs.cpSync(DEMO, dir, { recursive: true });
  fs.rmSync(path.join(dir, '.atlas', 'local.yaml'), { force: true });
  return dir;
}

/** Run a node script, return { status, stdout, stderr }. */
export function node(args, opts = {}) {
  const r = spawnSync(process.execPath, args, { encoding: 'utf8', ...opts });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

export const script = (ws, name, extra = []) => node([path.join(ws, 'scripts', name), '--workspace', ws, ...extra]);
// Tests never write to the real ~/.atlas: the workspace record goes to a per-process temp directory.
export const TEST_ATLAS_HOME = tmp('atlas-home-');
export const atlas = (args, opts = {}) => node([path.join(ROOT, 'bin', 'atlas'), ...args], { ...opts, env: { ...process.env, ATLAS_HOME: TEST_ATLAS_HOME, ...(opts.env ?? {}) } });

export function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

let cloneDir;
/** The fictional pebble-api repository the demo's code citations point at (deterministic commits), built once per test process. */
export function pebbleClone() {
  if (!cloneDir) {
    cloneDir = path.join(tmp('pebble-clone-'), 'pebble-api');
    const r = node([path.join(ROOT, 'examples', 'make-pebble-api.mjs'), cloneDir]);
    if (r.status !== 0) throw new Error(`could not build the pebble-api clone: ${r.stderr}`);
  }
  return cloneDir;
}

/** A copy of the demo with the pebble-api clone registered, so code citations resolve. */
export function copyDemoWithClone() {
  const dir = copyDemo();
  write(path.join(dir, '.atlas', 'local.yaml'), `repo_paths:\n  pebble-api: ${pebbleClone()}\n`);
  return dir;
}

export const readFile = (f) => fs.readFileSync(f, 'utf8');
/** Replace text in a file of a workspace copy; fails loudly if the text is not there (so a test cannot pass vacuously). */
export function edit(ws, rel, from, to) {
  const f = path.join(ws, rel);
  const t = fs.readFileSync(f, 'utf8');
  if (!t.includes(from)) throw new Error(`test setup: "${from.slice(0, 50)}" not found in ${rel}`);
  fs.writeFileSync(f, t.replace(from, to));
}
export const codesOf = (r) => [...r.stdout.matchAll(/\[([a-z-]+)\]/g)].map((m) => m[1]);

export const page = (fm, body = '\n# T\n\n> s\n\n## Evidence\n\n- **Inferred** - x\n') => `---\n${fm}\n---\n${body}`;
