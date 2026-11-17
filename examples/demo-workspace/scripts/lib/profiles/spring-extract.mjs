// Spring profile: fact extraction from repo clones (regex + light Java context).
import fs from 'node:fs';
import path from 'node:path';
import { walk } from '../fs-safe.mjs';

const SKIP = new Set(['.git', 'target', 'build', 'node_modules', '.gradle', 'out', 'bin']);

const SKIP_LINE = /^\s*(package |import )/;
const STRING_LIT = /"([^"\\$#]+)"/;

export function literalList(raw) {
  if (!raw || /\$\{|#\{/.test(raw)) return { resolved: false, values: [] };
  const values = [...raw.matchAll(/"([^"\\$#]+)"/g)].map((m) => m[1]);
  if (!values.length) return { resolved: false, values: [] };
  return { resolved: true, values };
}

function push(facts, base) {
  facts.push({ ...base, resolved: base.resolved !== false });
}

export function normPath(p) {
  return p.replace(/\{[^}]+\}/g, '*').replace(/\/+/g, '/').toLowerCase();
}

function joinPath(prefix, seg) {
  const p = (prefix ?? '').replace(/\/$/, '');
  const s = (seg ?? '').startsWith('/') ? seg : `/${seg ?? ''}`;
  if (!p) return s || '/';
  return `${p}${s}`.replace(/\/+/g, '/');
}

function pathKey(method, path) {
  if (!method || path == null) return null;
  return `${method.toUpperCase()} ${normPath(path)}`;
}

function classNameOf(text) {
  const m = /(?:public\s+)?(?:class|interface)\s+(\w+)/.exec(text);
  return m?.[1] ?? null;
}

function classLevelRequestMapping(text) {
  const m = /((?:@[\w.]+(?:\([^)]*\))?\s*\n)+)\s*(?:public\s+)?(?:class|interface)\s+\w+/s.exec(text);
  if (!m) return '';
  const block = m[1];
  const ann = block.match(/@RequestMapping\s*\(([^)]*)\)/)?.[1] ?? '';
  if (!ann) return '';
  const lit = ann.match(/(?:value|path)\s*=\s*"([^"]+)"/)?.[1]
    ?? ann.match(/^\s*"([^"]+)"/)?.[1]
    ?? ann.match(/^\s*'([^']+)'/)?.[1];
  if (!lit) return '';
  return lit.startsWith('/') ? lit : `/${lit}`;
}

function buildRepoStringConsts(root, javaFiles) {
  const qualified = new Map();
  const bare = new Map();
  for (const rel of javaFiles) {
    const text = fs.readFileSync(path.join(root, rel), 'utf8');
    const cls = classNameOf(text);
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const m = /static\s+final\s+String\s+(\w+)\s*=\s*"([^"]+)"/.exec(lines[i]);
      if (!m) continue;
      const loc = { file: rel, first: i + 1, last: i + 1 };
      const val = m[2];
      if (cls) qualified.set(`${cls}.${m[1]}`, { value: val, ...loc });
      const arr = bare.get(m[1]) ?? [];
      arr.push({ value: val, className: cls, file: rel, ...loc });
      bare.set(m[1], arr);
    }
  }
  return { qualified, bare };
}

