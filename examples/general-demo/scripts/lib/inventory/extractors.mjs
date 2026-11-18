import path from 'node:path';
import { git } from '../git.mjs';
import { makeItem } from './items.mjs';
import { addItem, noteFileTruncated } from './caps.mjs';
import { safeScalar, lineHasSecret } from './safe-value.mjs';
import { findLineContaining, findLineMatch, findJsonKeyInBlock, findPomDependencyLines } from './line-find.mjs';
import { isInventoryConfigFile, isSourceEnvFile, SPRING_APP } from './config-files.mjs';
import { extractYamlConfig, extractPropertiesConfig } from './yaml-config.mjs';

const ENV_EXAMPLE = /\.env(\.[^/]+)?\.example$/i;
const ENV_FILE = /^\.env(\.|$)/i;

function push(state, items, base) {
  const nameStr = `${base.name ?? ''}`;
  const detailStr = base.detail != null ? String(base.detail) : '';
  if (lineHasSecret(nameStr) || (detailStr && lineHasSecret(detailStr))) return;
  addItem(state, items, makeItem(base));
}

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options']);

export function extractOpenApiYaml(lines, rel, repoId, commit, state, items) {
  let inPaths = false;
  let pathsIndent = -1;
  let currentPath;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*swagger:\s*["']?2\.0/i.test(line)) {
      push(state, items, { repo: repoId, commit, kind: 'openapi', name: 'swagger-2.0', path: rel, start: i + 1, end: i + 1 });
    }
    if (/^\s*openapi:\s*3/i.test(line)) {
      push(state, items, { repo: repoId, commit, kind: 'openapi', name: 'openapi-3', path: rel, start: i + 1, end: i + 1 });
    }
    const pathsDecl = /^(\s*)paths:\s*/.exec(line);
    if (pathsDecl) { inPaths = true; pathsIndent = pathsDecl[1].length; currentPath = null; continue; }
    const indent = (line.match(/^(\s*)/)?.[1] ?? '').length;
    if (inPaths && indent <= pathsIndent && !/^\s*paths:/.test(line) && line.trim()) inPaths = false;
    if (!inPaths) continue;
    const pm = new RegExp(`^\\s{${pathsIndent + 2}}(\\/[^:\\s]+)\\s*:`).exec(line);
    if (pm) { currentPath = pm[1]; continue; }
    const mm = /^\s+(get|post|put|patch|delete|head|options):\s*$/i.exec(line);
    if (mm && currentPath) {
      push(state, items, {
        repo: repoId, commit, kind: 'openapi', name: `${mm[1].toUpperCase()} ${currentPath}`, path: rel, start: i + 1, end: i + 1,
      });
    }
  }
}

export function extractOpenApiJson(text, rel, repoId, commit, state, items) {
  let data;
  try { data = JSON.parse(text); } catch { return; }
  const lines = text.split('\n');
  if (data.swagger === '2.0') {
    const ln = findLineContaining(lines, '"swagger"') ?? 1;
    push(state, items, { repo: repoId, commit, kind: 'openapi', name: 'swagger-2.0', path: rel, start: ln, end: ln });
  }
  if (data.openapi) {
    const ln = findLineContaining(lines, '"openapi"') ?? 1;
    push(state, items, { repo: repoId, commit, kind: 'openapi', name: 'openapi-3', path: rel, start: ln, end: ln });
  }
  const paths = data.paths ?? {};
  for (const [p, methods] of Object.entries(paths)) {
    const pathLine = findLineContaining(lines, `"${p}"`) ?? findLineContaining(lines, p) ?? 1;
    for (const [method, spec] of Object.entries(methods)) {
      if (!HTTP_METHODS.has(method.toLowerCase()) || typeof spec !== 'object') continue;
      const mLine = findLineContaining(lines, `"${method}"`, pathLine) ?? pathLine;
      push(state, items, {
        repo: repoId, commit, kind: 'openapi', name: `${method.toUpperCase()} ${p}`, path: rel, start: mLine, end: mLine,
      });
    }
  }
}

