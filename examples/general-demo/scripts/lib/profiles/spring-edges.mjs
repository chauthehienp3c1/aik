import { normPath } from './spring-extract.mjs';

function factLoc(f) {
  const o = { repo: f.repo, file: f.file, first: f.first, last: f.last, name: f.name, commit: f.commit };
  if (f.via) o.via = f.via;
  if (f.exchange) o.exchange = f.exchange;
  if (f.routingKey) o.routingKey = f.routingKey;
  if (f.key) o.key = f.key;
  return o;
}

function edgeKey(type, what, from, to, status) {
  return `${type}|${what}|${from?.repo}|${to?.repo ?? ''}|${status}`;
}

/** Channel edge labels: drop spurious quote wrappers around property placeholders. */
export function edgeWhat(name) {
  if (name == null) return name;
  const m = /^"(\$\{[^"]+\})"$/.exec(String(name));
  return m ? m[1] : name;
}

function joinChannel(facts, subkind, edgeType, scopeRepos, mqOpts = {}) {
  const edges = [];
  const seen = new Set();
  const add = (type, what, from, to, status, extra = {}) => {
    const key = edgeKey(type, what, from, to, status) + JSON.stringify(extra.basis ?? '') + JSON.stringify(extra.reason ?? '');
    if (seen.has(key)) return;
    seen.add(key);
    edges.push({ type, what, from, to, status, ...extra });
  };

  const ins = facts.filter((f) => f.kind === 'in' && f.subkind === subkind);
  const outs = facts.filter((f) => f.kind === 'out' && f.subkind === subkind);
  const insByName = new Map();
  const outsByName = new Map();

  for (const f of ins) {
    if (!f.resolved) add(edgeType, edgeWhat(f.name), null, factLoc(f), 'unresolved');
    else (insByName.get(f.name) ?? insByName.set(f.name, []).get(f.name)).push(f);
  }
  for (const f of outs) {
    if (!f.resolved) {
      add(edgeType, f.name ?? f.routingKey ?? 'unresolved', factLoc(f), null, 'unresolved', { reason: f.reason });
      continue;
    }
    const name = f.name ?? f.routingKey;
    (outsByName.get(name) ?? outsByName.set(name, []).get(name)).push(f);
  }

  for (const [name, producers] of outsByName) {
    const listeners = insByName.get(name) ?? [];
    const crossListeners = listeners.filter((l) => producers.some((p) => p.repo !== l.repo));
    const sameRepo = listeners.filter((l) => producers.some((p) => p.repo === l.repo));
    if (crossListeners.length) {
      for (const p of producers) {
        for (const l of crossListeners) {
          if (p.repo !== l.repo) {
            const extra = subkind === 'mq' && p.arity === 2 ? { basis: 'default-exchange routing key equals queue' } : {};
            add(edgeType, name, factLoc(p), factLoc(l), 'matched', extra);
          }
        }
      }
    } else if (!listeners.length) {
      for (const p of producers) add(edgeType, name, factLoc(p), null, 'unmatched');
    } else if (sameRepo.length && !crossListeners.length) {
      /* same-repo producer+listener: not unmatched */
    }
  }

  for (const [name, listeners] of insByName) {
    const producers = outsByName.get(name) ?? [];
    const crossProducers = producers.filter((p) => listeners.some((l) => p.repo !== l.repo));
    if (!crossProducers.length && !producers.length) {
      for (const l of listeners) add(edgeType, name, null, factLoc(l), 'unmatched');
    }
  }

  return edges;
}

function restKey(f) {
  if (f.key) return f.key;
  if (!f.method || f.path == null) return null;
  return `${f.method.toUpperCase()} ${normPath(f.path)}`;
}

function inboundMatchesOutbound(inF, outMethod, outPath) {
  if (inF.path == null || outPath == null || !outMethod) return false;
  if (restKey(inF) === restKey({ method: outMethod, path: outPath })) return true;
  return inF.method === 'ANY' && normPath(inF.path) === normPath(outPath);
}

function joinRest(facts, scopeRepos) {
  const edges = [];
  const seen = new Set();
  const add = (what, from, to, status, extra = {}) => {
    const key = edgeKey('rest', what, from, to, status);
    if (seen.has(key)) return;
    seen.add(key);
    edges.push({ type: 'rest', what, from, to, status, ...extra });
  };

  const ins = facts.filter((f) => f.kind === 'in' && f.subkind === 'rest' && f.path && restKey(f));
  const outs = facts.filter((f) => f.kind === 'out' && f.subkind === 'rest');

  for (const p of outs.filter((f) => !f.resolved || !restKey(f))) {
    add(p.path ?? p.name, factLoc(p), null, 'unresolved');
  }

  for (const p of outs.filter((f) => f.resolved && restKey(f))) {
    const key = restKey(p);
    let candidates = ins.filter((l) => l.repo !== p.repo && (restKey(l) === key || inboundMatchesOutbound(l, p.method, p.path)));
    if (p.feignTarget && scopeRepos.includes(p.feignTarget)) {
      candidates = candidates.filter((l) => l.repo === p.feignTarget);
    }
    if (candidates.length === 1) add(p.path, factLoc(p), factLoc(candidates[0]), 'matched');
    else if (candidates.length > 1) add(p.path, factLoc(p), null, 'ambiguous', { candidates: candidates.map(factLoc) });
    else add(p.path, factLoc(p), null, 'unmatched');
  }

  return edges;
}