function resolveSymbol(expr, consts, { file, className }) {
  const t = (expr ?? '').trim().replace(/\s+/g, '');
  if (!t) return { resolved: false, name: null };
  if (/\$\{|#\{/.test(t)) return { resolved: false, name: t };
  const lit = STRING_LIT.exec(t)?.[1];
  if (lit) return { resolved: true, name: lit };

  if (/^[\w.]+$/.test(t)) {
    if (t.includes('.')) {
      const hit = consts.qualified.get(t);
      if (hit) return { resolved: true, name: hit.value, via: { file: hit.file, first: hit.first, last: hit.last } };
      return { resolved: false, name: t };
    }
    const hits = (consts.bare.get(t) ?? []).filter((h) => h.file === file);
    if (hits.length === 1) return { resolved: true, name: hits[0].value, via: { file: hits[0].file, first: hits[0].first, last: hits[0].last } };
    const all = consts.bare.get(t) ?? [];
    if (all.length === 1) return { resolved: true, name: all[0].value, via: { file: all[0].file, first: all[0].first, last: all[0].last } };
    if (className) {
      const inClass = all.find((h) => h.className === className);
      if (inClass) return { resolved: true, name: inClass.value, via: { file: inClass.file, first: inClass.first, last: inClass.last } };
    }
    return { resolved: false, name: t };
  }
  return { resolved: false, name: t };
}

function resolveListenerList(raw, consts, ctx) {
  if (!raw || /\$\{|#\{/.test(raw)) return { resolved: false, values: [] };
  const lits = [...raw.matchAll(/"([^"\\$#]+)"/g)].map((m) => m[1]);
  if (lits.length) return { resolved: true, values: lits };
  const sym = raw.match(/([\w.]+)/)?.[1];
  if (sym) {
    const r = resolveSymbol(sym, consts, ctx);
    if (r.resolved && r.name) return { resolved: true, values: [r.name], via: r.via };
    return { resolved: false, values: [], name: sym };
  }
  return { resolved: false, values: [] };
}

function emitRest(facts, base, isFeign, isRest) {
  const display = base.method ? `${base.method} ${base.path}` : base.path;
  const row = { ...base, name: display, key: pathKey(base.method, base.path) };
  if (isFeign) push(facts, { ...row, kind: 'out', subkind: 'rest', resolved: Boolean(base.method && base.resolved !== false) });
  else if (isRest) push(facts, { ...row, kind: 'in', subkind: 'rest', resolved: base.resolved !== false });
  else push(facts, { ...row, kind: 'out', subkind: 'rest', resolved: Boolean(base.method && base.resolved !== false) });
}

function mappingVerb(ann) {
  if (ann === 'Request') return null;
  return ann.toUpperCase();
}

function pathsFromMappingInner(inner, classPrefix) {
  const paths = [...inner.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  if (!paths.length) return [joinPath(classPrefix, '')];
  return paths.map((seg) => joinPath(classPrefix, seg));
}

function parseMappingAnnotation(ann, inner, classPrefix) {
  let method = mappingVerb(ann);
  if (ann === 'Request') {
    const mth = /method\s*=\s*RequestMethod\.(\w+)/i.exec(inner) ?? /method\s*=\s*\{\s*RequestMethod\.(\w+)/i.exec(inner);
    if (mth) method = mth[1].toUpperCase();
  }
  return pathsFromMappingInner(inner, classPrefix).map((path) => ({ method, path, resolved: method != null }));
}

function argSliceFrom(lines, startLineIdx, openParenCol, maxLines = 8) {
  let depth = 0;
  let buf = '';
  const startLn = startLineIdx;
  let endLn = startLineIdx;
  for (let i = startLineIdx; i < Math.min(lines.length, startLineIdx + maxLines); i++) {
    const line = lines[i];
    const slice = i === startLineIdx ? line.slice(openParenCol) : line;
    for (const ch of slice) {
      buf += ch;
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0) {
          endLn = i + 1;
          return { args: buf.slice(buf.indexOf('(') + 1, -1), first: startLn + 1, last: endLn };
        }
      }
    }
    if (i > startLineIdx) endLn = i + 1;
  }
  return null;
}

function splitArgs(argStr) {
  const out = [];
  let cur = '';
  let depth = 0;
  for (const ch of argStr) {
    if (ch === '(' || ch === '{' || ch === '<') depth++;
    else if (ch === ')' || ch === '}' || ch === '>') depth--;
    else if (ch === ',' && depth === 0) {
      out.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

function httpMethodFromCall(line) {
  if (/\.getForObject|\.getForEntity|\.get\s*\(/.test(line)) return 'GET';
  if (/\.postForObject|\.postForEntity|\.post\s*\(/.test(line)) return 'POST';
  if (/\.put\s*\(/.test(line)) return 'PUT';
  if (/\.patch\s*\(/.test(line)) return 'PATCH';
  if (/\.delete\s*\(/.test(line)) return 'DELETE';
  const ex = /HttpMethod\.(\w+)/.exec(line);
  if (ex) return ex[1].toUpperCase();
  return null;
}

function isHttpClientDecl(line) {
  return /(?:private|final|protected)\s+[\w<>,\s]+\b(?:WebClient|RestTemplate)\b/.test(line)
    || /\b(?:WebClient|RestTemplate)\s+\w+\s*[,;=)]/.test(line) && !/\.(get|post|put|delete|patch|exchange|getFor|postFor)/.test(line);
}

function extractRestCall(facts, row, line) {
  if (/["']\s*\+/.test(line) || /\$\{/.test(line)) {
    push(facts, { ...row, kind: 'out', subkind: 'rest', name: 'HTTP client', resolved: false });
    return;
  }
  const method = httpMethodFromCall(line);
  const lit = STRING_LIT.exec(line)?.[1];
  let pathStr = null;
  if (lit && !lit.startsWith('http')) pathStr = lit.startsWith('/') ? lit : `/${lit}`;
  else if (lit) {
    try { pathStr = new URL(lit).pathname; } catch { /* unresolved */ }
  }
  if (method && pathStr) {
    emitRest(facts, { ...row, method, path: joinPath('', pathStr), feignTarget: null, resolved: true }, false, false);
  } else {
    push(facts, { ...row, kind: 'out', subkind: 'rest', name: 'HTTP client', resolved: false });
  }
}

function extractJava(rel, repoId, commit, text, facts, globalConsts) {
  const lines = text.split('\n');
  const className = classNameOf(text);
  const ctx = { file: rel, className };
  const classPrefix = classLevelRequestMapping(text);
  const isFeign = /@FeignClient\b/.test(text);
  let feignTarget = null;
  if (isFeign) {
    const name = text.match(/@FeignClient[^)]*name\s*=\s*"([^"]+)"/)?.[1];
    const value = text.match(/@FeignClient[^)]*value\s*=\s*"([^"]+)"/)?.[1];
    feignTarget = name ?? value ?? null;
    if (feignTarget && /\$\{|#\{/.test(feignTarget)) feignTarget = null;
    if (!feignTarget) {
      const url = text.match(/@FeignClient[^)]*url\s*=\s*"([^"]+)"/)?.[1];
      if (url && !/\$\{|#\{/.test(url)) feignTarget = url.match(/\/\/([^"/]+)/)?.[1] ?? null;
    }
  }
  const isRest = /@RestController\b/.test(text);
  const kafkaFields = new Set(
    [...text.matchAll(/(?:private|final|protected)\s+(?:\w+\s+)*KafkaTemplate\s*<\s*[^>]+>\s+(\w+)/g)].map((m) => m[1]),
  );
  if (!kafkaFields.size) {
    for (const m of text.matchAll(/\b(\w+)\s*:\s*KafkaTemplate\b/g)) kafkaFields.add(m[1]);
  }
  const rabbitFields = new Set(
    [...text.matchAll(/(?:private|final|protected)\s+(?:\w+\s+)*RabbitTemplate\s*[^;]*\s+(\w+)/g)].map((m) => m[1]),
  );
  if (!rabbitFields.size) {
    for (const m of text.matchAll(/\b(\w+)\s*:\s*RabbitTemplate\b/g)) rabbitFields.add(m[1]);
  }
  const restFields = new Set(
    [...text.matchAll(/(?:private|final|protected)\s+(?:\w+\s+)*RestTemplate\s+(\w+)/g)].map((m) => m[1]),
  );
  for (const m of text.matchAll(/\bRestTemplate\s+(\w+)\s*[,)]/g)) restFields.add(m[1]);
  const webFields = new Set();
  for (const m of text.matchAll(/(?:private|final|protected)\s+(?:\w+[^;\n]*)?\bWebClient\b[^;\n]*\b(\w+)\s*;/g)) webFields.add(m[1]);
  for (const m of text.matchAll(/\((?:\w+[^)]*)?\bWebClient\s+(\w+)\)/g)) webFields.add(m[1]);
  const webChains = new Set();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const ln = i + 1;
    if (SKIP_LINE.test(line)) continue;

    if (/@RestController\b/.test(line)) push(facts, { repo: repoId, commit, kind: 'in', subkind: 'rest', file: rel, first: ln, last: ln, name: '@RestController' });

    if (/@KafkaListener\b/.test(line)) {
      const topicsRaw = line.match(/topics\s*=\s*(\{[^}]+\}|"[^"]+"|[\w.]+)/)?.[1] ?? '';
      const lit = literalList(topicsRaw);
      if (lit.values.length) {
        lit.values.forEach((t) => push(facts, { repo: repoId, commit, kind: 'in', subkind: 'kafka', file: rel, first: ln, last: ln, name: t, resolved: true }));
      } else {
        const res = resolveListenerList(topicsRaw, globalConsts, ctx);
        if (res.values?.length) res.values.forEach((t) => push(facts, { repo: repoId, commit, kind: 'in', subkind: 'kafka', file: rel, first: ln, last: ln, name: t, resolved: true, via: res.via ?? undefined }));
        else push(facts, { repo: repoId, commit, kind: 'in', subkind: 'kafka', file: rel, first: ln, last: ln, name: (res.name ?? topicsRaw.replace(/^\{|\}$/g, '')) || '@KafkaListener', resolved: false });
      }
    }

    if (/@RabbitListener\b/.test(line)) {
      const open = line.indexOf('(');
      if (open >= 0) {
        const slice = argSliceFrom(lines, i, open, 12);
        if (slice && /bindings\s*=/.test(slice.args)) {
          const queue = slice.args.match(/@Queue\s*\(\s*"([^"]+)"/)?.[1];
          const exchange = slice.args.match(/@Exchange\s*\(\s*"([^"]+)"/)?.[1];
          const key = slice.args.match(/key\s*=\s*"([^"]+)"/)?.[1];
          if (queue && exchange && key) {
            push(facts, {
              repo: repoId, commit, kind: 'in', subkind: 'mq', file: rel, first: slice.first, last: slice.last,
              name: queue, exchange, routingKey: key, resolved: true,
            });
            continue;
          }
        }
      }
      const qRaw = line.match(/queues\s*=\s*(\{[^}]+\}|"[^"]+"|[\w.]+)/)?.[1] ?? '';
      const lit = literalList(qRaw);
      if (lit.values.length) {
        lit.values.forEach((q) => push(facts, { repo: repoId, commit, kind: 'in', subkind: 'mq', file: rel, first: ln, last: ln, name: q, resolved: true }));
      } else {
        const res = resolveListenerList(qRaw, globalConsts, ctx);
        if (res.values?.length) res.values.forEach((q) => push(facts, { repo: repoId, commit, kind: 'in', subkind: 'mq', file: rel, first: ln, last: ln, name: q, resolved: true, via: res.via ?? undefined }));
        else push(facts, { repo: repoId, commit, kind: 'in', subkind: 'mq', file: rel, first: ln, last: ln, name: (res.name ?? qRaw.replace(/^\{|\}$/g, '')) || '@RabbitListener', resolved: false });
      }
    }

    if (/@Scheduled\b/.test(line)) {
      const open = line.indexOf('(');
      let args = '';
      let last = ln;
      if (open >= 0) {
        if (line.indexOf(')', open) > open) args = line.slice(open + 1, line.lastIndexOf(')'));
        else {
          const slice = argSliceFrom(lines, i, open, 6);
          if (slice) { args = slice.args; last = slice.last; }
        }
      }
      const cron = args.match(/cron\s*=\s*"([^"]+)"/)?.[1] ?? null;
      const fixedRate = args.match(/fixedRate(?:String)?\s*=\s*"([^"]+)"/)?.[1]
        ?? args.match(/fixedRate(?:String)?\s*=\s*(\d+[L]?)/)?.[1] ?? null;
      const fixedDelay = args.match(/fixedDelay(?:String)?\s*=\s*"([^"]+)"/)?.[1]
        ?? args.match(/fixedDelay(?:String)?\s*=\s*(\d+[L]?)/)?.[1] ?? null;
      const methodLine = lines.slice(i, Math.min(i + 12, lines.length)).find((l) => /\b(?:public|private|protected)\s+[\w<>,\s]+\s+(\w+)\s*\(/.test(l));
      const methodName = methodLine?.match(/\b(\w+)\s*\(/)?.[1] ?? null;
      push(facts, {
        repo: repoId, commit, kind: 'in', subkind: 'scheduled', file: rel, first: ln, last,
        name: methodName ?? '@Scheduled', methodName, cron, fixedRate, fixedDelay,
        resolved: Boolean(cron || fixedRate || fixedDelay),
      });
    }

    if (/@SpringBootApplication\b/.test(line)) {
      const cls = classNameOf(text) ?? lines.slice(i, Math.min(i + 6, lines.length)).find((l) => /class\s+(\w+)/.test(l))?.match(/class\s+(\w+)/)?.[1];
      push(facts, {
        repo: repoId, commit, kind: 'structure', subkind: 'entrypoint', file: rel, first: ln, last: ln,
        name: cls ?? '@SpringBootApplication', className: cls, resolved: Boolean(cls),
      });
    }

    if (/@GrpcService\b/.test(line) || (/\bBindableService\b/.test(line) && /implements\b/.test(line))) {
      const cls = classNameOf(text);
      push(facts, { repo: repoId, commit, kind: 'in', subkind: 'grpc', file: rel, first: ln, last: ln, name: cls ?? 'GrpcService', resolved: true });
    }

    if (/@(?:Get|Post|Put|Patch|Delete|Request)Mapping\b/.test(line)) {
      const ahead = lines.slice(i, Math.min(i + 4, lines.length)).join('\n');
      if (/@RequestMapping\b/.test(line) && /\b(class|interface)\s+\w+/.test(ahead)) continue;
      const ann = /@(Get|Post|Put|Patch|Delete|Request)Mapping/.exec(line)?.[1];
      if (!ann) continue;
      const open = line.indexOf('(', line.indexOf('Mapping'));
      let inner = '';
      let first = ln;
      let last = ln;
      if (open >= 0) {
        if (line.indexOf(')', open) > open) inner = line.slice(open + 1, line.lastIndexOf(')'));
        else {
          const slice = argSliceFrom(lines, i, open, 8);
          if (slice) {
            inner = slice.args;
            first = slice.first;
            last = slice.last;
          }
        }
      }
      for (let parsed of parseMappingAnnotation(ann, inner, classPrefix)) {
        if (ann === 'Request' && parsed.method == null) {
          if (isRest && !isFeign) parsed = { ...parsed, method: 'ANY', resolved: true };
          else if (isFeign) parsed = { ...parsed, resolved: false };
        }
        emitRest(facts, { repo: repoId, commit, file: rel, first, last, ...parsed, feignTarget }, isFeign, isRest);
      }
    }

    const sendIdx = line.search(/\.\s*send\s*\(/);
    if (sendIdx >= 0 && [...kafkaFields].some((f) => new RegExp(`\\b${f}\\b`).test(line))) {
      const slice = argSliceFrom(lines, i, sendIdx + line.slice(sendIdx).indexOf('('));
      if (slice) {
        const args = splitArgs(slice.args);
        const r = resolveSymbol(args[0], globalConsts, ctx);
        push(facts, {
          repo: repoId, commit, kind: 'out', subkind: 'kafka', file: rel, first: slice.first, last: slice.last,
          name: r.name ?? 'KafkaTemplate.send', resolved: r.resolved, via: r.via,
        });
      }
    } else if (sendIdx < 0) {
      const field = [...kafkaFields].find((f) => new RegExp(`\\b${f}\\b`).test(line));
      const next = lines[i + 1] ?? '';
      if (field && /\.\s*send\s*\(/.test(next)) {
        const paren = next.indexOf('(');
        const slice = argSliceFrom(lines, i + 1, paren);
        if (slice) {
          const args = splitArgs(slice.args);
          const r = resolveSymbol(args[0], globalConsts, ctx);
          push(facts, {
            repo: repoId, commit, kind: 'out', subkind: 'kafka', file: rel, first: i + 1, last: slice.last,
            name: r.name ?? 'KafkaTemplate.send', resolved: r.resolved, via: r.via,
          });
        }
      }
    }

    const conv = line.search(/\.convertAndSend\s*\(/);
    if (conv >= 0 && [...rabbitFields].some((f) => new RegExp(`\\b${f}\\b`).test(line))) {
      const paren = conv + line.slice(conv).indexOf('(');
      const slice = argSliceFrom(lines, i, paren);
      if (slice) {
        const args = splitArgs(slice.args);
        if (args.length === 2) {
          const r = resolveSymbol(args[0], globalConsts, ctx);
          push(facts, {
            repo: repoId, commit, kind: 'out', subkind: 'mq', file: rel, first: slice.first, last: slice.last,
            name: r.name ?? 'RabbitTemplate', routingKey: r.name, resolved: r.resolved, via: r.via, arity: 2,
          });
        } else if (args.length >= 3) {
          const ex = resolveSymbol(args[0], globalConsts, ctx);
          const rk = resolveSymbol(args[1], globalConsts, ctx);
          push(facts, {
            repo: repoId, commit, kind: 'out', subkind: 'mq', file: rel, first: slice.first, last: slice.last,
            exchange: ex.name, routingKey: rk.name, name: rk.name ?? 'RabbitTemplate', arity: 3,
            resolved: Boolean(ex.resolved && rk.resolved),
          });
        }
      }
    }

    if (!isHttpClientDecl(line) && [...restFields].some((f) => new RegExp(`\\b${f}\\b`).test(line))
      && /\.(getForObject|getForEntity|postForObject|postForEntity|put|delete|exchange)\s*\(/.test(line)) {
      extractRestCall(facts, { repo: repoId, commit, file: rel, first: ln, last: ln }, line);
    }

    if (webFields.size && (/\.(get|post|put|patch|delete)\s*\(\s*\)/.test(line) || /\.uri\s*\(/.test(line))) {
      let fieldIdx = -1;
      for (let j = Math.max(0, i - 4); j <= i; j++) {
        if ([...webFields].some((f) => new RegExp(`\\b${f}\\b`).test(lines[j]))) { fieldIdx = j; break; }
      }
      if (fieldIdx < 0) continue;
      const chainKey = `${fieldIdx}`;
      if (webChains.has(chainKey)) continue;
      webChains.add(chainKey);
      let method = null;
      let pathStr = null;
      let last = fieldIdx + 1;
      let dynamicUri = false;
      for (let j = fieldIdx; j < Math.min(lines.length, fieldIdx + 6); j++) {
        last = j + 1;
        const chunk = lines[j];
        if (!method) {
          const vm = chunk.match(/\.(get|post|put|patch|delete)\s*\(\s*\)/);
          if (vm) method = vm[1].toUpperCase();
          else {
            const hm = /HttpMethod\.(\w+)/.exec(chunk)?.[1];
            if (hm) method = hm.toUpperCase();
          }
        }
        if (/\.uri\s*\(/.test(chunk) && (/\$\{/.test(chunk) || /\+\s*"/.test(chunk))) {
          dynamicUri = true;
          break;
        }
        const lit = chunk.match(/\.uri\s*\(\s*"([^"]+)"/)?.[1];
        if (lit) {
          pathStr = lit.startsWith('http') ? (() => { try { return new URL(lit).pathname; } catch { return null; } })() : (lit.startsWith('/') ? lit : `/${lit}`);
          break;
        }
      }
      const base = { repo: repoId, commit, file: rel, first: fieldIdx + 1, last };
      if (method && pathStr) emitRest(facts, { ...base, last, method, path: joinPath('', pathStr), feignTarget: null, resolved: true }, false, false);
      else push(facts, { ...base, last, kind: 'out', subkind: 'rest', name: 'HTTP client', resolved: false, ...(dynamicUri ? { reason: 'non-literal uri' } : {}) });
    }

    if (/@Entity\b/.test(line)) {
      const entityTable = /@Table\s*\(\s*name\s*=\s*"([^"]+)"/.exec(text)?.[1]
        ?? classNameOf(text)?.replace(/Entity$/, '').replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase()
        ?? '@Entity';
      const columns = [];
      for (let j = i + 1; j < Math.min(i + 80, lines.length); j++) {
        if (/^\s*\}\s*$/.test(lines[j])) break;
        const field = lines[j].match(/^\s*(?:public|private|protected)\s+([\w.<>,\[\]]+)\s+(\w+)\s*;/)?.[2];
        if (!field) continue;
        const ann = [lines[j - 1], lines[j]].join(' ');
        const colType = ann.match(/@Column[^)]*columnDefinition\s*=\s*"([^"]+)"/)?.[1]
          ?? lines[j].match(/^\s*(?:private|protected)\s+([\w.<>,\[\]]+)/)?.[1]?.replace(/<.*>/, '') ?? 'string';
        const isId = /@Id\b/.test(ann);
        columns.push({ name: field, type: colType, pk: isId });
        if (isId) {
          push(facts, {
            repo: repoId, commit, kind: 'rules', subkind: 'sql', file: rel, first: j + 1, last: j + 1,
            name: `${entityTable}.${field} PRIMARY KEY`,
          });
        }
      }
      push(facts, {
        repo: repoId, commit, kind: 'store', subkind: 'jpa', file: rel, first: ln, last: ln,
        name: '@Entity', entityTable, table: entityTable, columns, resolved: true,
      });
      push(facts, { repo: repoId, commit, kind: 'store', subkind: 'db', file: rel, first: ln, last: ln, name: entityTable });
    }
    const table = /@Table\s*\(\s*name\s*=\s*"([^"]+)"/.exec(line);
    if (table) push(facts, { repo: repoId, commit, kind: 'store', subkind: 'db', file: rel, first: ln, last: ln, name: table[1] });
    if (/extends\s+JpaRepository\b/.test(line)) push(facts, { repo: repoId, commit, kind: 'store', subkind: 'jpa', file: rel, first: ln, last: ln, name: 'JpaRepository' });

    for (const m of line.matchAll(/@(Cacheable|CachePut|CacheEvict)\s*\([^)]*\)/g)) {
      const block = m[0];
      const lit = block.match(/(?:value|cacheNames)\s*=\s*"([^"]+)"/)?.[1]
        ?? block.match(/@\w+\s*\(\s*"([^"]+)"/)?.[1];
      push(facts, { repo: repoId, commit, kind: 'store', subkind: 'cache', file: rel, first: ln, last: ln, name: lit ?? m[1], resolved: Boolean(lit) });
    }

    const redisOp = /\.opsFor\w+\([^)]*\)\.(get|set|delete|hasKey|expire)\s*\(/;
    if (redisOp.test(line) || (/RedisTemplate/.test(line) && /\.(get|set|delete)\s*\(/.test(line))) {
      const lit = STRING_LIT.exec(line)?.[1];
      const concat = /["']([^"']+)["']\s*\+/.exec(line);
      if (lit && !concat) push(facts, { repo: repoId, commit, kind: 'store', subkind: 'cache-key', file: rel, first: ln, last: ln, name: lit, resolved: true });
      else if (concat) push(facts, { repo: repoId, commit, kind: 'store', subkind: 'cache-key', file: rel, first: ln, last: ln, name: concat[1], resolved: false });
    }

    if (/@PreAuthorize\b/.test(line)) push(facts, { repo: repoId, commit, kind: 'rules', subkind: 'auth', file: rel, first: ln, last: ln, name: '@PreAuthorize' });
    if (/\benum\s+(\w+)/.test(line)) push(facts, { repo: repoId, commit, kind: 'rules', subkind: 'enum', file: rel, first: ln, last: ln, name: line.match(/\benum\s+(\w+)/)[1] });
    if (/class\s+(\w+Exception)\b/.test(line)) push(facts, { repo: repoId, commit, kind: 'rules', subkind: 'exception', file: rel, first: ln, last: ln, name: line.match(/class\s+(\w+Exception)\b/)[1] });

    for (const m of line.matchAll(/@(NotNull|NotBlank|NotEmpty|Size|Min|Max|Pattern|Valid|Email)\s*(\([^)]*\))?/g)) {
      if (/@(Entity|Table|RestController|FeignClient)\b/.test(line)) continue;
      const ann = `${m[1]}${m[2] ?? ''}`;
      const field = lines[i + 1]?.match(/\b(\w+)\s*[;=]/)?.[1];
      push(facts, { repo: repoId, commit, kind: 'rules', subkind: 'validation', file: rel, first: ln, last: field ? ln + 1 : ln, name: field ? `${ann} ${field}` : ann });
    }
  }
}

function scanSql(lines, rel, repoId, commit, facts) {
  let table = null;
  const seen = new Set();
  const addSql = (ln, name) => {
    const k = `${table}|${name}`;
    if (seen.has(k)) return;
    seen.add(k);
    push(facts, { repo: repoId, commit, kind: 'rules', subkind: 'sql', file: rel, first: ln, last: ln, name });
  };
  lines.forEach((line, i) => {
    const ln = i + 1;
    const create = /CREATE TABLE\s+(\w+)/i.exec(line);
    if (create) { table = create[1]; push(facts, { repo: repoId, commit, kind: 'store', subkind: 'db', file: rel, first: ln, last: ln, name: table }); }
    if (/\bPRIMARY KEY\b/i.test(line)) {
      const cols = line.match(/\(([^)]+)\)/)?.[1]?.split(',')?.map((c) => c.trim().split(/\s+/)[0]) ?? [];
      if (table && cols.length) cols.forEach((c) => addSql(ln, `${table}.${c} PRIMARY KEY`));
    }
    if (/\bUNIQUE\b/i.test(line) && !/\bUNIQUE\s+KEY/i.test(line)) {
      const col = /(\w+)\s+[\w(]+.*\bUNIQUE\b/i.exec(line)?.[1];
      if (table && col) addSql(ln, `${table}.${col} UNIQUE`);
      const cname = /CONSTRAINT\s+(\w+)/i.exec(line)?.[1];
      if (table && cname) addSql(ln, `${table}.${cname} UNIQUE`);
    }
    if (/\bNOT NULL\b/i.test(line)) {
      const col = /(\w+)\s+\w+.*NOT NULL/i.exec(line)?.[1];
      if (table && col) addSql(ln, `${table}.${col} NOT NULL`);
    }
    if (/\bCHECK\s*\(/i.test(line)) {
      const cname = /CONSTRAINT\s+(\w+)/i.exec(line)?.[1] ?? 'CHECK';
      if (table) addSql(ln, `${table}.${cname} CHECK`);
    }
    if (/\bFOREIGN KEY\b/i.test(line)) {
      const cname = /CONSTRAINT\s+(\w+)/i.exec(line)?.[1] ?? 'FOREIGN_KEY';
      if (table) addSql(ln, `${table}.${cname} FOREIGN KEY`);
    }
  });
}

function scanLiquibaseXml(text, rel, repoId, commit, facts) {
  let table = null;
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    const ln = i + 1;
    const tbl = /tableName="([^"]+)"/.exec(line);
    if (tbl) table = tbl[1];
    if (/<createTable\b/.test(line) && tbl) push(facts, { repo: repoId, commit, kind: 'store', subkind: 'db', file: rel, first: ln, last: ln, name: table });
    const col = /<column\b[^>]*name="([^"]+)"/.exec(line);
    if (table && col && /nullable="false"/.test(line)) {
      push(facts, { repo: repoId, commit, kind: 'rules', subkind: 'sql', file: rel, first: ln, last: ln, name: `${table}.${col[1]} NOT NULL` });
    }
    if (table && col && /primaryKey="true"/.test(line)) {
      push(facts, { repo: repoId, commit, kind: 'rules', subkind: 'sql', file: rel, first: ln, last: ln, name: `${table}.${col[1]} PRIMARY KEY` });
    }
  });
}

function scanLiquibaseYaml(text, rel, repoId, commit, facts) {
  let table = null;
  let col = null;
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    const ln = i + 1;
    const tbl = /tableName:\s*(\w+)/.exec(line);
    if (tbl) {
      table = tbl[1];
      push(facts, { repo: repoId, commit, kind: 'store', subkind: 'db', file: rel, first: ln, last: ln, name: table });
    }
    const nm = /^\s+name:\s*(\w+)/.exec(line);
    if (nm && table) col = nm[1];
    if (/nullable:\s*false/.test(line) && table && col) {
      push(facts, { repo: repoId, commit, kind: 'rules', subkind: 'sql', file: rel, first: ln, last: ln, name: `${table}.${col} NOT NULL` });
    }
    if (/primaryKey:\s*true/.test(line) && table && col) {
      push(facts, { repo: repoId, commit, kind: 'rules', subkind: 'sql', file: rel, first: ln, last: ln, name: `${table}.${col} PRIMARY KEY` });
    }
  });
}

function scanPom(text, rel, repoId, commit, facts) {
  const lines = text.split('\n');
  let start = 0;
  for (let i = 0; i < lines.length; i++) {
    const ln = i + 1;
    if (/<dependency>/.test(lines[i])) { start = ln; continue; }
    if (start && /<\/dependency>/.test(lines[i])) {
      const block = lines.slice(start - 1, i + 1).join('\n');
      const g = block.match(/<groupId>\s*([^<]+)\s*<\/groupId>/)?.[1]?.trim();
      const a = block.match(/<artifactId>\s*([^<]+)\s*<\/artifactId>/)?.[1]?.trim();
      const v = block.match(/<version>\s*([^<]+)\s*<\/version>/)?.[1]?.trim();
      if (g && a) push(facts, { repo: repoId, commit, kind: 'libraries', subkind: 'maven', file: rel, first: start, last: ln, name: v ? `${g}:${a}:${v}` : `${g}:${a}` });
      start = 0;
    }
  }
}

function scanGradle(text, rel, repoId, commit, facts) {
  const lines = text.split('\n');
  const depRe = /^\s*(implementation|api|runtimeOnly|testImplementation)\s*\(?['"]([^'"]+)['"]/;
  lines.forEach((line, i) => {
    const m = depRe.exec(line);
    if (!m) return;
    const coord = m[2];
    push(facts, { repo: repoId, commit, kind: 'libraries', subkind: 'gradle', file: rel, first: i + 1, last: i + 1, name: coord });
  });
}

function scanSpringYaml(lines, rel, repoId, commit, facts) {
  let depth = 0;
  let inFeign = false;
  for (let i = 0; i < lines.length; i++) {
    const ln = i + 1;
    const line = lines[i];
  if (/^\s*feign\s*:/.test(line) || /^\s*spring\.cloud\.openfeign/.test(line)) inFeign = true;
    if (inFeign && /connectTimeout|readTimeout|loggerLevel/.test(line)) {
      const key = line.match(/(\w+)\s*:/)?.[1];
      const val = line.match(/:\s*(.+)$/)?.[1]?.trim();
      if (key) {
        push(facts, {
          repo: repoId, commit, kind: 'out', subkind: 'client-config', file: rel, first: ln, last: ln,
          name: `feign.${key}`, value: val, resolved: val != null && !/\$\{/.test(val),
        });
      }
    }
    if (/^\S/.test(line) && !/^\s*#/.test(line) && !/feign/.test(line)) inFeign = false;
  }
}

function scanOpenApiExamples(lines, rel, repoId, commit, facts) {
  const base = path.basename(rel);
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*example:/i.test(lines[i])) continue;
    const baseIndent = (lines[i].match(/^(\s*)/)?.[1] ?? '').length;
    let start = i + 1;
    while (start < lines.length && !lines[start].trim()) start++;
    if (start < lines.length && (lines[start].match(/^(\s*)/)?.[1] ?? '').length <= baseIndent) continue;
    let end = start;
    for (let j = start; j < lines.length; j++) {
      const ind = (lines[j].match(/^(\s*)/)?.[1] ?? '').length;
      if (lines[j].trim() && ind <= baseIndent && !/^\s*[-|]/.test(lines[j])) break;
      end = j + 1;
    }
    if (end <= start) continue;
    push(facts, { repo: repoId, commit, kind: 'samples', subkind: 'openapi', file: rel, first: start + 1, last: end, name: `${base}:example` });
    i = end - 1;
  }
}

export function extractSpringFacts(repoId, commit, root) {
  const facts = [];
  const files = walk(root, { skipDirs: [...SKIP] }).filter((f) => /\.(java|xml|sql|json|ya?ml|avsc|gradle(\.kts)?|properties)$/i.test(f));
  const javaFiles = files.filter((f) => f.endsWith('.java'));
  const globalConsts = buildRepoStringConsts(root, javaFiles);
  for (const rel of files) {
    const full = path.join(root, rel);
    const text = fs.readFileSync(full, 'utf8');
    const lines = text.split('\n');
    if (rel.endsWith('.java')) extractJava(rel, repoId, commit, text, facts, globalConsts);
    if (/db\/migration|\.sql$/i.test(rel)) scanSql(lines, rel, repoId, commit, facts);
    if (/liquibase/i.test(rel) && rel.endsWith('.xml')) scanLiquibaseXml(text, rel, repoId, commit, facts);
    if (/liquibase/i.test(rel) && /\.ya?ml$/i.test(rel)) scanLiquibaseYaml(text, rel, repoId, commit, facts);
    if (rel.endsWith('pom.xml')) scanPom(text, rel, repoId, commit, facts);
    if (/build\.gradle(\.kts)?$/i.test(rel)) scanGradle(text, rel, repoId, commit, facts);
    if (/src\/test\/resources\/.*\.json$/i.test(rel)) {
      push(facts, { repo: repoId, commit, kind: 'samples', subkind: 'json', file: rel, first: 1, last: lines.length, name: path.basename(rel) });
    }
    if (rel.endsWith('.avsc') || /\.schema\.json$/i.test(rel)) {
      push(facts, { repo: repoId, commit, kind: 'samples', subkind: 'schema', file: rel, first: 1, last: lines.length, name: path.basename(rel) });
    }
    if (/openapi|swagger/i.test(rel)) scanOpenApiExamples(lines, rel, repoId, commit, facts);
    if (/application(-\w+)?\.ya?ml$/i.test(rel) || /bootstrap\.ya?ml$/i.test(rel)) scanSpringYaml(lines, rel, repoId, commit, facts);
  }
  return facts;
}