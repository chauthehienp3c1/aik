// Map plain-language chat input to an aik skill verb: seven everyday words, legacy verbs, synonyms (EN + VI), typos on read-only words only.
import fs from 'node:fs';
import path from 'node:path';
import { ENGINE_ROOT } from './managed.mjs';
import { aikHome } from './home.mjs';
import { loadConfig } from '../engine/scripts/lib/workspace.mjs';
import { frontDoorWords, isIndividualWorkspace } from '../engine/scripts/lib/profile.mjs';
import { skillVerbs } from './globalskills.mjs';

const INTENTS_FILE = ['global', 'intents.json'];
const LOCAL_INTENTS = 'intents.local.json';

/** Remove Vietnamese diacritics for matching. */
export function foldDiacritics(s) {
  return s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, (c) => (c === 'đ' ? 'd' : 'D')).normalize('NFC');
}

function loadIntents(engineRoot = ENGINE_ROOT) {
  return JSON.parse(fs.readFileSync(path.join(engineRoot, ...INTENTS_FILE), 'utf8'));
}

function loadLocal(home = aikHome()) {
  const p = path.join(home, LOCAL_INTENTS);
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return { picks: {} };
  }
}

function tokenize(text) {
  const t = foldDiacritics(String(text).toLowerCase().trim());
  return t.split(/[^a-z0-9@/._-]+/).filter(Boolean);
}

/** One-step edit distance for short tokens (typos). */
function oneEdit(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    let diff = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
    return diff === 1;
  }
  const [shorter, longer] = a.length < b.length ? [a, b] : [b, a];
  for (let i = 0; i < longer.length; i++) {
    const dropped = longer.slice(0, i) + longer.slice(i + 1);
    if (dropped === shorter) return true;
  }
  return false;
}

const READ_ONLY_WORDS = new Set(['ask', 'explore', 'verify', 'learn', 'check', 'prepare', 'refresh', 'reconcile', 'onboard', 'brief', 'shape']);

function isWrite(action, data) {
  if (data.write_actions.includes(action)) return true;
  const menus = new Set(['learn', 'check', 'prepare']);
  if (menus.has(action)) return false;
  const readOnly = new Set(['ask', 'explore', 'verify', 'onboard', 'reconcile']);
  if (readOnly.has(action)) return false;
  if (['check-change', 'learn-code', 'shape', 'brief', 'refresh'].includes(action)) return true;
  return false;
}

function matchSynonym(tokens, phrase, foldedInput) {
  const p = foldDiacritics(phrase.toLowerCase());
  return foldedInput.includes(p) || tokens.join(' ').includes(p);
}

function autoRoute(text, data) {
  const low = text.toLowerCase();
  if (data.auto_route['check-change']?.some((n) => low.includes(n))) {
    return { action: 'check-change', confidence: 'high', source: 'auto' };
  }
  if (data.auto_route['learn-code']?.some((n) => low.includes(n))) {
    return { action: 'learn-code', confidence: 'high', source: 'auto' };
  }
  return null;
}

/**
 * Resolve chat intent to a skill verb or `choose`.
 * @returns {{ action: string, confidence: 'high'|'medium'|'low'|'choose', write: boolean, guesses?: string[], source?: string }}
 */
