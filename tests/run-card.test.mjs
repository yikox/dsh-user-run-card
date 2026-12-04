import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { PassThrough } from 'node:stream';
import { isDraft } from '../src/bash.mjs';
import { createRunCard, ACTION } from '../src/runner.mjs';
import { apply } from '../src/host.mjs';

const success = { exitCode: 0 };
const tick = () => new Promise(setImmediate);

async function fixture(t, run = (_spec, output) => { output.write('hello\r\n'); return success; }) {
  const temp = await mkdtemp(join(tmpdir(), 'dsh-user-run-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const root = await realpath(temp);
  const agent = { id: 'parent', ctx: {}, status: 'idle', session: { id: 'session' } };
  const decisions = Object.create(null), proposals = Object.create(null), specs = [], order = [], confinements = [];
  const ready = new Map();
  const readyFor = attempt => {
    if (!ready.has(attempt)) ready.set(attempt, Promise.withResolvers());
    return ready.get(attempt);
  };
  let preset = 'collaborative-editor';
  const policy = { mode: 'workspace-write', workspaceRoot: root, additionalWritableRoots: ['/not-approved-for-this-card'] };
  const sandbox = { async confine(argv, policy, signal) {
    confinements.push({ argv, policy, signal });
    return { argv: ['/sandbox-runner', ...argv], enforcement: 'full' };
  } };
  const subprocess = { async terminalEnvironment() { return { platform: 'posix' }; }, async spawnTerminal(spec) {
    order.push('spawn');
    specs.push(spec);
    const output = new PassThrough();
    const done = Promise.resolve().then(() => run(spec, output)).finally(() => output.end());
    return { output, done, async write() {}, async resize() {}, async terminate() {} };
  } };
  agent.ctx.get = key => ({ sandbox, subprocess }[key]);
  const ctx = {
    agents: { get: id => id === agent.id ? agent : undefined },
    agentPresets: { composedPreset: () => preset },
    sandboxPolicy: { resolve: () => policy },
    actionCards: {
      view(session) { assert.equal(session, agent.session); return { decisions, proposals }; },
      record(sessionAgent, decision) {
        assert.equal(sessionAgent, agent);
        decisions[decision.callId] = decision;
        order.push(decision.phase);
        if (decision.data.terminalReady && decision.phase === 'running') readyFor(decision.data.attempt).resolve();
      },
    },
    logger: { warn() {} },
  };
  const runner = createRunCard(ctx, { safeParse: value => ({ success: isDraft(value), data: value }) });
  const proposal = { action: ACTION, callId: 'card-1', details: { workdir: root, command: 'printf hello\n' } };
  const click = (p = proposal, verb = 'run', payload) => runner.kind.act(agent, p, verb, payload);
  proposals[proposal.callId] = proposal;
  return { runner, root, agent, proposal, decisions, specs, order, ctx, policy, click, sandbox, subprocess, confinements,
    whenReady: (attempt = 1) => readyFor(attempt).promise, setPreset: value => { preset = value; } };
}

async function queryFixture(t) {
  const f = await fixture(t, () => assert.fail('queries must never execute a shell'));
  const nested = join(f.root, 'nested');
  await mkdir(nested);
  const session = f.agent.session;
  const signal = new AbortController().signal;
  const registrations = new Map();
  f.ctx.effect = effect => effect();
  f.ctx.on = () => {};
  f.ctx.agents.list = () => [f.agent];
  f.ctx.actionCards.register = () => {};
  f.ctx.tools = { guard() {}, register: (tool, options) => registrations.set(tool.name, { tool, options }) };
  f.ctx.workingDirectory = { get: target => { assert.equal(target, session); return nested; } };
  f.ctx.fs = {
    async resolve(path, { cwd = f.root, signal } = {}) {
      signal.throwIfAborted();
      const target = resolve(cwd, path);
      return await realpath(target).catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return target;
      });
    },
    contains(parent, child) {
      const rel = relative(parent, child);
      return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep);
    },
    processPath: target => target,
    async stat(target, signal) {
      signal.throwIfAborted();
      const info = await stat(target);
      return { type: info.isFile() ? 'file' : info.isDirectory() ? 'directory' : 'other' };
    },
    async listDir(target, signal) {
      signal.throwIfAborted();
      return (await readdir(target)).sort().map(name => ({ name }));
    },
    async readBytes(target, signal, maxBytes) {
      const bytes = await readFile(target, { signal });
      if (bytes.length > maxBytes) throw Object.assign(new Error('oversized'), { code: 'FS_TOO_LARGE' });
      return bytes;
    },
  };
  apply(f.ctx);
  const { tool, options } = registrations.get('bash_query');
  // Harness rejects unsupported JSON Schema keywords at plugin load time.
  assert.deepEqual(tool.parameters.properties.command, {
    type: 'string', description: 'One read-only query: pwd, ls [-a] [directory], or cat <file>. Quote a path containing spaces.',
  });
  assert.deepEqual(tool.output.schema, {
    type: 'object', additionalProperties: false, required: ['status'], properties: {
      status: { type: 'string', enum: ['ok', 'refused'] }, text: { type: 'string' },
      truncated: { type: 'boolean' }, reason: { type: 'string' },
    },
  });
  return { ...f, nested, query: (command, exec = {}) => tool.execute({ command }, { agent: f.agent, signal, ...exec }), advertised: agent => options.when({ agent }) };
}

