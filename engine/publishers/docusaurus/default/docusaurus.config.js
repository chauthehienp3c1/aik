// The default aik template. It reads the one settings file aik generates (aik-site.json) and nothing else from aik.
// Pages are plain Markdown (markdown.format "md", not MDX), so "{", "<" and footnotes in a knowledge-base page cannot break the build.
const fs = require('fs');
const path = require('path');

const site = JSON.parse(fs.readFileSync(path.join(__dirname, 'aik-site.json'), 'utf8'));

module.exports = {
  title: site.title,
  favicon: 'img/favicon.svg',
  tagline: site.tagline,
  url: site.url,
  baseUrl: site.baseUrl,
  organizationName: site.organizationName,
  projectName: site.projectName,
  trailingSlash: false,
  onBrokenLinks: 'warn',
  markdown: {
    format: 'md',
    mermaid: true,
    hooks: { onBrokenMarkdownLinks: 'warn' },
  },
  themes: ['@docusaurus/theme-mermaid'],
  // hover and focus preview for the source markers (see the file's header)
  clientModules: [require.resolve('./src/client/aik-sources.js'), require.resolve('./src/client/aik-steps.js')],
  plugins: [
    [
      require.resolve('@easyops-cn/docusaurus-search-local'),
      { hashed: true, docsRouteBasePath: '/', language: ['en'] },
    ],
  ],
  presets: [
    [
      'classic',
      {
        docs: { routeBasePath: '/', sidebarPath: require.resolve('./sidebars.js') },
        blog: false,
        theme: { customCss: [require.resolve('./src/css/custom.css')] },
      },
    ],
  ],
  themeConfig: {
    navbar: {
      title: site.title,
      logo: { alt: 'aik', src: 'img/logo.svg' },
      // the standard onboarding top menu: Docs and the Flow Explorer, nothing else. site.navbar stays in aik-site.json for
      // templates that want aik's page links; this one keeps the top menu to two items and puts every page in the left menu.
      // The Flow Explorer link is scoped to the service being read by src/client/aik-flow-scope.js.
      items: [
        { type: 'docSidebar', sidebarId: 'main', label: 'Docs', position: 'left' },
        { to: '/flow-explorer', label: 'Flow Explorer', position: 'left', className: 'aik-flow-nav' },
      ],
    },
    footer: { style: 'light', copyright: site.footer },
    docs: { sidebar: { hideable: true } },
    colorMode: { respectPrefersColorScheme: true },
    mermaid: { theme: { light: 'neutral', dark: 'dark' } },
  },
};