export function extractOpenApi(lines, rel, repoId, commit, state, items, text) {
  if (/\.json$/i.test(rel)) extractOpenApiJson(text, rel, repoId, commit, state, items);
  else extractOpenApiYaml(lines, rel, repoId, commit, state, items);
}

export function extractEnvFile(lines, rel, repoId, commit, state, items, opts = {}) {
  const fromDocker = opts.docker;
  if (ENV_FILE.test(path.basename(rel)) && !ENV_EXAMPLE.test(rel)) return;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const envRe = fromDocker
      ? /^(?:ENV|ARG)\s+([A-Z_][A-Z0-9_]*)\b/i
      : /^([A-Z_][A-Z0-9_]*)=/;
    const m = envRe.exec(line.trim());
    if (m) {
      const def = fromDocker ? line.replace(/^[^:]+:\s*/, '').split(/\s+/).slice(1).join(' ') : undefined;
      const item = { repo: repoId, commit, kind: 'env-var', name: m[1], path: rel, start: i + 1, end: i + 1 };
      if (!fromDocker) { /* .env.example keys only — never values */ }
      else {
        const d = def && safeScalar(m[1], def.split('=')[0]);
        if (d) item.detail = d;
      }
      push(state, items, item);
    }
    const ph = /\$\{([A-Z_][A-Z0-9_]*)(?::([^}]*))?\}/g;
    for (const pm of line.matchAll(ph)) {
      const item = { repo: repoId, commit, kind: 'env-placeholder', name: pm[1], path: rel, start: i + 1, end: i + 1 };
      push(state, items, item);
    }
  }
}

