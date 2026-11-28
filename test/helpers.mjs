import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { registerWorkspace } from '../src/home.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEMO = path.join(ROOT, 'examples', 'demo-workspace');

/** Minimal PATH for subprocess tests: no developer `aik` install, only system + Node. */
export function minimalPath(...prefix) {
  const base = ['/usr/bin', '/bin', path.dirname(process.execPath)];
  return [...prefix, ...base].join(':');
}

export function tmp(prefix = 'aik-test-') {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

// cpSync creates a copied workspace file by file; on macOS test/clonetree.c clones the whole folder in one system call.
// It is compiled once per machine, next to the temporary files.
let cloneTool;
function cloneToolPath() {
  if (cloneTool !== undefined) return cloneTool;
  cloneTool = null;
  if (process.platform !== 'darwin') return cloneTool;
  const source = path.join(ROOT, 'test', 'clonetree.c');
  const hash = createHash('sha256').update(fs.readFileSync(source)).digest('hex').slice(0, 12);
  const bin = path.join(os.tmpdir(), `aik-clonetree-${hash}`);
  if (fs.existsSync(bin)) return (cloneTool = bin);
  // Without the command line tools, /usr/bin/cc opens an install dialog instead of failing.
  if (spawnSync('xcode-select', ['-p'], { stdio: 'ignore' }).status !== 0) return cloneTool;
  const built = `${bin}.${process.pid}`;
  if (spawnSync('cc', ['-O2', '-o', built, source], { stdio: 'ignore' }).status !== 0) return cloneTool;
  fs.renameSync(built, bin);
  return (cloneTool = bin);
}

/** Copy the folder `src` to `dst` and return `dst`. */
export function copyTree(src, dst) {
  const tool = fs.existsSync(dst) ? null : cloneToolPath();
  if (tool) {
    if (spawnSync(tool, [src, dst], { stdio: 'ignore' }).status === 0) return dst;
    fs.rmSync(dst, { recursive: true, force: true });
  }
  fs.cpSync(src, dst, { recursive: true });
  return dst;
}

/** One canonical demo tree per process; copies are taken from here instead of `examples/demo-workspace` each time. */
let demoTemplateDir;
function demoTemplate() {
  if (!demoTemplateDir) {
    demoTemplateDir = path.join(tmp('demo-template-'), 'ws');
    copyTree(DEMO, demoTemplateDir);
    fs.rmSync(path.join(demoTemplateDir, '.aik', 'local.yaml'), { force: true });
  }
  return demoTemplateDir;
}

export function copyDemo() {
  return copyTree(demoTemplate(), path.join(tmp(), 'ws'));
}

// Tests never read the real ~/.cursor, and never inherit an adapter choice, install policy or workspace choice from the
// developer's shell. HOME itself is a throwaway folder too, so nothing that looks under ~ (the global Cursor skills, ~/.aik)
// can touch the real one.
export const TEST_CURSOR_HOME = tmp('cursor-home-');
export const TEST_HOME = tmp('home-');
process.env.HOME = TEST_HOME;
delete process.env.AIK_WORKSPACE;
delete process.env.CODEX_HOME;
// The installer and `aik update` install the engine's npm libraries; no test goes to the npm registry (test/engine-deps.test.mjs uses a stand-in npm).
process.env.AIK_TEST = '1'; // AIK_SKIP_DEPS is honoured only together with AIK_TEST
process.env.AIK_SKIP_DEPS = '1';
export function cleanEnv(env = process.env) {
  const out = { ...env, AIK_CURSOR_HOME: TEST_CURSOR_HOME };
  for (const k of Object.keys(out)) {
    if (k.startsWith('AIK_ADAPTER_') || k === 'AIK_INSTALL_POLICY' || k === 'AIK_WORKSPACE' || k === 'CODEX_HOME') delete out[k];
    if (k === 'CURSOR_AGENT' || k === 'AIK_AGENT') delete out[k];
  }
  return out;
}

/** Run a node script, return { status, stdout, stderr }. */
export function node(args, opts = {}) {
  const r = spawnSync(process.execPath, args, { encoding: 'utf8', ...opts, env: { ...cleanEnv(process.env), ...(opts.env ?? {}) } });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

export const script = (ws, name, extra = []) => node([path.join(ws, 'scripts', name), '--workspace', ws, ...extra]);
// Tests never write to the real ~/.aik: the workspace record goes to a per-process temp directory.
export const TEST_AIK_HOME = tmp('aik-home-');
export const aik = (args, opts = {}) => node([path.join(ROOT, 'bin', 'aik'), ...args], { ...opts, env: { AIK_HOME: TEST_AIK_HOME, ...(opts.env ?? {}) } });

const initTemplates = new Map();
/**
 * The workspace `aik init <name> <dir> ...args` makes, registered in the aik home of `opts.env` like init registers it.
 * For tests that need a workspace but do not test init. The first call with the same name and arguments runs `aik init`
 * into a scratch folder; every call copies that workspace (it holds no absolute path of its own) and records the copy with
 * the function `aik add` uses. Returns the failed init's result, or { status, stdout, stderr } of recording the copy.
 */
export function initWorkspaceCopy(name, dir, args = [], opts = {}) {
  const key = JSON.stringify([name, ...args]);
  if (!initTemplates.has(key)) {
    const made = path.join(tmp('aik-ws-template-'), name);
    const r = aik(['init', name, made, ...args], { env: { AIK_HOME: tmp('aik-template-home-') } });
    if (r.status !== 0) return r;
    initTemplates.set(key, made);
  }
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  copyTree(initTemplates.get(key), dir);
  try {
    const e = registerWorkspace(dir, opts.env?.AIK_HOME ?? TEST_AIK_HOME);
    return { status: 0, stdout: `Recorded ${e.name} (${e.team}) at ${e.path}\n`, stderr: '' };
  } catch (e) {
    return { status: 1, stdout: '', stderr: e.message };
  }
}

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
  write(path.join(dir, '.aik', 'local.yaml'), `repo_paths:\n  pebble-api: ${pebbleClone()}\n`);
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
