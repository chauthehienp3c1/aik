// Team KB folder structure from init (--kb-template). Validated; never under .aik/.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { safeJoin, isInside, walk } from './fs-safe.mjs';
import { listPages } from './kb.mjs';

const PAGE_KINDS = new Set(['overview', 'system-map', 'component', 'flow', 'decision', 'delivery', 'current', 'reference', 'domain', 'lifecycle']);

/** Parse `https://github.com/o/r@abc123` or `/path/to/template`. */
export function parseKbTemplateArg(text) {
  const v = String(text ?? '').trim();
  if (!v) throw new Error('--kb-template needs a git URL (optionally @commit) or a folder path');
  const at = v.lastIndexOf('@');
  if (/^https?:\/\//.test(v) || v.startsWith('git@')) {
    if (at > v.indexOf('://') + 3) {
      const repo = v.slice(0, at);
      const commit = v.slice(at + 1);
      if (!/^[0-9a-f]{7,64}$/.test(commit)) throw new Error('commit after @ must be a hex hash');
      return { repo, commit };
    }
    return { repo: v };
  }
  return { path: path.resolve(v) };
}

function lintTemplatePages(root) {
  const problems = [];
  for (const page of listPages(root)) {
    if (page.error) problems.push(`${page.rel}: ${page.error}`);
    else if (!page.data?.title) problems.push(`${page.rel}: missing title in frontmatter`);
  }
  return problems;
}

/** Copy template kb/ tree into workspace; record spec for aik.config.yaml `kb.template`. */
export function applyKbTemplate(ws, spec, { log = () => {} } = {}) {
  const kb = safeJoin(ws, 'kb');
  let srcDir;
  let recorded = spec;
  if (spec.path) {
    srcDir = path.resolve(spec.path);
    if (!fs.existsSync(srcDir)) throw new Error(`kb template folder not found: ${srcDir}`);
    if (!isInside(srcDir, path.join(srcDir, 'kb')) && !fs.existsSync(path.join(srcDir, 'kb'))) {
      if (fs.existsSync(path.join(srcDir, 'index.md'))) srcDir = srcDir; // root is kb content
      else throw new Error('kb template folder must contain kb/ or kb pages at its root');
    }
    recorded = { path: srcDir };
  } else {
    const tmp = safeJoin(ws, '.aik', 'kb-template-cache');
    fs.mkdirSync(tmp, { recursive: true });
    const clone = fs.existsSync(path.join(tmp, '.git')) ? tmp : tmp;
    if (!fs.existsSync(path.join(clone, '.git'))) {
      execFileSync('git', ['clone', '--quiet', spec.repo, clone], { stdio: 'pipe' });
    }
    if (spec.commit) execFileSync('git', ['-C', clone, 'checkout', '--quiet', spec.commit], { stdio: 'pipe' });
    srcDir = fs.existsSync(path.join(clone, 'kb')) ? path.join(clone, 'kb') : clone;
    recorded = { repo: spec.repo, ...(spec.commit ? { commit: spec.commit } : {}) };
  }
  const fromKb = fs.existsSync(path.join(srcDir, 'kb')) ? path.join(srcDir, 'kb') : (path.basename(srcDir) === 'kb' ? srcDir : path.join(srcDir, 'kb'));
  if (!fs.existsSync(fromKb)) throw new Error('kb template has no kb/ folder with pages');
  for (const rel of walk(fromKb)) {
    if (rel.includes('.aik/') || rel.startsWith('.aik/')) throw new Error('kb template must not contain files under .aik/');
    const dest = safeJoin(kb, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(fromKb, rel), dest);
  }
  const lint = lintTemplatePages(ws);
  if (lint.length) throw new Error(`kb template pages failed lint-compatible checks:\n  ${lint.slice(0, 8).join('\n  ')}`);
  log(`kb template applied from ${spec.path ?? spec.repo}`);
  return recorded;
}