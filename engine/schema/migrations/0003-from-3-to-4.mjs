// Schema 3 -> 4: team adapter precedence, discover, KB template, ingest revisions and URL fetch.
// Non-destructive defaults only; no team adapter, kb template or source content is rewritten.
import fs from 'node:fs';
import path from 'node:path';
import { safeJoin } from '../../scripts/lib/fs-safe.mjs';

const BLOCK = `
# Engine 0.13.0 (schema 4). Optional; uncomment to change defaults.
#
# adapters_policy:
#   enforce_team: true          # every team skill/mcp/cli adapter entry is required (beats personal env)
#
# ingest:
#   fetch_urls: false           # aik ingest url needs true; offline export stays the default
`;

export async function migrate({ workspace }) {
  const actions = [];
  const cfgFile = safeJoin(workspace, 'aik.config.yaml');
  const cfg = fs.readFileSync(cfgFile, 'utf8');
  if (!/^#?\s*adapters_policy:/m.test(cfg) && !/^#?\s*ingest:/m.test(cfg)) {
    fs.writeFileSync(cfgFile, cfg.replace(/\n*$/, '\n') + BLOCK);
    actions.push('aik.config.yaml: commented adapters_policy and ingest blocks (defaults unchanged)');
  }

  const gi = safeJoin(workspace, '.gitignore');
  if (fs.existsSync(gi)) {
    let text = fs.readFileSync(gi, 'utf8');
    const lines = ['.aik/discover/', 'sources/history/'];
    const add = lines.filter((l) => !text.split('\n').some((x) => x.trim() === l.trim()));
    if (add.length) {
      text = `${text.replace(/\n*$/, '\n')}${add.join('\n')}\n`;
      fs.writeFileSync(gi, text);
      actions.push(`.gitignore: ${add.join(', ')}`);
    }
  }

  const hist = safeJoin(workspace, 'sources', 'history');
  if (!fs.existsSync(hist)) {
    fs.mkdirSync(hist, { recursive: true });
    fs.writeFileSync(path.join(hist, '.gitkeep'), '');
    actions.push('sources/history/: created (revision snapshots live here, git-tracked)');
  }

  actions.push('adapters:, adapters/, kb template trees and manifest sources: left unchanged');
  return actions;
}