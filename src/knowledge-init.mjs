// Apply knowledge.profile, field and audience after init scaffold. No roles are written: roles are inferred, not configured.
import fs from 'node:fs';
import path from 'node:path';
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
}
