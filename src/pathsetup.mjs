// Getting the `aik` command found by the shell: which startup file gets the PATH line, writing it once, and checking
// whether an installed command can be found. Used by install.sh (`node src/pathsetup.mjs apply --bin-dir <dir>`),
// `aik self-update` (repairs) and `aik doctor` (reports). A running process cannot change its parent shell's PATH, so
// the only things this can do are: leave the command in a folder that is already on PATH (install.sh decides that),
// or add one marked line to a startup file so every NEW terminal finds it, and say what to run for the current one.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isMain } from '../engine/scripts/lib/fs-safe.mjs';

export const MARKER = '# added by aik installer';
export const OPT_OUT_VAR = 'AIK_NO_MODIFY_PATH';

// Paths that go inside double quotes in a startup file: no quote, $, backtick, backslash, newline or colon.
const SAFE_PATH = /^[A-Za-z0-9._+@%=,~ /-]+$/;

/** AIK_NO_MODIFY_PATH set to anything but empty or 0 means: do not edit startup files. */
export const optedOut = (env = process.env) => !['', '0', undefined].includes(env[OPT_OUT_VAR]);

const homeOf = (env) => (env.HOME && path.isAbsolute(env.HOME) ? env.HOME : os.homedir());

const pathEntries = (env) => String(env.PATH ?? '').split(':').filter(Boolean).map((d) => path.resolve(d));

const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };

export function isOnPath(dir, env = process.env) {
  const want = path.resolve(dir);
  return pathEntries(env).some((d) => d === want);
}

/** zsh | bash | fish | posix (sh, dash, ksh, ash) | unknown, from $SHELL. */
export function detectShell(env = process.env) {
  const name = path.basename(String(env.SHELL ?? ''));
  if (name === 'zsh' || name === 'bash' || name === 'fish') return name;
  if (['sh', 'dash', 'ksh', 'ash'].includes(name)) return 'posix';
  return 'unknown';
}

/** The startup files that get the line, in the order a person should `source` them. */
export function startupFiles(shell, { home, env = {}, platform = process.platform } = {}) {
  const abs = (p) => (p && path.isAbsolute(p) ? p : null);
  const exists = (f) => fs.existsSync(f);
  if (shell === 'zsh') return [{ file: path.join(abs(env.ZDOTDIR) ?? home, '.zshrc'), kind: 'posix' }];
  if (shell === 'fish') return [{ file: path.join(abs(env.XDG_CONFIG_HOME) ?? path.join(home, '.config'), 'fish', 'conf.d', 'aik.fish'), kind: 'fish' }];
  if (shell === 'posix') return [{ file: path.join(home, '.profile'), kind: 'posix' }];
  if (shell === 'bash') {
    const rc = path.join(home, '.bashrc');
    const logins = ['.bash_profile', '.bash_login', '.profile'].map((f) => path.join(home, f));
    const files = [];
    if (platform === 'darwin') {
      // Terminal.app opens login shells, which read the first of these and not .bashrc.
      files.push({ file: logins.find(exists) ?? logins[0], kind: 'posix' });
      if (exists(rc)) files.push({ file: rc, kind: 'posix' });
    } else {
      files.push({ file: rc, kind: 'posix' });
      // A login shell reads .bash_profile or .bash_login instead of .profile when either exists.
      const login = logins.slice(0, 2).find(exists);
      if (login) files.push({ file: login, kind: 'posix' });
    }
    return files;
  }
  return [];
}

/** The folder as it goes in a startup file: $HOME-relative when it is under the home folder. null if it is not safe to quote. */
export function pathExpr(binDir, home) {
  const dir = path.resolve(binDir);
  const rel = path.relative(home, dir);
  const inHome = rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
  const expr = inHome ? `$HOME/${rel}` : dir;
  return SAFE_PATH.test(inHome ? rel : dir) && SAFE_PATH.test(home) ? expr : null;
}

export function pathLine(kind, expr) {
  if (kind === 'fish') return `if not contains -- "${expr}" $PATH\n  set -gx PATH "${expr}" $PATH\nend`;
  return `export PATH="${expr}:$PATH"`;
}

/** Does this startup file already put the folder on PATH (our line, or one the person wrote)? */
export function mentionsDir(text, binDir, home) {
  if (text.includes(MARKER)) return true;
  const abs = path.resolve(binDir);
  const rel = path.relative(home, abs);
  const forms = [abs];
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) forms.push(`$HOME/${rel}`, `\${HOME}/${rel}`, `~/${rel}`);
  return text.split('\n').some((l) => {
    const t = l.trim();
    return t !== '' && !t.startsWith('#') && /PATH|fish_add_path/.test(t) && forms.some((f) => t.includes(f));
  });
}

/** How to show a file in a command a person pastes: ~/x when that is safe, else quoted. */
export function showPath(file, home) {
  const rel = path.relative(home, file);
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return /\s/.test(rel) ? `"$HOME/${rel}"` : `~/${rel}`;
  return `'${file}'`;
}

export function reloadCommand(shell, file, home) {
  return `${shell === 'posix' ? '.' : 'source'} ${showPath(file, home)}`;
}

/** The line a person adds by hand, for a shell that is not handled or when editing is off. */
export function manualLine(binDir, env = process.env) {
  const home = homeOf(env);
  const expr = pathExpr(binDir, home) ?? path.resolve(binDir);
  return detectShell(env) === 'fish' ? `fish_add_path "${expr}"` : pathLine('posix', expr);
}

