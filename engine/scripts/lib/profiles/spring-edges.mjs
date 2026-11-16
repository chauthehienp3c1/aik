import { normPath } from './spring-extract.mjs';

function factLoc(f) {
  return { repo: f.repo, file: f.file, first: f.first, last: f.last, name: f.name, commit: f.commit, via: f.via };
}

function edgeKey(type, what, from, to, status) {
  return `${type}|${what}|${from?.repo}|${from?.file}|${to?.repo ?? ''}|${to?.file ?? ''}|${status}`;
}

function joinChannel(facts, subkind, edgeType, scopeRepos) {
  const edges = [];
  const seen = new Set();
  const add = (type, what, from, to, status, extra = {}) => {
    const key = edgeKey(type, what, from, to, status);
    if (seen.has(key)) return;
    seen.add(key);
    edges.push({ type, what, from, to, status, ...extra });
  };

  const ins = facts.filter((f) => f.kind === 'in' && f.subkind === subkind);
  const outs = facts.filter((f) => f.kind === 'out' && f.subkind === subkind);
  const insByName = new Map();
  const outsByName = new Map();

  for (const f of ins) {
    if (!f.resolved) add(edgeType, f.name, null, factLoc(f), 'unresolved');
    else (insByName.get(f.name) ?? insByName.set(f.name, []).get(f.name)).push(f);
  }
  for (const f of outs) {
    if (!f.resolved) add(edgeType, f.name, factLoc(f), null, 'unresolved');
    else (outsByName.get(f.name) ?? outsByName.set(f.name, []).get(f.name)).push(f);
  }

  for (const [name, producers] of outsByName) {
    const listeners = insByName.get(name) ?? [];
    const crossListeners = listeners.filter((l) => producers.some((p) => p.repo !== l.repo));
    if (crossListeners.length) {
      for (const p of producers) {
        for (const l of crossListeners) {
          if (p.repo !== l.repo) add(edgeType, name, factLoc(p), factLoc(l), 'matched');
        }
      }
    } else if (!listeners.length) {
      for (const p of producers) add(edgeType, name, factLoc(p), null, 'unmatched');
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
  if (!f.method || !f.path) return null;
  return `${f.method.toUpperCase()} ${normPath(f.path)}`;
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

  const ins = facts.filter((f) => f.kind === 'in' && f.subkind === 'rest' && f.method && f.path);
  const outs = facts.filter((f) => f.kind === 'out' && f.subkind === 'rest');

  for (const p of outs.filter((f) => !f.resolved)) {
    add(p.name, factLoc(p), null, 'unresolved');
  }

  for (const p of outs.filter((f) => f.resolved && f.method && f.path)) {
    const key = restKey(p);
    let candidates = ins.filter((l) => l.repo !== p.repo && restKey(l) === key);
    if (p.feignTarget && scopeRepos.includes(p.feignTarget)) {
      candidates = candidates.filter((l) => l.repo === p.feignTarget);
    }
    if (candidates.length === 1) add(p.path, factLoc(p), factLoc(candidates[0]), 'matched');
    else if (candidates.length > 1) add(p.path, factLoc(p), factLoc(candidates[0]), 'ambiguous', { candidates: candidates.map(factLoc) });
    else add(p.path, factLoc(p), null, 'unmatched');
  }

  return edges;
}

export function joinEdges(facts, scopeRepos = []) {
  const edges = [
    ...joinChannel(facts, 'kafka', 'kafka', scopeRepos),
    ...joinChannel(facts, 'mq', 'mq', scopeRepos),
    ...joinRest(facts, scopeRepos),
  ];

  const tables = new Map();
  const caches = new Map();
  for (const f of facts) {
    if (f.kind === 'store' && f.subkind === 'db') (tables.get(f.name) ?? tables.set(f.name, []).get(f.name)).push(f);
    if (f.kind === 'store' && f.subkind === 'cache-key' && f.resolved) (caches.get(f.name) ?? caches.set(f.name, []).get(f.name)).push(f);
  }
  for (const [table, users] of tables) {
    if (users.length < 2) continue;
    for (let i = 0; i < users.length; i++) {
      for (let j = i + 1; j < users.length; j++) {
        if (users[i].repo !== users[j].repo) {
          edges.push({ type: 'db', what: table, from: factLoc(users[i]), to: factLoc(users[j]), status: 'matched' });
        }
      }
    }
  }
  for (const [key, users] of caches) {
    if (users.length < 2) continue;
    for (let i = 0; i < users.length; i++) {
      for (let j = i + 1; j < users.length; j++) {
        if (users[i].repo !== users[j].repo) {
          edges.push({ type: 'cache', what: key, from: factLoc(users[i]), to: factLoc(users[j]), status: 'matched' });
        }
      }
    }
  }
  return edges;
}