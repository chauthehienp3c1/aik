import { lineHasSecret } from './safe-value.mjs';

/**
 * @param {{ repo: string, commit: string, kind: string, name: string, path: string, start: number, end?: number, detail?: string }} p
 */
export function makeItem(p) {
  const end = p.end ?? p.start;
  const item = {
    kind: p.kind,
    name: String(p.name),
    repo: p.repo,
    commit: p.commit,
    path: p.path.replace(/\\/g, '/'),
    start: p.start,
    end,
  };
  if (p.detail && !lineHasSecret(p.detail)) item.detail = p.detail;
  return item;
}

export function itemKey(item) {
  return `${item.kind}|${item.path}|${item.start}|${item.end}|${item.name}`;
}