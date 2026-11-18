// aik init: create a workspace from workspace-template/ plus the engine-managed files.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { assertName, safeJoin, walk, sha256, today, writeFileEnsured } from '../engine/scripts/lib/fs-safe.mjs';
import { LOCK_PATH } from '../engine/scripts/lib/lock.mjs';
import { runDoctor } from '../engine/scripts/doctor.mjs';
import { ENGINE_ROOT, engineInfo, managedFileMap, managedHashes } from './managed.mjs';
import { recordPlaceholders } from './placeholders.mjs';
import { recordRendered } from './readme.mjs';
import { classifyWorkspaceFolder, errorNotStarterForInit } from './starter-workspace.mjs';
import { parseKbTemplateArg, applyKbTemplate } from '../engine/scripts/lib/kb-template.mjs';
import { replaceTopLevelBlock } from '../engine/scripts/lib/workspace.mjs';
import { stringify } from '../engine/scripts/lib/yaml-lite.mjs';
import { defaultTeamFromName } from '../engine/scripts/lib/workspace-name.mjs';
import { applyKnowledgeSettings } from './knowledge-init.mjs';

export function defaultTeam(name) {
  return defaultTeamFromName(name);
}

export function assertTeam(team) {
  if (typeof team !== 'string' || team.trim() === '' || team.length > 80 || /[\u0000-\u001f\u007f]/.test(team)) {
    throw new Error('--team must be 1-80 characters with no control characters or line breaks');
  }
  return team.trim();
}

export function renderTemplate(text, vars) {
  return text.replace(/\{\{([a-z_]+)\}\}/g, (m, k) => (k in vars ? vars[k] : m));
}

function mergeGitignoreLines(existing, template) {
  const have = new Set(existing.split('\n').map((l) => l.trimEnd()));
  const missing = [];
  for (const line of template.split('\n')) {
    const t = line.trimEnd();
    if (t === '') continue;
    if (!have.has(t)) missing.push(t);
  }
  if (!missing.length) return { text: existing, appended: false };
  const sep = existing.endsWith('\n') || existing === '' ? '' : '\n';
  return { text: `${existing}${sep}${missing.join('\n')}\n`, appended: true };
}

/**
 * Write template and engine files into `target`. Skips paths the user already has (except .gitignore merge).
 * @returns {{ created: string[], kept: string[], mergedGitignore: boolean }}
 */
