// Document-library install state (~/.aik/update-state.json depsStatus) and import-type mapping for ingest.
import fs from 'node:fs';
import path from 'node:path';
import { readUpdateState, updateStatePath } from './update-state.mjs';

export const ALL_INGEST_TYPES = ['docx', 'xlsx', 'pdf', 'html', 'zip'];

/** npm package name -> ingest type disabled when that package is missing */
export const LIB_IMPORT_TYPE = {
  mammoth: 'docx',
  exceljs: 'xlsx',
  xlsx: 'xlsx',
  'pdfjs-dist': 'pdf',
  pdf: 'pdf',
  linkedom: 'html',
  '@mozilla/readability': 'html',
  readability: 'html',
  turndown: 'html',
  fflate: 'zip',
  docx: 'docx',
};

export function typesFromMissingLibs(libs) {
  const out = new Set();
  for (const lib of libs) {
    const t = LIB_IMPORT_TYPE[lib];
    if (t) out.add(t);
  }
  return [...out].sort();
}

export function readDepsStatus(home) {
  const st = readUpdateState(home);
  if (st.depsStatus === 'installed' || st.depsStatus === 'degraded') {
    return { status: st.depsStatus, disabledTypes: st.depsDisabledTypes ?? [] };
  }
  return null;
}

function writeState(home, patch) {
  const file = updateStatePath(home);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const next = { ...readUpdateState(home), ...patch, updated: new Date().toISOString().slice(0, 10) };
  fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  return next;
}

export function writeDepsStatus(home, { status, disabledTypes = [] } = {}) {
  const patch = { depsStatus: status };
  if (status === 'degraded') patch.depsDisabledTypes = disabledTypes;
  else if (status === 'installed') patch.depsDisabledTypes = [];
  return writeState(home, patch);
}

export function depsFixLine(engineRoot) {
  const eng = engineRoot ? ` in ${engineRoot}` : '';
  return `Run \`aik update\` again when the npm registry is reachable, or \`npm ci --omit=dev\`${eng}.`;
}

export function depsDoctorLine(home) {
  const d = readDepsStatus(home);
  if (!d) return null;
  if (d.status === 'installed') return 'Document libraries (Word, Excel, PDF, HTML, zip): installed.';
  if (d.status === 'degraded' && d.disabledTypes?.length) {
    return `Document libraries: degraded (${d.disabledTypes.join(', ')} ingest disabled). ${depsFixLine(path.join(home, 'engine'))}`;
  }
  return null;
}

export function ingestDisabledMessage(importType, home) {
  const d = readDepsStatus(home);
  if (!d || d.status !== 'degraded' || !d.disabledTypes?.includes(importType)) return null;
  const libs = Object.entries(LIB_IMPORT_TYPE).filter(([, t]) => t === importType).map(([l]) => l);
  const lib = libs[0] ?? 'npm libraries';
  return `aik cannot read .${importType} files (${lib} is missing). ${depsFixLine()}`;
}