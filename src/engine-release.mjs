// Release fetch for `aik update`: try a short HTTP download, then git + install.sh from a local tree (staging swap).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { engineInfo, compareVersions } from './managed.mjs';
import { writeDownloadBlocked, writeInstallChannel } from './update-state.mjs';

const DEFAULT_REPO = 'chauthehienp3c1/aik';
const CONNECT_SEC = 5;
const TOTAL_SEC = 20;

export function repoFromEnv(env = process.env) {
  const url = String(env.AIK_REPO_URL ?? '').trim();
  if (url) {
    const m = url.match(/github\.com[:/]([^/]+)\/([^/.]+)/);
    if (m) return `${m[1]}/${m[2].replace(/\.git$/, '')}`;
  }
  return String(env.AIK_REPO ?? DEFAULT_REPO).trim() || DEFAULT_REPO;
}

export function repoUrlFromEnv(env = process.env) {
  return String(env.AIK_REPO_URL ?? `https://github.com/${repoFromEnv(env)}.git`).trim();
}

function remoteOriginUrl(cwd, env) {
  const r = git(['remote', 'get-url', 'origin'], cwd, env);
  return r.status === 0 ? r.stdout.trim() : '';
}

function localPathFromRemote(url) {
  const s = String(url ?? '').trim();
  if (!s) return '';
  const stripped = s.replace(/^file:\/\//, '');
  return path.isAbsolute(stripped) ? path.resolve(stripped) : '';
}

function originLooksLikeLiveEngine(origin, liveEngine) {
  if (!origin || !liveEngine) return false;
  const live = path.resolve(liveEngine);
  if (path.resolve(origin) === live) return true;
  const asPath = localPathFromRemote(origin);
  return asPath !== '' && asPath === live;
}

export function isHomeSourceClone(workDir, home) {
  return path.resolve(workDir) === path.resolve(path.join(home, 'source-clone'));
}

/** Point `~/.aik/source-clone` origin at GitHub (or AIK_REPO_URL), not the live engine working copy. */
export function ensureManagedSourceCloneOrigin({ workDir, repoUrl, liveEngine, env = process.env }) {
  const url = String(repoUrl ?? '').trim();
  if (!url || !fs.existsSync(path.join(workDir, '.git'))) return;
  const current = remoteOriginUrl(workDir, env);
  const needsRepair = !current || originLooksLikeLiveEngine(current, liveEngine) || current !== url;
  if (!needsRepair) return;
  const args = current ? ['remote', 'set-url', 'origin', url] : ['remote', 'add', 'origin', url];
  const r = git(args, workDir, env);
  if (r.status !== 0) {
    throw new Error(`could not set source-clone origin: ${(r.stderr || r.stdout || '').trim().split('\n')[0]}`);
  }
}

export function srcDirFromEnv(env = process.env, engineRoot) {
  const candidates = [env.AIK_ENGINE_SOURCE, env.AIK_SRC_DIR].map((s) => String(s ?? '').trim()).filter(Boolean);
  for (const c of candidates) {
    if (!path.isAbsolute(c)) continue;
  return path.resolve(c);
  }
  const home = env.HOME ?? os.homedir();
  const def = path.join(home, 'aik');
  if (fs.existsSync(path.join(def, '.git'))) return def;
  if (engineRoot && fs.existsSync(path.join(engineRoot, '.git'))) return fs.realpathSync(engineRoot);
  return def;
}

function git(args, cwd, env, { timeoutMs = 25_000, viaGh = false } = {}) {
  const pre = viaGh ? ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential'] : [];
  const genv = {
    ...env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_HTTP_LOW_SPEED_LIMIT: '1000',
    GIT_HTTP_LOW_SPEED_TIME: String(Math.ceil(timeoutMs / 1000)),
  };
  return spawnSync('git', [...pre, ...args], { cwd, encoding: 'utf8', env: genv, timeout: timeoutMs });
}

function ghLoggedIn() {
  const r = spawnSync('gh', ['auth', 'status'], { encoding: 'utf8', timeout: 5000 });
  return !r.error && r.status === 0;
}

function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { encoding: 'utf8', ...opts });
}

