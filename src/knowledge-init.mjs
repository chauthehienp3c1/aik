// Apply knowledge.profile, field, audience and general default roles after init scaffold.
import fs from 'node:fs';
import path from 'node:path';
import { defaultRolesForProfile, GENERAL_ROLES } from '../engine/scripts/lib/default-roles-data.mjs';
import { writeFileEnsured } from '../engine/scripts/lib/fs-safe.mjs';
import { replaceTopLevelBlock } from '../engine/scripts/lib/workspace.mjs';
import { stringify } from '../engine/scripts/lib/yaml-lite.mjs';
import { ENGINE_ROOT } from './managed.mjs';

export function buildKnowledgeBlock({ profile = 'software', audience, field } = {}) {
  const knowledge = {};
  if (profile === 'general') knowledge.profile = 'general';
  if (audience === 'individual') knowledge.audience = 'individual';
  if (typeof field === 'string' && field.trim()) knowledge.field = field.trim();
  return Object.keys(knowledge).length ? knowledge : null;
}

export function applyKnowledgeSettings(ws, { profile = 'software', audience = 'team', field, engineRoot = ENGINE_ROOT } = {}) {
  const cfgFile = path.join(ws, 'aik.config.yaml');
  let text = fs.readFileSync(cfgFile, 'utf8');
  const knowledge = buildKnowledgeBlock({ profile, audience, field });
  if (knowledge) {
    text = replaceTopLevelBlock(text, 'knowledge', stringify({ knowledge }));
    fs.writeFileSync(cfgFile, text);
  }
  if (profile === 'general') {
    const roles = defaultRolesForProfile('general');
    text = fs.readFileSync(cfgFile, 'utf8');
    text = text.replace(/^roles: \[.*\]$/m, `roles: [${roles.join(', ')}]`);
    fs.writeFileSync(cfgFile, text);
    applyGeneralRoles(ws, engineRoot);
  }
}

export function applyGeneralRoles(ws, engineRoot = ENGINE_ROOT) {
  const src = path.join(engineRoot, 'engine', 'starter-roles', 'general');
  const dest = path.join(ws, 'roles');
  fs.mkdirSync(dest, { recursive: true });
  for (const f of fs.readdirSync(src).filter((n) => n.endsWith('.md'))) {
    writeFileEnsured(path.join(dest, f), fs.readFileSync(path.join(src, f), 'utf8'));
  }
  for (const f of fs.readdirSync(dest)) {
    if (f.endsWith('.md') && !GENERAL_ROLES.includes(path.basename(f, '.md'))) {
      fs.unlinkSync(path.join(dest, f));
    }
  }
}