// The Flow Explorer: the end-to-end cases of the site, across all services or scoped to one (?service=<id>).
// It reads only sidebars.generated.json, which aik writes: the "Services" categories (customProps.service) and the
// end-to-end case pages under "Across services" (customProps.services lists the services a case touches).
import React, { useMemo } from 'react';
import Layout from '@theme/Layout';
import Link from '@docusaurus/Link';
import { useLocation, useHistory } from '@docusaurus/router';
import useBaseUrl from '@docusaurus/useBaseUrl';
import sidebar from '../../sidebars.generated.json';

const idOf = (item) => (typeof item === 'string' ? item : item.type === 'doc' ? item.id : null);
const labelOf = (item, id) => (typeof item === 'object' && item.label) || id.split('/').pop().replace(/[-_]+/g, ' ');

function collect(items) {
  const services = [];
  const cases = [];
  const walk = (list, inCases) => {
    for (const item of list) {
      if (typeof item === 'object' && item.type === 'category') {
        if (item.customProps?.service) {
          const own = item.items.map((x) => (typeof x === 'object' && x.type === 'doc' && x.label === 'End-to-end cases' ? x.id : null)).find(Boolean);
          services.push({ id: item.customProps.service, label: item.label, domain: item.customProps.domain || '', overview: item.link?.id, cases: own });
          continue;
        }
        walk(item.items || [], inCases || item.label === 'End-to-end cases');
      } else if (inCases) {
        const id = idOf(item);
        if (id) cases.push({ id, label: labelOf(item, id), services: (typeof item === 'object' && item.customProps?.services) || [] });
      }
    }
  };
  walk(items, false);
  return { services, cases };
}

export default function FlowExplorer() {
  const { search } = useLocation();
  const history = useHistory();
  const explorerUrl = useBaseUrl('/flow-explorer');
  const scope = new URLSearchParams(search).get('service');
  const { services, cases } = useMemo(() => collect(sidebar), []);
  const svc = services.find((s) => s.id === scope);
  const shown = svc ? cases.filter((c) => c.services.includes(svc.id)) : cases;
  return (
    <Layout title="Flow Explorer" description="End-to-end cases across services">
      <main className="container margin-vert--lg aik-flow">
        <h1>Flow Explorer</h1>
        <p className="aik-flow__scope">
          {svc ? <>Scoped to <strong>{svc.label}</strong>. <Link to="/flow-explorer">Show all services</Link></> : 'All services.'}
        </p>
        {services.length > 0 && services.length <= 5 && (
          <nav className="aik-flow__services" aria-label="Flow scope">
            <Link className="aik-flow__scope-link" aria-current={svc ? undefined : 'page'} to="/flow-explorer">All services</Link>
            {services.map((s) => (
              <Link key={s.id} className="aik-flow__scope-link" aria-current={svc?.id === s.id ? 'page' : undefined} to={`/flow-explorer?service=${encodeURIComponent(s.id)}`}>{s.label}</Link>
            ))}
          </nav>
        )}
        {services.length > 5 && (
          <p className="aik-flow__services">
            <label htmlFor="aik-flow-scope">Scope </label>
            <select id="aik-flow-scope" value={svc?.id ?? ''} onChange={(e) => history.push(e.target.value ? `${explorerUrl}?service=${encodeURIComponent(e.target.value)}` : explorerUrl)}>
              <option value="">All services</option>
              {[...new Set(services.map((s) => s.domain || 'Other'))].sort().map((d) => (
                <optgroup key={d} label={d}>
                  {services.filter((s) => (s.domain || 'Other') === d).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                </optgroup>
              ))}
            </select>
          </p>
        )}
        {svc && cases.length > shown.length && (
          <p className="aik-flow__left-out" role="note">
            This view leaves out {cases.length - shown.length} of {cases.length} end-to-end cases that do not touch {svc.label}. <Link to="/flow-explorer">See the full flow</Link>
          </p>
        )}
        <h2>End-to-end cases</h2>
        {shown.length ? (
          <ul className="aik-flow__cases">
            {shown.map((c) => (
              <li key={c.id}>
                <Link to={`/${c.id}`}>{c.label}</Link>
                {c.services.length > 0 && <span className="aik-flow__touches"> · {c.services.join(', ')}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p>No end-to-end case {svc ? 'lists this service in its front matter (services:)' : 'is published yet'}.</p>
        )}
        {svc && (svc.cases || svc.overview) && (
          <p>
            {svc.cases && <Link to={`/${svc.cases}`}>{svc.label}: end-to-end cases</Link>}
            {svc.cases && svc.overview && ' · '}
            {svc.overview && <Link to={`/${svc.overview}`}>{svc.label}: overview</Link>}
          </p>
        )}
      </main>
    </Layout>
  );
}