export function resolveIntent(text, { engineRoot = ENGINE_ROOT, home = aikHome(), workspacePath, env = process.env } = {}) {
  const data = loadIntents(engineRoot);
  const local = loadLocal(home);
  let config = null;
  if (workspacePath) {
    try {
      config = loadConfig(workspacePath);
    } catch { /* not a workspace */ }
  }
  const everydayWords = frontDoorWords(config, { words: data.words });
  const raw = String(text ?? '').trim();
  if (!raw) {
    return { action: 'choose', confidence: 'choose', write: false, guesses: everydayWords.slice(0, 2), everyday_words: everydayWords };
  }

  const low = raw.toLowerCase();
  const folded = foldDiacritics(low);
  const tokens = tokenize(raw);

  for (const r of data.reserved_chat) {
    if (tokens[0] === r || tokens.includes(r) || folded.startsWith(`${r} `)) {
      return { action: 'review', confidence: 'high', write: false, reserved: true, source: 'reserved' };
    }
  }

  const auto = autoRoute(raw, data);
  if (auto) return finish(auto.action, auto.confidence, data, auto.source, config, everydayWords);

  if (local.picks?.[folded]) {
    const pick = local.picks[folded];
    if (skillVerbs(engineRoot).includes(pick)) {
      return finish(pick, 'high', data, 'learned', config, everydayWords);
    }
  }

  const teamSyn = config?.intents?.synonyms ?? {};

  if (/\b(pr|pull request)\b/i.test(raw) || data.auto_route['check-change'].some((n) => low.includes(n))) {
    if (/\b(check|verify|review|kiem|kiểm|so sanh|so sánh)\b/i.test(raw) || tokens[0] === 'check') {
      return finish('check-change', 'high', data, 'auto', config, everydayWords);
    }
  }

  const first = tokens[0];
  if (data.words.includes(first)) {
    const sub = first === 'check' && (/\bpr\b/i.test(raw) || /github\.com|gitlab\.com/i.test(raw)) ? 'check-change' : first;
    return finish(sub === first ? first : sub, 'high', data, sub === first ? 'word' : 'auto', config, everydayWords);
  }
  if (data.old_verbs.includes(first)) {
    return finish(first, 'high', data, 'verb', config, everydayWords);
  }
  const alias = data.old_verb_aliases?.[first];
  if (alias) return finish(alias, 'high', data, 'legacy', config, everydayWords);

  for (const [word, phrases] of Object.entries(data.synonyms)) {
    const extra = teamSyn[word] ?? [];
    for (const ph of [...phrases, ...extra]) {
      if (matchSynonym(tokens, ph, folded)) return finish(word, 'medium', data, 'synonym', config, everydayWords);
    }
  }

  for (const word of data.words) {
    if (oneEdit(first, word) && !data.never_typo_to.includes(word)) {
      return finish(word, 'medium', data, 'typo', config, everydayWords);
    }
  }
  for (const v of READ_ONLY_WORDS) {
    if (skillVerbs(engineRoot).includes(v) && oneEdit(first, v) && !data.never_typo_to.includes(v)) {
      return finish(v, 'medium', data, 'typo', config, everydayWords);
    }
  }

  const guesses = scoreGuesses(tokens, folded, data);
  if (guesses.length === 1) return finish(guesses[0], 'medium', data, 'guess', config, everydayWords);
  if (guesses.length >= 2) {
    return { action: 'choose', confidence: 'choose', write: false, guesses: guesses.filter((g) => everydayWords.includes(g)).slice(0, 2), source: 'choose', everyday_words: everydayWords };
  }
  return { action: 'choose', confidence: 'choose', write: false, guesses: everydayWords.slice(0, 2), source: 'choose', everyday_words: everydayWords };
}

function finish(action, confidence, data, source, config, everydayWords) {
  if (config && isIndividualWorkspace(config) && (action === 'handover' || action === 'own')) {
    return {
      action: 'choose',
      confidence: 'choose',
      write: false,
      guesses: everydayWords.filter((w) => w !== 'handover').slice(0, 2),
      source: 'individual',
      everyday_words: everydayWords.filter((w) => w !== 'handover'),
      hidden_actions: ['handover'],
    };
  }
  const mapped = menuDispatch(action, data);
  return { action: mapped, confidence, write: isWrite(mapped, data), source, everyday_words: everydayWords };
}

/** Seven-word menus stay as menu verbs unless input clearly names a sub-skill elsewhere. */
function menuDispatch(action, data) {
  if (data.words.includes(action)) return action;
  return action;
}

function scoreGuesses(tokens, folded, data) {
  const scores = new Map();
  const bump = (w, n) => scores.set(w, (scores.get(w) ?? 0) + n);
  for (const w of data.words) {
    if (folded.includes(w)) bump(w, 2);
    for (const ph of data.synonyms[w] ?? []) if (folded.includes(foldDiacritics(ph.toLowerCase()))) bump(w, 3);
  }
  return [...scores.entries()].sort((a, b) => b[1] - a[1]).filter(([, s]) => s > 0).map(([w]) => w);
}

/** Save a learned pick under AIK_HOME (for tests: pass home). */
export function rememberIntentPick(phrase, action, { home = aikHome() } = {}) {
  const p = path.join(home, LOCAL_INTENTS);
  fs.mkdirSync(home, { recursive: true });
  let data = { picks: {} };
  try { data = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { /* new */ }
  data.picks[foldDiacritics(String(phrase).toLowerCase().trim())] = action;
  const tmp = `${p}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(tmp, p);
}

export function clearLearnedIntents({ home = aikHome() } = {}) {
  const p = path.join(home, LOCAL_INTENTS);
  try { fs.unlinkSync(p); } catch { /* absent */ }
}