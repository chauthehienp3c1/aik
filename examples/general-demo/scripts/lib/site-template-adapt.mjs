// Docusaurus template detection and staging-time adaptation for `aik publish site`.
// The person's template folder is never modified; only the git-ignored working copy changes.
import fs from 'node:fs';
import path from 'node:path';

export const CONFIG_FILES = ['docusaurus.config.js', 'docusaurus.config.cjs', 'docusaurus.config.mjs', 'docusaurus.config.ts'];
export const SIDEBAR_FILES = ['sidebars.js', 'sidebars.cjs', 'sidebars.mjs', 'sidebars.ts'];

/** Top-level keys Docusaurus 3.x validates (see @docusaurus/core server/configValidation.js). */
export const DOCUSAURUS_TOP_LEVEL_KEYS = [
  'title', 'url', 'baseUrl', 'favicon', 'trailingSlash', 'i18n', 'future', 'noIndex',
  'onBrokenLinks', 'onBrokenAnchors', 'onBrokenMarkdownLinks', 'onDuplicateRoutes',
  'tagline', 'organizationName', 'projectName', 'deploymentBranch', 'githubHost', 'githubPort',
  'themeConfig', 'plugins', 'themes', 'presets', 'customFields', 'staticDirectories',
  'headTags', 'scripts', 'stylesheets', 'clientModules', 'ssrTemplate', 'titleDelimiter',
  'baseUrlIssueBanner', 'webpack', 'markdown',
];

export const DOCUSAURUS_MARKDOWN_KEYS = [
  'format', 'parseFrontMatter', 'mermaid', 'preprocessor', 'mdx1Compat', 'remarkRehypeOptions', 'anchors',
];

const findFirst = (dir, names) => {
  const name = names.find((n) => fs.existsSync(path.join(dir, n)));
  return name ? { name, text: fs.readFileSync(path.join(dir, name), 'utf8'), path: path.join(dir, name) } : null;
};

