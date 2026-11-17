import { safeScalar, safePlaceholderDefault, lineHasSecret } from './safe-value.mjs';
import { isMessageQueueDestinationKey } from './message-queue.mjs';

function yamlKeyPath(parts) {
  return parts.filter(Boolean).join('.');
}

/**
 * Line-oriented YAML config extractor: scalars, list items, env placeholders.
 * Spring Cloud Gateway routes become gateway-route items (one block each).
 */
export function extractYamlConfig(lines, rel, repoId, commit, state, items, push) {
  const stack = [];
  const routes = [];
  let inRoutes = false;
  let routeDepth = -1;
  let routeStart = 0;
  let currentRoute = null;

  const flushRoute = (endLine) => {
    if (!currentRoute?.id) return;
    const parts = [];
    if (currentRoute.id) parts.push(`id=${currentRoute.id}`);
    if (currentRoute.uri) parts.push(`uri=${currentRoute.uri}`);
    if (currentRoute.predicates?.length) parts.push(`predicates=${currentRoute.predicates.join(';')}`);
    if (currentRoute.filters?.length) parts.push(`filters=${currentRoute.filters.join(';')}`);
    const detail = parts.join(' ');
    if (lineHasSecret(detail)) return;
    push(state, items, {
      repo: repoId, commit, kind: 'gateway-route', name: currentRoute.id, path: rel,
      start: routeStart + 1, end: endLine + 1, detail,
    });
    currentRoute = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const indent = (line.match(/^(\s*)/)?.[1] ?? '').length;
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();

    const listId = /^(\s*)-\s+id:\s*(.+)$/.exec(line);
    if (listId && (inRoutes || /gateway/i.test(yamlKeyPath(stack.map((s) => s.key))))) {
      flushRoute(i - 1);
      routeStart = i;
      currentRoute = { id: listId[2].replace(/^["']|["']$/g, '').trim(), predicates: [], filters: [] };
      continue;
    }

    const listScalar = /^(\s*)-\s+(.+)$/.exec(line);
    if (listScalar && !/^id:/.test(listScalar[2].trim())) {
      const content = listScalar[2].trim();
      const listKm = /^([\w.-]+):\s*(.*)$/.exec(content);
      if (listKm) {
        const parentParts = [...stack.map((s) => s.key), `[${stack.length}]`];
        const key = listKm[1];
        const rest = listKm[2].trim();
        const fullKey = yamlKeyPath([...parentParts, key]);
        if (rest && !rest.startsWith('|') && !rest.startsWith('>')) {
          const val = safeScalar(fullKey, rest.replace(/^["']|["']$/g, ''));
          if (val != null) push(state, items, { repo: repoId, commit, kind: 'config-key', name: fullKey, path: rel, start: i + 1, end: i + 1, detail: val });
          else push(state, items, { repo: repoId, commit, kind: 'config-key', name: fullKey, path: rel, start: i + 1, end: i + 1 });
        }
        if (currentRoute) {
          if (key === 'Path' || key === 'Method') currentRoute.predicates.push(`${key}=${rest}`);
          else if (key === 'StripPrefix' || key === 'RewritePath') currentRoute.filters.push(`${key}=${rest}`);
        }
      } else if (currentRoute && /^Path=/.test(content)) {
        currentRoute.predicates.push(content);
      }
    }

    const km = /^(\s*)([\w.-]+):\s*(.*)$/.exec(line);
    if (km) {
      const key = km[2];
      const rest = km[3].trim();
      if (key === 'routes' && !rest) {
        inRoutes = true;
        routeDepth = indent;
        continue;
      }
      if (inRoutes && indent <= routeDepth && key !== 'routes') inRoutes = false;
      const parts = [...stack.map((s) => s.key), key];
      const fullKey = yamlKeyPath(parts);
      if (rest && !rest.startsWith('|') && !rest.startsWith('>')) {
        const val = safeScalar(fullKey, rest.replace(/^["']|["']$/g, ''));
        if (val != null) push(state, items, { repo: repoId, commit, kind: 'config-key', name: fullKey, path: rel, start: i + 1, end: i + 1, detail: val });
        else push(state, items, { repo: repoId, commit, kind: 'config-key', name: fullKey, path: rel, start: i + 1, end: i + 1 });
        if (isMessageQueueDestinationKey(fullKey, rest.replace(/^["']|["']$/g, ''))) {
          const v = safeScalar(fullKey, rest);
          if (v) push(state, items, { repo: repoId, commit, kind: 'message-queue', name: fullKey, path: rel, start: i + 1, end: i + 1, detail: v });
        }
      } else if (!rest) {
        push(state, items, { repo: repoId, commit, kind: 'config-key', name: fullKey, path: rel, start: i + 1, end: i + 1 });
      }
      stack.push({ indent, key });
      scanPlaceholders(line, i, rel, repoId, commit, state, items, push, stack);
      continue;
    }

    const listUri = /^(\s*)-\s+uri:\s*(.+)$/.exec(line);
    if (listUri && currentRoute) {
      currentRoute.uri = safeScalar('uri', listUri[2].trim()) ?? '(redacted)';
      continue;
    }
    const uriLine = /^(\s*)uri:\s*(.+)$/.exec(line);
    if (uriLine && currentRoute && indent > routeStart) {
      currentRoute.uri = safeScalar('uri', uriLine[2].trim()) ?? '(redacted)';
    }

    scanPlaceholders(line, i, rel, repoId, commit, state, items, push, stack);
  }
  flushRoute(lines.length - 1);
  return routes;
}

function scanPlaceholders(line, lineIdx, rel, repoId, commit, state, items, push, stack) {
  const keyCtx = yamlKeyPath(stack.map((s) => s.key));
  const ph = /\$\{([A-Z_][A-Z0-9_]*)(?::([^}]*))?\}/g;
  for (const m of line.matchAll(ph)) {
    const varName = m[1];
    const def = m[2];
    const detail = def != null ? safePlaceholderDefault(varName, def, keyCtx) : null;
    const item = {
      repo: repoId, commit, kind: 'env-placeholder', name: varName, path: rel, start: lineIdx + 1, end: lineIdx + 1,
    };
    if (detail != null) item.detail = detail;
    push(state, items, item);
  }
}

export function extractPropertiesConfig(lines, rel, repoId, commit, state, items, push) {
  for (let i = 0; i < lines.length; i++) {
    const m = /^([\w.-]+)\s*=\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    const key = m[1];
    const raw = m[2].trim();
    const val = safeScalar(key, raw);
    if (val != null) push(state, items, { repo: repoId, commit, kind: 'config-key', name: key, path: rel, start: i + 1, end: i + 1, detail: val });
    else push(state, items, { repo: repoId, commit, kind: 'config-key', name: key, path: rel, start: i + 1, end: i + 1 });
    if (isMessageQueueDestinationKey(key, raw)) {
      const v = safeScalar(key, raw);
      if (v) push(state, items, { repo: repoId, commit, kind: 'message-queue', name: key, path: rel, start: i + 1, end: i + 1, detail: v });
    }
    const ph = /\$\{([A-Z_][A-Z0-9_]*)(?::([^}]*))?\}/g;
    for (const pm of lines[i].matchAll(ph)) {
      const detail = pm[2] != null ? safePlaceholderDefault(pm[1], pm[2], key) : null;
      const item = { repo: repoId, commit, kind: 'env-placeholder', name: pm[1], path: rel, start: i + 1, end: i + 1 };
      if (detail != null) item.detail = detail;
      push(state, items, item);
    }
  }
}