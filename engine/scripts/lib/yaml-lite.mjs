// yaml-lite: a small, dependency-free parser and writer for the YAML subset that
// team-atlas files use (frontmatter, atlas.config.yaml, sources/manifest.yaml).
//
// Why not a full YAML library? A workspace must run with nothing to install, and
// every file we parse is one we define. Anything outside the subset below throws
// a YamlError with a line number instead of being silently misread.
//
// Supported:  block mappings, block sequences (including "- key: value" items),
//             flow sequences/maps (may span lines), plain / "double" / 'single'
//             quoted scalars, null / true / false / numbers, "# comments".
// Rejected:   tabs for indentation, anchors/aliases/tags, block scalars (| and >),
//             multi-document streams, plain scalars containing ": ", duplicate keys.
//
// Everything this parser accepts is also valid YAML, so GitHub, Cursor and any
// full YAML tool read the same files the same way (dates stay plain strings here).

export class YamlError extends Error {
  constructor(message, line) {
    super(line ? `line ${line}: ${message}` : message);
    this.name = 'YamlError';
    this.line = line;
  }
}

function closingQuote(s, start) {
  const q = s[start];
  for (let i = start + 1; i < s.length; i++) {
    if (q === '"' && s[i] === '\\') { i++; continue; }
    if (s[i] === q) {
      if (q === "'" && s[i + 1] === "'") { i++; continue; }
      return i;
    }
  }
  return -1;
}

function stripComment(s) {
  let q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (q === '"' && c === '\\') { i++; continue; }
      if (c === q) {
        if (q === "'" && s[i + 1] === "'") { i++; continue; }
        q = null;
      }
    } else if ((c === '"' || c === "'") && (i === 0 || /[\s[{,]/.test(s[i - 1]))) {
      q = c;
    } else if (c === '#' && (i === 0 || /\s/.test(s[i - 1]))) {
      return s.slice(0, i);
    }
  }
  return s;
}

function prep(text) {
  const out = [];
  const raw = text.replace(/\r\n?/g, '\n').split('\n');
  raw.forEach((l, idx) => {
    const n = idx + 1;
    if (/^ *\t/.test(l)) throw new YamlError('tabs are not allowed for indentation', n);
    const stripped = stripComment(l).replace(/\s+$/, '');
    if (!stripped.trim()) return;
    const indent = stripped.match(/^ */)[0].length;
    const body = stripped.slice(indent);
    if (indent === 0 && (body === '---' || body === '...')) {
      throw new YamlError('document markers are not supported', n);
    }
    out.push({ indent, text: body, n });
  });
  return out;
}

function convertPlain(s, numbers) {
  if (s === '' || s === '~' || /^(null|Null|NULL)$/.test(s)) return null;
  if (/^(true|True|TRUE)$/.test(s)) return true;
  if (/^(false|False|FALSE)$/.test(s)) return false;
  if (numbers) {
    if (/^-?\d+$/.test(s) && s.length <= 15) return Number(s);
    if (/^-?\d+\.\d+$/.test(s)) return Number(s);
  }
  return s;
}

function parseQuoted(s, n) {
  const end = closingQuote(s, 0);
  if (end !== s.length - 1) throw new YamlError('unexpected text after quoted string', n);
  if (s[0] === "'") return s.slice(1, -1).replace(/''/g, "'");
  try {
    return JSON.parse(s);
  } catch {
    throw new YamlError(`unsupported escape in double-quoted string: ${s}`, n);
  }
}

function parseScalar(s, numbers, n) {
  if (s[0] === '"' || s[0] === "'") return parseQuoted(s, n);
  if (s[0] === '[' || s[0] === '{') return parseFlow(s, numbers, n);
  if (s[0] === '|' || s[0] === '>') throw new YamlError('block scalars (| and >) are not supported; use a quoted string', n);
  if ('&*!%@`'.includes(s[0])) throw new YamlError(`values cannot start with "${s[0]}"; quote the value`, n);
  if (/:(\s|$)/.test(s)) throw new YamlError(`plain value contains ": " - quote the whole value: ${s}`, n);
  return convertPlain(s, numbers);
}

