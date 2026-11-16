// Detect GitHub-style empty repos (starter files only) for in-place `aik init` / `aik add`.
import fs from 'node:fs';
import path from 'node:path';

/** Top-level names that count as starter content when alone in an otherwise empty repo. */
export function isStarterEntryName(name) {
  if (name === '.git') return true;
  if (name.startsWith('README')) return true;
  if (name === 'LICENSE' || name.startsWith('LICENSE.')) return true;
  if (name === '.gitignore') return true;
  if (name === '.gitattributes') return true;
  return false;
}

/**
 * @returns {'missing' | 'not-dir' | 'workspace' | 'starter-only' | 'other'}
 */
export function classifyWorkspaceFolder(target) {
  const dir = path.resolve(target);
  if (!fs.existsSync(dir)) return 'missing';
  if (!fs.statSync(dir).isDirectory()) return 'not-dir';
  if (fs.existsSync(path.join(dir, 'aik.config.yaml'))) return 'workspace';
  const entries = fs.readdirSync(dir);
  if (entries.length === 0) return 'starter-only';
  if (entries.every(isStarterEntryName)) return 'starter-only';
  return 'other';
}

export function errorMissingWorkspaceDir(dir) {
  return `No folder at ${dir}. Clone your team's repository first, then run: aik add <dir>`;
}

export function errorNotStarterForAdd(dir) {
  return (
    `${dir} is not an aik workspace (no aik.config.yaml).\n` +
    `  aik add only sets up an empty repository automatically (.git, README, LICENSE, .gitignore, .gitattributes — not .github/).\n` +
    `  To create a new workspace folder: aik init <team>-aik --team "Team"`
  );
}

export function errorNotStarterForInit(dir) {
  return (
    `${dir} is not empty. Init creates a new workspace, or scaffolds in place only when the folder has starter files alone (as from an empty GitHub repo).\n` +
    `  For an existing aik workspace, record it with: aik add "${dir}"; then \`aik update\` brings its engine files current`
  );
}