export function scaffoldInto(target, { name, team, engineRoot = ENGINE_ROOT } = {}) {
  assertName(name, 'workspace name');
  const teamName = assertTeam(team ?? defaultTeam(name));
  const info = engineInfo(engineRoot);
  const vars = {
    name,
    team: teamName,
    team_json: JSON.stringify(teamName),
    engine_version: info.version,
    engine_source: info.source,
    schema_version: String(info.schemaVersion),
    date: today(),
  };

  const created = [];
  const kept = [];
  let mergedGitignore = false;

  const templateDir = path.join(engineRoot, 'workspace-template');
  for (const rel of walk(templateDir)) {
    const dest = safeJoin(target, rel);
    const raw = fs.readFileSync(path.join(templateDir, rel));
    const isText = !raw.includes(0);
    const content = isText ? renderTemplate(raw.toString('utf8'), vars) : raw;
    if (fs.existsSync(dest)) {
      if (rel === '.gitignore' && isText) {
        const existing = fs.readFileSync(dest, 'utf8');
        const { text, appended } = mergeGitignoreLines(existing, content);
        if (appended) {
          writeFileEnsured(dest, text);
          mergedGitignore = true;
        }
        kept.push(rel);
      } else {
        kept.push(rel);
      }
      continue;
    }
    writeFileEnsured(dest, content);
    created.push(rel);
  }

  const files = {};
  const hashes = managedHashes(engineRoot);
  for (const [rel, abs] of managedFileMap(engineRoot)) {
    const dest = safeJoin(target, rel);
    if (fs.existsSync(dest)) {
      kept.push(rel);
      continue;
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(abs, dest);
    files[rel] = hashes.get(rel);
    created.push(rel);
  }

  const lock = {
    engine_version: info.version,
    schema_version: info.schemaVersion,
    files: Object.fromEntries(Object.entries(files).sort()),
    placeholders: recordPlaceholders(target, engineRoot),
    rendered: recordRendered(target, engineRoot, { workspace: name, team: teamName }),
  };
  writeFileEnsured(safeJoin(target, LOCK_PATH), JSON.stringify(lock, null, 2) + '\n');
  if (!created.includes(LOCK_PATH)) created.push(LOCK_PATH);

  return { created, kept, mergedGitignore, teamName, info, files, lock, name };
}

export function initWorkspace(name, targetArg, { team, git = true, kbTemplate, profile, audience, field, engineRoot = ENGINE_ROOT } = {}) {
  assertName(name, 'workspace name');
  const target = path.resolve(targetArg ?? name);
  const kind = classifyWorkspaceFolder(target);
  if (kind === 'not-dir') throw new Error(`${target} exists and is not a directory`);
  if (kind === 'workspace') throw new Error(`${target} is already an aik workspace. Use \`aik add <dir>\` to record it, then \`aik update\` to refresh its engine files.`);
  if (kind === 'other') throw new Error(errorNotStarterForInit(target));
  if (kind === 'missing') fs.mkdirSync(target, { recursive: true });

  const scaffold = scaffoldInto(target, { name, team, engineRoot });

  const profileNorm = profile === 'general' ? 'general' : 'software';
  const audienceNorm = audience === 'individual' ? 'individual' : 'team';
  if (profileNorm === 'general' || audienceNorm === 'individual' || field) {
    applyKnowledgeSettings(target, { profile: profileNorm, audience: audienceNorm, field, engineRoot });
  }

  if (git && !fs.existsSync(path.join(target, '.git'))) {
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: target, stdio: 'ignore' });
  }
  execFileSync(process.execPath, [path.join(target, 'scripts', 'build-index.mjs'), '--workspace', target], { stdio: 'pipe' });

  if (kbTemplate) {
    const spec = parseKbTemplateArg(kbTemplate);
    const recorded = applyKbTemplate(target, spec);
    const cfgFile = path.join(target, 'aik.config.yaml');
    const text = fs.readFileSync(cfgFile, 'utf8');
    fs.writeFileSync(cfgFile, replaceTopLevelBlock(text, 'kb', stringify({ kb: { template: recorded } })));
  }

  const doctor = runDoctor(target);
  return {
    target,
    name: scaffold.name,
    version: scaffold.info.version,
    files: Object.keys(scaffold.files).length,
    doctor,
    sha: sha256(JSON.stringify(scaffold.lock)),
    created: scaffold.created,
    kept: scaffold.kept,
    mergedGitignore: scaffold.mergedGitignore,
    inPlace: kind === 'starter-only',
  };
}

export function printScaffoldSummary(r, { createdLabel = 'Created workspace' } = {}) {
  console.log(`${createdLabel} ${r.name ?? path.basename(r.target)} at ${r.target}`);
  console.log(`  engine ${r.version}, ${r.files} engine-managed files installed`);
  if (r.created?.length) {
    const show = r.created.filter((p) => p !== '.aik/engine.lock.json').slice(0, 12);
    const more = r.created.length - show.length;
    console.log(`  wrote ${r.created.length} file(s)${show.length ? `: ${show.join(', ')}${more > 0 ? `, … +${more}` : ''}` : ''}`);
  }
  if (r.kept?.length) {
    const note = r.mergedGitignore ? ' (merged aik lines into .gitignore)' : '';
    console.log(`  kept your file(s): ${[...new Set(r.kept)].sort().join(', ')}${note}`);
  }
}