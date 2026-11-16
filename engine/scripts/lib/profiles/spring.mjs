// Spring (Java) anchor patterns for learn.mjs facts — regex only, no classpath analysis.
import fs from 'node:fs';
import path from 'node:path';
import { walk } from '../fs-safe.mjs';

const SKIP = new Set(['.git', 'target', 'build', 'node_modules', '.gradle', 'out', 'bin']);

function push(facts, base) {
  facts.push({ ...base, kind: base.kind, subkind: base.subkind ?? base.kind, file: base.file, first: base.first, last: base.last ?? base.first, name: base.name, resolved: base.resolved !== false });
}

function stringLiteral(s) {
  const m = /"([^"$\\]+)"/.exec(s);
  return m ? m[1] : null;
}

function scanJavaLine(line, rel, ln, repoId, commit, facts) {
  const add = (kind, subkind, name, extra = {}) => push(facts, { repo: repoId, commit, kind, subkind, file: rel, first: ln, last: ln, name, ...extra });

  if (/@RestController\b/.test(line)) add('in', 'rest', '@RestController');
  if (/@KafkaListener\b/.test(line)) {
    const lit = line.match(/topics\s*=\s*"([^"]+)"/)?.[1] ?? line.match(/topics\s*=\s*\{[^}]*"([^"]+)"/)?.[1];
    add('in', 'kafka', lit ?? '@KafkaListener', { resolved: Boolean(lit) });
  }
  if (/@RabbitListener\b/.test(line)) {
    const lit = line.match(/queues\s*=\s*"([^"]+)"/)?.[1] ?? line.match(/queues\s*=\s*\{[^}]*"([^"]+)"/)?.[1];
    add('in', 'mq', lit ?? '@RabbitListener', { resolved: Boolean(lit) });
  }
  if (/@Scheduled\b/.test(line)) add('in', 'scheduled', '@Scheduled');

  if (/\bkafkaTemplate\b/i.test(line) && /\.send\s*\(/.test(line)) {
    const after = line.split('.send')[1] ?? '';
    const lit = stringLiteral(after);
    const sym = /^\s*\(\s*([A-Za-z_][\w.]*)/.exec(after)?.[1];
    add('out', 'kafka', lit ?? sym ?? 'KafkaTemplate.send', { resolved: Boolean(lit) });
  }
  if (/@FeignClient\b/.test(line)) {
    const name = line.match(/name\s*=\s*"([^"]+)"/)?.[1] ?? line.match(/value\s*=\s*"([^"]+)"/)?.[1] ?? '@FeignClient';
    add('out', 'rest', name);
  }
  if (/@(?:Post|Get|Put|Delete|Patch)Mapping\s*\(/.test(line) && /interface\s+\w+Client/.test(line) === false && /FeignClient/.test(line) === false) {
    /* client interfaces handled via FeignClient block */
  }
  if (/\b(?:WebClient|RestTemplate)\b/.test(line) && /(get|post|put|delete|patch|exchange)\s*\(/.test(line)) {
    const lit = stringLiteral(line);
    add('out', 'rest', lit ?? 'HTTP client call', { resolved: Boolean(lit) });
  }
  if (/@FeignClient[\s\S]*/.test(line) === false) {
    const feignMap = line.match(/@(Get|Post|Put|Delete|Patch)Mapping\s*\(\s*"([^"]+)"/);
    if (feignMap && /Client\b/.test(line)) add('out', 'rest', `${feignMap[1]} ${feignMap[2]}`);
  }

  if (/@Entity\b/.test(line)) add('store', 'jpa', '@Entity');
  const table = /@Table\s*\(\s*name\s*=\s*"([^"]+)"/.exec(line);
  if (table) add('store', 'db', table[1]);
  if (/extends\s+JpaRepository\b/.test(line) || /JpaRepository</.test(line)) add('store', 'jpa', 'JpaRepository');
  if (/RedisTemplate/.test(line)) add('store', 'cache', 'RedisTemplate');
  if (/@Cacheable\b/.test(line)) {
    const lit = line.match(/value\s*=\s*"([^"]+)"/)?.[1] ?? '@Cacheable';
    add('store', 'cache', lit);
  }

  if (/jakarta\.validation|javax\.validation|@(NotNull|NotBlank|NotEmpty|Size|Min|Max|Pattern|Valid)\b/.test(line)) {
    const ann = line.match(/@([A-Za-z]+)\b/)?.[1] ?? 'validation';
    add('rules', 'validation', ann);
  }
  if (/\benum\s+(\w+)/.test(line)) add('rules', 'enum', line.match(/\benum\s+(\w+)/)[1]);
  if (/class\s+(\w+Exception)\b/.test(line)) add('rules', 'exception', line.match(/class\s+(\w+Exception)\b/)[1]);
  if (/@PreAuthorize\b/.test(line)) add('rules', 'auth', '@PreAuthorize');
  if (/@RabbitTemplate\b/.test(line) || /RabbitTemplate/.test(line) && /convertAndSend|send\s*\(/.test(line)) {
    const lit = stringLiteral(line);
    add('out', 'mq', lit ?? 'RabbitTemplate', { resolved: Boolean(lit) });
  }
}

function scanSqlLine(line, rel, ln, repoId, commit, facts) {
  if (/\bCONSTRAINT\b/i.test(line) || /\bUNIQUE\b/i.test(line) || /\bFOREIGN KEY\b/i.test(line)) {
    const name = line.match(/CONSTRAINT\s+(\w+)/i)?.[1] ?? 'SQL constraint';
    push(facts, { repo: repoId, commit, kind: 'rules', subkind: 'sql', file: rel, first: ln, last: ln, name });
  }
  if (/CREATE TABLE\s+(\w+)/i.test(line)) {
    push(facts, { repo: repoId, commit, kind: 'store', subkind: 'db', file: rel, first: ln, last: ln, name: line.match(/CREATE TABLE\s+(\w+)/i)[1] });
  }
}

function scanPom(rel, repoId, commit, facts) {
  push(facts, { repo: repoId, commit, kind: 'libraries', subkind: 'maven', file: rel, first: 1, last: 1, name: 'pom.xml' });
}

function scanGradle(rel, repoId, commit, facts) {
  push(facts, { repo: repoId, commit, kind: 'libraries', subkind: 'gradle', file: rel, first: 1, last: 1, name: path.basename(rel) });
}

function scanRedisLiteral(line, rel, ln, repoId, commit, facts) {
  const m = line.match(/["'](order:[\w.-]+)["']/);
  if (m) push(facts, { repo: repoId, commit, kind: 'store', subkind: 'cache-key', file: rel, first: ln, last: ln, name: m[1] });
}

export function extractSpringFacts(repoId, commit, root) {
  const facts = [];
  const files = walk(root, { skipDirs: [...SKIP] }).filter((f) => /\.(java|xml|sql|json|ya?ml|gradle|properties)$/i.test(f));
  for (const rel of files) {
    const text = fs.readFileSync(path.join(root, rel), 'utf8');
    const lines = text.split('\n');
    if (rel.endsWith('pom.xml')) scanPom(rel, repoId, commit, facts);
    if (rel.endsWith('build.gradle') || rel.endsWith('build.gradle.kts')) scanGradle(rel, repoId, commit, facts);
    const isFlyway = /db\/migration|flyway/i.test(rel) && rel.endsWith('.sql');
    const isLiquibase = /liquibase/i.test(rel);
    const feignFile = rel.endsWith('.java') && /@FeignClient\b/.test(text);
    const restFile = rel.endsWith('.java') && /@RestController\b/.test(text);
    lines.forEach((line, i) => {
      const ln = i + 1;
      if (rel.endsWith('.java')) scanJavaLine(line, rel, ln, repoId, commit, facts);
      if (isFlyway || isLiquibase || rel.endsWith('.sql')) scanSqlLine(line, rel, ln, repoId, commit, facts);
      if (rel.endsWith('.java') || rel.endsWith('.properties')) scanRedisLiteral(line, rel, ln, repoId, commit, facts);
      const map = line.match(/@(Get|Post|Put|Delete|Patch)Mapping\s*\(\s*"([^"]+)"/);
      if (map) {
        const name = `${map[1]} ${map[2]}`;
        if (feignFile) push(facts, { repo: repoId, commit, kind: 'out', subkind: 'rest', file: rel, first: ln, last: ln, name, resolved: true });
        else if (restFile) push(facts, { repo: repoId, commit, kind: 'in', subkind: 'rest', file: rel, first: ln, last: ln, name, resolved: true });
      }
      if (/src\/test\/resources\/.*\.json$/i.test(rel) && ln === 1) {
        push(facts, { repo: repoId, commit, kind: 'samples', subkind: 'json', file: rel, first: 1, last: lines.length, name: path.basename(rel) });
      }
    });
    if (/openapi|swagger/i.test(rel)) {
      const ex = lines.findIndex((l) => /example:/i.test(l));
      if (ex >= 0) push(facts, { repo: repoId, commit, kind: 'samples', subkind: 'openapi', file: rel, first: ex + 1, last: ex + 1, name: rel });
    }
  }
  return facts;
}

/** Collect kafka/rest/cache/db join keys from facts for edge building. */
export function indexFacts(facts) {
  const idx = { kafkaIn: new Map(), kafkaOut: new Map(), restIn: new Map(), restOut: new Map(), tables: new Map(), cacheKeys: new Map() };
  for (const f of facts) {
    if (f.kind === 'in' && f.subkind === 'kafka' && f.resolved) (idx.kafkaIn.get(f.name) ?? idx.kafkaIn.set(f.name, []).get(f.name)).push(f);
    if (f.kind === 'out' && f.subkind === 'kafka') (idx.kafkaOut.get(f.name) ?? idx.kafkaOut.set(f.name, []).get(f.name)).push(f);
    if (f.kind === 'in' && f.subkind === 'rest') (idx.restIn.get(f.name) ?? idx.restIn.set(f.name, []).get(f.name)).push(f);
    if (f.kind === 'out' && f.subkind === 'rest') (idx.restOut.get(f.name) ?? idx.restOut.set(f.name, []).get(f.name)).push(f);
    if (f.kind === 'store' && f.subkind === 'db') (idx.tables.get(f.name) ?? idx.tables.set(f.name, []).get(f.name)).push(f);
    if (f.kind === 'store' && f.subkind === 'cache-key') (idx.cacheKeys.get(f.name) ?? idx.cacheKeys.set(f.name, []).get(f.name)).push(f);
  }
  return idx;
}

function factLoc(f) {
  return { repo: f.repo, file: f.file, first: f.first, last: f.last, name: f.name, commit: f.commit };
}

export function joinEdges(facts) {
  const idx = indexFacts(facts);
  const edges = [];
  const seen = new Set();
  const add = (type, what, from, to, status) => {
    const key = `${type}|${what}|${from?.repo}|${to?.repo}|${status}`;
    if (seen.has(key)) return;
    seen.add(key);
    edges.push({ type, what, from, to, status });
  };

  for (const [topic, producers] of idx.kafkaOut) {
    if (!producers.some((p) => p.resolved)) continue;
    const listeners = idx.kafkaIn.get(topic) ?? [];
    for (const p of producers.filter((x) => x.resolved)) {
      if (listeners.length) {
        for (const l of listeners) {
          if (p.repo !== l.repo) add('kafka', topic, factLoc(p), factLoc(l), 'matched');
        }
      } else add('kafka', topic, factLoc(p), null, 'unmatched');
    }
  }

  for (const p of facts.filter((f) => f.kind === 'out' && f.subkind === 'kafka' && f.resolved === false)) {
    add('kafka', p.name, factLoc(p), null, 'unresolved');
  }

  const normPath = (s) => s.replace(/^(POST|GET|PUT|DELETE|PATCH)\s+/i, '').replace(/^\//, '').trim().toLowerCase();
  for (const p of facts.filter((f) => f.kind === 'out' && f.subkind === 'rest' && /^(POST|GET|PUT|DELETE|PATCH)\s+\//i.test(f.name))) {
    const pathPart = p.name.match(/(?:POST|GET|PUT|DELETE|PATCH)\s+(\S+)/i)?.[1] ?? p.name;
    const pathNorm = normPath(pathPart);
    const hit = [...idx.restIn.values()].flat().find((l) => {
      if (!/^(POST|GET|PUT|DELETE|PATCH)\s+\//i.test(l.name)) return false;
      const inPath = normPath(l.name);
      return inPath === pathNorm || inPath.endsWith(pathNorm) || pathNorm.endsWith(inPath);
    });
    if (hit && p.repo !== hit.repo) add('rest', `/${pathNorm}`, factLoc(p), factLoc(hit), 'matched');
  }

  for (const [table, users] of idx.tables) {
    if (users.length < 2) continue;
    for (let i = 0; i < users.length; i++) {
      for (let j = i + 1; j < users.length; j++) {
        if (users[i].repo !== users[j].repo) add('db', table, factLoc(users[i]), factLoc(users[j]), 'matched');
      }
    }
  }

  for (const [key, users] of idx.cacheKeys) {
    if (users.length < 2) continue;
    for (let i = 0; i < users.length; i++) {
      for (let j = i + 1; j < users.length; j++) {
        if (users[i].repo !== users[j].repo) add('cache', key, factLoc(users[i]), factLoc(users[j]), 'matched');
      }
    }
  }

  return edges;
}