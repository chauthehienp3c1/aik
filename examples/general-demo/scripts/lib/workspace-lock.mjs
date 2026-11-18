// One writer at a time per workspace. Two agents (or an agent and a person) working in the same workspace overwrote each other's
// reliability marks and findings; this is the smallest real guard against that.
//
// A script that writes kb/, findings/, sources/, the manifest or the explore progress takes `.aik/write.lock` (git-ignored) before its
// first write and releases it when the process ends, on success, on an error and on Ctrl-C. The file says who holds it: pid, host, start
// time and the command. A second writer refuses, names the holder and how long ago it started, and exits non-zero. A lock whose process is
// gone (same host) or that is older than STALE_MS is taken over with a one-line notice. Read-only commands never come here.
// A script the holder starts (upgrade runs sync-status and build-index) inherits AIK_LOCK_HOLDER and passes through.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const LOCK_FILE = '.aik/write.lock';
/** A lock this old is taken over whatever its pid says: no aik command writes for this long (a prompt holds no lock: it is taken after the person answered). */
export const STALE_MS = 30 * 60 * 1000;

export class WorkspaceBusy extends Error {
  constructor(message, holder) { super(message); this.name = 'WorkspaceBusy'; this.holder = holder; }
}

const held = new Map(); // ws -> { count, release }
let handlersInstalled = false;

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 90) return `${s} second${s === 1 ? '' : 's'} ago`;
  const m = Math.round(s / 60);
  if (m < 90) return `${m} minute${m === 1 ? '' : 's'} ago`;
  const h = Math.round(m / 60);
  return `${h} hour${h === 1 ? '' : 's'} ago`;
}

function readHolder(file) {
  try {
    const h = JSON.parse(fs.readFileSync(file, 'utf8'));
    return h && Number.isInteger(h.pid) ? h : { pid: -1, host: '?', started: new Date(0).toISOString(), command: 'unknown (the lock file is unreadable)' };
  } catch (e) {
    return e.code === 'ENOENT' ? null : { pid: -1, host: '?', started: new Date(0).toISOString(), command: 'unknown (the lock file is unreadable)' };
  }
}

/** Why a lock may be taken over, or null when its holder is still working. */
function staleReason(h, now) {
  const age = now - Date.parse(h.started);
  if (!(age < STALE_MS)) return `it was started ${ago(age)}, longer than any aik command runs`;
  if (h.host === os.hostname() && !alive(h.pid)) return `its process (pid ${h.pid}) is gone`;
  return null;
}

/**
 * Ask git to ignore `rel` in THIS clone when .gitignore does not (workspaces made before the line existed); nothing to do outside a
 * repository, or when it is ignored already. It edits .git/info/exclude, which is local to the clone and never committed.
 */
export function ensureLocallyIgnored(ws, rel, comment = 'aik (added by aik)') {
  const git = (args) => spawnSync('git', ['-c', 'core.fsmonitor=false', '-C', ws, ...args], { encoding: 'utf8' });
  const probe = git(['check-ignore', '-q', '--', rel]);
  if (probe.error || probe.status !== 1) return; // ignored already, or not a repository
  const exclude = git(['rev-parse', '--git-path', 'info/exclude']).stdout.trim();
  if (!exclude) return;
  const prefix = git(['rev-parse', '--show-prefix']).stdout.trim();
  const file = path.resolve(ws, exclude);
  const line = `/${prefix}${rel}`;
  const have = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (have.split('\n').includes(line)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${have.replace(/\n*$/, have ? '\n' : '')}# ${comment}\n${line}\n`);
}

function installHandlers() {
  if (handlersInstalled) return;
  handlersInstalled = true;
  process.on('exit', () => { for (const h of [...held.values()]) h.release(true); });
  for (const [sig, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) process.on(sig, () => process.exit(code));
}

/**
 * Take the write lock of `ws` for `command`. Returns a release function (it also runs when the process ends). Throws WorkspaceBusy when
 * another writer holds it. Taking it again in the same process, or inside a script the holder started, is allowed and costs nothing.
 * `notice` receives the one-line "took over a stale lock" message. `ignore: false` skips keeping the lock out of git (workspace upgrade,
 * which must not touch .git).
 */
export function lockWorkspace(ws, command, { notice = (m) => console.error(m), ignore = true } = {}) {
  const abs = path.resolve(ws);
  const mine = held.get(abs);
  if (mine) { mine.count++; return () => mine.release(false); }
  const file = path.join(abs, LOCK_FILE);
  fs.mkdirSync(path.dirname(file), { recursive: true });

  for (let attempt = 0; attempt < 3; attempt++) {
    const holder = readHolder(file);
    if (holder && process.env.AIK_LOCK_HOLDER === String(holder.pid) && holder.host === os.hostname()) return () => {}; // the command that started this one holds it
    if (holder) {
      const why = staleReason(holder, Date.now());
      if (!why) {
        throw new WorkspaceBusy(
          `another aik command is writing to this workspace: "${holder.command}" (pid ${holder.pid} on ${holder.host}, started ${ago(Date.now() - Date.parse(holder.started))}, ${holder.started}). `
          + 'Two writers overwrite each other\'s work, so this one stopped and changed nothing. Do not retry in a loop: tell the person that another agent or terminal is working here, and run this again when it has finished. '
          + `(If you are sure nothing is running, delete ${LOCK_FILE} in the workspace.)`,
          holder,
        );
      }
      // take over only the lock that was judged: if it changed meanwhile, another writer got there first
      if (JSON.stringify(readHolder(file)) === JSON.stringify(holder)) { fs.rmSync(file, { force: true }); notice(`note: took over a stale write lock (${why}); it was held by "${holder.command}".`); }
      continue;
    }
    const info = { pid: process.pid, host: os.hostname(), started: new Date().toISOString(), command };
    let fd;
    try { fd = fs.openSync(file, 'wx'); } catch (e) { if (e.code === 'EEXIST') continue; throw e; }
    try { fs.writeSync(fd, `${JSON.stringify(info)}\n`); } finally { fs.closeSync(fd); }
    if (ignore) { try { ensureLocallyIgnored(abs, LOCK_FILE, 'aik write lock (added by aik)'); } catch { /* the lock still works; git may list it as untracked */ } }
    process.env.AIK_LOCK_HOLDER = String(process.pid);
    const entry = {
      count: 1,
      release(final) {
        if (!final && --entry.count > 0) return;
        held.delete(abs);
        const now = readHolder(file);
        if (now && now.pid === process.pid && now.host === info.host) fs.rmSync(file, { force: true });
      },
    };
    held.set(abs, entry);
    installHandlers();
    return () => entry.release(false);
  }
  throw new WorkspaceBusy(`another aik command is writing to this workspace and took ${LOCK_FILE} while this one was starting. Stop and tell the person; run this again when it has finished.`, null);
}

/** For a script's main(): take the lock or print why not and exit 1. */
export function lockOrExit(ws, command) {
  try { return lockWorkspace(ws, command); } catch (e) {
    if (!(e instanceof WorkspaceBusy)) throw e;
    console.error(`aik: ${e.message}`);
    process.exit(1);
  }
}
