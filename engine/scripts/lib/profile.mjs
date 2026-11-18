/** Resolved knowledge profile for workspace-scoped checks. Default is software when omitted. */
export function resolveProfile(config) {
  return config?.knowledge?.profile ?? 'software';
}