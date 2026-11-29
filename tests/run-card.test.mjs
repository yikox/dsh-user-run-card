import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDraft } from '../src/bash.mjs';
import { createRunCard, ACTION } from '../src/runner.mjs';

const success = { exitCode: 0, stdout: { text: 'hello\n' }, stderr: { text: '' } };

async function fixture(t, run = () => success, observed = {}) {
  const temp = await mkdtemp(join(tmpdir(), 'dsh-user-run-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const root = await realpath(temp);
  const agent = { id: 'parent', ctx: { preset: 'collaborative-editor' }, status: 'idle', session: { id: 'session' } };
  const decisions = Object.create(null), specs = [], order = [];
  const policy = { mode: 'workspace-write', workspaceRoot: root, additionalWritableRoots: ['/not-approved-for-this-card'] };
  const ctx = {
    agents: { get: id => id === agent.id ? agent : undefined },
    agentPresets: { composedPreset: context => context.preset },
    sandboxPolicy: { resolve: () => policy },
    actionCards: {
      view(session) { assert.equal(session, agent.session); return { decisions }; },
      record(sessionAgent, decision) { assert.equal(sessionAgent, agent); decisions[decision.callId] = decision; order.push(decision.phase); },
    },
    shell: { sandboxMode: 'workspace-write', resolve: req => ({ ...req, onExpiry: 'kill' }), async execute(spec) {
      order.push('spawn'); specs.push(spec);
      const empty = { readFrom: () => ({ text: '', nextOffset: 0, lossy: false }) };
      return { observed: { stdout: empty, stderr: empty, ...observed }, result: () => run(spec) };
    } },
    logger: { warn() {} },
  };
  const runner = createRunCard(ctx, { safeParse: value => ({ success: isDraft(value), data: value }) });
  const proposal = { action: ACTION, callId: 'card-1', details: { workdir: root, command: 'printf hello\n' } };
  const click = (p = proposal, verb = 'run', payload) => runner.kind.act(agent, p, verb, payload);
  return { runner, root, agent, proposal, decisions, specs, order, ctx, policy, click };
}

test('proposal only, synthetic verb, and injected action payload do not start a process', async t => {
  const f = await fixture(t);
  assert.ok(isDraft(f.proposal.details));
  assert.deepEqual(f.runner.kind.verbs.run, { global: true, writes: true });
  assert.deepEqual(await f.click(f.proposal, 'prepare'), { status: 'refused', reason: 'invalid-run' });
  assert.equal((await f.click(f.proposal, 'run', { command: 'pwd' })).status, 'refused');
  assert.deepEqual(f.specs, []);
  assert.deepEqual(Object.keys(f.decisions), []);
});

test('one click launches the reviewed text in a narrower workspace sandbox and records the receipt', async t => {
  const f = await fixture(t);
  assert.equal((await f.click()).status, 'accepted');
  await f.runner.waitForRuns();
  assert.deepEqual(f.order, ['running', 'spawn', 'succeeded']);
  const [spec] = f.specs;
  assert.equal(spec.command, f.proposal.details.command);
  assert.equal(spec.workdir, f.root);
  assert.equal(spec.timeoutMs, 120000);
  assert.deepEqual(spec.sandboxPolicy, { mode: 'workspace-write', workspaceRoot: f.root, additionalWritableRoots: [] });
  assert.deepEqual(f.decisions['card-1'].data, { exitCode: 0, signal: null, stdout: 'hello\n', stderr: '', truncated: false });
});

test('concurrent clicks, repetition after success and restart never launch the card twice', async t => {
  const f = await fixture(t);
  const states = (await Promise.all([f.click(), f.click()])).map(r => r.status).sort();
  await f.runner.waitForRuns();
  assert.deepEqual(states, ['accepted', 'settled']);
  assert.equal((await f.click()).status, 'settled');
  f.decisions['card-1'].phase = 'running';
  const restarted = createRunCard(f.ctx, f.runner.kind.details);
  restarted.recover(f.agent);
  assert.equal(f.decisions['card-1'].phase, 'interrupted');
  assert.equal((await restarted.kind.act(f.agent, f.proposal, 'run')).status, 'settled');
  assert.equal(f.specs.length, 1);
});

test('file cards compare the exact UTF-8 script and do not execute a changed or linked script', async t => {
  const f = await fixture(t);
  const command = '#!/usr/bin/env bash\nprintf reviewed\n';
  const scriptPath = join(f.root, 'build.sh');
  await writeFile(scriptPath, command);
  const p = { ...f.proposal, details: { command, workdir: f.root, scriptPath } };
  await writeFile(scriptPath, command.replace('reviewed', 'replaced'));
  assert.equal((await f.click(p)).decision.phase, 'script-changed');
  await writeFile(scriptPath, command);
  const linked = join(f.root, 'linked.sh');
  await symlink(scriptPath, linked);
  assert.equal((await f.click({ ...p, callId: 'link', details: { ...p.details, scriptPath: linked } })).decision.phase, 'script-changed');
  assert.equal((await f.click(p)).decision.phase, 'script-changed');
  assert.equal((await f.click({ ...p, callId: 'fresh' })).status, 'accepted');
  await f.runner.waitForRuns();
  assert.equal(f.specs.length, 1);
  assert.equal(f.specs[0].command, command);
});

test('wrong preset, read-only, full access, and outside directories fail closed', async t => {
  const f = await fixture(t);
  f.agent.ctx.preset = 'standard';
  assert.equal((await f.click()).reason, 'wrong-preset');
  f.agent.ctx.preset = 'collaborative-editor';
  f.policy.mode = 'read-only';
  assert.equal((await f.click()).reason, 'workspace-write-required');
  f.policy.mode = 'danger-full-access';
  assert.equal((await f.click()).reason, 'workspace-write-required');
  f.policy.mode = 'workspace-write';
  const p = { ...f.proposal, details: { ...f.proposal.details, workdir: '/' } };
  assert.equal((await f.click(p)).decision.phase, 'outside-workspace');
  assert.equal(f.specs.length, 0);
});

test('rejects a non-confining executor, invisible controls and sandbox widening', async t => {
  const f = await fixture(t);
  assert.equal(isDraft({ ...f.proposal.details, command: 'echo hi\u202e' }), false);
  assert.equal(isDraft({ ...f.proposal.details, sandbox_permissions: 'danger-full-access' }), false);
  assert.equal(isDraft({ ...f.proposal.details, workdir: join(f.root, 'a') + '/..' }), false);
  f.ctx.shell.sandboxMode = undefined;
  assert.equal((await f.click()).reason, 'workspace-write-required');
  f.ctx.shell.sandboxMode = 'workspace-write';
  f.ctx.shell.resolve = req => ({ ...req, sandboxPolicy: { ...req.sandboxPolicy, mode: 'danger-full-access' } });
  assert.equal((await f.click()).reason, 'sandbox-unavailable');
  assert.equal(f.specs.length, 0);
});

test('completion reports sandbox denial, non-zero status and bounded output without retry', async t => {
  const f = await fixture(t, () => ({ exitCode: 7, stdout: { text: 'a'.repeat(9000) }, stderr: { text: 'denied' }, sandbox: { denied: true } }));
  await f.click();
  await f.runner.waitForRuns();
  const { phase, data } = f.decisions['card-1'];
  assert.equal(phase, 'sandbox-denied');
  assert.equal(data.exitCode, 7);
  assert.equal(data.stderr, 'denied');
  assert.equal(data.stdout.length, 8192);
  assert.equal(data.truncated, true);
  assert.equal((await f.click()).status, 'settled');
  assert.equal(f.specs.length, 1);
});

test('execution cannot be reached via the preset’s other model tools', async t => {
  const f = await fixture(t);
  for (const name of ['cua', 'bash', 'extended_terminal_exec', 'run_code', 'session_dispatch_create', 'session_dispatch_prompt']) {
    assert.match(f.runner.guard({ name, agent: f.agent }), /cannot run commands/u);
  }
  assert.equal(f.runner.guard({ name: 'propose_action', arguments: { action: ACTION }, agent: f.agent }), undefined);
  f.agent.ctx.preset = 'standard';
  assert.equal(f.runner.guard({ name: 'bash', agent: f.agent }), undefined);
  assert.match(f.runner.guard({ name: 'propose_action', arguments: { action: ACTION }, agent: f.agent }), /only in/u);
});

test('deletion records a terminal tombstone without rerunning or affecting other requests', async t => {
  let finish;
  const f = await fixture(t, () => new Promise(resolve => { finish = resolve; }));
  const p = f.proposal;
  assert.deepEqual(f.runner.kind.verbs.remove, { global: true });
  assert.equal((await f.click(p, 'remove')).reason, 'not-finished');
  assert.equal((await f.click()).status, 'accepted');
  assert.equal((await f.click(p, 'remove')).reason, 'not-finished');
  finish(success);
  await f.runner.waitForRuns();
  const removed = await f.click(p, 'remove');
  assert.deepEqual(removed, { status: 'settled', decision: { callId: p.callId, action: ACTION, phase: 'removed' } });
  assert.deepEqual(await f.click(p, 'remove'), removed);
  assert.deepEqual(await f.click(p, 'run'), removed);
  assert.equal(f.specs.length, 1);
  assert.deepEqual(f.order, ['running', 'spawn', 'succeeded', 'removed']);
});

test('stdout and stderr reach the card before exit, without duplicate samples or a second run', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let finish;
  const stdout = { text: '', lossy: false }, stderr = { text: '', lossy: false };
  const reader = part => ({ readFrom(offset) { assert.equal(offset, 0); return part; } });
  const f = await fixture(t, () => new Promise(resolve => { finish = resolve; }), {
    stdout: reader(stdout), stderr: reader(stderr),
  });
  const { callId } = f.proposal;
  assert.deepEqual(await f.click(), { status: 'accepted' });
  t.mock.timers.tick(400);
  assert.deepEqual(f.order, ['running', 'spawn']);
  stdout.text = 'first\n';
  t.mock.timers.tick(400);
  assert.equal(f.decisions[callId].phase, 'running');
  assert.deepEqual(f.decisions[callId].data, { liveOutput: { stdout: 'first\n', stderr: '', truncated: false } });
  t.mock.timers.tick(800);
  assert.deepEqual(f.order, ['running', 'spawn', 'running']);
  stdout.text = 'first\nsecond\n';
  stderr.text = 'warning\u001b\n';
  stderr.lossy = true;
  t.mock.timers.tick(400);
  assert.deepEqual(f.decisions[callId].data, { liveOutput: { stdout: 'first\nsecond\n', stderr: 'warning\n', truncated: true } });
  assert.equal(f.runner.kind.statusFields.includes('liveOutput'), false);
  assert.equal((await f.click()).decision.phase, 'running');
  assert.equal(f.specs.length, 1);
  finish({ exitCode: 2, stdout: { text: 'first\nsecond\nlast\n' }, stderr: { text: stderr.text, truncated: true } });
  await f.runner.waitForRuns();
  stdout.text = 'not observed after exit';
  t.mock.timers.tick(2000);
  assert.deepEqual(f.order, ['running', 'spawn', 'running', 'running', 'failed']);
  assert.deepEqual(f.decisions[callId].data, { exitCode: 2, signal: null, stdout: 'first\nsecond\nlast\n', stderr: 'warning\n', truncated: true });
});

test('live output keeps a bounded Unicode tail and a broken reader does not interrupt the command', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let finish, reads = 0, warnings = 0;
  const f = await fixture(t, () => new Promise(resolve => { finish = resolve; }), {
    stdout: { readFrom() {
      if (++reads > 1) throw new Error('output reader failed');
      return { text: '🧪' + '字'.repeat(8191), lossy: false };
    } },
  });
  f.ctx.logger.warn = () => { warnings++; };
  await f.click();
  t.mock.timers.tick(400);
  assert.deepEqual(f.decisions[f.proposal.callId].data.liveOutput, {
    stdout: '字'.repeat(8191), stderr: '', truncated: true,
  });
  t.mock.timers.tick(1600);
  assert.equal(warnings, 1);
  assert.equal(reads, 2);
  assert.equal(f.specs[0].signal.aborted, false);
  finish(success);
  await f.runner.waitForRuns();
  assert.equal(f.decisions[f.proposal.callId].phase, 'succeeded');
});

test('unloading stops live sampling and waits for the interrupted receipt', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let finish;
  let preview = 'first line\n';
  const f = await fixture(t, () => new Promise(resolve => { finish = resolve; }), {
    stdout: { readFrom: () => ({ text: preview, lossy: false }) },
  });
  assert.equal((await f.click()).status, 'accepted');
  t.mock.timers.tick(400);
  const before = f.decisions[f.proposal.callId];
  assert.equal(before.data.liveOutput.stdout, preview);
  const closing = f.runner.dispose();
  let drained = false;
  void closing.then(() => { drained = true; });
  assert.equal(f.specs[0].signal.aborted, true);
  preview += 'after cancellation\n';
  t.mock.timers.tick(800);
  await new Promise(setImmediate);
  assert.equal(drained, false);
  assert.equal(f.decisions[f.proposal.callId], before);
  finish({ exitCode: null, aborted: true, signal: 'SIGTERM', stdout: { text: 'first line\n' }, stderr: { text: '' } });
  await closing;
  assert.equal(f.decisions[f.proposal.callId].phase, 'interrupted');
  assert.equal(f.specs.length, 1);
});
