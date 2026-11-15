// A small Markdown renderer for the publishers (site, Confluence). No dependencies.
//
// It understands only what the knowledge base uses: headings, paragraphs, bullet and numbered
// lists (nested), tables, fenced code, Mermaid blocks, block quotes, footnotes, links, code
// spans, bold and italic. Everything else is shown as plain text.
//
// Safe by construction: every piece of text is escaped when it is written out, raw HTML in a
// source page is never passed through (it appears as visible text), HTML comments are dropped,
// and a link only becomes a link when its target is http(s), mailto, an anchor or a relative path.
//
//   const doc = parseMarkdown(body);
//   renderHtml(doc, { link })      // -> { html, headings }
//   renderStorage(doc, { link })   // -> Confluence storage format (XHTML)
//
// `link(href)` is supplied by the caller to decide where a link goes. It returns
// { href } for an address, { page: "Title" } for a Confluence page, or null to drop the link
// and keep its text.

export const escapeHtml = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)[^`]*$/;
const MARKER = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const HR = /^ {0,3}([-*_])(\s*\1){2,}\s*$/;
const TABLE_SEP = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const FOOTNOTE_DEF = /^\[\^([^\]\s]+)\]:\s?(.*)$/;

/** Drop <!-- comments --> outside code fences. Returns the remaining lines. */
function stripComments(lines) {
  const out = [];
  let fence = null;
  let inComment = false;
  for (let line of lines) {
    if (!inComment) {
      if (fence) {
        const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
        if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = null;
        out.push(line);
        continue;
      }
      const open = FENCE_OPEN.exec(line);
      if (open) { fence = open[1]; out.push(line); continue; }
    }
    for (;;) {
      if (inComment) {
        const end = line.indexOf('-->');
        if (end === -1) { line = ''; break; }
        line = line.slice(end + 3);
        inComment = false;
      } else {
        const start = line.indexOf('<!--');
        if (start === -1) break;
        const end = line.indexOf('-->', start + 4);
        if (end === -1) { line = line.slice(0, start); inComment = true; break; }
        line = line.slice(0, start) + line.slice(end + 3);
      }
    }
    out.push(line);
  }
  return out;
}

const indentOf = (l) => /^\s*/.exec(l)[0].length;

function splitRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') { cur += '|'; i++; continue; }
    if (s[i] === '|') { cells.push(cur.trim()); cur = ''; continue; }
    cur += s[i];
  }
  cells.push(cur.trim());
  return cells;
}

function startsBlock(lines, i) {
  const l = lines[i];
  return FENCE_OPEN.test(l) || HEADING.test(l) || HR.test(l) || /^ {0,3}>/.test(l) || MARKER.test(l) || FOOTNOTE_DEF.test(l)
    || (l.includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]));
}

function parseBlocks(lines, footnotes) {
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === '') { i++; continue; }

    const fence = FENCE_OPEN.exec(line);
    if (fence) {
      const [, marker, lang] = fence;
      const body = [];
      i++;
      while (i < lines.length) {
        const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(lines[i]);
        if (close && close[1][0] === marker[0] && close[1].length >= marker.length) { i++; break; }
        body.push(lines[i]);
        i++;
      }
      blocks.push({ t: 'code', lang: lang.toLowerCase().replace(/[^a-z0-9+#-]/g, ''), text: body.join('\n') });
      continue;
    }
    const h = HEADING.exec(line);
    if (h) { blocks.push({ t: 'h', level: h[1].length, inl: inline(h[2]) }); i++; continue; }
    if (HR.test(line)) { blocks.push({ t: 'hr' }); i++; continue; }

    if (/^ {0,3}>/.test(line)) {
      const inner = [];
      while (i < lines.length && /^ {0,3}>/.test(lines[i])) { inner.push(lines[i].replace(/^ {0,3}> ?/, '')); i++; }
      blocks.push({ t: 'quote', children: parseBlocks(inner, footnotes) });
      continue;
    }

    if (line.includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) {
      const head = splitRow(line).map(inline);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() !== '' && lines[i].includes('|')) { rows.push(splitRow(lines[i]).map(inline)); i++; }
      blocks.push({ t: 'table', head, rows });
      continue;
    }

    const fn = FOOTNOTE_DEF.exec(line);
    if (fn) {
      let text = fn[2];
      i++;
      while (i < lines.length && /^( {2,}|\t)\S/.test(lines[i])) { text += ` ${lines[i].trim()}`; i++; }
      footnotes.set(fn[1], inline(text));
      continue;
    }

    const m = MARKER.exec(line);
    if (m) {
      const base = m[1].length;
      const ordered = /\d/.test(m[2][0]);
      const items = [];
      while (i < lines.length) {
        const mm = MARKER.exec(lines[i]);
        if (!mm || mm[1].length !== base || /\d/.test(mm[2][0]) !== ordered) break;
        const body = [];
        i++;
        while (i < lines.length) {
          if (lines[i].trim() === '') {
            let j = i;
            while (j < lines.length && lines[j].trim() === '') j++;
            if (j < lines.length && indentOf(lines[j]) > base) { body.push(''); i++; continue; }
            break;
          }
          if (indentOf(lines[i]) > base) { body.push(lines[i]); i++; continue; }
          break;
        }
        const nonBlank = body.filter((l) => l.trim() !== '');
        const cut = nonBlank.length ? Math.min(...nonBlank.map(indentOf)) : 0;
        const itemLines = [mm[3], ...body.map((l) => l.slice(Math.min(cut, indentOf(l))))];
        items.push(parseBlocks(itemLines, footnotes));
        // blank lines between items are fine
        let j = i;
        while (j < lines.length && lines[j].trim() === '') j++;
        if (j < lines.length && j > i) {
          const next = MARKER.exec(lines[j]);
          if (next && next[1].length === base && /\d/.test(next[2][0]) === ordered) i = j;
        }
      }
      blocks.push({ t: 'list', ordered, items });
      continue;
    }

    const para = [line.trim()];
    i++;
    while (i < lines.length && lines[i].trim() !== '' && !startsBlock(lines, i)) { para.push(lines[i].trim()); i++; }
    blocks.push({ t: 'p', inl: inline(para.join('\n')) });
  }
  return blocks;
}

/** Parse the Markdown body of a page (frontmatter already removed). */
export function parseMarkdown(src) {
  const lines = stripComments(String(src).replace(/\r\n?/g, '\n').split('\n'));
  const footnotes = new Map();
  const blocks = parseBlocks(lines, footnotes);
  return { blocks, footnotes };
}

// ---- inline ----

const wordChar = (c) => c !== undefined && /[A-Za-z0-9]/.test(c);

export function inline(s) {
  const out = [];
  let buf = '';
  let i = 0;
  const flush = () => { if (buf) { out.push({ t: 'text', v: buf }); buf = ''; } };
  while (i < s.length) {
    const c = s[i];
    const rest = () => s.slice(i);
    if (c === '\\' && i + 1 < s.length && /[\\`*_{}[\]()#+\-.!|<>~^]/.test(s[i + 1])) { buf += s[i + 1]; i += 2; continue; }
    if (c === '`') {
      const m = /^(`+)([\s\S]*?[^`])\1(?!`)/.exec(rest());
      if (m) { flush(); out.push({ t: 'code', v: m[2].replace(/^ (.*) $/s, '$1') }); i += m[0].length; continue; }
    }
    if (c === '[' && s[i + 1] === '^') {
      const m = /^\[\^([^\]\s]+)\]/.exec(rest());
      if (m) { flush(); out.push({ t: 'fnref', id: m[1] }); i += m[0].length; continue; }
    }
    if (c === '!' && s[i + 1] === '[') {
      const m = /^!\[([^\]]*)\]\([^)]*\)/.exec(rest());
      if (m) { buf += m[1]; i += m[0].length; continue; } // images are not published; keep the description
    }
    if (c === '[') {
      const m = /^\[((?:[^[\]\\]|\\.)*)\]\(\s*([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)(?:\s+"[^"]*")?\s*\)/.exec(rest());
      if (m) { flush(); out.push({ t: 'link', href: m[2], children: inline(m[1]) }); i += m[0].length; continue; }
    }
    if (c === '<') {
      const m = /^<(https?:\/\/[^\s<>]+)>/.exec(rest());
      if (m) { flush(); out.push({ t: 'link', href: m[1], children: [{ t: 'text', v: m[1] }] }); i += m[0].length; continue; }
    }
    if ((c === '*' || c === '_') && s[i + 1] === c) {
      const end = s.indexOf(c + c, i + 2);
      if (end > i + 2 && !/\s/.test(s[i + 2]) && !(c === '_' && (wordChar(s[i - 1]) || wordChar(s[end + 2])))) {
        flush(); out.push({ t: 'strong', children: inline(s.slice(i + 2, end)) }); i = end + 2; continue;
      }
    }
    if (c === '*' || c === '_') {
      let end = i + 1;
      while (end < s.length && !(s[end] === c && s[end + 1] !== c && s[end - 1] !== c)) end++;
      if (end < s.length && end > i + 1 && !/\s/.test(s[i + 1]) && !/\s/.test(s[end - 1]) && !(c === '_' && (wordChar(s[i - 1]) || wordChar(s[end + 1])))) {
        flush(); out.push({ t: 'em', children: inline(s.slice(i + 1, end)) }); i = end + 1; continue;
      }
    }
    buf += c;
    i++;
  }
  flush();
  return out;
}

/** http(s), mailto, "#anchor" or a relative path; everything else (javascript:, data:, ...) is refused. */
export function isSafeHref(href) {
  const h = String(href).trim();
  if (h === '' || /[\u0000-\u001f\u007f]/.test(h)) return false;
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(h);
  if (scheme) return ['http', 'https', 'mailto'].includes(scheme[1].toLowerCase());
  return !h.startsWith('//');
}

const fnKey = (id) => id.replace(/[^A-Za-z0-9_-]/g, '-');

export function slugHeading(text, used) {
  let base = text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'section';
  let slug = base;
  for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
  used.add(slug);
  return slug;
}

const plainText = (nodes) => nodes.map((n) => (n.t === 'text' || n.t === 'code' ? n.v : n.children ? plainText(n.children) : '')).join('');

// ---- HTML ----

export function renderHtml(doc, { link = (h) => (isSafeHref(h) ? { href: h } : null) } = {}) {
  const used = new Set();
  const headings = [];
  const referenced = [];
  const refCount = {};

  const inl = (nodes) => nodes.map((n) => {
    switch (n.t) {
      case 'text': return escapeHtml(n.v);
      case 'code': return `<code>${escapeHtml(n.v)}</code>`;
      case 'em': return `<em>${inl(n.children)}</em>`;
      case 'strong': return `<strong>${inl(n.children)}</strong>`;
      case 'link': {
        const target = isSafeHref(n.href) ? link(n.href) : null;
        if (!target || !target.href) return inl(n.children);
        return `<a href="${escapeHtml(target.href)}">${inl(n.children)}</a>`;
      }
      case 'fnref': {
        if (!doc.footnotes.has(n.id)) return escapeHtml(`[^${n.id}]`);
        const first = !referenced.includes(n.id);
        if (first) referenced.push(n.id);
        const k = fnKey(n.id);
        refCount[n.id] = (refCount[n.id] ?? 0) + 1;
        const anchor = first ? `fnref-${k}` : `fnref-${k}-${refCount[n.id]}`;
        return `<sup class="footnote-ref"><a href="#fn-${k}" id="${anchor}">${escapeHtml(n.id)}</a></sup>`;
      }
      default: return '';
    }
  }).join('');

  const tight = (blocks) => blocks.map((b, idx) => (idx === 0 && b.t === 'p' ? inl(b.inl) : blk(b))).join('\n');
  const blk = (b) => {
    switch (b.t) {
      case 'h': {
        const id = slugHeading(plainText(b.inl), used);
        headings.push({ level: b.level, id, text: plainText(b.inl) });
        return `<h${b.level} id="${id}">${inl(b.inl)}</h${b.level}>`;
      }
      case 'p': return `<p>${inl(b.inl)}</p>`;
      case 'hr': return '<hr>';
      case 'quote': return `<blockquote>\n${b.children.map(blk).join('\n')}\n</blockquote>`;
      case 'code':
        if (b.lang === 'mermaid') return `<pre class="mermaid">${escapeHtml(b.text)}</pre>`;
        return `<pre><code${b.lang ? ` class="language-${b.lang}"` : ''}>${escapeHtml(b.text)}</code></pre>`;
      case 'list': {
        const tag = b.ordered ? 'ol' : 'ul';
        return `<${tag}>\n${b.items.map((it) => `<li>${tight(it)}</li>`).join('\n')}\n</${tag}>`;
      }
      case 'table':
        return `<table>\n<thead><tr>${b.head.map((c) => `<th>${inl(c)}</th>`).join('')}</tr></thead>\n<tbody>\n${
          b.rows.map((r) => `<tr>${r.map((c) => `<td>${inl(c)}</td>`).join('')}</tr>`).join('\n')}\n</tbody>\n</table>`;
      default: return '';
    }
  };

  let html = doc.blocks.map(blk).join('\n');
  if (referenced.length) {
    const items = referenced.map((id) => {
      const k = fnKey(id);
      const value = /^[1-9]\d{0,5}$/.test(id) ? ` value="${id}"` : '';
      return `<li id="fn-${k}"${value}>${inl(doc.footnotes.get(id))} <a href="#fnref-${k}" class="footnote-back">&#8617;</a></li>`;
    });
    html += `\n<ol class="footnotes">\n${items.join('\n')}\n</ol>`;
  }
  return { html, headings };
}