export const configReadsAikSite = (text) => text.includes('aik-site.json');
export const configMarkdownMd = (text) => /format\s*:\s*['"]md['"]/.test(text);
export const configRouteBaseRoot = (text) => /routeBasePath\s*:\s*['"]\/['"]/.test(text);
export const sidebarReadsGenerated = (text) => text.includes('sidebars.generated.json');

/** Docs content folder in the template (preset-classic `docs.path`, default `docs`). */
export function detectDocsPath(configText) {
  const preset = configText.match(/docs\s*:\s*\{([^}]*)\}/s);
  const chunk = preset?.[1] ?? configText;
  const m = chunk.match(/path\s*:\s*['"]([^'"]+)['"]/);
  if (m) return m[1].replace(/^\.\//, '');
  return 'docs';
}

export function hasDocsPlugin(configText) {
  return /preset-classic|['"]classic['"]|plugin-content-docs|@docusaurus\/plugin-content-docs/.test(configText);
}

/**
 * What aik can learn from a template without running Docusaurus. `needsAdaptation` is true when the staging copy must wrap the config
 * so aik's generated pages, sidebar and site settings are used.
 */
export function analyseTemplate(dir) {
  const config = findFirst(dir, CONFIG_FILES);
  const sidebars = findFirst(dir, SIDEBAR_FILES);
  const configText = config?.text ?? '';
  const integrated = Boolean(
    config
    && configReadsAikSite(configText)
    && configMarkdownMd(configText)
    && configRouteBaseRoot(configText)
    && sidebars
    && sidebarReadsGenerated(sidebars.text),
  );
  return {
    config,
    sidebars,
    docsPath: config ? detectDocsPath(configText) : 'docs',
    hasDocsPlugin: config ? hasDocsPlugin(configText) : false,
    needsAdaptation: Boolean(config && !integrated),
    integrated,
  };
}

/** Keep only Docusaurus-allowed top-level keys; anything else is merged into customFields. */
export function sanitizeDocusaurusConfig(user) {
  const raw = user && typeof user === 'object' ? user : {};
  const allowed = new Set(DOCUSAURUS_TOP_LEVEL_KEYS);
  const mdKeys = new Set(DOCUSAURUS_MARKDOWN_KEYS);
  const picked = {};
  const customFields = { ...(raw.customFields ?? {}) };
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'customFields') continue;
    if (allowed.has(key)) picked[key] = value;
    else customFields[key] = value;
  }
  const markdownIn = picked.markdown && typeof picked.markdown === 'object' ? picked.markdown : {};
  let onBrokenMarkdownLinks = picked.onBrokenMarkdownLinks;
  if (markdownIn.hooks?.onBrokenMarkdownLinks && onBrokenMarkdownLinks == null) {
    onBrokenMarkdownLinks = markdownIn.hooks.onBrokenMarkdownLinks;
  }
  const markdown = {};
  for (const key of mdKeys) {
    if (markdownIn[key] !== undefined) markdown[key] = markdownIn[key];
  }
  markdown.format = 'md';
  return {
    picked,
    customFields,
    markdown,
    onBrokenMarkdownLinks: onBrokenMarkdownLinks ?? 'warn',
  };
}

function patchPresetsSource(docsPath, useRequire) {
  const sidebarPath = useRequire
    ? "require.resolve('./.aik/aik-sidebars.cjs')"
    : "path.join(__dirname, '.aik', 'aik-sidebars.cjs')";
  return `  const presets = Array.isArray(user.presets)
    ? user.presets.map((p) => {
        if (!Array.isArray(p) || p[0] !== 'classic') return p;
        const opts = { ...(p[1] ?? {}) };
        const docs = { ...(opts.docs ?? {}) };
        docs.path = docs.path ?? ${JSON.stringify(docsPath)};
        docs.routeBasePath = '/';
        docs.sidebarPath = ${sidebarPath};
        opts.docs = docs;
        return [p[0], opts];
      })
    : user.presets;`;
}

function mergeReturn() {
  const topKeys = JSON.stringify(DOCUSAURUS_TOP_LEVEL_KEYS);
  const mdKeys = JSON.stringify(DOCUSAURUS_MARKDOWN_KEYS);
  return `  const allowed = new Set(${topKeys});
  const mdAllowed = new Set(${mdKeys});
  const raw = typeof user === 'object' && user ? user : {};
  const picked = {};
  const customFields = { ...(raw.customFields ?? {}) };
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'customFields') continue;
    if (allowed.has(key)) picked[key] = value;
    else customFields[key] = value;
  }
  const markdownIn = picked.markdown && typeof picked.markdown === 'object' ? picked.markdown : {};
  let onBrokenMarkdownLinks = picked.onBrokenMarkdownLinks;
  if (markdownIn.hooks?.onBrokenMarkdownLinks && onBrokenMarkdownLinks == null) {
    onBrokenMarkdownLinks = markdownIn.hooks.onBrokenMarkdownLinks;
  }
  const markdown = {};
  for (const key of mdAllowed) {
    if (markdownIn[key] !== undefined) markdown[key] = markdownIn[key];
  }
  markdown.format = 'md';
  const searchEntry = [
    require.resolve('@easyops-cn/docusaurus-search-local'),
    { hashed: true, docsRouteBasePath: '/', language: ['en'] },
  ];
  const hasLocalSearch = (picked.plugins ?? []).some((p) => Array.isArray(p) && String(p[0] ?? '').includes('docusaurus-search-local'));
  const plugins = hasLocalSearch ? picked.plugins : [...(picked.plugins ?? []), searchEntry];
  const navbarItems = Array.isArray(site.navbar) && site.navbar.length
    ? site.navbar
    : (picked.themeConfig?.navbar?.items ?? []);
  return {
    ...picked,
    title: site.title ?? picked.title,
    tagline: site.tagline ?? picked.tagline,
    url: picked.url ?? site.url,
    baseUrl: picked.baseUrl ?? site.baseUrl,
    organizationName: site.organizationName ?? picked.organizationName,
    projectName: site.projectName ?? picked.projectName,
    onBrokenMarkdownLinks: onBrokenMarkdownLinks ?? 'warn',
    markdown,
    presets,
    plugins,
    themeConfig: {
      ...(picked.themeConfig ?? {}),
      navbar: {
        ...(picked.themeConfig?.navbar ?? {}),
        title: site.title ?? picked.themeConfig?.navbar?.title ?? picked.title,
        items: navbarItems,
      },
      footer: {
        style: picked.themeConfig?.footer?.style ?? 'light',
        ...(picked.themeConfig?.footer ?? {}),
        copyright: site.footer,
      },
    },
    customFields: {
      ...customFields,
      aik: {
        workspace: site.workspace,
        team: site.team,
        commit: site.commit,
        generated: site.generated,
      },
    },
  };`;
}

function writeJsWrapper(configPath, userName, docsPath, esm) {
  const body = esm
    ? `import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import base from './${userName}';

const require = createRequire(import.meta.url);
const site = JSON.parse(fs.readFileSync(new URL('./aik-site.json', import.meta.url), 'utf8'));

function merge() {
  const user = typeof base === 'function' ? base() : base;
${patchPresetsSource(docsPath, false)}
${mergeReturn()}
}

export default merge();
`
    : `const fs = require('fs');
const path = require('path');
const base = require('./${userName}');
const site = JSON.parse(fs.readFileSync(path.join(__dirname, 'aik-site.json'), 'utf8'));

function merge() {
  const user = typeof base === 'function' ? base() : base;
${patchPresetsSource(docsPath, true)}
${mergeReturn()}
}

module.exports = merge();
`;
  fs.writeFileSync(configPath, body);
}

function writeTsWrapper(configPath, userName, docsPath) {
  const importBase = userName.replace(/\.ts$/, '');
  fs.writeFileSync(
    configPath,
    `// Generated by aik publish site — wraps your template config for this build only.
import type { Config } from '@docusaurus/types';
import site from './aik-site.json';
import base from './${importBase}';
import path from 'node:path';

function merge(): Config {
  const user = typeof base === 'function' ? (base as () => Config)() : base;
${patchPresetsSource(docsPath, false)}
${mergeReturn()}
}

export default merge();
`,
  );
}

/**
 * After the template is copied into the working folder, merge aik's settings and sidebar when the template is not already integrated.
 * The original config is kept as docusaurus.config.aik-user.* in the working folder only.
 */
export const SEARCH_DEPENDENCY = '@easyops-cn/docusaurus-search-local';
export const SEARCH_VERSION = '0.55.3';

export function hasSearchPlugin(text) {
  return /@easyops-cn\/docusaurus-search-local|docusaurus-search-local|plugin-search-algolia|algolia:\s*\{/i.test(text);
}

function ensureSearchPackageJson(workdir) {
  const pkgPath = path.join(workdir, 'package.json');
  if (!fs.existsSync(pkgPath)) return;
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  if (pkg.dependencies?.[SEARCH_DEPENDENCY]) return;
  pkg.dependencies = { ...pkg.dependencies, [SEARCH_DEPENDENCY]: SEARCH_VERSION };
  fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
}

/**
 * Offline search in the git-ignored workdir only (never the user's template source).
 * Bundled default ships the plugin + dependency; custom templates get search only when missing.
 */
export function ensureOfflineSearch(workdir, analysis) {
  if (!analysis?.config) return { added: false };
  const configPath = path.join(workdir, analysis.config.name);
  let text = fs.readFileSync(configPath, 'utf8');
  let configAdded = false;
  if (!hasSearchPlugin(text) && analysis.integrated) {
    const snippet = `  plugins: [
    [
      require.resolve('@easyops-cn/docusaurus-search-local'),
      { hashed: true, docsRouteBasePath: '/', language: ['en'] },
    ],
  ],
`;
    if (!/^\s*plugins\s*:/m.test(text)) {
      text = text.replace(/(\n\s*presets\s*:)/, `\n${snippet}$1`);
      fs.writeFileSync(configPath, text);
      configAdded = true;
    }
  }
  const pkgPath = path.join(workdir, 'package.json');
  const hadDep = fs.existsSync(pkgPath) && JSON.parse(fs.readFileSync(pkgPath, 'utf8')).dependencies?.[SEARCH_DEPENDENCY];
  if (hasSearchPlugin(text) || analysis.needsAdaptation) ensureSearchPackageJson(workdir);
  const hasDep = fs.existsSync(pkgPath) && JSON.parse(fs.readFileSync(pkgPath, 'utf8')).dependencies?.[SEARCH_DEPENDENCY];
  return { added: configAdded || (!hadDep && Boolean(hasDep)) };
}

export function adaptTemplateInWorkdir(workdir, analysis) {
  if (!analysis.needsAdaptation || !analysis.config) return { adapted: false };
  const ext = path.extname(analysis.config.name);
  const userName = `docusaurus.config.aik-user${ext}`;
  const configPath = path.join(workdir, analysis.config.name);
  const userPath = path.join(workdir, userName);
  if (!fs.existsSync(userPath)) fs.renameSync(configPath, userPath);

  const aikDir = path.join(workdir, '.aik');
  fs.mkdirSync(aikDir, { recursive: true });
  fs.writeFileSync(
    path.join(aikDir, 'aik-sidebars.cjs'),
    "// Generated by aik publish site.\nmodule.exports = require('../sidebars.generated.json');\n",
  );

  if (ext === '.ts') writeTsWrapper(configPath, userName, analysis.docsPath);
  else writeJsWrapper(configPath, userName, analysis.docsPath, ext === '.mjs');
  return { adapted: true, userConfig: userName };
}