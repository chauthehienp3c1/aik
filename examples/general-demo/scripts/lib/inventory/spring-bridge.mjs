import { makeItem } from './items.mjs';
import { addItem } from './caps.mjs';
import { lineHasSecret } from './safe-value.mjs';

const KIND_MAP = {
  in: 'http-endpoint',
  out: 'http-client',
  kafka: 'message-queue',
  mq: 'message-queue',
  db: 'datastore',
  cache: 'cache',
  libraries: 'library',
  samples: 'sample',
  rules: 'rule',
};

export function springFactsToInventory(facts, state, items) {
  for (const f of facts) {
    const sub = f.subkind ?? f.kind;
    const kind = KIND_MAP[sub] ?? KIND_MAP[f.kind] ?? `spring-${f.kind}`;
    const name = f.name ?? f.path ?? f.key ?? 'unknown';
    if (lineHasSecret(name)) continue;
    const item = makeItem({
      repo: f.repo,
      commit: f.commit,
      kind,
      name: String(name),
      path: f.file,
      start: f.first ?? f.start ?? 1,
      end: f.last ?? f.end ?? f.first ?? 1,
    });
    if (f.method) item.detail = f.method;
    if (f.resolved === false) item.unresolved = true;
    addItem(state, items, item);
  }
}