// Shared pieces of the converters: lazy loading of the npm libraries, Markdown tables, and the result shape.
//
// Every converter returns the same thing for each item it reads:
//   { name, format, status, markdown?, bytes?, ext?, meta, gaps, notes, why? }
//   status  'converted'    Markdown text in `markdown`
//           'passthrough'  a plain .md/.markdown/.txt/.vtt file, `bytes` unchanged
//           'not-read'     nothing could be read; `why` says what to do (a gap, never a silent skip)
//   gaps    what in this item was NOT carried over (images, comments, pages without text...), one sentence each
//   notes   what happened that a person may want to know, but that lost nothing

import { LIB_IMPORT_TYPE, ingestDisabledMessage } from '../deps-status.mjs';
import { aikHome } from '../home.mjs';

/** The libraries are installed with `npm ci --omit=dev` in the engine folder. Without them a converter says so, once, plainly. */
export class DepsMissing extends Error {
  constructor(lib, message) {
    super(message ?? `aik's document libraries are not installed (${lib} is missing). Run \`aik update\` (it needs network access to the npm registry), or run \`npm ci --omit=dev\` in the engine folder.`);
    this.name = 'DepsMissing';
    this.lib = lib;
  }
}

/** import() of an engine dependency; a missing one becomes DepsMissing, any other failure stays what it is. */
export async function need(lib, { home = aikHome() } = {}) {
  const importType = LIB_IMPORT_TYPE[lib];
  if (importType) {
    const blocked = ingestDisabledMessage(importType, home);
    if (blocked) throw new DepsMissing(lib, blocked);
  }
  try {
    return await import(lib);
  } catch (e) {
    if (e?.code === 'ERR_MODULE_NOT_FOUND' || e?.code === 'MODULE_NOT_FOUND') {
      const named = String(e.message).includes(`'${lib}'`) || String(e.message).includes(`"${lib}"`) || String(e.message).includes(`/${lib}`);
      if (named) throw new DepsMissing(lib);
    }
    throw e;
  }
}

/** A Markdown table cell: no pipes, no line breaks. */
export function cell(text) {
  return String(text ?? '').replace(/\r\n?|\n/g, '<br>').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
}

/** Rows of cells (first row is the header) as a GitHub-style Markdown table. Empty input gives ''. */
export function mdTable(rows) {
  const width = Math.max(0, ...rows.map((r) => r.length));
  if (!rows.length || !width) return '';
  const norm = rows.map((r) => Array.from({ length: width }, (_, i) => cell(r[i])));
  const line = (r) => `| ${r.join(' | ')} |`;
  return [line(norm[0]), line(Array(width).fill('---')), ...norm.slice(1).map(line)].join('\n');
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** 3, 4, 5, 9 -> "3-5, 9" */
export function ranges(nums) {
  const out = [];
  for (let i = 0; i < nums.length; i++) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
    out.push(j > i ? `${nums[i]}-${nums[j]}` : String(nums[i]));
    i = j;
  }
  return out.join(', ');
}

/** The note a converted file starts with, and the list of gaps at its end, so the Markdown itself says what is missing. */
export function frame({ name, label, title, body, gaps }) {
  const head = `> Converted by aik from \`${name.replace(/`/g, "'")}\` (${label}).`;
  const tail = gaps.length ? `\n\n## Not converted (reported by aik)\n\n${gaps.map((g) => `- ${g}`).join('\n')}` : '';
  const trimmed = body.trim();
  // the title becomes the first heading, unless the body already opens with it
  const heading = title && !new RegExp(`(^|\\n)# ${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\n`).test(trimmed.slice(0, title.length + 200)) ? `# ${title}\n\n` : '';
  return `${heading}${head}\n\n${trimmed}${tail}\n`;
}

export const notRead = (name, format, why, extra = {}) => ({ name, format, status: 'not-read', why, meta: {}, gaps: [], notes: [], ...extra });
