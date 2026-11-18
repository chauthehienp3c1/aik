// `aik publish site --deploy`: push the built site to the gh-pages branch of the workspace's own remote, after the person typed the
// repository's name at a terminal. It uses only the git authentication the person already has (nothing is stored or written), refuses
// to touch a gh-pages branch that holds anything aik did not publish, and never changes a repository setting.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { walk } from './fs-safe.mjs';
import { parseRemote } from './own.mjs';
import { defaultRun } from './site.mjs';

export const DEPLOY_BRANCH = 'gh-pages';
export const DEPLOY_MARKER = '.aik-site';

export const VISIBILITY_WARNING = [
  'Before you publish, decide who may read this site:',
  '  - On most GitHub plans a GitHub Pages site is public even when the repository is private.',
  '  - Pages for a private repository needs GitHub Pro, Team or Enterprise at all.',
  '  - Only GitHub Enterprise Cloud can make a Pages site private.',
];

const NO_TTY = '--deploy puts the site on the internet, so it only runs in an interactive terminal, where a person types the repository name to confirm. If you are an agent: do not run it; build with `aik publish site`, tell the person where the preview is, and ask them to run `aik publish site --deploy` themselves.';
export const needsTerminal = () => new Error(NO_TTY);

function git(run, args, opts = {}) {
  const r = run('git', args, opts);
  if (r.error?.code === 'ENOENT') throw new Error('git is not installed');
  return r;
}

/** The workspace's own remote, and whether its gh-pages branch is free to use. Throws (writing nothing) when it is not. */
export function planDeploy(ws, { run = defaultRun, tty = false } = {}) {
  const got = git(run, ['-C', ws, 'config', '--get', 'remote.origin.url']); // as configured (get-url would apply url.<base>.insteadOf rewrites)
  const url = got.status === 0 ? got.stdout.trim() : '';
  if (!url) throw new Error('this workspace has no "origin" remote, so there is nowhere to deploy to. Add one (git remote add origin <url>) and push the workspace first.');
  if (/^https:\/\/[^/@\s]+@/.test(url) || /^ssh:\/\/[^/@\s]*:[^/@\s]*@/.test(url)) throw new Error('the "origin" address carries a user name, password or token; aik will not copy it anywhere. Use an address without one (git will use your own credentials).');
  const r = parseRemote(url);
  if (!r || r.host !== 'github.com') throw new Error(`the "origin" remote (${url}) is not a github.com repository; GitHub Pages needs one.`);
  const env = tty ? {} : { GIT_TERMINAL_PROMPT: '0' };
  const heads = git(run, ['ls-remote', '--heads', url, DEPLOY_BRANCH], { env });
  if (heads.status !== 0) throw new Error(`could not read the remote (${String(heads.stderr).trim().split('\n')[0]}). Check that you can reach ${url} with git.`);
  const existing = heads.stdout.trim() !== '';
  if (existing) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aik-site-probe-'));
    try {
      const c = git(run, ['clone', '--quiet', '--depth', '1', '--branch', DEPLOY_BRANCH, '--single-branch', '--', url, tmp], { env });
      if (c.status !== 0) throw new Error(`could not read the ${DEPLOY_BRANCH} branch: ${String(c.stderr).trim().split('\n')[0]}`);
      if (!fs.existsSync(path.join(tmp, DEPLOY_MARKER))) {
        throw new Error(`the ${DEPLOY_BRANCH} branch of ${r.owner}/${r.name} already holds files that aik did not publish (it has no ${DEPLOY_MARKER} marker), so aik will not overwrite them. Publish from another repository, or move that content elsewhere first.`);
      }
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }
  return { url, owner: r.owner, name: r.name, repo: `${r.owner}/${r.name}`, existing };
}

/** The line a person must type: the repository, owner/name. */
export const confirmationWord = (plan) => plan.repo;

/**
 * Commit the built site as the new content of gh-pages and push it (a normal push on top of an earlier aik publish, never a force).
 * Works in a temporary folder whose remote is the clean address; the temporary folder is removed. Returns { commit, files }.
 */
export function pushSite(buildDir, plan, { run = defaultRun, tty = false, message, identity = {} } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aik-site-push-'));
  const env = tty ? {} : { GIT_TERMINAL_PROMPT: '0' };
  try {
    if (plan.existing) {
      const c = git(run, ['clone', '--quiet', '--branch', DEPLOY_BRANCH, '--single-branch', '--', plan.url, tmp], { env });
      if (c.status !== 0) throw new Error(`could not clone ${DEPLOY_BRANCH}: ${String(c.stderr).trim().split('\n')[0]}`);
      for (const e of fs.readdirSync(tmp)) if (e !== '.git') fs.rmSync(path.join(tmp, e), { recursive: true, force: true });
    } else {
      const i = git(run, ['init', '--quiet', '-b', DEPLOY_BRANCH, tmp]);
      if (i.status !== 0) throw new Error(`git init failed: ${String(i.stderr).trim()}`);
      git(run, ['-C', tmp, 'remote', 'add', 'origin', plan.url]);
    }
    const files = walk(buildDir);
    for (const rel of files) {
      const dest = path.join(tmp, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(path.join(buildDir, rel), dest);
    }
    fs.writeFileSync(path.join(tmp, DEPLOY_MARKER), 'Published by "aik publish site --deploy". This branch is generated from the knowledge base in the default branch: do not edit it; aik replaces it on every deploy.\n');
    const who = ['-c', `user.name=${identity.name || 'aik'}`, '-c', `user.email=${identity.email || 'aik@users.noreply.github.com'}`, '-c', 'commit.gpgsign=false'];
    git(run, ['-C', tmp, 'add', '-A']);
    const status = git(run, ['-C', tmp, 'status', '--porcelain']).stdout.trim();
    if (!status) return { commit: git(run, ['-C', tmp, 'rev-parse', '--short', 'HEAD']).stdout.trim(), files: files.length, unchanged: true };
    const commit = git(run, ['-C', tmp, ...who, 'commit', '--quiet', '-m', message ?? 'Publish the knowledge base (aik)']);
    if (commit.status !== 0) throw new Error(`git commit failed: ${String(commit.stderr).trim()}`);
    const push = git(run, ['-C', tmp, 'push', '--quiet', 'origin', `HEAD:${DEPLOY_BRANCH}`], { env });
    if (push.status !== 0) throw new Error(`the push to ${DEPLOY_BRANCH} failed (nothing was changed on the remote): ${String(push.stderr).trim().split('\n').slice(-3).join(' ')}`);
    return { commit: git(run, ['-C', tmp, 'rev-parse', '--short', 'HEAD']).stdout.trim(), files: files.length + 1 };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

/** What to do next, in plain words: the one setting aik will not change for the person. */
export const afterPush = (plan, pagesUrl) => [
  `Pushed the site to the ${DEPLOY_BRANCH} branch of ${plan.repo}. No repository setting was changed.`,
  `To put it online, switch this on yourself: ${plan.repo} on GitHub > Settings > Pages > Build and deployment > Source: Deploy from a branch > Branch: ${DEPLOY_BRANCH}, folder / (root) > Save.`,
  `It will then be at ${pagesUrl} . Remember who can read it: on most plans that is everyone.`,
];
