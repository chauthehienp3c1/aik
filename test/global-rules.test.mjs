// The machine-wide professional-work rule: install, refresh, ownership, removal, Claude Code opt-in, --check, and the content contract
// of the shipped standard (paths resolve, no rule is stated in two layers, one severity scale, the corrected samples stay corrected).
// Nothing here touches the real ~/.cursor or ~/.claude: every install goes into throwaway folders.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, tmp, write, readFile, aik, copyDemo } from './helpers.mjs';
import { RULE_MARKER } from '../src/home.mjs';
import { renderRule, installGlobalRules, removeGlobalRules, globalRuleStatus, summarizeRuleRows, standardsDir, ruleDoctorChecks, writeAtomic } from '../src/globalrules.mjs';
import { refreshGlobalRules } from '../src/update.mjs';

const STANDARDS = path.join(ROOT, 'global', 'standards', 'professional-work');
const RULE_SOURCE = path.join(ROOT, 'global', 'rules', 'aik-professional-work.md');
const PLAYBOOKS = path.join(STANDARDS, 'playbooks');
const SAMPLES = path.join(PLAYBOOKS, 'engineering-artifacts', 'samples');

/** A fresh fake home: { cursorDir, claudeDir, claudeHome } where ~/.claude exists only when `claude` is true. */
function fakeHome({ claude = false } = {}) {
  const home = tmp('rules-home-');
  const claudeHome = path.join(home, '.claude');
  if (claude) fs.mkdirSync(claudeHome);
  return { home, cursorDir: path.join(home, '.cursor', 'rules'), claudeDir: path.join(claudeHome, 'rules'), claudeHome };
}
const opts = (h, extra = {}) => ({ cursorDir: h.cursorDir, claudeDir: h.claudeDir, ...extra });
const cursorFile = (h) => path.join(h.cursorDir, 'aik-professional-work.mdc');
const claudeFile = (h) => path.join(h.claudeDir, 'aik-professional-work.md');
const listFiles = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map(String).sort() : []);

function shippedFiles() {
  const out = [RULE_SOURCE];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p); else if (e.name.endsWith('.md')) out.push(p);
    }
  };
  walk(STANDARDS);
  return out;
}

// ---- install, refresh, ownership ----------------------------------------------------------------------------------------