test('the editor can query its working directory, list entries and read quoted text without a shell or card', async t => {
  const f = await queryFixture(t);
  await writeFile(join(f.nested, 'hello 世界.txt'), '你好，world\n');
  await writeFile(join(f.nested, '.hidden'), 'hidden');
  assert.equal(f.advertised(f.agent), true);
  assert.deepEqual(await f.query('pwd'), { status: 'ok', text: f.nested + '\n', truncated: false });
  assert.deepEqual(await f.query('ls'), { status: 'ok', text: 'hello 世界.txt\n', truncated: false });
  assert.equal((await f.query('ls -a "."')).text, '.hidden\nhello 世界.txt\n');
  assert.deepEqual(await f.query('cat "hello 世界.txt"'), { status: 'ok', text: '你好，world\n', truncated: false });
  assert.equal((await f.query("cat '" + join(f.nested, '.hidden') + "'")).text, 'hidden');
  assert.deepEqual(f.order, []);
});

test('the read-only query rejects unsupported commands without resolving paths, in every permission mode', async t => {
  const f = await queryFixture(t);
  f.ctx.fs.resolve = () => assert.fail('invalid commands must not access files');
  for (const mode of ['read-only', 'workspace-write', 'danger-full-access']) {
    f.policy.mode = mode;
    for (const text of ['npm test', 'npm install', './build.sh', 'python -m venv .venv', 'cat file > output',
      'cat file | other', 'ls && other', 'cat file\npwd', 'cat $HOME', 'cat *.txt', 'cat -n file', 'cat a b', 'pwd -P']) {
      assert.equal((await f.query(text)).status, 'refused', text);
    }
  }
  assert.deepEqual(f.order, []);
});

test('query access is limited to the live editor root, regular UTF-8 files and the resolved workspace', async t => {
  const f = await queryFixture(t);
  const outdoor = await mkdtemp(join(tmpdir(), 'dsh-query-outside-'));
  t.after(() => rm(outdoor, { recursive: true, force: true }));
  const outside = join(outdoor, 'outside.txt');
  await writeFile(outside, 'not in the workspace');
  await symlink(outside, join(f.nested, 'outside.txt'));
  await writeFile(join(f.nested, 'large.txt'), 'x'.repeat(32769));
  await writeFile(join(f.nested, 'binary.dat'), Buffer.from([0, 255]));
  assert.match((await f.query('cat outside.txt')).reason, /outside the workspace/u);
  assert.match((await f.query('cat "' + outside + '"')).reason, /outside the workspace/u);
  assert.match((await f.query('cat .')).reason, /regular/u);
  assert.match((await f.query('cat large.txt')).reason, /32 KiB/u);
  assert.match((await f.query('cat binary.dat')).reason, /UTF-8/u);
  assert.equal((await f.query('pwd', { parent: {} })).status, 'refused');
  assert.equal((await f.query('pwd', { signal: AbortSignal.abort() })).status, 'refused');
  f.setPreset('standard');
  assert.equal(f.advertised(f.agent), false);
  assert.equal((await f.query('pwd')).status, 'refused');
  f.setPreset('collaborative-editor');
  f.agent.session.header = { origin: 'subagent' };
  assert.equal(f.advertised(f.agent), false);
  assert.equal((await f.query('pwd')).status, 'refused');
});

