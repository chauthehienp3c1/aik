import { parse } from './yaml-lite.mjs';

/**
 * Split a Markdown file into { data, body, bodyStartLine }. Returns data: null when the
 * file has no frontmatter. Throws YamlError (with a file-relative line) on bad YAML.
 * Frontmatter is parsed with numbers: false so an all-digit commit hash stays a string.
 */
export function splitFrontmatter(text) {
  const src = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!src.startsWith('---\n')) return { data: null, body: src, bodyStartLine: 1 };
  const end = src.indexOf('\n---', 3);
  if (end === -1 || !/^\n---[ \t]*(\n|$)/.test(src.slice(end))) {
    const err = new Error('frontmatter block is not closed with "---"');
    err.line = 1;
    throw err;
  }
  const yamlText = src.slice(4, end);
  const afterClose = src.indexOf('\n', end + 1);
  const body = afterClose === -1 ? '' : src.slice(afterClose + 1);
  const bodyStartLine = src.slice(0, afterClose === -1 ? src.length : afterClose + 1).split('\n').length;
  let data;
  try {
    data = parse(yamlText, { numbers: false });
  } catch (e) {
    if (e.line) e.line += 1; // account for the opening ---
    throw e;
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    const err = new Error('frontmatter must be a YAML mapping');
    err.line = 1;
    throw err;
  }
  return { data, body, bodyStartLine };
}