function flowBalanced(s) {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if ((c === '"' || c === "'") && (i === 0 || /[\s[{,:]/.test(s[i - 1]))) {
      const e = closingQuote(s, i);
      if (e < 0) return false;
      i = e;
    } else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') depth--;
  }
  return depth === 0;
}

function parseFlow(s, numbers, n) {
  let i = 0;
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  function quoted() {
    const e = closingQuote(s, i);
    if (e < 0) throw new YamlError('unterminated quoted string', n);
    const v = parseQuoted(s.slice(i, e + 1), n);
    i = e + 1;
    return v;
  }
  function value() {
    ws();
    if (s[i] === '[') return seq();
    if (s[i] === '{') return map();
    if (s[i] === '"' || s[i] === "'") return quoted();
    const m = /^[^,\]}]*/.exec(s.slice(i));
    i += m[0].length;
    const t = m[0].trim();
    if (/:(\s|$)/.test(t)) throw new YamlError(`unexpected ": " in flow value: ${t}`, n);
    return convertPlain(t, numbers);
  }
  function seq() {
    i++;
    const arr = [];
    ws();
    if (s[i] === ']') { i++; return arr; }
    for (;;) {
      arr.push(value());
      ws();
      if (s[i] === ',') { i++; ws(); if (s[i] === ']') { i++; return arr; } continue; }
      if (s[i] === ']') { i++; return arr; }
      throw new YamlError('expected "," or "]" in flow sequence', n);
    }
  }
  function map() {
    i++;
    const obj = {};
    ws();
    if (s[i] === '}') { i++; return obj; }
    for (;;) {
      ws();
      let key;
      if (s[i] === '"' || s[i] === "'") key = quoted();
      else {
        const m = /^[^:,{}[\]]+/.exec(s.slice(i));
        if (!m) throw new YamlError('expected a key in flow mapping', n);
        key = m[0].trim();
        i += m[0].length;
      }
      ws();
      if (s[i] !== ':') throw new YamlError(`expected ":" after key "${key}" in flow mapping`, n);
      i++;
      if (key === '__proto__') throw new YamlError('invalid key', n);
      if (key in obj) throw new YamlError(`duplicate key "${key}"`, n);
      obj[key] = value();
      ws();
      if (s[i] === ',') { i++; ws(); if (s[i] === '}') { i++; return obj; } continue; }
      if (s[i] === '}') { i++; return obj; }
      throw new YamlError('expected "," or "}" in flow mapping', n);
    }
  }
  const v = value();
  ws();
  if (i !== s.length) throw new YamlError(`unexpected text after flow value: ${s.slice(i)}`, n);
  return v;
}

function splitKey(text, n) {
  if (text[0] === '[' || text[0] === '{') return null;
  if (text[0] === '"' || text[0] === "'") {
    const end = closingQuote(text, 0);
    if (end < 0) throw new YamlError('unterminated quoted string', n);
    let i = end + 1;
    while (text[i] === ' ') i++;
    if (text[i] !== ':' || (text[i + 1] !== undefined && text[i + 1] !== ' ')) return null;
    return { key: parseQuoted(text.slice(0, end + 1), n), rest: text.slice(i + 1).trim() };
  }
  const m = /:(\s|$)/.exec(text);
  if (!m) return null;
  const key = text.slice(0, m.index).trim();
  if (!key) return null;
  return { key, rest: text.slice(m.index + 1).trim() };
}

const isSeqItem = (t) => t === '-' || t.startsWith('- ');

function parseInline(ctx, rest, n) {
  if (rest[0] === '[' || rest[0] === '{') {
    let buf = rest;
    while (!flowBalanced(buf)) {
      const nx = ctx.lines[ctx.i];
      if (!nx) throw new YamlError('unterminated flow collection', n);
      buf += ' ' + nx.text;
      ctx.i++;
    }
    return parseFlow(buf, ctx.numbers, n);
  }
  return parseScalar(rest, ctx.numbers, n);
}

function parseBlock(ctx, indent) {
  const l = ctx.lines[ctx.i];
  return isSeqItem(l.text) ? parseSeq(ctx, indent) : parseMap(ctx, indent);
}

function parseSeq(ctx, indent) {
  const arr = [];
  while (ctx.i < ctx.lines.length) {
    const l = ctx.lines[ctx.i];
    if (l.indent !== indent || !isSeqItem(l.text)) break;
    const afterDash = l.text.slice(1);
    const rest = afterDash.trimStart();
    const offset = 1 + (afterDash.length - rest.length);
    if (!rest) {
      ctx.i++;
      const nx = ctx.lines[ctx.i];
      arr.push(nx && nx.indent > indent ? parseBlock(ctx, nx.indent) : null);
      continue;
    }
    if (isSeqItem(rest)) {
      l.indent = indent + offset; l.text = rest;
      arr.push(parseSeq(ctx, indent + offset));
      continue;
    }
    if (splitKey(rest, l.n) !== null) {
      l.indent = indent + offset; l.text = rest;
      arr.push(parseMap(ctx, indent + offset));
      continue;
    }
    ctx.i++;
    arr.push(parseInline(ctx, rest, l.n));
  }
  return arr;
}