test('proposal only, synthetic verb, and injected action payload do not start a process', async t => {
  const f = await fixture(t);
  assert.ok(isDraft(f.proposal.details));
  assert.deepEqual(f.runner.kind.verbs.run, { global: true, writes: true });
  assert.deepEqual(await f.click(f.proposal, 'prepare'), { status: 'refused', reason: 'invalid-run' });
  assert.equal((await f.click(f.proposal, 'run', { command: 'pwd' })).status, 'refused');
  assert.deepEqual(f.specs, []);
  assert.deepEqual(Object.keys(f.decisions), []);
});

test('an ordinary card launches only the reviewed command in a narrower sandbox without a deadline', async t => {
  const f = await fixture(t);
  assert.equal((await f.click()).status, 'accepted');
  await f.runner.waitForRuns();
  assert.deepEqual(f.order, ['running', 'spawn', 'running', 'succeeded']);
  const [spec] = f.specs;
  assert.deepEqual(spec.argv, ['/sandbox-runner', '/bin/bash', '--noprofile', '--norc', '-p', '-c', f.proposal.details.command]);
  assert.equal(spec.cwd, f.root);
  assert.equal(spec.signal.aborted, false);
  assert.equal(spec.env.PROMPT_COMMAND, undefined);
  assert.deepEqual(f.confinements[0].policy, { mode: 'workspace-write', workspaceRoot: f.root, additionalWritableRoots: [] });
  const { terminalFrame, ...receipt } = f.decisions['card-1'].data;
  assert.match(terminalFrame.screen, /hello/u);
  assert.deepEqual(receipt, { attempt: 1, executor: 'bash-sandbox', terminalMode: 'command', exitCode: 0, signal: null,
    stdout: 'hello', stderr: '', truncated: false });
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
  assert.equal(f.specs[0].argv.at(-1), command);
});

test('an ordinary Bash choice never widens session permissions, and both executors require a workspace directory', async t => {
  const f = await fixture(t);
  const bash = { executor: 'bash' };
  f.policy.mode = 'read-only';
  assert.equal((await f.click()).reason, 'read-only');
  assert.equal((await f.click(f.proposal, 'run', bash)).reason, 'read-only');
  f.policy.mode = 'workspace-write';
  assert.equal((await f.click(f.proposal, 'run', bash)).reason, 'full-access-required');
  const p = { ...f.proposal, details: { ...f.proposal.details, workdir: '/' } };
  assert.equal((await f.click(p)).decision.phase, 'outside-workspace');
  f.policy.mode = 'danger-full-access';
  assert.equal((await f.click({ ...p, callId: 'outside' }, 'run', bash)).decision.phase, 'outside-workspace');
  assert.equal(f.specs.length, 0);
});

test('rejects a non-confining executor, invisible controls and sandbox widening', async t => {
  const f = await fixture(t);
  assert.equal(isDraft({ ...f.proposal.details, command: 'echo hi\u202e' }), false);
  assert.equal(isDraft({ ...f.proposal.details, sandbox_permissions: 'danger-full-access' }), false);
  assert.equal(isDraft({ ...f.proposal.details, workdir: join(f.root, 'a') + '/..' }), false);
  f.sandbox.confine = undefined;
  assert.equal((await f.click()).reason, 'terminal-unavailable');
  assert.equal(f.specs.length, 0);
});

test('a non-zero ordinary exit retains a bounded terminal frame without retry', async t => {
  const f = await fixture(t, (_spec, output) => {
    output.write('🧪' + '字'.repeat(8191) + '\r\nerror\r\n');
    return { exitCode: 7 };
  });
  await f.click();
  await f.runner.waitForRuns();
  const { phase, data } = f.decisions['card-1'];
  assert.equal(phase, 'failed');
  assert.equal(data.exitCode, 7);
  assert.match(data.stdout, /error$/u);
  assert.ok(data.stdout.length <= 8192);
  assert.doesNotMatch(data.stdout, /^[\udc00-\udfff]/u);
  assert.equal(data.truncated, true);
  assert.ok(Buffer.byteLength(data.terminalFrame.screen) <= 32768);
  assert.equal((await f.click()).status, 'settled');
  assert.equal(f.specs.length, 1);
});

