import { execFileSync } from 'node:child_process';

/**
 * Run a command with an argument array (never a shell string) and return stdout (a string, or a Buffer with encoding: 'buffer').
 * Throws an Error whose message includes stderr (callers must not pass secrets in args).
 */
export function run(file, args, { cwd, env, timeout = 120000, input, encoding = 'utf8' } = {}) {
  try {
    return execFileSync(file, args, {
      cwd,
      ...(encoding === 'buffer' ? {} : { encoding }),
      timeout,
      input,
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1', ...env },
    });
  } catch (e) {
    const stderr = e.stderr ? String(e.stderr).trim() : '';
    if (e.code === 'ENOENT') {
      const err = new Error(`"${file}" is not installed or not on PATH`);
      err.code = 'ENOENT';
      throw err;
    }
    throw new Error(`${file} ${args.slice(0, 2).join(' ')} failed${stderr ? `: ${stderr}` : ` (${e.message})`}`);
  }
}

/** git with hardening for repos we did not create (no fsmonitor hook execution). */
export function git(args, opts = {}) {
  return run('git', ['-c', 'core.fsmonitor=false', ...args], opts);
}

/**
 * Whether a program answers: 'ok' (it ran), 'missing' (no such program), 'slow' (it did not answer within `timeout` ms,
 * so it is probably installed but slow, for example a cold first run on a fresh machine) or 'failed' (it ran and exited
 * non-zero, or could not start for another reason).
 */
export const COMMAND_TIMEOUT_MS = 10000;

export function commandStatus(name, args = ['--version'], { timeout = COMMAND_TIMEOUT_MS } = {}) {
  try {
    execFileSync(name, args, { stdio: 'ignore', timeout });
    return 'ok';
  } catch (error) {
    if (error?.code === 'ENOENT') return 'missing';
    if (error?.code === 'ETIMEDOUT') return 'slow';
    return 'failed';
  }
}

export function hasCommand(name, args = ['--version']) {
  return commandStatus(name, args) === 'ok';
}

/** Remove userinfo (user:password@ or token@) from http(s) URLs so credentials never reach the manifest. */
export function stripCredentials(url) {
  return String(url).replace(/^(https?:\/\/)[^/@\s]+@/i, '$1');
}
