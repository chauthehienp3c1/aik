// Which kb page templates are offered as optional starting points for a workspace knowledge profile (software vs general).
// Templates are examples, not a schema: nothing here or in learn-check requires a page to use one or to keep its sections.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LIB = path.dirname(fileURLToPath(import.meta.url));

const SOFTWARE_ONLY = new Set([
  'component.md',
  'service.md',
  'service-data.md',
  'service-depth.md',
  'service-flow.md',
  'service-map.md',
]);

const GENERAL_ONLY = new Set(['process.md', 'policy.md', 'responsibilities.md', 'obligations.md']);

const SHARED = new Set(['start-here.md', 'page.md', 'flow.md', 'decision.md']);

function templatesRootDir(ws) {
  if (ws) {
    const fromWs = path.join(ws, 'templates');
    if (fs.existsSync(fromWs)) return fromWs;
  }
  const fromLib = path.join(LIB, '../../templates');
  if (fs.existsSync(fromLib)) return fromLib;
  throw new Error('templates folder not found');
}

/** Basenames under templates/ offered for `profile` (software | general). */
export function pageTemplatesForProfile(profile = 'software', ws = null) {
  const dir = templatesRootDir(ws);
  const names = fs.readdirSync(dir).filter((f) => f.endsWith('.md'));
  const workDir = path.join(dir, 'work');
  const work = fs.existsSync(workDir) ? fs.readdirSync(workDir).map((f) => `work/${f}`) : [];
  const all = [...names, ...work];
  const profileNorm = profile === 'general' ? 'general' : 'software';
  return all.filter((rel) => {
    const base = path.basename(rel);
    if (profileNorm === 'general') {
      if (SOFTWARE_ONLY.has(base)) return false;
      if (rel.startsWith('work/')) return false;
      return SHARED.has(base) || GENERAL_ONLY.has(base) || base.endsWith('.md');
    }
    return true;
  }).sort();
}

export function isSoftwareOnlyTemplate(name) {
  return SOFTWARE_ONLY.has(path.basename(name));
}

export function isGeneralTemplate(name) {
  return GENERAL_ONLY.has(path.basename(name));
}