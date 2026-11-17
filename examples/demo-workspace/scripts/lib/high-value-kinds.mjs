/**
 * Inventory kinds that count toward onboarding completion (each kind must meet
 * --min threshold, or uncited items are listed under "Not covered yet").
 * Bulk kinds (config-key, env-*, readme-heading, npm-script, dependencies, …) are informational only.
 */
export const HIGH_VALUE_INVENTORY_KINDS = [
  'http-endpoint', 'gateway-route', 'openapi', 'entrypoint', 'message-queue', 'db-table', 'db-migration',
  'docker-base', 'docker-port', 'docker-cmd', 'docker-entrypoint', 'docker-healthcheck',
  'compose-service', 'compose-port', 'compose-env', 'ci-job', 'ci-trigger', 'adr', 'codeowners',
];