test('other presets cannot propose or start a card, and the editor cannot run or click it through model tools', async t => {
  const f = await fixture(t);
  const proposal = { agent: f.agent, name: 'propose_action', arguments: { action: ACTION, details: f.proposal.details } };
  assert.equal(f.runner.guard(proposal), undefined);
  assert.match(f.runner.guard({ agent: f.agent, name: 'cua' }), /cannot/u);
  assert.match(f.runner.guard({ agent: f.agent, name: 'bash' }), /cannot/u);
  f.setPreset('standard');
  assert.match(f.runner.guard(proposal), /collaborative editor/u);
  f.ctx.sandboxPolicy.resolve = () => assert.fail('should not resolve sandbox for other presets');
  assert.equal((await f.click()).reason, 'wrong-preset');
  assert.deepEqual(f.specs, []);
  assert.deepEqual(Object.keys(f.decisions), []);
});

test('a busy, dead, or child agent cannot start a card', async t => {
  const f = await fixture(t);
  f.agent.status = 'running';
  assert.equal((await f.click()).reason, 'session-busy');
  f.agent.status = 'idle';
  const child = { ...f.agent, session: { id: 'child-session', header: { origin: 'subagent' } } };
  f.ctx.agents.get = () => child;
  assert.equal((await f.runner.kind.act(child, f.proposal, 'run')).reason, 'not-live-root');
  assert.equal((await f.click()).reason, 'not-live-root');
  assert.equal(f.specs.length, 0);
});

test('a new turn or preset switch during file checks prevents an old request from starting', async t => {
  const f = await fixture(t);
  const first = f.click();
  f.agent.status = 'running';
  assert.equal((await first).reason, 'session-busy');
  f.agent.status = 'idle';
  const second = f.click();
  f.setPreset('standard');
  assert.equal((await second).reason, 'wrong-preset');
  assert.equal(f.specs.length, 0);
});

test('a revision refers to a finished card in the same conversation and never edits its command', async t => {
  const f = await fixture(t, () => ({ exitCode: 2 }));
  const original = f.proposal;
  const exec = { agent: f.agent, name: 'propose_action', arguments: { action: ACTION,
    details: { ...original.details, command: 'printf fixed', revises: original.callId } } };
  assert.match(f.runner.guard(exec), /finished run card/u);
  await f.click();
  await f.runner.waitForRuns();
  const first = f.decisions[original.callId];
  assert.match(f.runner.guard({ ...exec, arguments: { ...exec.arguments, details: { ...exec.arguments.details, revises: 'other-session-id' } } }), /this conversation/u);
  assert.equal(f.runner.guard(exec), undefined);
  assert.equal(f.specs.length, 1);
  assert.equal(f.decisions[original.callId], first);
  const revised = { ...original, callId: 'card-2', details: exec.arguments.details };
  assert.equal((await f.click(revised)).status, 'accepted');
  await f.runner.waitForRuns();
  assert.equal(f.specs.length, 2);
  assert.equal(f.specs[0].argv.at(-1), original.details.command);
  assert.equal(f.specs[1].argv.at(-1), 'printf fixed');
  assert.equal(f.decisions[original.callId], first);
});

test('deletion records a terminal tombstone without rerunning or affecting other requests', async t => {
  let finish;
  const f = await fixture(t, () => new Promise(resolve => { finish = resolve; }));
  const p = f.proposal;
  assert.deepEqual(f.runner.kind.verbs.remove, { global: true });
  assert.equal((await f.click(p, 'remove', { attempt: 1 })).reason, 'stale-attempt');
  assert.equal((await f.click()).status, 'accepted');
  assert.equal((await f.click(p, 'remove', { attempt: 1 })).reason, 'not-finished');
  await f.whenReady();
  finish(success);
  await f.runner.waitForRuns();
  const removed = await f.click(p, 'remove', { attempt: 1 });
  assert.deepEqual(removed, { status: 'settled', decision: { callId: p.callId, action: ACTION, phase: 'removed', data: { attempt: 1 } } });
  assert.deepEqual(await f.click(p, 'remove', { attempt: 1 }), removed);
  assert.deepEqual(await f.click(p, 'run'), removed);
  assert.equal(f.specs.length, 1);
  assert.deepEqual(f.order, ['running', 'spawn', 'running', 'succeeded', 'removed']);
});