export function extractSourceEnvReferences(lines, rel, repoId, commit, state, items) {
  for (let i = 0; i < lines.length; i++) {
    const patterns = [
      /process\.env\.([A-Z_][A-Z0-9_]*)/g,
      /os\.environ\[['"]([A-Z_][A-Z0-9_]*)['"]\]/g,
      /System\.getenv\(\s*["']([A-Z_][A-Z0-9_]*)["']\s*\)/g,
      /os\.Getenv\(\s*["']([A-Z_][A-Z0-9_]*)["']\s*\)/g,
    ];
    for (const re of patterns) {
      for (const m of lines[i].matchAll(re)) {
        push(state, items, { repo: repoId, commit, kind: 'env-reference', name: m[1], path: rel, start: i + 1, end: i + 1 });
      }
    }
  }
}

export function extractDockerfile(lines, rel, repoId, commit, state, items) {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const from = /^FROM\s+(\S+)/i.exec(line);
    if (from) push(state, items, { repo: repoId, commit, kind: 'docker-base', name: from[1], path: rel, start: i + 1, end: i + 1 });
    const exp = /^EXPOSE\s+(.+)/i.exec(line);
    if (exp) push(state, items, { repo: repoId, commit, kind: 'docker-port', name: exp[1].trim(), path: rel, start: i + 1, end: i + 1 });
    if (/^HEALTHCHECK\b/i.test(line)) {
      push(state, items, { repo: repoId, commit, kind: 'docker-healthcheck', name: 'HEALTHCHECK', path: rel, start: i + 1, end: i + 1 });
    }
    if (/^CMD\b/i.test(line)) {
      push(state, items, { repo: repoId, commit, kind: 'docker-cmd', name: line.trim(), path: rel, start: i + 1, end: i + 1 });
    }
  }
  extractEnvFile(lines, rel, repoId, commit, state, items, { docker: true });
  const entry = lines.findIndex((l) => /^ENTRYPOINT\b/i.test(l));
  if (entry >= 0) push(state, items, { repo: repoId, commit, kind: 'docker-entrypoint', name: 'ENTRYPOINT', path: rel, start: entry + 1, end: entry + 1 });
}

export function extractCompose(lines, rel, repoId, commit, state, items) {
  extractEnvFile(lines, rel, repoId, commit, state, items);
  let service;
  let inServices = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^services:\s*$/.test(line.trim())) { inServices = true; continue; }
    if (!inServices) continue;
    const sm = /^ {2}([\w.-]+):\s*$/.exec(line);
    if (sm) {
      service = sm[1];
      push(state, items, { repo: repoId, commit, kind: 'compose-service', name: service, path: rel, start: i + 1, end: i + 1 });
      continue;
    }
    if (!service) continue;
    const img = /^\s+image:\s*(.+)$/.exec(line);
    if (img) {
      const n = safeScalar('image', img[1].trim()) ?? '(redacted)';
      push(state, items, { repo: repoId, commit, kind: 'compose-image', name: `${service}:${n}`, path: rel, start: i + 1, end: i + 1 });
    }
    const ports = /^\s+ports:\s*$/.test(line);
    if (ports) continue;
    const port = /^\s+-\s*["']?(\d+:\d+|\d+)/.exec(line);
    if (port) {
      push(state, items, { repo: repoId, commit, kind: 'compose-port', name: `${service}:${port[1]}`, path: rel, start: i + 1, end: i + 1 });
    }
  }
}

export const extractSpringConfig = (lines, rel, repoId, commit, state, items) => extractYamlConfig(lines, rel, repoId, commit, state, items, push);

export function extractProperties(lines, rel, repoId, commit, state, items) {
  extractPropertiesConfig(lines, rel, repoId, commit, state, items, push);
}

export function extractGithubWorkflow(lines, rel, repoId, commit, state, items) {
  let job;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^on:\s*/.test(line)) {
      push(state, items, { repo: repoId, commit, kind: 'ci-trigger', name: path.basename(rel), path: rel, start: i + 1, end: Math.min(i + 6, lines.length) });
    }
    const jm = /^ {2}([\w-]+):\s*$/.exec(line);
    if (jm && !['on', 'env', 'concurrency'].includes(jm[1])) {
      job = jm[1];
      push(state, items, { repo: repoId, commit, kind: 'ci-job', name: job, path: rel, start: i + 1, end: i + 1 });
    }
  }
}

export function extractPackageJson(text, rel, repoId, commit, state, items) {
  let data;
  try { data = JSON.parse(text); } catch { return; }
  const lines = text.split('\n');
  let scriptFrom = 1;
  if (data.scripts) {
    for (const name of Object.keys(data.scripts)) {
      const ln = findJsonKeyInBlock(lines, 'scripts', name, { afterLine: scriptFrom }) ?? 1;
      scriptFrom = ln;
      push(state, items, { repo: repoId, commit, kind: 'npm-script', name, path: rel, start: ln, end: ln });
    }
  }
  const depKinds = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
  for (const dk of depKinds) {
    if (!data[dk]) continue;
    let from = 1;
    for (const name of Object.keys(data[dk])) {
      const ln = findJsonKeyInBlock(lines, dk, name, { afterLine: from }) ?? 1;
      from = ln;
      push(state, items, { repo: repoId, commit, kind: 'npm-dependency', name, path: rel, start: ln, end: ln });
    }
  }
  if (data.main) {
    const ln = findLineContaining(lines, '"main"') ?? 1;
    push(state, items, { repo: repoId, commit, kind: 'entrypoint', name: data.main, path: rel, start: ln, end: ln });
  }
  if (data.bin) {
    const bins = typeof data.bin === 'string' ? { [path.basename(data.bin)]: data.bin } : data.bin;
    for (const name of Object.keys(bins)) {
      const ln = findLineContaining(lines, `"${name}"`) ?? 1;
      push(state, items, { repo: repoId, commit, kind: 'entrypoint', name: `${name}→${bins[name]}`, path: rel, start: ln, end: ln });
    }
  }
}

export function extractGoMod(lines, rel, repoId, commit, state, items) {
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith('module ')) {
      push(state, items, {
        repo: repoId, commit, kind: 'go-module', name: lines[i].replace(/^module\s+/, '').trim(),
        path: rel, start: i + 1, end: i + 1,
      });
    }
    if (lines[i].trim().startsWith('require ')) {
      const parts = lines[i].split(/\s+/).slice(1);
      if (parts[0]) push(state, items, { repo: repoId, commit, kind: 'go-require', name: parts[0], path: rel, start: i + 1, end: i + 1 });
    }
  }
}

