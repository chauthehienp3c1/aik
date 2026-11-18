// Illustrative role names only. Nothing in the engine reads this list: init writes no `roles:` and no roles/ folder,
// and lint accepts any audience tag. Kept for examples and for tests that need sample names.
export const SOFTWARE_ROLES = [
  'developer',
  'tech-lead',
  'ba-product',
  'product-owner',
  'designer',
  'qa',
  'solution-designer',
  'engineering-manager',
  'stakeholder',
];

export const GENERAL_ROLES = ['owner', 'operator', 'reviewer', 'approver', 'analyst', 'newcomer', 'other'];

export function defaultRolesForProfile(profile = 'software') {
  return profile === 'general' ? [...GENERAL_ROLES] : [...SOFTWARE_ROLES];
}