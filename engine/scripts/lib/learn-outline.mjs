// Groups flat learn facts into section outlines for /aik-learn service pages.

const REST_IN = (f) => f.kind === 'in' && f.subkind === 'rest';
const REST_OUT = (f) => f.kind === 'out' && f.subkind === 'rest';
const KAFKA_IN = (f) => f.kind === 'in' && f.subkind === 'kafka';
const KAFKA_OUT = (f) => f.kind === 'out' && f.subkind === 'kafka';
const MQ_IN = (f) => f.kind === 'in' && f.subkind === 'mq';
const MQ_OUT = (f) => f.kind === 'out' && f.subkind === 'mq';
const SCHED = (f) => f.kind === 'in' && f.subkind === 'scheduled';
const DB = (f) => f.kind === 'store' && f.subkind === 'db';
const JPA = (f) => f.kind === 'store' && (f.subkind === 'jpa' || f.subkind === 'db');
const SQL_RULE = (f) => f.kind === 'rules' && f.subkind === 'sql';

function loc(f) {
  return { file: f.file, first: f.first, last: f.last, resolved: f.resolved !== false };
}

function packageRoots(facts) {
  const roots = new Set();
  for (const f of facts) {
    if (!f.file?.endsWith('.java')) continue;
    const m = /src\/main\/java\/(.+?)\//.exec(f.file);
    if (m) roots.add(m[1].replace(/\//g, '.'));
  }
  return [...roots].sort();
}

function tableColumns(facts, table) {
  const cols = new Map();
  for (const f of facts.filter(SQL_RULE)) {
    const m = new RegExp(`^${table}\\.([\\w]+)\\s+(.+)$`).exec(f.name);
    if (m) cols.set(m[1], { constraint: m[2], ...loc(f) });
  }
  for (const f of facts.filter(JPA)) {
    if (f.table === table || f.entityTable === table) {
      for (const c of f.columns ?? []) cols.set(c.name, { type: c.type, ...c, ...loc(f) });
    }
  }
  return [...cols.entries()].map(([name, meta]) => ({ name, ...meta }));
}

function buildErDiagramSkeleton(tables, facts) {
  if (!tables.length) return null;
  const lines = ['erDiagram'];
  for (const t of tables) {
    const cols = tableColumns(facts, t.name);
    lines.push(`  ${t.name} {`);
    if (!cols.length) lines.push('    string _open_question "columns not extracted"');
    else {
      for (const c of cols) {
        const type = (c.type ?? 'string').replace(/\s+/g, '_');
        const tag = /PRIMARY KEY/i.test(c.constraint ?? '') ? ' PK' : '';
        lines.push(`    ${type} ${c.name}${tag}`);
      }
    }
    lines.push('  }');
  }
  return lines.join('\n');
}

function suggestFlows(facts) {
  const ins = facts.filter(REST_IN).filter((f) => f.resolved !== false && f.method && f.method !== 'ANY');
  const posts = ins.filter((f) => f.method === 'POST');
  const pick = posts.length ? posts : ins;
  return pick.slice(0, 5).map((f) => ({
    slug: `${f.method ?? 'ANY'}-${(f.path ?? '/').replace(/^\//, '').replace(/[{}*/]/g, '').replace(/\//g, '-') || 'root'}`,
    name: f.name ?? `${f.method} ${f.path}`,
    ...loc(f),
  }));
}

/**
 * @param {string} repoId
 * @param {string} commit
 * @param {object[]} facts
 * @param {{ stack?: string }} [opts]
 */
export function buildLearnOutline(repoId, commit, facts, opts = {}) {
  const stack = opts.stack ?? 'spring';
  const openQuestions = [];

  const entryPoints = facts
    .filter((f) => f.kind === 'structure' && f.subkind === 'entrypoint')
    .map((f) => ({ class: f.className ?? f.name, ...loc(f) }));

  if (!entryPoints.length && stack === 'spring') {
    openQuestions.push({ topic: 'entrypoint', question: `What is the main entry class for ${repoId}? (no @SpringBootApplication found in static scan)` });
  }

  const inboundRest = facts.filter(REST_IN).map((f) => ({
    method: f.method ?? null,
    path: f.path ?? null,
    name: f.name,
    feignTarget: f.feignTarget ?? null,
    resolved: f.resolved !== false,
    ...loc(f),
  }));

  const inboundEvents = [
    ...facts.filter(KAFKA_IN).map((f) => ({ channel: 'kafka', name: f.name, via: f.via, resolved: f.resolved !== false, ...loc(f) })),
    ...facts.filter(MQ_IN).map((f) => ({
      channel: 'mq',
      name: f.name,
      exchange: f.exchange,
      routingKey: f.routingKey,
      resolved: f.resolved !== false,
      ...loc(f),
    })),
  ];

  const outboundRest = facts.filter(REST_OUT).map((f) => ({
    method: f.method,
    path: f.path,
    target: f.feignTarget ?? f.name,
    resolved: f.resolved !== false,
    reason: f.reason,
    ...loc(f),
  }));

  const outboundMessaging = [
    ...facts.filter(KAFKA_OUT).map((f) => ({ channel: 'kafka', name: f.name, resolved: f.resolved !== false, via: f.via, ...loc(f) })),
    ...facts.filter(MQ_OUT).map((f) => ({ channel: 'mq', name: f.name, resolved: f.resolved !== false, ...loc(f) })),
  ];

  const schedulers = facts.filter(SCHED).map((f) => ({
    cron: f.cron ?? null,
    fixedRate: f.fixedRate ?? null,
    fixedDelay: f.fixedDelay ?? null,
    method: f.methodName ?? null,
    resolved: f.resolved !== false,
    ...loc(f),
  }));

  for (const s of schedulers) {
    if (!s.cron && !s.fixedRate && !s.fixedDelay) {
      openQuestions.push({
        topic: 'scheduler',
        question: `What schedule does ${s.method ?? 'the @Scheduled method'} use, and why does it exist?`,
        ...loc(s),
      });
    }
  }

  const tableFacts = facts.filter(DB);
  const tables = [...new Map(tableFacts.map((f) => [f.name, { name: f.name, ...loc(f) }])).values()];

  const repositories = facts
    .filter((f) => f.kind === 'store' && f.subkind === 'jpa' && f.name === 'JpaRepository')
    .map((f) => loc(f));

  const grpcInbound = facts.filter((f) => f.kind === 'in' && f.subkind === 'grpc').map((f) => ({ ...f, ...loc(f) }));

  if (stack !== 'spring' && !facts.length) {
    openQuestions.push({ topic: 'stack', question: `No ${stack} profile extractor ran; document structure from README and inventory only.` });
  }

  for (const f of facts) {
    if (f.resolved === false && f.kind !== 'rules') {
      openQuestions.push({
        topic: f.subkind ?? f.kind,
        question: `Resolve static fact "${f.name}" (${f.kind}/${f.subkind ?? ''})`,
        ...loc(f),
      });
    }
  }

  const clientConfig = facts
    .filter((f) => f.kind === 'out' && f.subkind === 'client-config')
    .map((f) => ({ key: f.name, value: f.value, ...loc(f) }));

  return {
    repo: repoId,
    commit,
    profile: stack,
    purposeAndStructure: {
      entryPoints,
      packages: packageRoots(facts),
      libraries: facts.filter((f) => f.kind === 'libraries').map((f) => ({ name: f.name, ...loc(f) })),
    },
    inbound: {
      rest: inboundRest,
      grpc: grpcInbound,
      events: inboundEvents,
    },
    outbound: {
      rest: outboundRest,
      messaging: outboundMessaging,
      clientConfig,
    },
    schedulers,
    database: {
      tables,
      columnsByTable: Object.fromEntries(tables.map((t) => [t.name, tableColumns(facts, t.name)])),
      repositories,
      erDiagramSkeleton: buildErDiagramSkeleton(tables, facts),
    },
    suggestedFlows: suggestFlows(facts),
    validationRules: facts.filter((f) => f.kind === 'rules' && ['validation', 'auth', 'sql', 'exception', 'enum'].includes(f.subkind)).map((f) => ({ name: f.name, subkind: f.subkind, ...loc(f) })),
    openQuestions,
    factCount: facts.length,
  };
}