// Fetch https content when ingest.fetch_urls is true (no credentials in URL).
import { createHash } from 'node:crypto';
import { findSecrets } from '../lib/adapters.mjs';
import { personalDataKinds } from '../lib/personal-data.mjs';

function hasCredentials(url) {
  try {
    const u = new URL(url);
    return Boolean(u.username || u.password);
  } catch { return true; }
}

function scanText(text) {
  const hits = [];
  for (const { at, why } of findSecrets(text, 'body')) hits.push({ what: why, personal: false });
  for (const line of text.split('\n')) {
    for (const what of personalDataKinds(line)) hits.push({ what, personal: true });
  }
  return hits;
}

export async function ingest({ input: url, guard }) {
  if (!/^https:\/\//i.test(url)) throw new Error('url ingest accepts only https:// URLs');
  if (hasCredentials(url)) throw new Error('credentialed URLs are refused: export the page and use aik ingest folder');
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`fetch failed: HTTP ${res.status}`);
  const text = await res.text();
  if (guard) guard(text);
  if (scanText(text).length) throw new Error('fetched content matched secret or personal-data patterns; refused');
  const contentHash = createHash('sha256').update(text).digest('hex');
  const etag = res.headers.get('etag') ?? undefined;
  const lastMod = res.headers.get('last-modified') ?? undefined;
  return {
    markdown: `# Fetched page\n\n${text.replace(/\r\n?/g, '\n')}`,
    metadata: {
      location: url,
      contentHash,
      modified: lastMod ? lastMod.slice(0, 10) : undefined,
      source_url: url,
      etag,
      last_modified: lastMod ?? undefined,
    },
    notes: [],
  };
}