function parseMap(ctx, indent) {
  const obj = {};
  while (ctx.i < ctx.lines.length) {
    const l = ctx.lines[ctx.i];
    if (l.indent < indent) break;
    if (l.indent > indent) throw new YamlError('unexpected indentation', l.n);
    if (isSeqItem(l.text)) break;
    const kv = splitKey(l.text, l.n);
    if (!kv) throw new YamlError(`expected "key: value", got: ${l.text}`, l.n);
    if (kv.key === '__proto__') throw new YamlError('invalid key', l.n);
    if (kv.key in obj) throw new YamlError(`duplicate key "${kv.key}"`, l.n);
    ctx.i++;
    if (kv.rest === '') {
      const nx = ctx.lines[ctx.i];
      if (nx && nx.indent > indent) obj[kv.key] = parseBlock(ctx, nx.indent);
      else if (nx && nx.indent === indent && isSeqItem(nx.text)) obj[kv.key] = parseSeq(ctx, indent);
      else obj[kv.key] = null;
    } else {
      obj[kv.key] = parseInline(ctx, kv.rest, l.n);
    }
  }
  return obj;
}

/**
 * Parse YAML text. Options: { numbers: true } - set false to keep every plain
 * scalar a string (used for frontmatter and the manifest, where an all-digit
 * commit hash must not turn into a number).
 */
export function parse(text, opts = {}) {
  const lines = prep(text);
  if (!lines.length) return null;
  const ctx = { lines, i: 0, numbers: opts.numbers !== false };
  const v = parseBlock(ctx, lines[0].indent);
  if (ctx.i < lines.length) throw new YamlError('unexpected indentation or content', lines[ctx.i].n);
  return v;
}

// ---- writer ----

function fmtString(s) {
  const plain =
    /^[A-Za-z0-9_./@][A-Za-z0-9 _./@()+-]*$/.test(s) &&
    !/\s$/.test(s) &&
    !/^(true|false|null|~|yes|no|on|off)$/i.test(s) &&
    !/^-?\d+(\.\d+)?$/.test(s);
  return plain ? s : JSON.stringify(s);
}

function fmtScalar(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean' || typeof v === 'number') return String(v);
  return fmtString(String(v));
}

function isScalar(v) {
  return v === null || v === undefined || typeof v !== 'object';
}

function emit(v, indent) {
  const pad = ' '.repeat(indent);
  const lines = [];
  if (Array.isArray(v)) {
    for (const item of v) {
      if (isScalar(item)) lines.push(`${pad}- ${fmtScalar(item)}`);
      else if (Array.isArray(item) ? item.length === 0 : Object.keys(item).length === 0) {
        lines.push(`${pad}- ${Array.isArray(item) ? '[]' : '{}'}`);
      } else {
        const sub = emit(item, indent + 2);
        sub[0] = `${pad}- ${sub[0].slice(indent + 2)}`;
        lines.push(...sub);
      }
    }
    return lines;
  }
  for (const [k, val] of Object.entries(v)) {
    const key = fmtString(k);
    if (isScalar(val)) lines.push(`${pad}${key}: ${fmtScalar(val)}`);
    else if (Array.isArray(val) && val.length === 0) lines.push(`${pad}${key}: []`);
    else if (!Array.isArray(val) && Object.keys(val).length === 0) lines.push(`${pad}${key}: {}`);
    else if (Array.isArray(val) && val.every(isScalar) && val.every((x) => typeof x === 'string' && /^[A-Za-z0-9_./-]+$/.test(x)) && val.length <= 8) {
      lines.push(`${pad}${key}: [${val.map(fmtScalar).join(', ')}]`);
    } else {
      lines.push(`${pad}${key}:`, ...emit(val, indent + 2));
    }
  }
  return lines;
}

/** Serialise a plain object/array into the same YAML subset (2-space indent). */
export function stringify(value) {
  if (isScalar(value)) return fmtScalar(value) + '\n';
  const lines = emit(value, 0);
  return lines.join('\n') + '\n';
}