function pairKey(a, b) {
  const x = [a.repo, b.repo].sort().join('|');
  return `${x}|${a.name}`;
}

function joinMq(facts) {
  const edges = [];
  const seen = new Set();
  const add = (what, from, to, status, extra = {}) => {
    const key = edgeKey('mq', what, from, to, status) + JSON.stringify(extra.basis ?? '') + JSON.stringify(extra.reason ?? '');
    if (seen.has(key)) return;
    seen.add(key);
    edges.push({ type: 'mq', what, from, to, status, ...extra });
  };

  const ins = facts.filter((f) => f.kind === 'in' && f.subkind === 'mq');
  const outs = facts.filter((f) => f.kind === 'out' && f.subkind === 'mq');
  const insByQueue = new Map();
  const bindingIns = [];

  for (const f of ins) {
    if (!f.resolved) {
      add(f.name, null, factLoc(f), 'unresolved');
      continue;
    }
    if (f.exchange && f.routingKey) bindingIns.push(f);
    (insByQueue.get(f.name) ?? insByQueue.set(f.name, []).get(f.name)).push(f);
  }

  const outsByQueue = new Map();
  for (const p of outs) {
    if (!p.resolved) {
      add(p.routingKey ?? p.name ?? 'unresolved', factLoc(p), null, 'unresolved', { reason: p.reason });
      continue;
    }
    if (p.arity === 3) {
      const what = p.routingKey ?? p.name;
      const matches = bindingIns.filter((l) => l.exchange === p.exchange && l.routingKey === p.routingKey && l.repo !== p.repo);
      if (matches.length >= 1) {
        for (const l of matches) add(what, factLoc(p), factLoc(l), 'matched', { basis: '@QueueBinding exchange and key' });
      } else {
        add(what, factLoc(p), null, 'unresolved', { reason: 'no @QueueBinding listener for exchange and routing key' });
      }
      continue;
    }
    const name = p.routingKey ?? p.name;
    (outsByQueue.get(name) ?? outsByQueue.set(name, []).get(name)).push(p);
  }

  for (const [name, producers] of outsByQueue) {
    const listeners = (insByQueue.get(name) ?? []).filter((l) => producers.some((p) => p.repo !== l.repo));
    const crossListeners = listeners;
    if (crossListeners.length) {
      for (const p of producers) {
        for (const l of crossListeners) {
          if (p.repo !== l.repo) add(name, factLoc(p), factLoc(l), 'matched', { basis: 'default-exchange routing key equals queue' });
        }
      }
    } else if (!listeners.length) {
      for (const p of producers) add(name, factLoc(p), null, 'unmatched');
    }
  }

  for (const [name, listeners] of insByQueue) {
    const producers = outsByQueue.get(name) ?? [];
    const crossProducers = producers.filter((p) => listeners.some((l) => p.repo !== l.repo));
    if (!crossProducers.length && !producers.length) {
      for (const l of listeners) {
        if (l.exchange && l.routingKey) continue;
        add(name, null, factLoc(l), 'unmatched');
      }
    }
  }

  return edges;
}

export function joinEdges(facts, scopeRepos = []) {
  const edges = [
    ...joinChannel(facts, 'kafka', 'kafka', scopeRepos),
    ...joinMq(facts),
    ...joinRest(facts, scopeRepos),
  ];

  const tables = new Map();
  const caches = new Map();
  for (const f of facts) {
    if (f.kind === 'store' && f.subkind === 'db') (tables.get(f.name) ?? tables.set(f.name, []).get(f.name)).push(f);
    if (f.kind === 'store' && f.subkind === 'cache-key' && f.resolved) (caches.get(f.name) ?? caches.set(f.name, []).get(f.name)).push(f);
  }
  const dbSeen = new Set();
  for (const [table, users] of tables) {
    const byRepo = new Map();
    for (const u of users) {
      const prev = byRepo.get(u.repo);
      if (!prev || u.first < prev.first) byRepo.set(u.repo, u);
    }
    const repos = [...byRepo.keys()];
    for (let i = 0; i < repos.length; i++) {
      for (let j = i + 1; j < repos.length; j++) {
        const a = byRepo.get(repos[i]);
        const b = byRepo.get(repos[j]);
        const pk = pairKey(a, b) + table;
        if (dbSeen.has(pk)) continue;
        dbSeen.add(pk);
        edges.push({ type: 'db', what: table, from: factLoc(a), to: factLoc(b), status: 'matched' });
      }
    }
  }
  const cacheSeen = new Set();
  for (const [key, users] of caches) {
    const byRepo = new Map();
    for (const u of users) {
      const prev = byRepo.get(u.repo);
      if (!prev || u.first < prev.first) byRepo.set(u.repo, u);
    }
    const repos = [...byRepo.keys()];
    for (let i = 0; i < repos.length; i++) {
      for (let j = i + 1; j < repos.length; j++) {
        const a = byRepo.get(repos[i]);
        const b = byRepo.get(repos[j]);
        const pk = pairKey(a, b) + key;
        if (cacheSeen.has(pk)) continue;
        cacheSeen.add(pk);
        edges.push({ type: 'cache', what: key, from: factLoc(a), to: factLoc(b), status: 'matched' });
      }
    }
  }
  return edges;
}