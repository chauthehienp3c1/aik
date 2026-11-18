// Schema 4 -> 5: optional knowledge.profile (software | general) in aik.config.yaml.
// Non-destructive: writes nothing; default behaviour stays software when omitted.
export async function migrate({ workspace }) {
  return ['knowledge.profile: optional in aik.config.yaml; no file changes (default remains software)'];
}