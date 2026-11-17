import fs from 'node:fs';
import path from 'node:path';
import { extractSpringFacts } from '../profiles/spring.mjs';

/** @typedef {{ id: string, detect: (root: string, files: string[]) => boolean, extract: (repoId: string, commit: string, root: string) => object[] }} FrameworkExtractor */

const spring = {
  id: 'spring',
  detect(root, files) {
    const hints = files.filter((f) => /build\.gradle|pom\.xml|settings\.gradle/.test(f));
    for (const rel of hints.slice(0, 6)) {
      try {
        const t = fs.readFileSync(path.join(root, rel), 'utf8');
        if (/org\.springframework|spring-boot/i.test(t)) return true;
      } catch { /* missing */ }
    }
    return files.some((f) => f.endsWith('.java') && /src\/main\/java\//.test(f));
  },
  extract(repoId, commit, root) {
    return extractSpringFacts(repoId, commit, root);
  },
};

/** @type {FrameworkExtractor[]} */
const REGISTRY = [spring];

export function frameworkExtractorsFor(root, files) {
  return REGISTRY.filter((fx) => fx.detect(root, files));
}