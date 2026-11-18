// Numbered step lines for `aik update` ([n/N] ok|skipped|failed).
const STEP_LABELS = [
  'channel',
  'sync source clone',
  'stage engine',
  'document libraries (npm)',
  'install live engine',
  'Cursor commands and rule',
  'workspaces',
];

export function createUpdateLog({ log = console.log, total = STEP_LABELS.length } = {}) {
  let step = 0;
  const lines = [];
  const emit = (status, detail, next) => {
    step += 1;
    const line = `[${step}/${total}] ${status}  ${detail}`;
    lines.push(line);
    log(line);
    if (status === 'failed' && next) log(`      next: ${next}`);
    return line;
  };
  return {
    labels: STEP_LABELS,
    lines,
    channel(detail) { return emit('ok', `channel — ${detail}`); },
    channelNotice(msg) { log(msg); },
    syncOk(detail) { return emit('ok', `sync source clone — ${detail}`); },
    syncSkipped(detail) { return emit('skipped', `sync source clone — ${detail}`); },
    syncFailed(detail, next) { return emit('failed', `sync source clone — ${detail}`, next); },
    stageOk(detail) { return emit('ok', `stage engine — ${detail}`); },
    stageSkipped(detail) { return emit('skipped', `stage engine — ${detail}`); },
    stageFailed(detail, next) { return emit('failed', `stage engine — ${detail}`, next); },
    depsOk(detail) { return emit('ok', `document libraries (npm) — ${detail}`); },
    depsSkipped(detail) { return emit('skipped', `document libraries (npm) — ${detail}`); },
    depsDegraded(detail) { return emit('skipped', `document libraries (npm) — ${detail}`); },
    depsFailed(detail, next) { return emit('failed', `document libraries (npm) — ${detail}`, next); },
    installOk(detail) { return emit('ok', `install live engine — ${detail}`); },
    installSkipped(detail) { return emit('skipped', `install live engine — ${detail}`); },
    globalsOk(detail) { return emit('ok', `Cursor commands and rule — ${detail}`); },
    workspacesOk(detail) { return emit('ok', `workspaces — ${detail}`); },
    workspacesSkipped(detail) { return emit('skipped', `workspaces — ${detail}`); },
    notice(msg) { log(msg); },
    loud(msg) { log(`\n*** ${msg} ***\n`); },
  };
}

export function formatStepLine(n, total, status, label, detail) {
  return `[${n}/${total}] ${status}  ${label} — ${detail}`;
}