import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { aik, copyDemo, edit, ROOT, tmp } from './helpers.mjs';
import { loadConfig } from '../engine/scripts/lib/workspace.mjs';
import { pageTemplatesForProfile, isSoftwareOnlyTemplate } from '../engine/scripts/lib/page-templates.mjs';
import { defaultRolesForProfile } from '../engine/scripts/lib/default-roles-data.mjs';
import { resolveIntent } from '../src/intent.mjs';
import { resolveReport } from '../src/resolve.mjs';
import { resolveAudience, resolveField, resolveProfile } from '../engine/scripts/lib/profile.mjs';

test('demo config without knowledge block validates and defaults software profile and team audience', () => {
  const ws = copyDemo();
  const cfg = loadConfig(ws);
  assert.equal(resolveProfile(cfg), 'software');
  assert.equal(resolveAudience(cfg), 'team');
  assert.equal(cfg.knowledge, undefined);
});

test('schema accepts optional knowledge.field and knowledge.audience', () => {
  const ws = copyDemo();
  edit(ws, 'aik.config.yaml', 'publish: []', `publish: []\nknowledge:\n  profile: general\n  field: retail banking operations\n  audience: team\n`);
  const cfg = loadConfig(ws);
  assert.equal(cfg.knowledge.profile, 'general');
  assert.equal(cfg.knowledge.field, 'retail banking operations');
  assert.equal(resolveAudience(cfg), 'team');
  assert.equal(resolveField(cfg), 'retail banking operations');
});

test('invalid knowledge.audience is rejected', () => {
  const ws = copyDemo();
  edit(ws, 'aik.config.yaml', 'publish: []', 'publish: []\nknowledge:\n  audience: org\n');
  assert.throws(() => loadConfig(ws), /knowledge\.audience/);
});

test('template catalogue hides software-only templates for general profile', () => {
  const general = pageTemplatesForProfile('general');
  assert.ok(general.includes('policy.md'));
  assert.ok(!general.includes('service.md'));
  assert.ok(!general.some((t) => t.startsWith('work/')));
  const software = pageTemplatesForProfile('software');
  assert.ok(software.includes('service.md'));
  assert.ok(isSoftwareOnlyTemplate('component.md'));
});

test('init --profile general installs general default roles', () => {
  const home = tmp('aik-home-gp-');
  const dir = path.join(tmp(), 'ops-aik');
  const r = aik(['init', 'ops-aik', dir, '--team', 'Ops Policy', '--profile', 'general', '--field', 'operations policy'], { env: { AIK_HOME: home } });
  assert.equal(r.status, 0, r.stderr);
  const cfg = loadConfig(dir);
  assert.deepEqual(cfg.roles, defaultRolesForProfile('general'));
  assert.equal(cfg.knowledge.profile, 'general');
  assert.equal(cfg.knowledge.field, 'operations policy');
  assert.ok(fs.existsSync(path.join(dir, 'roles', 'owner.md')));
  assert.ok(!fs.existsSync(path.join(dir, 'roles', 'developer.md')));
});

test('individual workspace hides handover in intent and resolve knowledge', () => {
  const ws = copyDemo();
  edit(ws, 'aik.config.yaml', 'publish: []', 'publish: []\nknowledge:\n  audience: individual\n');
  const hand = resolveIntent('handover this page', { workspacePath: ws });
  assert.equal(hand.action, 'choose');
  assert.ok(hand.hidden_actions?.includes('handover'));
  const rep = resolveReport({ cwd: ws });
  assert.equal(rep.knowledge.audience, 'individual');
  assert.ok(!rep.knowledge.everyday_words.includes('handover'));
});

test('examples/general-demo policy page passes learn check', () => {
  const ws = path.join(ROOT, 'examples/general-demo');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'engine/scripts/learn.mjs'), 'check', 'kb/policies/escalation.md', '--workspace', ws], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr || r.stdout);
});