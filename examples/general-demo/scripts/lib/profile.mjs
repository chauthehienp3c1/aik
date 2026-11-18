/** Resolved knowledge profile for workspace-scoped checks. Default is software when omitted. */
export function resolveProfile(config) {
  return config?.knowledge?.profile ?? 'software';
}

/** team (default) or individual — no team/handover wording when individual. */
export function resolveAudience(config) {
  return config?.knowledge?.audience ?? 'team';
}

export function isIndividualWorkspace(config) {
  return resolveAudience(config) === 'individual';
}

/** Optional free-text field label, for example "retail banking operations". */
export function resolveField(config) {
  const f = config?.knowledge?.field;
  return typeof f === 'string' && f.trim() ? f.trim() : null;
}

/** Everyday front-door words; handover is omitted for individual workspaces. */
export function frontDoorWords(config, { words } = {}) {
  const base = words ?? ['add', 'learn', 'ask', 'prepare', 'check', 'handover', 'share'];
  if (isIndividualWorkspace(config)) return base.filter((w) => w !== 'handover');
  return base;
}