export function friendlyDownloadReason({ status, errMsg } = {}) {
  if (status === 403) return 'HTTP 403';
  if (status === 404) return 'HTTP 404';
  const m = String(errMsg ?? '');
  if (/time(d)?\s*out|ETIMEDOUT|aborted/i.test(m)) return 'timeout';
  if (/ENOTFOUND|getaddrinfo|EAI_AGAIN/i.test(m)) return 'DNS';
  if (/ECONNREFUSED|blocked|refused/i.test(m)) return 'blocked host';
  return 'network error';
}

/** One attempt, ~5s connect / 20s total. Returns { ok, status, errMsg, extractDir? }. */
export function tryDownloadRelease({ tag, repo, env = process.env, tmpBase }) {
  const override = String(env.AIK_UPDATE_DOWNLOAD_URL ?? '').trim();
  const [owner, name] = repo.split('/');
  const url = override || `https://codeload.github.com/${owner}/${name}/tar.gz/${tag}`;
  const tarball = path.join(tmpBase, 'release.tgz');
  const outDir = path.join(tmpBase, 'extract');
  fs.mkdirSync(tmpBase, { recursive: true });
  const r = run(
    'curl',
    ['-fsSL', '--connect-timeout', String(CONNECT_SEC), '--max-time', String(TOTAL_SEC), '-o', tarball, url],
    { env: { ...env, GIT_TERMINAL_PROMPT: '0' } },
  );
  const status = r.status ?? 1;
  const errMsg = (r.stderr || r.stdout || r.error?.message || '').trim();
  if (r.error?.code === 'ENOENT') return { ok: false, status: 0, errMsg: 'curl not available' };
  if (status !== 0) return { ok: false, status, errMsg };
  fs.mkdirSync(outDir, { recursive: true });
  const untar = run('tar', ['-xzf', tarball, '-C', outDir]);
  if (untar.status !== 0) return { ok: false, status: untar.status ?? 1, errMsg: (untar.stderr || '').trim() || 'tar extract failed' };
  const kids = fs.readdirSync(outDir).filter((n) => fs.statSync(path.join(outDir, n)).isDirectory());
  const extractDir = kids.length === 1 ? path.join(outDir, kids[0]) : outDir;
  if (!fs.existsSync(path.join(extractDir, 'package.json'))) return { ok: false, status: 0, errMsg: 'not an aik release tree' };
  return { ok: true, extractDir };
}

/** Short download of main package.json to learn the release version (same timeout budget). */
export function tryResolveTagFromRaw({ repo, env = process.env }) {
  const override = String(env.AIK_UPDATE_RAW_PACKAGE_URL ?? '').trim();
  const [owner, name] = repo.split('/');
  const url = override || `https://raw.githubusercontent.com/${owner}/${name}/main/package.json`;
  const r = run('curl', ['-fsSL', '--connect-timeout', String(CONNECT_SEC), '--max-time', String(TOTAL_SEC), url], { env });
  if (r.status !== 0) return { ok: false, status: r.status ?? 1, errMsg: (r.stderr || r.stdout || '').trim() };
  try {
    const version = JSON.parse(r.stdout).version;
    if (!version) return { ok: false, status: 0, errMsg: 'no version in package.json' };
    return { ok: true, tag: `v${version}` };
  } catch (e) {
    return { ok: false, status: 0, errMsg: e.message };
  }
}