export function extractGoMain(lines, rel, repoId, commit, state, items) {
  if (path.basename(rel) !== 'main.go' && !/\/main\.go$/.test(rel)) return;
  let hasPackageMain;
  let mainLine;
  for (let i = 0; i < lines.length; i++) {
    if (/^package\s+main\b/.test(lines[i])) hasPackageMain = i + 1;
    if (/^func\s+main\s*\(/.test(lines[i])) mainLine = i + 1;
  }
  if (hasPackageMain && mainLine) {
    push(state, items, { repo: repoId, commit, kind: 'entrypoint', name: 'main', path: rel, start: mainLine, end: mainLine });
  }
}

export function extractPom(text, rel, repoId, commit, state, items) {
  const lines = text.split('\n');
  const mod = text.match(/<artifactId>\s*([^<]+)\s*<\/artifactId>/)?.[1]?.trim();
  if (mod) {
    const ln = findLineMatch(lines, new RegExp(`<artifactId>\\s*${mod.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*</artifactId>`)) ?? 1;
    push(state, items, { repo: repoId, commit, kind: 'maven-artifact', name: mod, path: rel, start: ln, end: ln });
  }
  const seen = new Set();
  const depRe = /<artifactId>\s*([^<]+)\s*<\/artifactId>/g;
  let m;
  const artifactIds = [];
  while ((m = depRe.exec(text)) !== null) {
    const id = m[1].trim();
    if (id === mod) continue;
    if (!seen.has(id)) { seen.add(id); artifactIds.push(id); }
  }
  for (const a of artifactIds) {
    const hits = findPomDependencyLines(text, a);
    for (const h of hits) {
      const gLine = findLineMatch(lines, /<groupId>/, h.blockStart);
      const block = lines.slice(h.blockStart - 1, h.line).join('\n');
      const g = block.match(/<groupId>\s*([^<]+)\s*<\/groupId>/)?.[1]?.trim() ?? '?';
      push(state, items, {
        repo: repoId, commit, kind: 'maven-dependency', name: `${g}:${a}`, path: rel, start: h.line, end: h.line,
      });
    }
  }
}

export function extractSpringBootEntrypoints(lines, rel, repoId, commit, state, items) {
  if (!/\.(java|kt)$/i.test(rel)) return;
  for (let i = 0; i < lines.length; i++) {
    if (!/@SpringBootApplication\b/.test(lines[i])) continue;
    let j = i;
    while (j < lines.length && !/^\s*(public\s+)?class\s+(\w+)/.test(lines[j])) j++;
    const cm = /^\s*(?:public\s+)?class\s+(\w+)/.exec(lines[j] ?? '');
    const className = cm?.[1] ?? path.basename(rel).replace(/\.(java|kt)$/i, '');
    push(state, items, {
      repo: repoId, commit, kind: 'entrypoint', name: `@SpringBootApplication ${className}`,
      path: rel, start: i + 1, end: (j < lines.length ? j : i) + 1,
    });
    break;
  }
}

export function extractGradle(text, rel, repoId, commit, state, items) {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*(implementation|api|runtimeOnly)\s*\(?['"]([^'"]+)['"]/.exec(lines[i]);
    if (m) push(state, items, { repo: repoId, commit, kind: 'gradle-dependency', name: m[2], path: rel, start: i + 1, end: i + 1 });
  }
}

export function extractRequirements(lines, rel, repoId, commit, state, items) {
  for (let i = 0; i < lines.length; i++) {
    const m = /^(?:[a-zA-Z0-9_.-]+[><=!~]+.+|[a-zA-Z0-9_.-]+)$/.exec(lines[i].trim());
    if (!m || lines[i].trim().startsWith('#') || lines[i].trim().startsWith('-')) continue;
    const name = lines[i].trim().split(/[><=!;\s]/)[0];
    if (name) push(state, items, { repo: repoId, commit, kind: 'python-requirement', name, path: rel, start: i + 1, end: i + 1 });
  }
}

export function extractPyproject(text, rel, repoId, commit, state, items) {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*["']([a-zA-Z0-9_.-]+)["']\s*=/.exec(lines[i]);
    if (m && /dependencies|requires/i.test(lines.slice(Math.max(0, i - 5), i + 1).join('\n'))) {
      push(state, items, { repo: repoId, commit, kind: 'python-dependency', name: m[1], path: rel, start: i + 1, end: i + 1 });
    }
  }
}

export function extractMakefile(lines, rel, repoId, commit, state, items) {
  for (let i = 0; i < lines.length; i++) {
    const m = /^([\w.%-]+)\s*:(?!=)/.exec(lines[i]);
    if (m && !lines[i].startsWith('\t') && !m[1].includes('=')) {
      push(state, items, { repo: repoId, commit, kind: 'makefile-target', name: m[1], path: rel, start: i + 1, end: i + 1 });
    }
  }
}

export function extractPythonMain(lines, rel, repoId, commit, state, items) {
  for (let i = 0; i < lines.length; i++) {
    if (/if\s+__name__\s*==\s*['"]__main__['"]\s*:/.test(lines[i])) {
      push(state, items, { repo: repoId, commit, kind: 'entrypoint', name: '__main__', path: rel, start: i + 1, end: i + 1 });
      break;
    }
  }
}

export function extractMigrationSql(lines, rel, repoId, commit, state, items) {
  push(state, items, { repo: repoId, commit, kind: 'db-migration', name: path.basename(rel), path: rel, start: 1, end: Math.min(lines.length, 3) });
  for (let i = 0; i < lines.length; i++) {
    const ct = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"]?(\w+)[`"]?/i.exec(lines[i]);
    if (ct) push(state, items, { repo: repoId, commit, kind: 'db-table', name: ct[1], path: rel, start: i + 1, end: i + 1 });
  }
}

export function extractReadmeHeadings(lines, rel, repoId, commit, state, items) {
  if (!/^readme/i.test(path.basename(rel))) return;
  for (let i = 0; i < lines.length; i++) {
    const m = /^(#{1,6})\s+(.+)$/.exec(lines[i]);
    if (m) push(state, items, { repo: repoId, commit, kind: 'readme-heading', name: m[2].trim(), path: rel, start: i + 1, end: i + 1 });
  }
}

export function extractAdr(lines, rel, repoId, commit, state, items) {
  if (!/(^|\/)docs\/decisions\/|(^|\/)adr\//i.test(rel) && !/^adr[-/]/i.test(path.basename(rel))) return;
  const title = lines.find((l) => /^#\s+/.test(l));
  push(state, items, {
    repo: repoId, commit, kind: 'adr', name: title ? title.replace(/^#\s+/, '').trim() : path.basename(rel),
    path: rel, start: 1, end: Math.min(lines.length, 5),
  });
}

export function extractCodeowners(lines, rel, repoId, commit, state, items) {
  if (!/CODEOWNERS$/i.test(rel)) return;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;
    push(state, items, { repo: repoId, commit, kind: 'codeowners', name: line.split(/\s+/)[0], path: rel, start: i + 1, end: i + 1 });
  }
}

export function extractAuthors(root, repoId, commit, state, items, limits) {
  if (!limits.include_git_authors) return;
  let top;
  try { top = git(['-C', root, 'ls-tree', '--name-only', 'HEAD']).split('\n').filter(Boolean).slice(0, 40); } catch { return; }
  for (const dir of top) {
    let out;
    try { out = git(['-C', root, 'shortlog', '-sn', '--', `${dir}/`]).split('\n').filter(Boolean).slice(0, 5); } catch { continue; }
    for (const row of out) {
      const name = row.replace(/^\s*\d+\s+/, '').trim();
      if (name) push(state, items, { repo: repoId, commit, kind: 'git-author', name: `${dir}: ${name}`, path: dir, start: 1, end: 1 });
    }
  }
}

export function extractFile(rel, text, repoId, commit, state, items) {
  const lines = text.split('\n');
  const base = path.basename(rel).toLowerCase();
  const norm = rel.replace(/\\/g, '/');
  if (/openapi|swagger/i.test(norm) && /\.(ya?ml|json)$/i.test(norm)) extractOpenApi(lines, rel, repoId, commit, state, items, text);
  if (ENV_EXAMPLE.test(rel) || /^\.env\.example$/i.test(base)) extractEnvFile(lines, rel, repoId, commit, state, items);
  if (base === 'dockerfile' || base.startsWith('dockerfile.')) extractDockerfile(lines, rel, repoId, commit, state, items);
  if (/docker-compose/.test(base) && /\.ya?ml$/i.test(rel)) extractCompose(lines, rel, repoId, commit, state, items);
  if (isInventoryConfigFile(rel)) {
    if (/\.properties$/i.test(rel)) extractProperties(lines, rel, repoId, commit, state, items);
    else extractYamlConfig(lines, rel, repoId, commit, state, items, push);
  }
  if (isSourceEnvFile(rel)) extractSourceEnvReferences(lines, rel, repoId, commit, state, items);
  if (/\.github\/workflows\/.+\.ya?ml$/i.test(norm)) extractGithubWorkflow(lines, rel, repoId, commit, state, items);
  if (base === 'package.json') extractPackageJson(text, rel, repoId, commit, state, items);
  if (base === 'go.mod') extractGoMod(lines, rel, repoId, commit, state, items);
  if (base === 'main.go' || /\/main\.go$/.test(norm)) extractGoMain(lines, rel, repoId, commit, state, items);
  if (base === 'pom.xml') extractPom(text, rel, repoId, commit, state, items);
  if (/build\.gradle(\.kts)?$/i.test(rel)) extractGradle(text, rel, repoId, commit, state, items);
  if (/^requirements.*\.txt$/i.test(base) || base === 'requirements.txt') extractRequirements(lines, rel, repoId, commit, state, items);
  if (base === 'pyproject.toml') extractPyproject(text, rel, repoId, commit, state, items);
  if (base === 'makefile' || base === 'gnumakefile') extractMakefile(lines, rel, repoId, commit, state, items);
  if (/\.py$/i.test(rel)) extractPythonMain(lines, rel, repoId, commit, state, items);
  if (/\.(java|kt)$/i.test(rel)) extractSpringBootEntrypoints(lines, rel, repoId, commit, state, items);
  if (/\/migration\/|\/migrations\/|flyway|liquibase/i.test(rel) && /\.sql$/i.test(rel)) extractMigrationSql(lines, rel, repoId, commit, state, items);
  extractReadmeHeadings(lines, rel, repoId, commit, state, items);
  extractAdr(lines, rel, repoId, commit, state, items);
  extractCodeowners(lines, rel, repoId, commit, state, items);
}

export function dispatchExtract(rel, text, repoId, commit, state, items, root, limits) {
  if (state.skipFile.has(rel)) return;
  extractFile(rel, text, repoId, commit, state, items);
  if (rel === 'CODEOWNERS' || rel.endsWith('/CODEOWNERS')) extractCodeowners(text.split('\n'), rel, repoId, commit, state, items);
}

export { noteFileTruncated, SPRING_APP };