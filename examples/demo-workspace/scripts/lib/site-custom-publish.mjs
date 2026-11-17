// Bring-your-own publisher: stage Markdown + sidebar, then run the workspace's command.
import fs from 'node:fs';
import path from 'node:path';
import { safeJoin, writeFileEnsured } from './fs-safe.mjs';

const DEFAULT_DOCS_DIR = 'docs';
const DEFAULT_OUT = 'build';
const SITE_MARKER = '.aik-publish';
const SIDEBAR_FILE = 'sidebars.generated.json';
const SETTINGS_FILE = 'aik-site.json';

/**
 * Write aik's publish payload into the working folder without copying a Docusaurus template.
 * Returns paths for AIK_SITE_* environment variables.
 */
export function stagePublishPayload(workdir, { docs, sidebar, settings, docsDir = DEFAULT_DOCS_DIR } = {}) {
  fs.mkdirSync(workdir, { recursive: true });
  for (const name of fs.readdirSync(workdir)) {
    fs.rmSync(path.join(workdir, name), { recursive: true, force: true });
  }
  writeFileEnsured(
    path.join(workdir, SITE_MARKER),
    'Created by "aik publish site" (custom command). This folder is generated: do not edit it; edit the workspace and publish again.\n',
  );
  for (const d of docs) writeFileEnsured(safeJoin(workdir, docsDir, d.path), d.text);
  const sidebarPath = path.join(workdir, SIDEBAR_FILE);
  const settingsPath = path.join(workdir, SETTINGS_FILE);
  writeFileEnsured(sidebarPath, `${JSON.stringify(sidebar, null, 2)}\n`);
  writeFileEnsured(settingsPath, `${JSON.stringify(settings, null, 2)}\n`);
  const outDir = path.join(workdir, DEFAULT_OUT);
  fs.mkdirSync(outDir, { recursive: true });
  return {
    docsDir: path.join(workdir, docsDir),
    sidebar: sidebarPath,
    settings: settingsPath,
    out: outDir,
  };
}

/** Run `publish.site.command` with AIK_SITE_DOCS_DIR, AIK_SITE_SIDEBAR, AIK_SITE_OUT. Returns { output }. */
export function runCustomSiteCommand(workdir, command, paths, { run, buildEnv = {} } = {}) {
  const shell = process.platform === 'win32' ? 'cmd.exe' : 'sh';
  const args = process.platform === 'win32' ? ['/c', command] : ['-c', command];
  const env = {
    ...process.env,
    ...buildEnv,
    AIK_SITE_DOCS_DIR: paths.docsDir,
    AIK_SITE_SIDEBAR: paths.sidebar,
    AIK_SITE_OUT: paths.out,
    AIK_SITE_SETTINGS: paths.settings,
  };
  const r = run(shell, args, { cwd: workdir, env });
  const output = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
  if (r.error?.code === 'ENOENT') throw new Error('could not run the custom publish command (shell missing)');
  if (r.status !== 0) {
    throw new Error(`the custom publish command failed (site was not published):\n${output.trim().split('\n').slice(-30).join('\n')}`);
  }
  if (!fs.existsSync(path.join(paths.out, 'index.html'))) {
    throw new Error(`the custom publish command finished without ${path.relative(workdir, paths.out)}/index.html — write the site build to AIK_SITE_OUT`);
  }
  return { output };
}