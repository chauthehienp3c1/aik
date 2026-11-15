// Refreshing the workspace README during `atlas upgrade`.
//
// README.md is rendered from workspace-template/README.md once, by `atlas init`, and is the team's from then on.
// Without this, an engine release that improves the README leaves every workspace with the old one. The risk is
// overwriting a README a team has edited, so it is replaced only when it is PROVABLY untouched, meaning one of:
//   1. its text (line endings aside) is byte-for-byte what init or a previous upgrade wrote, recorded in the lock
//      (`rendered["README.md"]`); or
//   2. it matches a README template an earlier release shipped (src/readme-history.json) in every character outside
//      the {{tokens}}, and each token holds a plausible value: the workspace's own name and team, a version, a date.
// Anything else is left alone and `upgrade` says so. A README that is already what this release would write is skipped.
// The current template uses only {{name}} and {{team}}, so it carries no version or date that would go stale.
import fs from 'node:fs';
import path from 'node:path';
import { sha256 } from '../engine/scripts/lib/fs-safe.mjs';
import { renderTemplate } from './init.mjs';

export const README = 'README.md';
const norm = (t) => String(t).replace(/\r\n?/g, '\n');
export const readmeHash = (t) => sha256(norm(t));

function history(engineRoot) {
  const file = path.join(engineRoot, 'src', 'readme-history.json');
  if (!fs.existsSync(file)) return [];
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  return Object.entries(j).filter(([k, v]) => !k.startsWith('_') && typeof v === 'string').map(([version, text]) => ({ version, text }));
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PLAUSIBLE = {
  version: /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/,
  date: /^\d{4}-\d{2}-\d{2}$/,
  schema: /^\d{1,3}$/,
  url: /^https:\/\/[A-Za-z0-9._~:/?#@!$&'()*+,;=%-]+$/,
};

/** Does `text` equal `template` with its {{tokens}} filled in plausibly? */
export function matchesTemplate(text, template, { name, team }) {
  const parts = norm(template).split(/\{\{([a-z_]+)\}\}/);
  const names = [];
  let re = '^';
  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 0) re += esc(parts[i]);
    else { names.push(parts[i]); re += '([^\\n]{1,200}?)'; }
  }
  re += '$';
  const m = new RegExp(re).exec(norm(text));
  if (!m) return false;
  const seen = {};
  for (let i = 0; i < names.length; i++) {
    const tok = names[i];
    const val = m[i + 1];
    if (tok in seen && seen[tok] !== val) return false;
    seen[tok] = val;
    const ok = tok === 'name' ? val === name
      : tok === 'team' ? val === team
      : tok === 'engine_version' ? PLAUSIBLE.version.test(val)
      : tok === 'date' ? PLAUSIBLE.date.test(val)
      : tok === 'schema_version' ? PLAUSIBLE.schema.test(val)
      : tok === 'engine_source' ? PLAUSIBLE.url.test(val)
      : false;
    if (!ok) return false;
  }
  return true;
}

/** What the current template renders to for this workspace (only {{name}} and {{team}} are used). */
export function renderReadme(engineRoot, { name, team }) {
  const tpl = fs.readFileSync(path.join(engineRoot, 'workspace-template', README), 'utf8');
  const out = renderTemplate(tpl, { name, team });
  if (/\{\{[a-z_]+\}\}/.test(out)) throw new Error('Engine bug: the README template uses a token other than name and team');
  return out;
}

/** { action: 'refresh' | 'same' | 'left-alone' | 'absent', text? }. Reads only. */
export function planReadmeRefresh(ws, engineRoot, lock, cfg) {
  const file = path.join(ws, README);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return { action: 'absent' };
  const name = String(cfg.workspace ?? '');
  const team = String(cfg.team ?? '');
  if (!name || !team) return { action: 'left-alone' };
  const next = renderReadme(engineRoot, { name, team });
  const text = fs.readFileSync(file, 'utf8');
  if (readmeHash(text) === readmeHash(next)) return { action: 'same' };
  const recorded = lock?.rendered?.[README];
  const untouched = (recorded && recorded === readmeHash(text)) || history(engineRoot).some((h) => matchesTemplate(text, h.text, { name, team }));
  return untouched ? { action: 'refresh', text: next } : { action: 'left-alone' };
}

export function applyReadmeRefresh(ws, plan) {
  if (plan.action === 'refresh') fs.writeFileSync(path.join(ws, README), plan.text);
}

/** For the lock: the hash of README.md as it now stands, if it is exactly what this engine renders. */
export function recordRendered(ws, engineRoot, cfg) {
  const file = path.join(ws, README);
  const name = String(cfg.workspace ?? '');
  const team = String(cfg.team ?? '');
  if (!name || !team || !fs.existsSync(file)) return {};
  const h = readmeHash(fs.readFileSync(file, 'utf8'));
  return h === readmeHash(renderReadme(engineRoot, { name, team })) ? { [README]: h } : {};
}