test('normal and interactive cards use the same bounded terminal snapshots', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const f = await ptyFixture(t, false);
  await f.click();
  await f.ready;
  const { callId } = f.proposal;
  await f.feed('warning\r\nwarning\r\nprogress 2%\r\x1b[2Kprogress 50%');
  t.mock.timers.tick(400);
  assert.equal(f.decisions[callId].data.liveOutput.stdout, 'warning\nwarning\nprogress 50%');
  const unchanged = f.decisions[callId];
  t.mock.timers.tick(1200);
  assert.equal(f.decisions[callId], unchanged);
  await f.feed('\rprogress 90%\x1b[K\r\n\x1b]52;c;bm8=\x07\x1b[32mcomplete\x1b[0m');
  t.mock.timers.tick(400);
  const preview = f.decisions[callId].data.liveOutput;
  assert.equal(preview.stdout, 'warning\nwarning\nprogress 90%\ncomplete');
  assert.match(preview.terminalFrame.screen, /\x1b\[[0-9;]*32mcomplete/u);
  assert.doesNotMatch(preview.terminalFrame.screen, /\x1b\]52/u);
  assert.deepEqual(f.runner.kind.statusFields, ['attempt', 'executor', 'terminalMode', 'exitCode', 'signal', 'truncated']);
  f.exit(0);
  await f.runner.waitForRuns();
  assert.deepEqual(f.decisions[callId].data.terminalFrame, preview.terminalFrame);
  assert.equal(f.decisions[callId].data.stdout, preview.stdout);
  assert.equal(f.launch.length, 1);
});

test('unloading stops live sampling and waits for the interrupted receipt', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const ended = Promise.withResolvers();
  const f = await fixture(t, (_spec, stream) => { stream.write('first line\r\n'); return ended.promise; });
  assert.equal((await f.click()).status, 'accepted');
  await f.whenReady();
  const before = f.decisions[f.proposal.callId];
  const closing = f.runner.dispose();
  let drained = false;
  void closing.then(() => { drained = true; });
  assert.equal(f.specs[0].signal.aborted, true);
  t.mock.timers.tick(800);
  await tick();
  assert.equal(drained, false);
  assert.equal(f.decisions[f.proposal.callId], before);
  ended.resolve({ exitCode: null, signal: 'SIGTERM' });
  await closing;
  assert.equal(f.decisions[f.proposal.callId].phase, 'interrupted');
  assert.equal(f.decisions[f.proposal.callId].data.stdout, 'first line');
  assert.equal(f.specs.length, 1);
});

test('only a fresh click on the observed completed attempt can rerun; old Run and Stop requests are inert', async t => {
  let finish;
  const f = await fixture(t, () => new Promise(resolve => { finish = resolve; }));
  const p = f.proposal;
  assert.equal((await f.click(p, 'run', { attempt: 1 })).reason, 'stale-attempt');
  assert.equal((await f.click()).status, 'accepted');
  await f.whenReady();
  finish({ exitCode: 2 });
  await f.runner.waitForRuns();
  assert.equal(f.decisions[p.callId].data.attempt, 1);
  assert.equal((await f.click()).status, 'settled');
  const duplicate = await Promise.all([f.click(p, 'run', { attempt: 1 }), f.click(p, 'run', { attempt: 1 })]);
  assert.deepEqual(duplicate.map(r => r.status).sort(), ['accepted', 'settled']);
  await f.whenReady(2);
  assert.equal(f.specs.length, 2);
  assert.equal(f.specs[0].argv.at(-1), f.specs[1].argv.at(-1));
  assert.equal(f.decisions[p.callId].data.attempt, 2);
  assert.equal((await f.click(p, 'stop', { attempt: 1 })).reason, 'stale-attempt');
  assert.equal((await f.click(p, 'remove', { attempt: 1 })).reason, 'stale-attempt');
  assert.equal(f.specs[1].signal.aborted, false);
  finish(success);
  await f.runner.waitForRuns();
  assert.equal((await f.click(p, 'run', { attempt: 1 })).decision.data.attempt, 2);
  assert.equal((await f.click(p, 'run', { attempt: 2, command: 'pwd' })).reason, 'invalid-run');
  assert.equal(f.specs.length, 2);
});