export function syncGitSource({
  srcDir,
  tag,
  repoUrl,
  env = process.env,
  log = console.log,
  pullMain = false,
  managedSourceClone = false,
  liveEngine,
} = {}) {
  const url = String(repoUrl ?? repoUrlFromEnv(env)).trim();
  if (!fs.existsSync(path.join(srcDir, '.git'))) {
    fs.mkdirSync(path.dirname(srcDir), { recursive: true });
    let r = git(['-c', 'advice.detachedHead=false', 'clone', '--depth', '1', '--quiet', '--', url, srcDir], process.cwd(), env, { timeoutMs: 25_000 });
    if (r.status !== 0 && ghLoggedIn()) {
      r = git(['-c', 'advice.detachedHead=false', 'clone', '--depth', '1', '--quiet', '--', url, srcDir], process.cwd(), env, { timeoutMs: 25_000, viaGh: true });
    }
    if (r.status !== 0) {
      throw new Error(
        `Could not update aik from git (${(r.stderr || r.stdout || '').trim().split('\n')[0]}). See README offline install (git archive) or clone with AIK_REPO_URL.`,
      );
    }
  } else {
    if (managedSourceClone) {
      ensureManagedSourceCloneOrigin({ workDir: srcDir, repoUrl: url, liveEngine, env });
    }
    const dirty = git(['status', '--porcelain'], srcDir, env).stdout.trim();
    if (dirty) {
      log('note: your aik source clone has local changes; git pull was skipped and the current checkout is used.');
    } else {
      git(['fetch', '--tags', '--force', '--quiet', 'origin'], srcDir, env);
      if (pullMain && !tag) {
        let branch = git(['symbolic-ref', '--short', '-q', 'HEAD'], srcDir, env).stdout.trim();
        if (!branch) {
          for (const b of ['main', 'master']) {
            if (git(['show-ref', '--verify', '--quiet', `refs/heads/${b}`], srcDir, env).status === 0) {
              branch = b;
              git(['checkout', '--quiet', branch], srcDir, env);
              break;
            }
          }
        }
        if (!branch) throw new Error(`no main branch in ${srcDir}`);
        const pull = git(['pull', '--ff-only', '--quiet', 'origin', branch], srcDir, env);
        if (pull.status !== 0) {
          const err = (pull.stderr || pull.stdout || '').trim();
          if (managedSourceClone) {
            const fetchMain = git(['fetch', '--quiet', 'origin', branch], srcDir, env);
            if (fetchMain.status !== 0) {
              throw new Error(`git fetch origin ${branch} failed: ${(fetchMain.stderr || '').trim().split('\n')[0]}`);
            }
            const reset = git(['reset', '--hard', `origin/${branch}`], srcDir, env);
            if (reset.status !== 0) {
              throw new Error(`git reset --hard origin/${branch} failed: ${(reset.stderr || '').trim().split('\n')[0]}`);
            }
          } else if (!/origin.*does not appear|No such remote/i.test(err)) {
            throw new Error(`git pull --ff-only failed on ${branch}: ${err.split('\n')[0]}`);
          } else {
            log('note: source has no git remote; using its current checkout (local clone).');
          }
        }
      } else if (tag) {
        let exists = git(['rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`], srcDir, env);
        if (exists.status !== 0) git(['fetch', '--tags', '--force', '--quiet', 'origin'], srcDir, env);
        const has = git(['rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`], srcDir, env);
        if (has.status !== 0) throw new Error(`No release ${tag} in ${srcDir}.`);
        const co = git(['checkout', '--quiet', tag], srcDir, env);
        if (co.status !== 0) throw new Error(`git checkout ${tag} in ${srcDir} failed: ${(co.stderr || '').trim().split('\n')[0]}`);
      }
    }
  }
  if (!fs.existsSync(path.join(srcDir, 'install.sh'))) throw new Error(`${srcDir} does not look like an aik checkout (no install.sh).`);
  return srcDir;
}

function shimBinDir(home, env = process.env) {
  const link = path.join(env.HOME ?? home, '.local', 'bin', 'aik');
  if (fs.existsSync(link)) return path.dirname(link);
  return path.join(env.HOME ?? home, '.local', 'bin');
}

export function gitHead(root) {
  if (!root || !fs.existsSync(path.join(root, '.git'))) return null;
  const r = git(['rev-parse', 'HEAD'], root, process.env);
  return r.status === 0 ? r.stdout.trim() : null;
}

export function applyMainChannelUpdate({ home, env, log, engineRoot }) {
  const liveEngine = path.join(home, 'engine');
  const srcDir = srcDirFromEnv(env, engineRoot);
  const workDir = gitSourceWorkDir({ srcDir, liveEngine, home });
  if (path.resolve(workDir) === path.resolve(liveEngine)) {
    throw new Error('internal error: source work dir must not be the live engine');
  }
  const managedClone = isHomeSourceClone(workDir, home);
  if (path.resolve(srcDir) === path.resolve(liveEngine)) {
    seedSourceClone({ workDir, liveEngine, env, repoUrl: repoUrlFromEnv(env) });
  }
  const before = gitHead(liveEngine);
  const src = syncGitSource({
    srcDir: workDir,
    tag: undefined,
    repoUrl: env.AIK_REPO_URL,
    env,
    log,
    pullMain: true,
    managedSourceClone: managedClone,
    liveEngine,
  });
  const target = gitHead(src);
  if (!target) throw new Error('Could not read commit from the aik source clone.');
  const verLive = engineInfo(liveEngine).version;
  const verSrc = engineInfo(src).version;
  const needsUpgrade = compareVersions(verSrc, verLive) > 0;
  if (!needsUpgrade && before && before === target) {
    return { changed: false, commit: target, version: verLive, previous: verLive };
  }
  const version = `v${engineInfo(src).version}`;
  const applied = installEngineStaged({
    sourceDir: src,
    version,
    home,
    env: { ...env, AIK_INSTALL_CHANNEL: 'main' },
    installChannel: 'main',
    sourceDirForState: srcDir,
  });
  const nowCommit = gitHead(path.join(home, 'engine')) ?? target;
  writeInstallChannel(home, { channel: 'main', sourceDir: srcDir, engineCommit: nowCommit });
  return { changed: true, commit: nowCommit, ...applied };
}

export function installEngineStaged({ sourceDir, version, home, env = process.env, installChannel, sourceDirForState } = {}) {
  const stageHome = path.join(home, `stage-home.${process.pid}`);
  const stagedEngine = path.join(stageHome, 'engine');
  const liveEngine = path.join(home, 'engine');
  const backup = path.join(home, `engine.backup.${process.pid}`);
  const binDir = shimBinDir(home, env);
  const stageBin = path.join(stageHome, '.local', 'bin');
  fs.rmSync(stageHome, { recursive: true, force: true });
  fs.mkdirSync(stageHome, { recursive: true, mode: 0o700 });
  const installSh = path.join(sourceDir, 'install.sh');
  const r = spawnSync('bash', [installSh, '--version', version], {
    encoding: 'utf8',
    env: {
      ...env,
      AIK_HOME: stageHome,
      AIK_INSTALL_SOURCE: sourceDir,
      AIK_INSTALL_CHANNEL: installChannel ?? env.AIK_INSTALL_CHANNEL ?? 'release',
      AIK_VERSION: version,
      AIK_NO_MODIFY_PATH: '1',
      AIK_INSTALL_ENGINE_ONLY: '1',
      AIK_BIN_DIR: stageBin,
      AIK_BIN_CANDIDATES: `${stageBin}:/nonexistent/aik-update-candidates`,
      PATH: `/usr/bin:/bin:${path.dirname(process.execPath)}`,
    },
    timeout: 300_000, // includes npm ci of the engine's libraries
  });
  const out = (r.stdout || '') + (r.stderr || '');
  if (r.status !== 0 || !fs.existsSync(path.join(stagedEngine, 'bin', 'aik'))) {
    fs.rmSync(stageHome, { recursive: true, force: true });
    throw new Error(`install from local files failed:\n  ${out.trim().split('\n').slice(-3).join('\n  ')}`);
  }
  const ver = spawnSync(process.execPath, [path.join(stagedEngine, 'bin', 'aik'), '--version'], { encoding: 'utf8' });
  if (ver.status !== 0) {
    fs.rmSync(stageHome, { recursive: true, force: true });
    throw new Error('installed engine did not run `aik --version`');
  }
  const previous = fs.existsSync(liveEngine) ? engineInfo(liveEngine).version : null;
  try {
    if (fs.existsSync(liveEngine)) fs.renameSync(liveEngine, backup);
    fs.renameSync(stagedEngine, liveEngine);
    fs.mkdirSync(binDir, { recursive: true });
    const shim = path.join(binDir, 'aik');
    try { fs.rmSync(shim, { force: true }); } catch { /* old link */ }
    fs.symlinkSync(path.join(liveEngine, 'bin', 'aik'), shim);
    fs.rmSync(backup, { recursive: true, force: true });
    fs.rmSync(stageHome, { recursive: true, force: true });
    const channel = installChannel ?? String(env.AIK_INSTALL_CHANNEL ?? 'release');
    const commit = gitHead(liveEngine);
    if (commit) {
      writeInstallChannel(home, {
        channel,
        sourceDir: sourceDirForState ?? (String(env.AIK_ENGINE_SOURCE ?? env.AIK_SRC_DIR ?? '').trim() || undefined),
        engineCommit: commit,
        ...(channel === 'release' ? { releaseTag: version } : {}),
      });
    }
    return { previous, now: ver.stdout.trim() };
  } catch (e) {
    if (fs.existsSync(backup) && !fs.existsSync(liveEngine)) fs.renameSync(backup, liveEngine);
    fs.rmSync(stageHome, { recursive: true, force: true });
    throw new Error(`Could not swap in the new engine; the previous version is still in place. ${e.message}`);
  }
}

function gitSourceWorkDir({ srcDir, liveEngine, home }) {
  const live = path.resolve(liveEngine);
  const src = path.resolve(srcDir);
  if (src === live) return path.join(home, 'source-clone');
  return srcDir;
}

function seedSourceClone({ workDir, liveEngine, env, repoUrl }) {
  const seeded = !fs.existsSync(path.join(workDir, '.git'));
  if (seeded) {
    fs.mkdirSync(path.dirname(workDir), { recursive: true });
    const r = git(['clone', '--local', '--quiet', '--', liveEngine, workDir], process.cwd(), env, { timeoutMs: 25_000 });
    if (r.status !== 0) throw new Error(`git clone --local failed: ${(r.stderr || '').trim().split('\n')[0]}`);
    ensureManagedSourceCloneOrigin({ workDir, repoUrl, liveEngine, env });
  }
}

export function applyReleaseUpdate({
  tag,
  home,
  env,
  log,
  engineRoot,
  downloadBlocked = false,
}) {
  const repo = repoFromEnv(env);
  const liveEngine = path.join(home, 'engine');
  const srcDir = srcDirFromEnv(env, engineRoot);
  const workDir = gitSourceWorkDir({ srcDir, liveEngine, home });
  const tmpBase = path.join(home, `update-dl.${process.pid}`);
  const skipDownload = String(env.AIK_UPDATE_SKIP_DOWNLOAD ?? '') === '1';
  const tryDl = !skipDownload && !downloadBlocked;
  let resolvedTag = tag;

  if (path.resolve(workDir) === path.resolve(liveEngine)) {
    throw new Error('internal error: source work dir must not be the live engine');
  }
  const managedClone = isHomeSourceClone(workDir, home);
  if (path.resolve(srcDir) === path.resolve(liveEngine)) {
    seedSourceClone({ workDir, liveEngine, env, repoUrl: repoUrlFromEnv(env) });
  }

  if (tryDl) {
    if (!resolvedTag) {
      const peek = tryResolveTagFromRaw({ repo, env });
      if (!peek.ok) {
        const reason = friendlyDownloadReason({ status: peek.status, errMsg: peek.errMsg });
        log(`Download blocked (${reason}); updating from git instead…`);
        writeDownloadBlocked(home, reason);
      } else {
        resolvedTag = peek.tag;
      }
    }
    if (resolvedTag) {
      const dl = tryDownloadRelease({ tag: resolvedTag, repo, env, tmpBase });
      fs.rmSync(tmpBase, { recursive: true, force: true });
      if (dl.ok) {
        return installEngineStaged({ sourceDir: dl.extractDir, version: resolvedTag, home, env });
      }
      const reason = friendlyDownloadReason({ status: dl.status, errMsg: dl.errMsg });
      log(`Download blocked (${reason}); updating from git instead…`);
      writeDownloadBlocked(home, reason);
    }
  }

  const src = syncGitSource({
    srcDir: workDir,
    tag: resolvedTag,
    repoUrl: env.AIK_REPO_URL,
    env,
    log,
    pullMain: !resolvedTag,
    managedSourceClone: managedClone,
    liveEngine,
  });
  const version = resolvedTag ?? `v${engineInfo(src).version}`;
  return installEngineStaged({
    sourceDir: src,
    version,
    home,
    env: { ...env, AIK_INSTALL_CHANNEL: 'release' },
    installChannel: 'release',
    sourceDirForState: srcDir,
  });
}