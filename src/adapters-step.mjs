// The adapter step of `atlas init`: offer to USE what is already on this machine, and to set up a built-in connector only
// when a person says yes to that one connector. Everything here goes through the gate in connectors.mjs; this file adds no
// way around it:
//   - the default answer to every question is no, and so is anything that is not clearly yes (including "a" or "all");
//   - a connector is asked about one at a time, with everything it will do shown first;
//   - without a terminal nothing is asked, so nothing is set up, unless the type is named in --yes-install;
//   - ATLAS_INSTALL_POLICY=never removes the questions and refuses --yes-install;
//   - nothing is written for an answer of no, so the config keeps only choices that differ from the default (manual).
import { detectAvailable, ADAPTER_KEYS } from '../engine/scripts/lib/adapters.mjs';
import { setAdapter } from '../engine/scripts/adapters.mjs';
import {
  CONNECTORS, connectorById, connectorsFor, confirmConnector, parseAnswer, askLine, canPrompt, installPolicyNever, POLICY_MESSAGE,
} from '../engine/scripts/lib/connectors.mjs';

const ORDER = ['confluence', 'onedrive', 'rally', 'transcript', 'github-pr'];
export const CONNECTOR_KEYS = [...new Set(CONNECTORS.map((c) => c.key))];

/** `--yes-install confluence` or `--yes-install confluence=mcp-atlassian` -> { key, id }. Throws on anything else ("all" included). */
export function parseYesInstall(text) {
  const [key, id, ...extra] = String(text).split('=');
  if (extra.length || !CONNECTOR_KEYS.includes(key)) throw new Error(`--yes-install names one source type that has a built-in connector (${CONNECTOR_KEYS.join(', ')}), optionally as <type>=<connector id>. There is no "all": each connector is confirmed on its own.`);
  const c = id === undefined ? connectorsFor(key).find((x) => x.preferred) : connectorById(id);
  if (!c || c.key !== key) throw new Error(`"${id}" is not a built-in connector for ${key} (${connectorsFor(key).map((x) => x.id).join(', ')})`);
  return { key, id: c.id };
}

/** Check the init flags before anything is created. Returns the parsed --yes-install list. */
export function checkAdapterFlags({ adapters, yesInstall = [] }, env = process.env) {
  if (adapters !== undefined && adapters !== 'manual' && adapters !== 'detect') throw new Error('--adapters is manual (bring sources in by hand; the default) or detect (use what is already on this machine, install nothing)');
  const wanted = yesInstall.map(parseYesInstall);
  if (new Set(wanted.map((w) => w.key)).size !== wanted.length) throw new Error('--yes-install names the same source type twice');
  if (wanted.length && adapters === 'manual') throw new Error('--adapters manual and --yes-install contradict each other');
  if (wanted.length && installPolicyNever(env)) throw new Error(POLICY_MESSAGE);
  return wanted;
}

/**
 * @param {string} ws the new workspace
 * @param {{mode?: 'manual'|'detect', yesInstall?: {key:string,id:string}[], ask?: Function, out?: Function, env?: object, interactive?: boolean}} opts
 * @returns {Promise<{ chosen: {key:string, how:string}[] }>}
 */
export async function runAdapterStep(ws, { mode, yesInstall = [], ask = askLine, out = console.log, env = process.env, interactive = canPrompt() } = {}) {
  const chosen = [];
  const asking = mode === undefined && interactive;
  if (mode === 'manual' || (!asking && mode !== 'detect' && !yesInstall.length)) {
    out('Sources: manual (the default). To connect some automatically later: atlas adapters');
    return { chosen };
  }
  const never = installPolicyNever(env);
  if (never && yesInstall.length) throw new Error(POLICY_MESSAGE);
  if (asking) out(`\nConnect sources automatically? (optional) Nothing is set up unless you answer y to a connector.${never ? '\n  ATLAS_INSTALL_POLICY=never is set: only what already exists can be used.' : ''}`);
  const detected = detectAvailable(ws, { env });
  for (const key of ORDER) {
    const explicit = yesInstall.find((w) => w.key === key);
    if (explicit) {
      const r = await setAdapter(ws, key, `connector:${explicit.id}`, { yesInstall: [key], env, out });
      for (const l of r.lines) out(l);
      chosen.push({ key, how: `installed ${explicit.id}` });
      continue;
    }
    const option = detected.find((d) => d.key === key);
    if (option) {
      const label = `${option.kind === 'mcp' ? 'MCP server' : 'skill'} "${option.name}" (${option.where})`;
      let use = mode === 'detect';
      if (asking) use = parseAnswer(await ask(`Found ${label}, which looks like it provides ${ADAPTER_KEYS[key === 'transcript' ? 'transcript.zoom' : key].label}. Use it for ${key}? Nothing is installed. [y/N] `)) === 'yes';
      if (use) {
        const r = await setAdapter(ws, key, `${option.kind}:${option.name}`, { skillPath: option.path, env, out });
        for (const l of r.lines) out(l);
        chosen.push({ key, how: `uses ${option.kind} ${option.name}` });
        continue;
      }
    }
    if (!asking || never) continue;
    for (const c of connectorsFor(key)) {
      const answer = await confirmConnector(c, { ask, out });
      if (answer === 'no') continue;
      const r = await setAdapter(ws, key, answer === 'own' ? 'own' : `connector:${c.id}`, { yesInstall: [key], env, out: () => {} });
      for (const l of r.lines) out(l);
      chosen.push({ key, how: answer === 'own' ? 'own, later' : `installed ${c.id}` });
      break;
    }
  }
  if (!chosen.length) out('Nothing chosen: sources stay manual. You can change that any time: atlas adapters');
  return { chosen };
}