test('rerun rechecks a reviewed file and will not start if its content changed', async t => {
  const f = await fixture(t);
  const scriptPath = join(f.root, 'check.sh');
  const command = f.proposal.details.command;
  await writeFile(scriptPath, command);
  const p = { ...f.proposal, details: { ...f.proposal.details, scriptPath } };
  assert.equal((await f.click(p)).status, 'accepted');
  await f.runner.waitForRuns();
  await writeFile(scriptPath, 'printf changed');
  assert.equal((await f.click(p, 'run', { attempt: 1 })).decision.phase, 'script-changed');
  assert.equal(f.decisions[p.callId].data.attempt, 2);
  assert.equal((await f.click(p, 'run', { attempt: 2 })).status, 'settled');
  assert.equal(f.specs.length, 1);
});

test('a shell can stay open beyond two minutes and only its current attempt can stop it', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const f = await ptyFixture(t);
  const p = f.proposal;
  assert.deepEqual(f.runner.kind.verbs.stop, { global: true });
  assert.equal((await f.click()).status, 'accepted');
  await f.ready;
  t.mock.timers.tick(122000);
  await f.feed('still running past two minutes');
  t.mock.timers.tick(400);
  assert.equal(f.decisions[p.callId].data.liveOutput.stdout, 'still running past two minutes');
  assert.equal(f.launch[0].signal.aborted, false);
  assert.equal((await f.click(p, 'stop', { attempt: 2 })).reason, 'stale-attempt');
  f.policy.mode = 'read-only'; // writes must not gate stopping an existing process.
  assert.equal((await f.click(p, 'stop', { attempt: 1 })).decision.phase, 'stopping');
  await f.runner.waitForRuns();
  assert.equal(f.launch[0].signal.aborted, true);
  assert.equal(f.decisions[p.callId].phase, 'interrupted');
  assert.equal(f.decisions[p.callId].data.stdout, 'still running past two minutes');
  assert.equal(f.closes(), 1);
});

test('stopping during asynchronous sandbox preparation aborts without launching a PTY', async t => {
  const f = await fixture(t);
  const checking = Promise.withResolvers();
  f.sandbox.confine = (_argv, _policy, signal) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('preparation aborted')), { once: true });
    checking.resolve();
  });
  assert.equal((await f.click()).status, 'accepted');
  await checking.promise;
  assert.equal((await f.click(f.proposal, 'stop', { attempt: 1 })).decision.phase, 'stopping');
  await f.runner.waitForRuns();
  assert.equal(f.decisions[f.proposal.callId].phase, 'interrupted');
  assert.equal(f.specs.length, 0);
});

async function ptyFixture(t, interactive = true) {
  const f = await fixture(t);
  const stdout = new PassThrough();
  const done = Promise.withResolvers();
  const inputs = [], sizes = [];
  let closes = 0, parsed;
  const finish = (exitCode, signal = null) => { stdout.end(); done.resolve({ exitCode, signal }); };
  f.proposal.details.command = 'read -r answer; printf "%s\n" "$answer"';
  if (interactive) f.proposal.details.interactive = true;
  const output = {
    async *[Symbol.asyncIterator]() {
      for await (const chunk of stdout) {
        yield chunk;
        parsed?.resolve();
        parsed = undefined;
      }
    },
    destroy() { stdout.destroy(); },
  };
  f.subprocess.spawnTerminal = async spec => {
    f.specs.push(spec);
    return { output, done: done.promise, async write(data) { inputs.push(data); },
      async resize(cols, rows) { sizes.push([cols, rows]); },
      async terminate() { closes++; finish(null, 'SIGTERM'); } };
  };
  return { ...f, stdout, ready: f.whenReady(), launch: f.specs, confine: f.confinements, inputs, sizes,
    feed(text) { parsed = Promise.withResolvers(); stdout.write(text); return parsed.promise; },
    exit: finish, closes: () => closes };
}

