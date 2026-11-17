import path from 'node:path';

export const SPRING_APP = /^application([-.][\w.-]+)?\.(ya?ml|properties)$/i;

/**
 * Which tracked YAML/properties files get config-key / placeholder extraction.
 * Excludes OpenAPI, CI workflows, compose, lockfiles, and k8s manifests.
 */
export function isInventoryConfigFile(rel) {
  const n = rel.replace(/\\/g, '/');
  const base = path.basename(n).toLowerCase();
  if (!/\.(ya?ml|yaml|properties)$/i.test(n)) return false;
  if (/openapi|swagger/i.test(n)) return false;
  if (/\.github\/workflows\//i.test(n)) return false;
  if (/docker-compose/i.test(base)) return false;
  if (/\/(?:k8s|kubernetes)\/|(^|\/)helm\/templates\//i.test(n)) return false;
  if (/package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Gemfile\.lock/i.test(base)) return false;
  if (/\/(test|tests|fixtures|__tests__|mock)\//i.test(n)) return false;
  if (SPRING_APP.test(base)) return true;
  if (/\/config\//i.test(n)) return true;
  if (/\/resources\//i.test(n)) return true;
  if (/^config\/[^/]+\/[^/]+\.(ya?ml|yaml|properties)$/i.test(n)) return true;
  if (/^(application|bootstrap|horizon|settings|[\w.-]+-routes)[\w.-]*\.(ya?ml|yaml)$/i.test(base)) return true;
  if (/\.(ya?ml|yaml)$/i.test(n) && !/\/templates\//i.test(n)) return true;
  if (/\.properties$/i.test(n) && (/\/config\//i.test(n) || /\/resources\//i.test(n))) return true;
  return false;
}

export const SOURCE_ENV_EXTENSIONS = new Set(['.java', '.kt', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.py', '.go']);

export function isSourceEnvFile(rel) {
  return SOURCE_ENV_EXTENSIONS.has(path.extname(rel).toLowerCase());
}