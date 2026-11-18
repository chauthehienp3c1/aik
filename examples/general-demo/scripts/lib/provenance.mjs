// Provenance manifest and SSH signing for publish outputs (markdown bundle, site assembly, Confluence bundle).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { walk, sha256, sha256File, writeFileEnsured } from './fs-safe.mjs';

export const MANIFEST = 'aik-provenance.json';
export const SIGNATURE = 'aik-provenance.json.sig';

const SKIP_DIRS = new Set(['node_modules', 'build', '.git']);

/** Stamp and signing options from config, CLI flags, and environment. */
export function publishAttributionOptions(config, { noStamp = false } = {}) {
  const stampCfg = config.stamp ?? {};
  const signCfg = config.signing ?? {};
  return {
    stamp: !noStamp && stampCfg.enabled !== false,
    signing: signCfg.enabled !== false,
    key: (typeof signCfg.key === 'string' && signCfg.key.trim()) ? signCfg.key.trim() : process.env.AIK_SIGNING_KEY?.trim(),
  };
}

/** Collect content files under dir for the manifest (posix paths, sorted). */
export function collectProvenanceFiles(dir) {
  const files = [];
  for (const rel of walk(dir, { skipDirs: [...SKIP_DIRS] })) {
    if (rel === MANIFEST || rel === SIGNATURE) continue;
    files.push(rel.split(path.sep).join('/'));
  }
  return files.sort();
}

export function buildManifest(dir, { target, version, files }) {
  const list = (files ?? collectProvenanceFiles(dir)).map((rel) => {
    const abs = path.join(dir, ...rel.split('/'));
    return { path: rel, sha256: sha256File(abs) };
  });
  return {
    aik_version: version,
    generated_at: new Date().toISOString(),
    target,
    files: list,
  };
}

export function writeManifest(dir, manifest) {
  writeFileEnsured(path.join(dir, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
}

/** Sign aik-provenance.json with ssh-keygen (creates .sig beside it). */
export function signManifest(dir, keyPath) {
  const manifest = path.join(dir, MANIFEST);
  if (!fs.existsSync(manifest)) throw new Error(`${MANIFEST} is missing in ${dir}`);
  const key = path.resolve(keyPath);
  if (!fs.existsSync(key)) throw new Error(`Signing key not found: ${key}`);
  try {
    execFileSync('ssh-keygen', ['-Y', 'sign', '-f', key, '-n', 'aik-doc', manifest], { stdio: 'pipe' });
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error('ssh-keygen was not found on PATH');
    throw new Error(e.stderr?.toString().trim() || e.message);
  }
  const sig = `${manifest}.sig`;
  if (!fs.existsSync(sig)) throw new Error('ssh-keygen did not create a signature file');
  return sig;
}

/**
 * After a publish target is written, optionally write and sign provenance.
 * @param {(msg:string)=>void} [warn]
 */
export function finalizePublication(dir, { target, version, signing, key, warn = (m) => console.warn(m) }) {
  if (!signing) return;
  const manifest = buildManifest(dir, { target, version });
  writeManifest(dir, manifest);
  if (!key) {
    warn('warning: no signing key (set signing.key in aik.config.yaml or AIK_SIGNING_KEY); output is unsigned');
    return;
  }
  try {
    signManifest(dir, key);
  } catch (e) {
    warn(`warning: could not sign publish output: ${e.message}`);
  }
}

/** Re-sign an existing output folder (`aik sign <dir>`). Rebuilds the manifest first. */
export function signDirectory(dir, { target = 'unknown', version, keyPath }) {
  const ver = version ?? (() => {
    try {
      return JSON.parse(fs.readFileSync(path.join(dir, MANIFEST), 'utf8')).aik_version;
    } catch { return 'unknown'; }
  })();
  writeManifest(dir, buildManifest(dir, { target, version: ver }));
  signManifest(dir, keyPath);
}

export function verifyDirectory(dir, { allowedSigners, identity, log = console.log }) {
  const manifestPath = path.join(dir, MANIFEST);
  const sigPath = path.join(dir, SIGNATURE);
  if (!fs.existsSync(manifestPath)) throw new Error(`${MANIFEST} not found`);
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); } catch { throw new Error(`${MANIFEST} is not valid JSON`); }
  if (!Array.isArray(manifest.files)) throw new Error(`${MANIFEST} has no files list`);

  let problems = 0;
  for (const entry of manifest.files) {
    const rel = entry.path;
    const abs = path.join(dir, ...rel.split('/'));
    if (!fs.existsSync(abs)) {
      log(`  ${rel}: missing`);
      problems++;
      continue;
    }
    const hash = sha256File(abs);
    if (hash === entry.sha256) log(`  ${rel}: ok`);
    else {
      log(`  ${rel}: modified (manifest ${entry.sha256}, now ${hash})`);
      problems++;
    }
  }

  if (fs.existsSync(sigPath)) {
    if (!allowedSigners) {
      log('  signature: present (pass --allowed-signers and --identity to verify)');
    } else {
      const args = ['-Y', 'verify', '-f', allowedSigners, '-n', 'aik-doc', '-s', sigPath, manifestPath];
      if (identity) args.splice(5, 0, '-I', identity);
      try {
        execFileSync('ssh-keygen', args, { stdio: 'pipe' });
        log('  signature: ok');
      } catch (e) {
        log(`  signature: invalid (${e.stderr?.toString().trim() || e.message})`);
        problems++;
      }
    }
  } else {
    log('  signature: none');
  }
  return problems;
}

/** Local snapshot of Confluence bodies for provenance (under publish/confluence-bundle/). */
export function writeConfluenceBundle(ws, planned) {
  const dir = path.join(ws, 'publish', 'confluence-bundle');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  for (const row of planned) {
    const safe = row.rel.replace(/\//g, '__');
    writeFileEnsured(path.join(dir, `${safe}.storage.xml`), row.body);
    writeFileEnsured(path.join(dir, `${safe}.meta.json`), `${JSON.stringify({ rel: row.rel, title: row.title, source_sha256: row.source_sha256 })}\n`);
  }
  return dir;
}

export function sourceSha256(text) {
  return sha256(text);
}