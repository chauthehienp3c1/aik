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
  facts.push({ ...base, resolved: base.resolved !== false && !base.unresolved });
}

function constMap(text) {
  const map = new Map();
  const meta = new Map();
  for (const m of text.matchAll(/static\s+final\s+String\s+(\w+)\s*=\s*"([^"]+)"/g)) {
    map.set(m[1], m[2]);
    meta.set(m[1], { file: null, line: null }); // filled per-file below
  }
  return { map, meta };
}

function resolveArg(arg, consts) {
  const t = (arg ?? '').trim();
  if (!t) return { resolved: false, name: null };
  if (/\$\{|#\{/.test(t)) return { resolved: false, name: t };
  const lit = STRING_LIT.exec(t)?.[1];
  if (lit) return { resolved: true, name: lit };
  const sym = /^([A-Za-z_]\w*(?:\.\w+)+|[A-Za-z_]\w*)$/.exec(t.replace(/\s+/g, ''))?.[1];
  if (sym) {
    const base = sym.split('.').pop();
    if (consts.map.has(base)) {
      const via = consts.meta.get(base);
      return { resolved: true, name: consts.map.get(base), via: via ? { file: via.file, first: via.first, last: via.last } : undefined };
    }
  }
  return { resolved: false, name: sym ?? t };
}

function normPath(p) {
  return p.replace(/\{[^}]+\}/g, '*').replace(/\/+/g, '/').toLowerCase();
}

function extractJava(rel, repoId, commit, text, facts, globalConsts) {
  const lines = text.split('\n');
  const consts = globalConsts ?? constMap(text);
  const classRm = /@RequestMapping\s*\(\s*"(?:\/([^"]+)|([^"]+)\/)?"/.exec(text) ?? /@RequestMapping\s*\(\s*value\s*=\s*"([^"]+)"/.exec(text);
  let classPrefix = classRm ? `/${(classRm[1] ?? classRm[2] ?? classRm[3] ?? '').replace(/\/$/, '')}` : '';
  if (classPrefix === '/') classPrefix = '';
  let feignTarget = null;
  const isFeign = /@FeignClient\b/.test(text);
  const isRest = /@RestController\b/.test(text);
  const kafkaFields = new Set(
    [...text.matchAll(/(?:private|final|protected)\s+(?:\w+\s+)*KafkaTemplate\s*<\s*[^>]+>\s+(\w+)/g)].map((m) => m[1]),
  );
  if (!kafkaFields.size) {
    for (const m of text.matchAll(/\b(\w+)\s*:\s*KafkaTemplate\b/g)) kafkaFields.add(m[1]);
  }

  if (isFeign) {
    feignTarget = text.match(/@FeignClient[^)]*name\s*=\s*"([^"]+)"/)?.[1]
      ?? text.match(/@FeignClient[^)]*value\s*=\s*"([^"]+)"/)?.[1]
      ?? text.match(/url\s*=\s*"[^"]*\/\/([^"/]+)/)?.[1];
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const ln = i + 1;
    if (SKIP_LINE.test(line)) continue;

    if (/@RestController\b/.test(line)) push(facts, { repo: repoId, commit, kind: 'in', subkind: 'rest', file: rel, first: ln, last: ln, name: '@RestController' });

    if (/@KafkaListener\b/.test(line)) {
      const topicsRaw = line.match(/topics\s*=\s*(\{[^}]+\}|"[^"]+")/)?.[1] ?? '';
      const { resolved, values } = literalList(topicsRaw);
      if (values.length) values.forEach((t) => push(facts, { repo: repoId, commit, kind: 'in', subkind: 'kafka', file: rel, first: ln, last: ln, name: t, resolved }));
      else push(facts, { repo: repoId, commit, kind: 'in', subkind: 'kafka', file: rel, first: ln, last: ln, name: '@KafkaListener', resolved: false });
    }

    if (/@RabbitListener\b/.test(line)) {
      const qRaw = line.match(/queues\s*=\s*(\{[^}]+\}|"[^"]+")/)?.[1] ?? '';
      const { resolved, values } = literalList(qRaw);
      if (values.length) values.forEach((q) => push(facts, { repo: repoId, commit, kind: 'in', subkind: 'mq', file: rel, first: ln, last: ln, name: q, resolved }));
      else push(facts, { repo: repoId, commit, kind: 'in', subkind: 'mq', file: rel, first: ln, last: ln, name: '@RabbitListener', resolved: false });
    }

    if (/@Scheduled\b/.test(line)) push(facts, { repo: repoId, commit, kind: 'scheduled', subkind: 'scheduled', file: rel, first: ln, last: ln, name: '@Scheduled' });

    const mapping = /@(Get|Post|Put|Patch|Delete|Request)Mapping(?:\([^)]*\))?/.exec(line);
    if (mapping && /Mapping\s*\(/.test(line)) {
      const sub = line.match(/@(Get|Post|Put|Patch|Delete)Mapping\s*\(\s*(?:value\s*=\s*|path\s*=\s*)?"([^"]+)"/);
      if (sub) {
        const method = sub[1].toUpperCase() === 'REQUEST' ? 'GET' : sub[1].toUpperCase();
        const seg = sub[2].startsWith('/') ? sub[2] : `/${sub[2]}`;
        const full = normPath(`${classPrefix}${seg}`.replace(/\/\//, '/'));
        const display = `${method} /${full.replace(/^\//, '')}`;
        const base = { repo: repoId, commit, file: rel, first: ln, last: ln, name: display, method, path: `/${full.replace(/^\//, '')}` };
        if (isFeign) push(facts, { ...base, kind: 'out', subkind: 'rest', feignTarget, resolved: true });
        else if (isRest) push(facts, { ...base, kind: 'in', subkind: 'rest', resolved: true });
      }
    }

    let sendChunk = null;
    let sendEnd = ln;
    if (/\.\s*send\s*\(/.test(line)) sendChunk = line;
    else if (/\.\s*$/.test(line) && /\bsend\s*\(/.test(lines[i + 1] ?? '')) {
      sendChunk = `${line}\n${lines[i + 1]}`;
      sendEnd = ln + 1;
    }
    if (sendChunk && [...kafkaFields].some((f) => new RegExp(`\\b${f}\\b`).test(sendChunk))) {
      const arg = sendChunk.split('.send')[1] ?? '';
      const r = resolveArg(arg.replace(/^\s*\(/, '').split(',')[0], consts);
      push(facts, {
        repo: repoId, commit, kind: 'out', subkind: 'kafka', file: rel, first: ln, last: sendEnd,
        name: r.name ?? 'KafkaTemplate.send', resolved: r.resolved, via: r.via,
      });
    }

    if (/\brabbitTemplate\b/i.test(line) && /convertAndSend|send\s*\(/.test(line)) {
      const arg = line.split(/convertAndSend|send/)[1] ?? '';
      const r = resolveArg(arg.replace(/^\s*\(/, '').split(',')[0], consts);
      const r2 = resolveArg(arg.replace(/^\s*\(/, '').split(',')[1], consts);
      const name = r2.resolved ? r2.name : r.resolved ? r.name : 'RabbitTemplate';
      push(facts, { repo: repoId, commit, kind: 'out', subkind: 'mq', file: rel, first: ln, last: ln, name, resolved: r.resolved || r2.resolved });
    }

    if (/\b(?:WebClient|RestTemplate)\b/.test(line)) {
      const lit = STRING_LIT.exec(line)?.[1];
      if (lit && !lit.startsWith('http')) push(facts, { repo: repoId, commit, kind: 'out', subkind: 'rest', file: rel, first: ln, last: ln, name: `GET ${lit}`, method: 'GET', path: lit, resolved: true });
      else if (lit) {
        try {
          const u = new URL(lit);
          push(facts, { repo: repoId, commit, kind: 'out', subkind: 'rest', file: rel, first: ln, last: ln, name: `GET ${u.pathname}`, method: 'GET', path: u.pathname, resolved: true });
        } catch {
          push(facts, { repo: repoId, commit, kind: 'out', subkind: 'rest', file: rel, first: ln, last: ln, name: lit, resolved: false });
        }
      } else push(facts, { repo: repoId, commit, kind: 'out', subkind: 'rest', file: rel, first: ln, last: ln, name: 'HTTP client', resolved: false });
    }

    if (/@Entity\b/.test(line)) push(facts, { repo: repoId, commit, kind: 'store', subkind: 'jpa', file: rel, first: ln, last: ln, name: '@Entity' });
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
    if (redisOp.test(line) || /RedisTemplate/.test(line) && /\.(get|set|delete)\s*\(/.test(line)) {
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

function scanSql(lines, rel, repoId, commit, facts, tableName = null) {
  let table = tableName;
  lines.forEach((line, i) => {
    const ln = i + 1;
    const create = /CREATE TABLE\s+(\w+)/i.exec(line);
    if (create) { table = create[1]; push(facts, { repo: repoId, commit, kind: 'store', subkind: 'db', file: rel, first: ln, last: ln, name: table }); }
    if (/\bNOT NULL\b/i.test(line)) {
      const col = /(\w+)\s+\w+.*NOT NULL/i.exec(line)?.[1];
      push(facts, { repo: repoId, commit, kind: 'rules', subkind: 'sql', file: rel, first: ln, last: ln, name: table && col ? `${table}.${col} NOT NULL` : 'NOT NULL' });
    }
    if (/\bCHECK\s*\(/i.test(line)) {
      const col = /CONSTRAINT\s+(\w+)/i.exec(line)?.[1] ?? 'CHECK';
      push(facts, { repo: repoId, commit, kind: 'rules', subkind: 'sql', file: rel, first: ln, last: ln, name: table ? `${table}.${col}` : col });
    }
    if (/\bCONSTRAINT\b/i.test(line) || /\bFOREIGN KEY\b/i.test(line)) {
      const name = line.match(/CONSTRAINT\s+(\w+)/i)?.[1] ?? 'constraint';
      push(facts, { repo: repoId, commit, kind: 'rules', subkind: 'sql', file: rel, first: ln, last: ln, name: table ? `${table}.${name}` : name });
    }
  });
}

function scanLiquibase(text, rel, repoId, commit, facts) {
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    const ln = i + 1;
    const tbl = /tableName="([^"]+)"/.exec(line);
    if (tbl) push(facts, { repo: repoId, commit, kind: 'store', subkind: 'db', file: rel, first: ln, last: ln, name: tbl[1] });
    if (/<constraints[^>]*primaryKey="true"/.test(line) || /nullable="false"/.test(line)) {
      push(facts, { repo: repoId, commit, kind: 'rules', subkind: 'sql', file: rel, first: ln, last: ln, name: 'liquibase constraint' });
    }
  });
}

function scanPom(text, rel, repoId, commit, facts) {
  const lines = text.split('\n');
  let start = 0;
  let depth = 0;
  for (let i = 0; i < lines.length; i++) {
    const ln = i + 1;
    if (/<dependency>/.test(lines[i])) { start = ln; depth = 1; continue; }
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

function buildRepoStringConsts(root, javaFiles) {
  const map = new Map();
  const meta = new Map();
  for (const rel of javaFiles) {
    const text = fs.readFileSync(path.join(root, rel), 'utf8');
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const m = /static\s+final\s+String\s+(\w+)\s*=\s*"([^"]+)"/.exec(lines[i]);
      if (m) {
        map.set(m[1], m[2]);
        meta.set(m[1], { file: rel, first: i + 1, last: i + 1, commit: null });
      }
    }
  }
  return { map, meta };
}

export function extractSpringFacts(repoId, commit, root) {
  const facts = [];
  const files = walk(root, { skipDirs: [...SKIP] }).filter((f) => /\.(java|xml|sql|json|ya?ml|avsc|gradle|properties)$/i.test(f));
  const javaFiles = files.filter((f) => f.endsWith('.java'));
  const globalConsts = buildRepoStringConsts(root, javaFiles);
  for (const rel of files) {
    const text = fs.readFileSync(path.join(root, rel), 'utf8');
    const lines = text.split('\n');
    if (rel.endsWith('.java')) extractJava(rel, repoId, commit, text, facts, globalConsts);
    if (/db\/migration|\.sql$/i.test(rel)) scanSql(lines, rel, repoId, commit, facts);
    if (/liquibase/i.test(rel) && rel.endsWith('.xml')) scanLiquibase(text, rel, repoId, commit, facts);
    if (rel.endsWith('pom.xml')) scanPom(text, rel, repoId, commit, facts);
    if (/src\/test\/resources\/.*\.json$/i.test(rel)) {
      push(facts, { repo: repoId, commit, kind: 'samples', subkind: 'json', file: rel, first: 1, last: lines.length, name: path.basename(rel) });
    }
    if (rel.endsWith('.avsc') || /\.schema\.json$/i.test(rel)) {
      push(facts, { repo: repoId, commit, kind: 'samples', subkind: 'schema', file: rel, first: 1, last: lines.length, name: path.basename(rel) });
    }
    if (/openapi|swagger/i.test(rel)) {
      lines.forEach((line, i) => {
        if (/example:/i.test(line)) push(facts, { repo: repoId, commit, kind: 'samples', subkind: 'openapi', file: rel, first: i + 1, last: i + 1, name: `${path.basename(rel)}:example` });
      });
    }
  }
  return facts;
}

export { normPath };