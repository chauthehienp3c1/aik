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
export const atlas = (args, opts) => node([path.join(ROOT, 'bin', 'atlas'), ...args], opts);

export function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

export const page = (fm, body = '\n# T\n\n> s\n\n## Evidence\n\n- **Inferred** - x\n') => `---\n${fm}\n---\n${body}`;
