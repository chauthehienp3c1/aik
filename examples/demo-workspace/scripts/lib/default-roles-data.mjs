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