test('a one-shot PTY accepts only this attempt’s input and drains the PTY after exit', async t => {
  const f = await ptyFixture(t, false);
  const p = f.proposal;
  const input = payload => f.click(p, 'terminal-input', { attempt: 1, id: randomUUID(), ...payload });
  assert.equal(isDraft({ ...p.details, interactive: false }), false);
  assert.equal(isDraft({ ...p.details, interactive: 'true' }), false);
  assert.equal(f.launch.length, 0);
  assert.equal((await input({ data: 'y' })).reason, 'stale-attempt');
  assert.equal((await f.click(p, 'run', { interactive: true })).reason, 'invalid-run');
  assert.equal((await f.click()).status, 'accepted');
  await f.ready;
  assert.deepEqual(f.confine[0].argv, ['/bin/bash', '--noprofile', '--norc', '-p', '-c', p.details.command]);
  assert.deepEqual(f.confine[0].policy, { mode: 'workspace-write', workspaceRoot: f.root, additionalWritableRoots: [] });
  assert.deepEqual(f.launch[0].argv.slice(1), f.confine[0].argv);
  assert.equal(f.launch[0].cwd, f.root);
  assert.equal(f.launch[0].env.BASH_ENV, '/dev/null');
  assert.equal(f.launch[0].env.PROMPT_COMMAND, undefined);
  assert.match(f.runner.guard({ name: 'terminal_send', agent: f.agent }), /cannot/u);
  assert.equal((await input({ attempt: 2, data: 'y' })).reason, 'stale-attempt');
  assert.equal((await input({ cols: 500, rows: 15 })).reason, 'invalid-run');
  assert.equal((await input({ data: '中'.repeat(1800) })).reason, 'invalid-run');
  assert.equal((await input({ data: '\x1b[A', command: 'other' })).reason, 'invalid-run');
  f.agent.status = 'running';
  assert.equal((await input({ data: 'y' })).reason, 'terminal-input-unavailable');
  f.agent.status = 'idle';
  const msg = { attempt: 1, id: randomUUID(), data: '中文 y' };
  const oldDecision = f.decisions[p.callId];
  assert.equal((await input(msg)).decision.data.inputId, msg.id);
  assert.equal((await input(msg)).decision.data.inputId, msg.id);
  await input({ data: '\x1b[A' });
  await input({ data: '\r' });
  await input({ data: '\x03' });
  assert.equal((await input({ cols: 120, rows: 30 })).status, 'settled');
  assert.deepEqual(f.sizes, [[120, 30]]);
  assert.equal(f.decisions[p.callId], oldDecision); // Keystrokes have no durable card event.
  assert.deepEqual(f.inputs, ['中文 y', '\x1b[A', '\r', '\x03']);
  f.stdout.write(Buffer.from('Prompt 10%\r\x1b[2KPrompt 90%\r\n\x1b[32mDone\x1b[0m\r\n'));
  f.exit(7);
  await f.runner.waitForRuns();
  assert.equal(f.decisions[p.callId].phase, 'failed');
  assert.equal(f.decisions[p.callId].data.exitCode, 7);
  assert.equal(f.decisions[p.callId].data.stdout, 'Prompt 90%\nDone');
  const { terminalFrame } = f.decisions[p.callId].data;
  assert.deepEqual([terminalFrame.cols, terminalFrame.rows], [120, 30]);
  assert.match(terminalFrame.screen, /Prompt 90%/u);
  assert.match(terminalFrame.screen, /\x1b\[[0-9;]*32mDone/u);
  assert.equal(f.closes(), 1);
  assert.equal((await input({ data: 'late' })).reason, 'terminal-input-unavailable');
  assert.equal(f.inputs.length, 4);
});

test('an interactive card runs the first command once and accepts more input until Bash exits', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const f = await ptyFixture(t);
  const p = f.proposal;
  p.details.command = "printf '%s\\n' 'first $literal; command'; exit 7";
  const followups = [];
  f.agent.followup = message => followups.push(message);
  assert.equal((await f.click(p, 'run', { sendResult: true })).status, 'accepted');
  await f.ready;
  const [spec] = f.launch;
  const { argv, policy } = f.confine[0];
  assert.deepEqual(argv, ['/bin/bash', '--noprofile', '--norc', '-p', '-i', '-s', '--', p.details.command]);
  assert.deepEqual(spec.argv.slice(1), argv);
  assert.equal(policy.mode, 'workspace-write');
  assert.deepEqual(policy.additionalWritableRoots, []);
  assert.deepEqual(f.inputs, []); // The reviewed command is not injected through the terminal input channel.

  // Check the exact startup argv and environment against Bash itself (PTY lifecycle remains mocked).
  const probe = spawnSync(argv[0], argv.slice(1), { cwd: f.root, encoding: 'utf8', timeout: 3000,
    env: { ...spec.env, HOME: f.root, TERM: 'dumb', PS1: 'CARD-PROMPT> ' },
    input: 'export CARD_TEST=ready\nprintf "%s\\n" "$CARD_TEST"\nexit 3\n' });
  assert.ifError(probe.error);
  assert.equal(probe.status, 3, probe.stderr);
  assert.equal(probe.stdout, 'first $literal; command\n\n[exit 7]\nready\n');
  assert.match(probe.stderr, /CARD-PROMPT>/u);

  await f.feed('first result\r\n[exit 7]\r\nworkspace$ ');
  t.mock.timers.tick(400);
  assert.equal(f.decisions[p.callId].phase, 'running');
  assert.equal(f.decisions[p.callId].data.terminalMode, 'shell');
  assert.equal(f.decisions[p.callId].data.exitCode, undefined);
  assert.deepEqual(followups, []);
  assert.equal((await f.click(p, 'terminal-input', { attempt: 1, id: randomUUID(), data: 'exit 3\r' })).status, 'settled');
  assert.deepEqual(f.inputs, ['exit 3\r']);
  assert.equal(f.launch.length, 1);
  f.exit(3);
  await f.runner.waitForRuns();
  assert.equal(f.decisions[p.callId].phase, 'failed');
  assert.equal(f.decisions[p.callId].data.exitCode, 3);
  assert.equal(followups.length, 1);
  const receipt = JSON.parse(followups[0].content[0].text.split('\n\n').at(-1));
  assert.equal(receipt.terminalMode, 'shell');
  assert.match(receipt.terminal, /first result/u);
  assert.equal(receipt.terminalFrame, undefined);
});