// ---- Confluence storage format ----

const cdata = (s) => `<![CDATA[${String(s).replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;

/**
 * Confluence storage format (XHTML with ac: macros). Mermaid has no built-in macro, so a
 * diagram is written as a code block (its source text) under a one-line caption.
 */
export function renderStorage(doc, { link = (h) => (isSafeHref(h) ? { href: h } : null) } = {}) {
  const referenced = [];
  const inl = (nodes) => nodes.map((n) => {
    switch (n.t) {
      case 'text': return escapeHtml(n.v);
      case 'code': return `<code>${escapeHtml(n.v)}</code>`;
      case 'em': return `<em>${inl(n.children)}</em>`;
      case 'strong': return `<strong>${inl(n.children)}</strong>`;
      case 'link': {
        const target = isSafeHref(n.href) ? link(n.href) : null;
        if (!target) return inl(n.children);
        if (target.page) {
          return `<ac:link><ri:page ri:content-title="${escapeHtml(target.page)}" /><ac:plain-text-link-body>${cdata(plainText(n.children))}</ac:plain-text-link-body></ac:link>`;
        }
        return target.href ? `<a href="${escapeHtml(target.href)}">${inl(n.children)}</a>` : inl(n.children);
      }
      case 'fnref':
        if (!doc.footnotes.has(n.id)) return escapeHtml(`[^${n.id}]`);
        if (!referenced.includes(n.id)) referenced.push(n.id);
        return `<sup>[${escapeHtml(n.id)}]</sup>`;
      default: return '';
    }
  }).join('');
  const codeMacro = (lang, text) =>
    `<ac:structured-macro ac:name="code">${lang ? `<ac:parameter ac:name="language">${escapeHtml(lang)}</ac:parameter>` : ''}<ac:plain-text-body>${cdata(text)}</ac:plain-text-body></ac:structured-macro>`;
  const tight = (blocks) => blocks.map((b, idx) => (idx === 0 && b.t === 'p' ? inl(b.inl) : blk(b))).join('');
  const blk = (b) => {
    switch (b.t) {
      case 'h': return `<h${Math.min(b.level + 1, 6)}>${inl(b.inl)}</h${Math.min(b.level + 1, 6)}>`; // page title is h1
      case 'p': return `<p>${inl(b.inl)}</p>`;
      case 'hr': return '<hr />';
      case 'quote': return `<blockquote>${b.children.map(blk).join('')}</blockquote>`;
      case 'code':
        if (b.lang === 'mermaid') return `<p><em>Diagram (Mermaid source; it is drawn in the repository and on the site):</em></p>${codeMacro('', b.text)}`;
        return codeMacro(b.lang, b.text);
      case 'list': {
        const tag = b.ordered ? 'ol' : 'ul';
        return `<${tag}>${b.items.map((it) => `<li>${tight(it)}</li>`).join('')}</${tag}>`;
      }
      case 'table':
        return `<table><tbody><tr>${b.head.map((c) => `<th>${inl(c)}</th>`).join('')}</tr>${
          b.rows.map((r) => `<tr>${r.map((c) => `<td>${inl(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      default: return '';
    }
  };
  let out = doc.blocks.map(blk).join('');
  if (referenced.length) out += referenced.map((id) => `<p><sup>[${escapeHtml(id)}]</sup> ${inl(doc.footnotes.get(id))}</p>`).join('');
  return out;
}

/**
 * For the Markdown bundle: keep the page as Markdown but make raw HTML inert. Comments are
 * removed, and a "<" that would start a tag outside code is escaped, so a viewer that renders
 * HTML inside Markdown shows the text instead of acting on it.
 */
export function neutraliseMarkdown(src) {
  const lines = stripComments(String(src).replace(/\r\n?/g, '\n').split('\n'));
  let fence = null;
  return lines.map((line) => {
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = null;
      return line;
    }
    const open = FENCE_OPEN.exec(line);
    if (open) { fence = open[1]; return line; }
    return line
      .split(/(`+[^`]*`+)/)
      .map((part, idx) => (idx % 2 === 1 ? part : part.replace(/<(?!https?:\/\/[^\s<>]+>)(?=[A-Za-z/!?])/g, '&lt;')))
      .join('');
  }).join('\n');
}
