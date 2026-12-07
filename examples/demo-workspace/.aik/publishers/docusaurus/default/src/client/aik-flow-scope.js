// Scopes the navbar's Flow Explorer link to the service being read: on any page under /services/<id>/ the link goes to
// /flow-explorer?service=<id> and names the service; anywhere else it goes to the explorer of all services.
// No dependencies; without it the link still opens the explorer of all services.
import siteConfig from '@generated/docusaurus.config';

const base = (siteConfig.baseUrl || '/').replace(/\/$/, '');

function serviceOf(pathname) {
  const rest = pathname.startsWith(base) ? pathname.slice(base.length) : pathname;
  const m = /^\/services\/([^/]+)/.exec(rest);
  if (m) return decodeURIComponent(m[1]);
  if (/^\/flow-explorer\/?$/.test(rest)) return new URLSearchParams(window.location.search).get('service');
  return null;
}

function scope() {
  const service = serviceOf(window.location.pathname);
  const href = `${base}/flow-explorer${service ? `?service=${encodeURIComponent(service)}` : ''}`;
  for (const a of document.querySelectorAll('a.aik-flow-nav')) {
    a.setAttribute('href', href);
    a.dataset.scope = service || 'all services';
  }
}

if (typeof window !== 'undefined') {
  // the link's React handler navigates to its own `to`; follow the scoped href instead
  document.addEventListener('click', (e) => {
    const a = e.target instanceof Element ? e.target.closest('a.aik-flow-nav') : null;
    if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    window.location.assign(a.getAttribute('href'));
  }, true);
}

export function onRouteDidUpdate() {
  scope();
}

// "Copied" for screen readers: Docusaurus's copy button changes only its icon, so announce it in one polite live region.
if (typeof window !== 'undefined') {
  document.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest(".theme-code-block button[class*='copyButton']") : null;
    if (!b) return;
    let live = document.getElementById('aik-live');
    if (!live) {
      live = document.createElement('div');
      live.id = 'aik-live';
      live.className = 'aik-live';
      live.setAttribute('aria-live', 'polite');
      live.setAttribute('role', 'status');
      document.body.appendChild(live);
    }
    live.textContent = '';
    setTimeout(() => { live.textContent = 'Copied'; }, 50);
  });
}
