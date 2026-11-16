/** Trailing suffixes stripped once when deriving a short workspace name or default team. */
export const WORKSPACE_NAME_SUFFIXES = ['-aik', '-workspace', '-kb', '-knowledge'];

/** @param {string} name */
export function stripWorkspaceNameSuffix(name) {
  const base = String(name);
  for (const suffix of WORKSPACE_NAME_SUFFIXES) {
    if (base.endsWith(suffix)) return base.slice(0, -suffix.length);
  }
  return base;
}

/** Default team label from a workspace folder name when `--team` is omitted. */
export function defaultTeamFromName(name) {
  const base = stripWorkspaceNameSuffix(name);
  return base
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}
