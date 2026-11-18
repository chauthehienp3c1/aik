// Numbered step lines for `aik update` ([n/N] ok|skipped|failed). Indices are fixed, not call order.
export const UPDATE_STEP_LABELS = [
  'channel',
  'sync source clone',
  'stage engine',
  'install live engine',
  'document libraries (npm)',
  'Cursor commands and rule',
  'workspaces',
];

const labelIndex = (label) => {
  const i = UPDATE_STEP_LABELS.indexOf(label);
  if (i < 0) throw new Error(`unknown update log step: ${label}`);
  return i + 1;
};

/** Plain channel detail for step 1 (no nested parentheses). */
export function formatChannelStepDetail(channel, reason) {
  if (reason === '--main') return 'main (--main)';
  if (reason === '--release') return 'release (--release)';
  if (reason.startsWith('--to ')) return `release (${reason})`;
  if (reason === 'default (main branch)') return 'main (default)';
  if (reason.includes('saved channel was release')) return 'main (default)';
  if (reason === 'saved channel in ~/.aik/update-state.json') return 'main (saved)';
  return `${channel} (${reason})`;
}

export function formatStepLine(n, total, status, label, detail) {
  return `[${n}/${total}] ${status}  ${label} — ${detail}`;
}

/**
 * @param {{ log?: Function, onlySteps?: string[] | null }} opts
 * `onlySteps` limits which steps may be emitted (hand-over: npm, globals, workspaces).
 */
export function createUpdateLog({ log = console.log, onlySteps = null } = {}) {
  const total = UPDATE_STEP_LABELS.length;
  const lines = [];
  const emitted = new Set();
  let failedAt = null;

  const allowed = (label) => !onlySteps || onlySteps.includes(label);

  const emit = (label, status, detail, nextAction) => {
    if (!allowed(label)) return null;
    const n = labelIndex(label);
    if (emitted.has(n)) return lines.find((l) => l.startsWith(`[${n}/${total}]`));
    emitted.add(n);
    const line = formatStepLine(n, total, status, label, detail);
    lines.push(line);
    log(line);
    if (status === 'failed') {
      failedAt = n;
      if (nextAction) log(`      next: ${nextAction}`);
    }
    return line;
  };

  const finish = () => {
    if (failedAt == null) return;
    for (const label of UPDATE_STEP_LABELS) {
      const n = labelIndex(label);
      if (emitted.has(n)) continue;
      if (n > failedAt) emit(label, 'skipped', 'not reached');
    }
  };

  const api = {
    labels: UPDATE_STEP_LABELS,
    lines,
    finish,
    channel(detail) { return emit('channel', 'ok', detail); },
    channelNotice(msg) { log(msg); },
    syncOk(detail) { return emit('sync source clone', 'ok', detail); },
    syncSkipped(detail) { return emit('sync source clone', 'skipped', detail); },
    syncFailed(detail, next) { return emit('sync source clone', 'failed', detail, next); },
    stageOk(detail) { return emit('stage engine', 'ok', detail); },
    stageSkipped(detail) { return emit('stage engine', 'skipped', detail); },
    stageFailed(detail, next) { return emit('stage engine', 'failed', detail, next); },
    depsOk(detail) { return emit('document libraries (npm)', 'ok', detail); },
    depsSkipped(detail) { return emit('document libraries (npm)', 'skipped', detail); },
    depsDegraded(detail) { return emit('document libraries (npm)', 'skipped', detail); },
    depsFailed(detail, next) { return emit('document libraries (npm)', 'failed', detail, next); },
    installOk(detail) { return emit('install live engine', 'ok', detail); },
    installSkipped(detail) { return emit('install live engine', 'skipped', detail); },
    installFailed(detail, next) { return emit('install live engine', 'failed', detail, next); },
    globalsOk(detail) { return emit('Cursor commands and rule', 'ok', detail); },
    globalsSkipped(detail) { return emit('Cursor commands and rule', 'skipped', detail); },
    workspacesOk(detail) { return emit('workspaces', 'ok', detail); },
    workspacesSkipped(detail) { return emit('workspaces', 'skipped', detail); },
    notice(msg) { log(msg); },
    loud(msg) { log(`\n*** ${msg} ***\n`); },
  };
  return api;
}

export const POST_HANDOVER_STEPS = UPDATE_STEP_LABELS.slice(4);