test('a fresh install writes the Cursor rule (alwaysApply, marker, real standards path) and skips Claude Code when ~/.claude is absent', () => {
  const h = fakeHome();
  const rows = installGlobalRules(opts(h));
  assert.deepEqual(rows.map((r) => [r.target, r.action]), [['cursor', 'installed'], ['claude', 'skipped']]);
  const text = readFile(cursorFile(h));
  assert.match(text, /^---\ndescription: .+\nalwaysApply: true\n---\n/);
  assert.ok(text.includes(RULE_MARKER));
  assert.doesNotMatch(text, /\{\{/);
  assert.ok(text.includes(path.join(standardsDir(), 'standard.md')));
  assert.equal(fs.existsSync(h.claudeHome), false, 'aik never creates ~/.claude');
  assert.deepEqual(globalRuleStatus(opts(h)), { cursor: 'current', claude: 'skipped' });
});

test('when ~/.claude exists the Claude Code copy is written too: the same text without Cursor frontmatter, so it loads at launch', () => {
  const h = fakeHome({ claude: true });
  const rows = installGlobalRules(opts(h));
  assert.deepEqual(rows.map((r) => [r.target, r.action]), [['cursor', 'installed'], ['claude', 'installed']]);
  const claude = readFile(claudeFile(h));
  assert.ok(claude.startsWith('<!-- aik-global-rule'), 'plain Markdown: no frontmatter (and no `paths`, which would make it load only on demand)');
  assert.equal(readFile(cursorFile(h)).replace(/^---\n[\s\S]*?\n---\n/, ''), claude, 'one text, two registrations');
  assert.deepEqual(globalRuleStatus(opts(h)), { cursor: 'current', claude: 'current' });
});

test('a second run changes nothing, and a stale file of ours is refreshed atomically with no temp file left behind', () => {
  const h = fakeHome({ claude: true });
  installGlobalRules(opts(h));
  const before = fs.statSync(cursorFile(h)).mtimeMs;
  assert.deepEqual(installGlobalRules(opts(h)).map((r) => r.action), ['unchanged', 'unchanged']);
  assert.equal(fs.statSync(cursorFile(h)).mtimeMs, before, 'unchanged means not rewritten');

  write(cursorFile(h), `${readFile(cursorFile(h))}\nstale edit\n`);
  assert.equal(globalRuleStatus(opts(h)).cursor, 'outdated');
  assert.deepEqual(installGlobalRules(opts(h)).map((r) => r.action), ['updated', 'unchanged']);
  assert.equal(readFile(cursorFile(h)), renderRule('cursor'));
  assert.deepEqual(listFiles(h.cursorDir), ['aik-professional-work.mdc']);
  assert.deepEqual(listFiles(h.claudeDir), ['aik-professional-work.md']);
});

test('a file with that name that is not ours (no marker, or a symlink, or a folder) is left alone and reported, never overwritten', () => {
  const h = fakeHome({ claude: true });
  write(cursorFile(h), 'my own rule, no marker\n');
  const elsewhere = path.join(tmp('rules-elsewhere-'), 'target.md');
  write(elsewhere, `linked file that mentions ${RULE_MARKER}\n`);
  fs.mkdirSync(h.claudeDir, { recursive: true });
  fs.symlinkSync(elsewhere, claudeFile(h));

  const rows = installGlobalRules(opts(h));
  assert.deepEqual(rows.map((r) => r.action), ['foreign', 'foreign']);
  assert.equal(readFile(cursorFile(h)), 'my own rule, no marker\n');
  assert.equal(fs.lstatSync(claudeFile(h)).isSymbolicLink(), true);
  assert.equal(readFile(elsewhere), `linked file that mentions ${RULE_MARKER}\n`, 'the link target was not written through');
  assert.deepEqual(globalRuleStatus(opts(h)), { cursor: 'foreign', claude: 'foreign' });
  const { line, notes } = summarizeRuleRows(rows);
  assert.match(line, /Cursor left alone/);
  assert.equal(notes.length, 2);

  fs.rmSync(cursorFile(h));
  fs.mkdirSync(cursorFile(h));
  assert.equal(installGlobalRules(opts(h))[0].action, 'foreign', 'a folder in the way is not ours either');
});

test('removal deletes only the files of ours and leaves foreign files and the folders alone', () => {
  const h = fakeHome({ claude: true });
  installGlobalRules(opts(h));
  write(claudeFile(h), 'now a foreign file\n');
  const rows = removeGlobalRules(opts(h));
  assert.deepEqual(rows.map((r) => [r.target, r.action]), [['cursor', 'removed'], ['claude', 'foreign']]);
  assert.equal(fs.existsSync(cursorFile(h)), false);
  assert.equal(readFile(claudeFile(h)), 'now a foreign file\n');
  assert.deepEqual(removeGlobalRules(opts(h)).map((r) => r.action), ['absent', 'foreign']);
});

test('a check run writes nothing: dryRun reports what would happen, and `aik update --check` logic never creates a file', () => {
  const h = fakeHome({ claude: true });
  const rows = installGlobalRules(opts(h, { dryRun: true }));
  assert.deepEqual(rows.map((r) => r.action), ['installed', 'installed']);
  assert.deepEqual(listFiles(h.home), ['.claude']);
  assert.equal(summarizeRuleRows(rows, { check: true }).line, 'Cursor would be installed; Claude Code would be installed');

  const home = h.home;
  const saved = process.env.HOME;
  process.env.HOME = home;
  try {
    const lines = [];
    refreshGlobalRules(ROOT, (l) => lines.push(l), { check: true });
    assert.match(lines.join('\n'), /would be installed/);
    assert.deepEqual(listFiles(home), ['.claude'], 'nothing was created under the home folder');
    refreshGlobalRules(ROOT, (l) => lines.push(l));
    assert.ok(fs.existsSync(path.join(home, '.cursor', 'rules', 'aik-professional-work.mdc')));
    assert.ok(fs.existsSync(path.join(home, '.claude', 'rules', 'aik-professional-work.md')));
  } finally {
    process.env.HOME = saved;
  }
});

test('install.sh applies the rule, pre-checks ownership and words step 4 as install / refresh / leave alone', () => {
  const sh = readFile(path.join(ROOT, 'install.sh'));
  assert.match(sh, /node "\$ENGINE\/src\/globalrules\.mjs" apply/);
  assert.match(sh, /rule_state\(\) \{/);
  assert.match(sh, /RULE_CURSOR_STATE="\$\(rule_state /);
  assert.match(sh, /4\. refresh the always-applied rule/);
  assert.match(sh, /4\. install the always-applied rule/);
  assert.match(sh, /4\. leave alone/);
  assert.match(sh, /\[ ! -L "\$1" \]/, 'a symlink is never ours');
  assert.match(sh, /ENGINE_ONLY/);
});

test('`aik init` from a clone installs nothing and says why; from the installed engine it installs and prints the written paths', () => {
  const home = tmp('rules-init-');
  fs.mkdirSync(path.join(home, '.claude'));
  const ws = path.join(tmp('rules-ws-'), 'wire-aik');
  const init = aik(['init', 'wire-aik', ws, '--team', 'Wire', '--no-git'], { env: { HOME: home } });
  assert.equal(init.status, 0, init.stderr + init.stdout);
  assert.match(init.stdout, /Professional-work rule: not installed, because this aik is not the engine in the aik home .*aik update/);
  // other tools may write under HOME while init runs (CI runners have `gh`, which creates ~/.local/state/gh/device-id): look only for what aik would write
  assert.deepEqual(listFiles(home).filter((f) => /^\.cursor|aik-professional-work|^\.claude[\\/]rules/.test(f)), [], 'no rule file and no rules folder were written');
  assert.equal(fs.existsSync(path.join(home, '.cursor')), false);

  // the installed-engine branch: <aik home>/engine holds the engine files the rule needs
  const aikHome = tmp('rules-aikhome-');
  const engine = path.join(aikHome, 'engine');
  fs.cpSync(path.join(ROOT, 'global'), path.join(engine, 'global'), { recursive: true });
  const saved = process.env.HOME;
  process.env.HOME = home;
  try {
    const lines = [];
    refreshGlobalRules(engine, (l) => lines.push(l), { requireInstalled: true, home: aikHome });
    const out = lines.join('\n');
    assert.match(out, /Professional-work rule \(always applied, from any folder\): Cursor installed; Claude Code installed/);
    assert.match(out, /wrote ~\/\.cursor\/rules\/aik-professional-work\.mdc/);
    assert.match(out, /wrote ~\/\.claude\/rules\/aik-professional-work\.md/);
    assert.ok(fs.existsSync(path.join(home, '.cursor', 'rules', 'aik-professional-work.mdc')));
    assert.ok(fs.existsSync(path.join(home, '.claude', 'rules', 'aik-professional-work.md')));
    const again = [];
    refreshGlobalRules(engine, (l) => again.push(l), { requireInstalled: true, home: aikHome });
    assert.match(again.join('\n'), /already current/);
    assert.doesNotMatch(again.join('\n'), /wrote/);
  } finally {
    process.env.HOME = saved;
  }
});

test('`aik doctor` warns when the rule is missing, confirms it when present, and degrades to a warning if it cannot be read', () => {
  const demo = copyDemo();
  const bare = tmp('rules-bare-');
  const missing = aik(['doctor', demo, '--skip-tools'], { env: { HOME: bare } });
  assert.match(missing.stdout, /professional-work rule is not installed for Cursor/);

  const h = fakeHome({ claude: true });
  installGlobalRules(opts(h));
  const ok = aik(['doctor', demo, '--skip-tools'], { env: { HOME: h.home } });
  assert.match(ok.stdout, /professional-work rule is installed for Cursor and Claude Code/);

  assert.deepEqual(ruleDoctorChecks(opts(h)).map((c) => c.level), ['ok']);
  const brokenEngine = tmp('rules-broken-engine-');
  const checks = ruleDoctorChecks(opts(h, { engineRoot: brokenEngine }));
  assert.equal(checks.length, 1);
  assert.equal(checks[0].level, 'warn');
  assert.match(checks[0].msg, /could not check the professional-work rule/);
});

test('a failed write removes its temp file', () => {
  const dir = tmp('rules-atomic-');
  const dest = path.join(dir, 'rule.mdc');
  fs.mkdirSync(path.join(dest, 'inner'), { recursive: true });
  assert.throws(() => writeAtomic(dest, 'text'));
  assert.deepEqual(listFiles(dir), ['rule.mdc', path.join('rule.mdc', 'inner')], 'no .tmp file left');
  const ok = path.join(dir, 'ok.mdc');
  writeAtomic(ok, 'text');
  assert.equal(readFile(ok), 'text');
});

// ---- the content contract of what is installed --------------------------------------------------------------------------

test('the installed rule is short, names its precedence, and its read orders point at files that exist', () => {
  const source = readFile(RULE_SOURCE);
  assert.ok(source.split('\n').length <= 60, 'the always-applied rule stays short: it is paid for in every chat');
  assert.match(source, /`AGENTS\.md` and `WORKING-AGREEMENT\.md`/);
  assert.match(source, /win over this rule, unless following them would conflict with safety or factual integrity/);
  assert.match(source, /A localized change to existing code follows the non-negotiables and the project's own conventions/);
  assert.match(source, /apply to all work in every project, including code/);
  assert.match(source, /unless a playbook asks you to state it/);
  assert.doesNotMatch(source, /moderate/, 'the standard trigger uses observable conditions');
  assert.match(source, /new product, screen, prototype, service, architecture or technology choice, or a new dependency/);
  assert.match(source, /Failure condition/);

  const text = renderRule('cursor');
  const cited = [...text.matchAll(/`(\/[^`]+\.md)`/g)].map((m) => m[1]);
  assert.equal(cited.length, 4, 'four read orders');
  for (const p of cited) assert.ok(fs.existsSync(p), `${p} exists`);
  assert.ok(cited.every((p) => p.startsWith(standardsDir())), 'every path is under the engine standards folder');
  assert.ok(cited.some((p) => p.endsWith(path.join('code-review', 'playbook.md'))));
});

test('every relative path and link in the shipped standard, playbooks and samples resolves to a file that exists', () => {
  const missing = [];
  for (const file of shippedFiles().filter((f) => f !== RULE_SOURCE)) {
    const text = readFile(file).replace(/```[\s\S]*?```/g, '');
    const refs = [
      ...[...text.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)].map((m) => m[1]),
      ...[...text.matchAll(/`((?:\.\.\/)+[^`\s]+\.md|samples\/[^`\s]+|[a-z-]+\/playbook\.md)`/g)].map((m) => m[1]),
    ].filter((r) => !/^[a-z]+:/.test(r));
    for (const ref of refs) {
      const base = ref.startsWith('samples/') ? path.join(PLAYBOOKS, 'engineering-artifacts') : path.dirname(file);
      if (!fs.existsSync(path.resolve(base, ref))) missing.push(`${path.relative(ROOT, file)} -> ${ref}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('every sample the engineering playbook cites exists, and each sample pack is cited', () => {
  const playbook = readFile(path.join(PLAYBOOKS, 'engineering-artifacts', 'playbook.md'));
  const cited = [...new Set([...playbook.matchAll(/`(samples\/[^`\s]+)`/g)].map((m) => m[1]))];
  assert.ok(cited.length >= 8);
  for (const c of cited) assert.ok(fs.existsSync(path.join(PLAYBOOKS, 'engineering-artifacts', c)), c);
  for (const pack of ['authentication-document-pack', 'backlog-decomposition', 'engineering-work-samples']) {
    assert.ok(cited.some((c) => c.startsWith(`samples/${pack}`)), pack);
  }
});

// ---- no rule in two layers ----------------------------------------------------------------------------------------------

const words = (s) => s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);

/** The prose of a file as normalised units (sentences and table cells), without code blocks, headings and links' targets. */
function units(file) {
  const text = readFile(file).replace(/```[\s\S]*?```/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/\]\([^)]*\)/g, ']');
  const out = [];
  for (const raw of text.split('\n')) {
    const line = raw.replace(/^\s*(?:[-*]|\d+\.)\s+/, '').replace(/^#+\s+/, '');
    if (!line.trim() || /^\|?[\s:|-]+\|?$/.test(line)) continue;
    for (const cell of line.split('|')) {
      for (const sentence of cell.split(/(?<=[.!?])\s+/)) out.push(words(sentence.replace(/[*`]/g, '')));
    }
  }
  return out.filter((w) => w.length >= 6);
}

test('no normative sentence appears in more than one of the core rule, the standard, the playbooks and the checks', () => {
  const files = shippedFiles().filter((f) => !f.includes(`${path.sep}samples${path.sep}`));
  assert.equal(files.length, 7, 'core rule, standard, three playbooks, engineering checks, stack checks');
  const seen = new Map();
  const shingles = new Map();
  for (const f of files) {
    const name = path.relative(ROOT, f);
    for (const u of units(f)) {
      const key = u.join(' ');
      if (u.length >= 8) {
        if (!seen.has(key)) seen.set(key, new Set());
        seen.get(key).add(name);
      }
      for (let i = 0; i + 9 <= u.length; i++) {
        const sh = u.slice(i, i + 9).join(' ');
        if (!shingles.has(sh)) shingles.set(sh, new Set());
        shingles.get(sh).add(name);
      }
    }
  }
  const sentences = [...seen].filter(([, set]) => set.size > 1).map(([k, set]) => `${[...set].join(' + ')}: "${k}"`);
  assert.deepEqual(sentences, [], 'the same sentence is stated in two layers');
  const phrases = [...shingles].filter(([, set]) => set.size > 1).map(([k, set]) => `${[...set].join(' + ')}: "${k}"`);
  assert.deepEqual(phrases.slice(0, 5), [], 'the same nine-word phrase is stated in two layers');
});

test('no master prompt ships: the copy/paste prompts of the source packs are not in the standard', () => {
  for (const f of shippedFiles()) {
    const text = readFile(f);
    assert.doesNotMatch(text, /master (system )?(prompt|instruction)/i, path.relative(ROOT, f));
    assert.doesNotMatch(text, /before the AI era/i, path.relative(ROOT, f));
  }
});

// ---- one severity scale -------------------------------------------------------------------------------------------------

test('review severity is Blocking / Important / Minor / Question everywhere, and Important never blocks a merge', () => {
  const old = /\b(Blocker|Major|Suggestion|Nitpick|Nit)\b/;
  for (const f of shippedFiles()) assert.doesNotMatch(readFile(f), old, `${path.relative(ROOT, f)} uses a label outside the scale`);
  const review = readFile(path.join(PLAYBOOKS, 'code-review', 'playbook.md'));
  for (const label of ['Blocking', 'Important', 'Minor', 'Question']) assert.match(review, new RegExp(`\\*\\*${label}\\*\\* —`), label);
  assert.match(review, /Important never blocks the merge/);
  const decisions = ['Approve', 'Approve with non-blocking feedback', 'Request changes', 'Needs clarification'];
  for (const d of decisions) assert.ok(review.includes(`**${d}**`), d);
  const stack = readFile(path.join(PLAYBOOKS, 'stack-checks.md'));
  const labels = new Set([...stack.matchAll(/> \*\*(\w+)\*\* —/g)].map((m) => m[1]));
  assert.deepEqual([...labels].sort(), ['Blocking', 'Important', 'Minor']);
  assert.equal(fs.existsSync(path.join(SAMPLES, 'engineering-work-samples', '04-pr-review-guide.md')), false, 'the old guide is not shipped');
});

// ---- the corrected samples stay corrected -------------------------------------------------------------------------------

test('the authentication pack: one ID scheme, a delivery path for every requirement, generic login failure, no gap in the numbering', () => {
  const pack = path.join(SAMPLES, 'authentication-document-pack');
  const names = fs.readdirSync(pack).sort();
  assert.deepEqual(names.map((n) => n.slice(0, 2)), ['00', '01', '02', '03', '04', '05', '06', '07']);
  const all = names.map((n) => readFile(path.join(pack, n))).join('\n');
  assert.deepEqual(all.match(/(?<![A-Z>]-)AUTH-0\d\d|authentication-service-traditional-tdd|§8\.[12]/g) ?? [], [], 'no second ID scheme, no stale file name, no section that does not exist');
  assert.deepEqual(all.match(/locked-account response|mapped locked/gi) ?? [], []);

  const requirements = [...readFile(path.join(pack, '01-business-requirements.md')).matchAll(/^\| (BR-AUTH-001\.\d\d) \|/gm)].map((m) => m[1]);
  assert.equal(requirements.length, 10);
  const backlog = readFile(path.join(pack, '07-delivery-backlog.md'));
  const matrix = backlog.slice(backlog.indexOf('## 7. Traceability'));
  for (const id of requirements) {
    const n = id.slice(-2);
    assert.ok(new RegExp(`BR-AUTH-001\\.(${n}|\\d\\d, \\.${n})`).test(matrix), `${id} has a Story in the traceability matrix`);
  }
  assert.match(matrix, /BR-AUTH-001\.03 \| AUTH-112, AUTH-114/, 'AUTH-114 cites .03, so the matrix lists it for .03');
  assert.match(backlog, /### Story AUTH-114 – Lock login after repeated failures/);
  assert.ok(backlog.split('\n').length < 300, 'the backlog is the slimmed one');
  for (const story of backlog.split(/^### Story /m).slice(1).map((s) => s.split(/^## /m)[0])) assert.equal((story.match(/\*\*References\*\*/g) ?? []).length, 1, 'one References block per Story');
  assert.doesNotMatch(backlog, /^\*\*(EAC|FAC)-/m, 'no acceptance criteria restated at Epic or Feature level');
  assert.match(backlog, /`REQ-INVALID`/);
});

test('the backlog decomposition pack uses the authentication pack IDs and has no single-Story Feature', () => {
  const dir = path.join(SAMPLES, 'backlog-decomposition');
  const text = fs.readdirSync(dir).map((n) => readFile(path.join(dir, n))).join('\n');
  assert.doesNotMatch(text, /US-AUTH-|AUTH-F0|AUTH-EPIC|BR-AUTH-0\d\b|AUTH-001 for|UserLoginSucceeded|AUTH-TDD|AUTH-BR/);
  assert.match(text, /BR-AUTH-001\.04/);
  assert.match(text, /AUTH-FAILED/);
  assert.match(text, /REQ-INVALID/);
  const pack = readFile(path.join(SAMPLES, 'authentication-document-pack', '07-delivery-backlog.md'));
  const stories = (feature) => [...pack.matchAll(new RegExp(`\\*\\*Parent Feature:\\*\\* ${feature}`, 'g'))].length;
  for (const feature of ['AUTH-110', 'AUTH-120', 'AUTH-130']) assert.ok(stories(feature) >= 2, `${feature} holds at least two Stories`);
});

test('the PoC sample is dated after the incident and defect it cites, and its illustrative numbers are physically possible', () => {
  const dir = path.join(SAMPLES, 'engineering-work-samples');
  const poc = readFile(path.join(dir, '03-kafka-parallel-consumer-poc.md'));
  const rca = readFile(path.join(dir, '02-production-rca.md'));
  const defect = readFile(path.join(dir, '01-qe-defect.md'));
  const day = (s, re) => Number(re.exec(s)[1]);
  const incident = day(rca, /\| Incident date \| (\d+) Nov 2026/);
  const found = day(defect, /Found by \/ date \| QE \/ (\d+) Nov 2026/);
  const rcaDate = day(rca, /\| RCA date \| (\d+) Nov 2026/);
  const pocDate = day(poc, /\| Date \| (\d+) Nov 2026/);
  assert.ok(incident < found && found < rcaDate && rcaDate < pocDate, `incident ${incident} < defect ${found} < RCA ${rcaDate} < PoC ${pocDate}`);
  assert.match(defect, /linked on 13 Nov 2026/, 'the defect cites the RCA only from the day the RCA was issued');
  assert.match(poc, /illustrative, not measured/);

  const call = Number(/Average downstream call \| ([\d.]+) s/.exec(poc)[1]);
  const rows = [...poc.matchAll(/^\| ([^|]+) \| (\d+) \| (\d+) msg\/s \| ([\d.]+) s \|/gm)].map((m) => ({ name: m[1], inFlight: Number(m[2]), throughput: Number(m[3]), p95: Number(m[4]) }));
  assert.equal(rows.length, 4);
  for (const r of rows) {
    assert.ok(r.throughput <= r.inFlight / call, `${r.name}: ${r.throughput} msg/s cannot exceed ${r.inFlight} calls in flight / ${call} s`);
    assert.ok(r.throughput >= r.inFlight / (r.p95 * 1.5), `${r.name}: throughput is not absurdly below what the latency allows`);
  }
  const peak = Number(/Peak input rate \| (\d+) records\/s/.exec(poc)[1]);
  assert.ok(peak <= rows[0].inFlight / call, 'the stated peak input is something the sequential baseline can sustain');

  // the RCA's figures follow from the same workload: late payments = peak backlog above normal lag; drain time = backlog / (ceiling - input)
  const ceiling = rows[0].inFlight / call;
  const peakLag = Number(/to ([\d,]+) records/.exec(rca)[1].replace(',', ''));
  const normalLag = Number(/approximately (\d+) to/.exec(rca)[1]);
  assert.equal(Number(/- ([\d,]+) payments were processed later/.exec(rca)[1].replace(',', '')), peakLag - normalLag);
  assert.ok(peakLag < 5000, 'a backlog this size cannot have been built and drained at the stated rates if it is in the tens of thousands');
  const drainSec = (peakLag - normalLag) / (ceiling - peak);
  const [h, m] = /\| (10:\d\d) \| Lag returns to normal/.exec(rca)[1].split(':').map(Number);
  const normalAt = h * 60 + m;
  assert.ok(Math.abs(10 * 60 + 19 + drainSec / 60 - normalAt) < 1.5, 'lag returns to normal when the drain from 10:19 says it does');
  assert.match(rca, /Per-instance concurrency reduced from 4 to 2/);
  assert.match(rca, /restored to 4 and replicas increased from 6 to 9/);
});

test('the defect sample no longer carries a generic workflow diagram or asks to confirm a root cause the RCA states, and nothing links to the removed guide', () => {
  const dir = path.join(SAMPLES, 'engineering-work-samples');
  const defect = readFile(path.join(dir, '01-qe-defect.md'));
  assert.doesNotMatch(defect, /stateDiagram|Defect workflow|Investigation requested/);
  assert.match(defect, /02-production-rca\.md/);
  for (const f of fs.readdirSync(dir)) assert.doesNotMatch(readFile(path.join(dir, f)), /04-pr-review-guide|PR review guide/);
});

// ---- tool and lifecycle neutrality --------------------------------------------------------------------------------------

test('no tracker is named as THE tool: Rally appears under global/ only on the one examples line that also names Jira', () => {
  const offenders = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (/\brally\b/i.test(e.name)) offenders.push(`${path.relative(ROOT, p)} (file name)`);
      readFile(p).split('\n').forEach((line, i) => {
        if (/\brally\b/i.test(line) && !line.includes('Jira')) offenders.push(`${path.relative(ROOT, p)}:${i + 1}`);
      });
    }
  };
  walk(path.join(ROOT, 'global'));
  assert.deepEqual(offenders, []);
});

test('the engineering playbook is lifecycle-neutral and says the level names are its own, once each', () => {
  const playbook = readFile(path.join(PLAYBOOKS, 'engineering-artifacts', 'playbook.md'));
  assert.equal((playbook.match(/any delivery lifecycle \(SDLC, PDLC, waterfall, iterative, agile, hybrid, AI-assisted\)/g) ?? []).length, 1);
  assert.equal((playbook.match(/neutral level names: use the tool's own names/g) ?? []).length, 1);
  assert.equal((playbook.match(/Show only the levels the work justifies/g) ?? []).length, 1, 'the drop-a-level rule stays in section 8 only');
});