/**
 * Make new terminals find `binDir`. Idempotent; edits only the startup file(s) for $SHELL.
 * action: 'added' | 'already' (a line is there; this terminal just needs to reload it) |
 *         'skipped' (opted out) | 'manual' (unknown shell, an unsafe path, or a file we do not own).
 */
export function applyPath({ binDir, env = process.env, platform = process.platform } = {}) {
  const home = homeOf(env);
  const shell = detectShell(env);
  const base = { shell, files: [], line: manualLine(binDir, env), reload: null };
  if (optedOut(env)) return { ...base, action: 'skipped' };
  const expr = pathExpr(binDir, home);
  const targets = startupFiles(shell, { home, env, platform });
  if (!expr || !targets.length) return { ...base, action: 'manual' };

  const files = [];
  for (const { file, kind } of targets) {
    const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    if (text !== null && mentionsDir(text, binDir, home)) { files.push({ file, state: 'already' }); continue; }
    if (kind === 'fish' && text !== null) return { ...base, action: 'manual' }; // an aik.fish that is not ours
    const block = `${MARKER}\n${pathLine(kind, expr)}\n`;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (text === null || text === '') fs.writeFileSync(file, block);
    else fs.appendFileSync(file, `${text.endsWith('\n') ? '' : '\n'}\n${block}`);
    files.push({ file, state: 'added' });
  }
  const action = files.some((f) => f.state === 'added') ? 'added' : 'already';
  return { ...base, action, files, reload: reloadCommand(shell, files[0].file, home) };
}

/**
 * Can the installed `aik` be found on PATH? null when this engine is not the installed one (a clone run by hand).
 * { state: 'ok', shim } | { state: 'not-on-path', shim, binDir } | { state: 'absent' }
 */
export function diagnosePath({ engineRoot, aikHomeDir, env = process.env } = {}) {
  if (real(engineRoot) !== real(path.join(aikHomeDir, 'engine'))) return null;
  const target = real(path.join(engineRoot, 'bin', 'aik'));
  const isOurs = (p) => { try { return fs.lstatSync(p).isSymbolicLink() && real(p) === target; } catch { return false; } };
  for (const d of pathEntries(env)) if (isOurs(path.join(d, 'aik'))) return { state: 'ok', shim: path.join(d, 'aik') };
  const home = homeOf(env);
  for (const d of [env.AIK_BIN_DIR, path.join(home, '.local', 'bin')].filter((x) => x && path.isAbsolute(x))) {
    if (isOurs(path.join(d, 'aik'))) return { state: 'not-on-path', shim: path.join(d, 'aik'), binDir: d };
  }
  return { state: 'absent' };
}

/** The one-paragraph explanation and fix for a not-on-path diagnosis (doctor and self-update --check print it). */
export function describeProblem(diag, env = process.env, platform = process.platform) {
  const home = homeOf(env);
  const files = startupFiles(detectShell(env), { home, env, platform });
  const where = files.length ? ` (it adds one marked line to ${showPath(files[0].file, home)})` : '';
  return `${diag.shim} exists but ${diag.binDir} is not on your PATH, so a new terminal says "command not found: aik". Fix: run \`${diag.shim} self-update\`${where}, or add this line to your shell startup file yourself: ${manualLine(diag.binDir, env)}`;
}

/** self-update: repair a not-on-path install (unless opted out) and say what to run for this terminal. */
export function repairPath({ diag, env = process.env, log = console.log, platform = process.platform } = {}) {
  if (!diag || diag.state !== 'not-on-path') return null;
  if (optedOut(env)) { log(`note: ${diag.binDir} is not on your PATH and ${OPT_OUT_VAR} is set, so no startup file was edited. Add this line yourself: ${manualLine(diag.binDir, env)}`); return null; }
  const r = applyPath({ binDir: diag.binDir, env, platform });
  if (r.action === 'manual') { log(`note: ${diag.binDir} is not on your PATH and your shell is not one aik edits for you. Add this line to your shell startup file: ${r.line}`); return r; }
  const names = r.files.map((f) => showPath(f.file, homeOf(env))).join(', ');
  log(r.action === 'added' ? `Added ${diag.binDir} to your PATH in ${names}.` : `${names} already puts ${diag.binDir} on your PATH; this terminal has not read it yet.`);
  log(`For this terminal, run: ${r.reload}   (new terminals find aik by themselves)`);
  return r;
}

function main(argv) {
  const [cmd, ...rest] = argv;
  const i = rest.indexOf('--bin-dir');
  const binDir = i >= 0 ? rest[i + 1] : undefined;
  if (cmd !== 'apply' || !binDir || !path.isAbsolute(binDir)) { console.error('usage: node pathsetup.mjs apply --bin-dir <absolute folder>'); return 2; }
  const r = applyPath({ binDir });
  console.log(`action=${r.action}`);
  console.log(`shell=${r.shell}`);
  for (const f of r.files) console.log(`file=${f.file}`);
  if (r.reload) console.log(`reload=${r.reload}`);
  console.log(`line=${r.line}`);
  return 0;
}

if (isMain(import.meta.url)) {
  try { process.exit(main(process.argv.slice(2))); } catch (e) { console.error(`aik: ${e.message}`); process.exit(1); }
}
