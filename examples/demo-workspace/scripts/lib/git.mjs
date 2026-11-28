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

export function hasCommand(name, args = ['--version']) {
  try {
    execFileSync(name, args, { stdio: 'ignore', timeout: 10000 });
    return true;
  } catch {
    return false;
  }
}

/** Remove userinfo (user:password@ or token@) from http(s) URLs so credentials never reach the manifest. */
export function stripCredentials(url) {
  return String(url).replace(/^(https?:\/\/)[^/@\s]+@/i, '$1');
}
