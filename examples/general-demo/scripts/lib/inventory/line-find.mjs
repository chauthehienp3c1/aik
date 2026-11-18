/** 1-based line number of first line containing needle (from optional start line, 1-based). */
export function findLineContaining(lines, needle, fromLine = 1) {
  const start = Math.max(0, fromLine - 1);
  for (let i = start; i < lines.length; i++) {
    if (lines[i].includes(needle)) return i + 1;
  }
  return null;
}

/** 1-based line of regex match in a single-line search from fromLine. */
export function findLineMatch(lines, re, fromLine = 1) {
  const start = Math.max(0, fromLine - 1);
  for (let i = start; i < lines.length; i++) {
    re.lastIndex = 0;
    if (re.test(lines[i])) return i + 1;
  }
  return null;
}

function braceDelta(line) {
  let d = 0;
  for (const ch of line) {
    if (ch === '{') d++;
    if (ch === '}') d--;
  }
  return d;
}

/** Find 1-based line of `"itemKey":` inside a JSON object block opened by `"blockKey":`. */
export function findJsonKeyInBlock(lines, blockKey, itemKey, { afterLine = 1 } = {}) {
  const blockRe = new RegExp(`"${blockKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\s*:`);
  const itemRe = new RegExp(`"${itemKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\s*:`);
  let blockStart = -1;
  let depth = 0;
  for (let i = afterLine - 1; i < lines.length; i++) {
    const line = lines[i];
    if (blockStart < 0) {
      if (!blockRe.test(line)) continue;
      blockStart = i;
      const open = line.indexOf('{');
      if (open >= 0) depth = braceDelta(line.slice(open));
      else depth = 1;
      continue;
    }
    if (depth > 0 && itemRe.test(line)) return i + 1;
    depth += braceDelta(line);
    if (depth <= 0) break;
  }
  return findLineContaining(lines, `"${itemKey}"`, afterLine);
}

/** For each <dependency> in pom text, find line of <artifactId>name</artifactId> (1-based). */
export function findPomDependencyLines(text, artifactId) {
  const lines = text.split('\n');
  const hits = [];
  let inDep = false;
  let depStart = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes('<dependency>')) {
      inDep = true;
      depStart = i + 1;
      continue;
    }
    if (inDep && lines[i].includes('</dependency>')) {
      inDep = false;
      continue;
    }
    if (inDep && lines[i].includes(`<artifactId>${artifactId}</artifactId>`)) {
      hits.push({ line: i + 1, blockStart: depStart });
    }
  }
  return hits;
}