test('changing session permissions closes a quiet shell without sending output', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const f = await ptyFixture(t);
  f.policy.mode = 'danger-full-access';
  const followups = [];
  f.agent.followup = message => followups.push(message);
  assert.equal((await f.click(f.proposal, 'run', { executor: 'bash', sendResult: true })).status, 'accepted');
  await f.ready;
  assert.equal(f.confine.length, 0);
  f.policy.mode = 'workspace-write';
  t.mock.timers.tick(400);
  await f.runner.waitForRuns();
  assert.equal(f.decisions[f.proposal.callId].phase, 'interrupted');
  assert.equal(f.closes(), 1);
  assert.deepEqual(followups, []);
  assert.equal((await f.click(f.proposal, 'terminal-input', { attempt: 1, id: randomUUID(), data: 'late' })).reason, 'terminal-input-unavailable');
});

test('interactive commands never fall back to an ordinary shell or a weaker sandbox', async t => {
  const f = await ptyFixture(t);
  f.sandbox.confine = async argv => ({ argv: ['/sandbox-runner', ...argv], enforcement: 'partial' });
  await f.click();
  await f.runner.waitForRuns();
  assert.equal(f.decisions[f.proposal.callId].phase, 'terminal-unavailable');
  f.sandbox.confine = async argv => ({ argv, enforcement: 'full' });
  await f.click(f.proposal, 'run', { attempt: 1 });
  await f.runner.waitForRuns();
  assert.equal(f.decisions[f.proposal.callId].phase, 'terminal-unavailable');
  f.sandbox.confine = async argv => { f.policy.mode = 'read-only'; return { argv: ['/sandbox-runner', ...argv], enforcement: 'full' }; };
  await f.click(f.proposal, 'run', { attempt: 2 });
  await f.runner.waitForRuns();
  assert.equal(f.decisions[f.proposal.callId].phase, 'workspace-changed');
  assert.deepEqual(f.launch, []);
});

test('Stop terminates a card PTY and revokes write access until a fresh run', async t => {
  const f = await ptyFixture(t);
  await f.click();
  await f.ready;
  const stop = await f.click(f.proposal, 'stop', { attempt: 1 });
  assert.equal(stop.decision.phase, 'stopping');
  const late = await f.click(f.proposal, 'terminal-input', { attempt: 1, id: randomUUID(), data: 'late' });
  assert.equal(late.reason, 'terminal-input-unavailable');
  await f.runner.waitForRuns();
  assert.equal(f.decisions[f.proposal.callId].phase, 'interrupted');
  assert.equal(f.closes(), 1);
  assert.deepEqual(f.inputs, []);
});
