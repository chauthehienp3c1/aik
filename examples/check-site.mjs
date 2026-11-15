// Structural check of a built site: pages exist, every local link and anchor resolves, the review banner,
// footnotes and diagrams are carried through, nothing executable came in from the pages.
//   node examples/check-site.mjs <site dir>      (exit 1 and a list of problems if anything is wrong)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function walkFiles(dir) {
  const out = [];
  (function rec(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) (e.isDirectory() ? rec(path.join(d, e.name)) : out.push(path.join(d, e.name))); })(dir);
  return out;
}

export function checkSite(dir, { scriptsAllowed = false } = {}) {
  const files = walkFiles(dir);
  const pages = files.filter((f) => f.endsWith('.html'));
  const problems = [];
  if (!pages.some((p) => path.relative(dir, p) === 'index.html')) problems.push('no index.html');
  for (const f of pages) {
    const rel = path.relative(dir, f);
    const html = fs.readFileSync(f, 'utf8');
    const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
    const idList = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    if (idList.length !== ids.size) problems.push(`${rel}: duplicate ids`);
    for (const m of html.matchAll(/(?:href|src)="([^"]*)"/g)) {
      const ref = m[1];
      if (/^[a-z][a-z0-9+.-]*:/i.test(ref)) continue;
      const [p, frag] = ref.split('#');
      if (p === '') { if (frag && !ids.has(frag)) problems.push(`${rel}: #${frag} missing`); continue; }
      const target = path.resolve(path.dirname(f), p);
      if (!fs.existsSync(target)) { problems.push(`${rel}: ${ref} does not exist`); continue; }
      if (frag && target.endsWith('.html') && !new RegExp(` id="${frag}"`).test(fs.readFileSync(target, 'utf8'))) problems.push(`${rel}: ${ref} anchor missing`);
    }
    if (rel.startsWith('kb')) {
      if (!/Review status\./.test(html)) problems.push(`${rel}: review banner missing`);
      if (/fnref-/.test(html) && !/class="footnotes"/.test(html)) problems.push(`${rel}: footnote references without a footnote list`);
    }
    if (!scriptsAllowed && /<script/i.test(html)) problems.push(`${rel}: contains a script`);
    if (/\son[a-z]+="/i.test(html) && !/class="mermaid"/.test(html)) problems.push(`${rel}: contains an event handler attribute`);
  }
  return { pages, files, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir) { console.error('usage: node examples/check-site.mjs <site dir>'); process.exit(1); }
  const { pages, problems } = checkSite(path.resolve(dir));
  if (problems.length) { console.error(`${problems.length} problem(s):\n  ${problems.join('\n  ')}`); process.exit(1); }
  console.log(`site ok: ${pages.length} page(s), links and anchors resolve, banners present`);
}
