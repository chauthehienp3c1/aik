// Shared vocabulary. Keep in sync with engine/AGENTS.md and the schema files.

/** Trust tiers, highest first. The order is the trust order in engine/AGENTS.md. */
export const TRUST_TIERS = ['code', 'history', 'tickets', 'transcript', 'human-docs', 'ai-or-undated'];

export const SOURCE_TYPES = ['repo', 'markdown', 'pdf', 'transcript', 'github-pr', 'confluence', 'onedrive', 'rally', 'url'];
export const IMPLEMENTED_TYPES = ['repo', 'markdown', 'pdf', 'transcript', 'github-pr', 'url'];

export const DEFAULT_TRUST = {
  repo: 'code',
  'github-pr': 'history',
  transcript: 'transcript',
  markdown: 'human-docs',
  pdf: 'human-docs',
  confluence: 'human-docs',
  onedrive: 'human-docs',
  rally: 'tickets',
  url: 'human-docs',
};

export const EVIDENCE = ['verified', 'documented-only', 'inferred'];

/** Page kind -> allowed Mermaid diagram types. */
export const DIAGRAMS_BY_KIND = {
  overview: ['flowchart'],
  'system-map': ['flowchart'],
  component: ['flowchart', 'er'],
  flow: ['sequence'],
  lifecycle: ['state'],
  data: ['er'],
  domain: ['flowchart', 'state', 'er'],
  decision: ['flowchart', 'sequence', 'state', 'er'],
  delivery: ['flowchart', 'sequence', 'state', 'er'],
  current: ['flowchart', 'sequence', 'state', 'er'],
  reference: ['flowchart', 'sequence', 'state', 'er'],
};

export const DIAGRAM_LABEL = { flowchart: 'flowchart', sequence: 'sequenceDiagram', state: 'stateDiagram-v2', er: 'erDiagram' };

export const DIAGRAM_NODES_WARN = 12;
export const DIAGRAM_NODES_ERROR = 15;
export const DEFAULT_MAX_AGE_DAYS = 90;
