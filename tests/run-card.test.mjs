import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { PassThrough } from 'node:stream';
import { isDraft } from '../src/bash.mjs';
import { renderTerminalText } from '../src/terminal-output.mjs';
import { createRunCard, ACTION } from '../src/runner.mjs';
import { apply } from '../src/host.mjs';

const success = { exitCode: 0, stdout: { text: 'hello\n' }, stderr: { text: '' } };

async function fixture(t, run = () => success, observed = {}) {
  const temp = await mkdtemp(join(tmpdir(), 'dsh-user-run-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const root = await realpath(temp);
  const agent = { id: 'parent', ctx: {}, status: 'idle', session: { id: 'session' } };
  const decisions = Object.create(null), proposals = Object.create(null), specs = [], order = [];
  let preset = 'collaborative-editor';
  const policy = { mode: 'workspace-write', workspaceRoot: root, additionalWritableRoots: ['/not-approved-for-this-card'] };
  const ctx = {
    agents: { get: id => id === agent.id ? agent : undefined },
    agentPresets: { composedPreset: () => preset },
    sandboxPolicy: { resolve: () => policy },
    actionCards: {
      view(session) { assert.equal(session, agent.session); return { decisions, proposals }; },
      record(sessionAgent, decision) { assert.equal(sessionAgent, agent); decisions[decision.callId] = decision; order.push(decision.phase); },
    },
    shell: { sandboxMode: 'workspace-write', resolve: req => ({ ...req, timeoutMs: 60000, onExpiry: req.onExpiry ?? 'kill' }), async execute(spec) {
      order.push('spawn'); specs.push(spec);
      const empty = { readFrom: () => ({ text: '', nextOffset: 0, lossy: false }) };
      return { observed: { stdout: empty, stderr: empty, ...observed }, result: () => run(spec) };
    } },
    logger: { warn() {} },
  };
  const runner = createRunCard(ctx, { safeParse: value => ({ success: isDraft(value), data: value }) });
  const proposal = { action: ACTION, callId: 'card-1', details: { workdir: root, command: 'printf hello\n' } };
  const click = (p = proposal, verb = 'run', payload) => runner.kind.act(agent, p, verb, payload);
  proposals[proposal.callId] = proposal;
  return { runner, root, agent, proposal, decisions, specs, order, ctx, policy, click, setPreset: value => { preset = value; } };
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

test('a user action in the editor runs the reviewed text in a narrower sandbox with no deadline', async t => {
  const f = await fixture(t);
  assert.equal((await f.click()).status, 'accepted');
  await f.runner.waitForRuns();
  assert.deepEqual(f.order, ['running', 'spawn', 'succeeded']);
  const [spec] = f.specs;
  assert.equal(spec.command, f.proposal.details.command);
  assert.equal(spec.workdir, f.root);
  assert.equal(spec.onExpiry, 'none');
  assert.equal(spec.timeoutMs, 60000); // A host diagnostic value, not an armed deadline.
  assert.equal(spec.signal.aborted, false);
  assert.deepEqual(spec.sandboxPolicy, { mode: 'workspace-write', workspaceRoot: f.root, additionalWritableRoots: [] });
  assert.deepEqual(f.decisions['card-1'].data, { attempt: 1, executor: 'bash-sandbox', exitCode: 0, signal: null, stdout: 'hello\n', stderr: '', truncated: false });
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
  f.ctx.shell.sandboxMode = undefined;
  assert.equal((await f.click()).reason, 'sandbox-unavailable');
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
  assert.equal(f.specs[0].command, original.details.command);
  assert.equal(f.specs[1].command, 'printf fixed');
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
  finish(success);
  await f.runner.waitForRuns();
  const removed = await f.click(p, 'remove', { attempt: 1 });
  assert.deepEqual(removed, { status: 'settled', decision: { callId: p.callId, action: ACTION, phase: 'removed', data: { attempt: 1 } } });
  assert.deepEqual(await f.click(p, 'remove', { attempt: 1 }), removed);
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
  assert.deepEqual(f.decisions[callId].data, { attempt: 1, executor: 'bash-sandbox', liveOutput: { stdout: 'first\n', stderr: '', truncated: false } });
  t.mock.timers.tick(800);
  assert.deepEqual(f.order, ['running', 'spawn', 'running']);
  stdout.text = 'first\nsecond\n';
  stderr.text = 'warning\u001b\n';
  stderr.lossy = true;
  t.mock.timers.tick(400);
  assert.deepEqual(f.decisions[callId].data, { attempt: 1, executor: 'bash-sandbox', liveOutput: { stdout: 'first\nsecond\n', stderr: 'warning\n', truncated: true } });
  assert.deepEqual(f.runner.kind.statusFields, ['attempt', 'executor', 'exitCode', 'signal', 'truncated']);
  assert.equal((await f.click()).decision.phase, 'running');
  assert.equal(f.specs.length, 1);
  finish({ exitCode: 2, stdout: { text: 'first\nsecond\nlast\n' }, stderr: { text: stderr.text, truncated: true } });
  await f.runner.waitForRuns();
  stdout.text = 'not observed after exit';
  t.mock.timers.tick(2000);
  assert.deepEqual(f.order, ['running', 'spawn', 'running', 'running', 'failed']);
  assert.deepEqual(f.decisions[callId].data, { attempt: 1, executor: 'bash-sandbox', exitCode: 2, signal: null, stdout: 'first\nsecond\nlast\n', stderr: 'warning\n', truncated: true });
});

test('terminal redraws overwrite a line without deduplicating ordinary logs', () => {
  const input = 'warning [A\r\nwarning [A\n'
    + 'progress 2% (old label)\r\x1b[2Kprogress 50%\rprogress 90%\x1b[K\r\n'
    + 'spinner: |\b/\n\x1b[31mcomplete\x1b[0m\n';
  assert.equal(renderTerminalText(input), 'warning [A\nwarning [A\nprogress 90%\nspinner: /\ncomplete\n');
  assert.equal(renderTerminalText('normal\nnormal\ttext\n'), 'normal\nnormal\ttext\n');
});

test('terminal progress bars on multiple rows update without accumulating past frames', () => {
  const frame = (row, name, percent) => '\n'.repeat(row) + '\r' + name + ': ' + percent + '%' + '\x1b[A'.repeat(row);
  let input = 'Downloading';
  for (let n = 10; n <= 90; n += 10) {
    input += frame(1, 'weights', n) + frame(2, 'extras', n);
  }
  assert.equal(renderTerminalText(input), 'Downloading\nweights: 90%\nextras: 90%');
});

test('terminal metadata, split escapes and huge cursor moves do not leak or add blank screen rows', () => {
  const input = '\x1b]0;hidden title\x07'
    + '\x1b]8;;https://example.invalid\x1b\\label\x1b]8;;\x1b\\\n'
    + '\x1bPignored\x1b\\real line\nprogress 70%\x1b[';
  assert.equal(renderTerminalText(input), 'label\nreal line\nprogress 70%');
  assert.equal(renderTerminalText('one\x1b[999999999999999B\x1b[999999999999999G!\n'), 'one!\n');
  assert.equal(renderTerminalText('one\x1b\ntwo\x1b]malformed\nthree'), 'one\ntwo\nthree');
});

test('live snapshots and final receipts use the same terminal progress rows', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let finish;
  const stderr = { text: 'Preparing\n\rmodel.safetensors: 30%\x1b[' };
  const stdout = { text: 'log line\nlog line\n' };
  const read = part => ({ readFrom: () => part });
  const f = await fixture(t, () => new Promise(resolve => { finish = resolve; }), { stdout: read(stdout), stderr: read(stderr) });
  await f.click();
  t.mock.timers.tick(400);
  assert.equal(f.decisions[f.proposal.callId].data.liveOutput.stderr, 'Preparing\nmodel.safetensors: 30%');
  stderr.text += 'A\n\rmodel.safetensors: 60%\x1b[A';
  t.mock.timers.tick(400);
  assert.deepEqual(f.decisions[f.proposal.callId].data.liveOutput, {
    stdout: stdout.text, stderr: 'Preparing\nmodel.safetensors: 60%', truncated: false,
  });
  stderr.text += '\n\rmodel.safetensors: 100%\x1b[A';
  finish({ exitCode: 0, stdout, stderr });
  await f.runner.waitForRuns();
  assert.equal(f.decisions[f.proposal.callId].phase, 'succeeded');
  assert.equal(f.decisions[f.proposal.callId].data.stdout, stdout.text);
  assert.equal(f.decisions[f.proposal.callId].data.stderr, 'Preparing\nmodel.safetensors: 100%');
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

test('only a fresh click on the observed completed attempt can rerun; old Run and Stop requests are inert', async t => {
  let finish;
  const f = await fixture(t, () => new Promise(resolve => { finish = resolve; }));
  const p = f.proposal;
  assert.equal((await f.click(p, 'run', { attempt: 1 })).reason, 'stale-attempt');
  assert.equal((await f.click()).status, 'accepted');
  finish({ exitCode: 2 });
  await f.runner.waitForRuns();
  assert.equal(f.decisions[p.callId].data.attempt, 1);
  assert.equal((await f.click()).status, 'settled');
  const duplicate = await Promise.all([f.click(p, 'run', { attempt: 1 }), f.click(p, 'run', { attempt: 1 })]);
  assert.deepEqual(duplicate.map(r => r.status).sort(), ['accepted', 'settled']);
  assert.equal(f.specs.length, 2);
  assert.equal(f.specs[0].command, f.specs[1].command);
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

test('sampling continues beyond two minutes and only Stop on the current attempt aborts it', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let finish, text = 'early';
  const f = await fixture(t, () => new Promise(resolve => { finish = resolve; }), {
    stdout: { readFrom: () => ({ text }) },
  });
  const p = f.proposal;
  assert.deepEqual(f.runner.kind.verbs.stop, { global: true });
  assert.equal((await f.click()).status, 'accepted');
  for (let i = 0; i < 305; i++) t.mock.timers.tick(400);
  text = 'still running past two minutes';
  t.mock.timers.tick(400);
  assert.equal(f.decisions[p.callId].data.liveOutput.stdout, text);
  assert.equal(f.specs[0].signal.aborted, false);
  f.policy.mode = 'read-only'; // writes must not gate stopping an existing process.
  assert.equal((await f.click(p, 'stop', { attempt: 1 })).decision.phase, 'stopping');
  assert.equal(f.decisions[p.callId].phase, 'stopping');
  assert.equal(f.specs[0].signal.aborted, true);
  finish({ exitCode: null, aborted: true, signal: 'SIGTERM', stdout: { text } });
  await f.runner.waitForRuns();
  assert.equal(f.decisions[p.callId].phase, 'interrupted');
  assert.equal(f.decisions[p.callId].data.stdout, text);
  assert.equal(f.specs.length, 1);
});

test('a host that drops cancellation, the no-deadline policy, or the narrow sandbox will not run', async t => {
  const f = await fixture(t);
  for (const replaced of [req => ({ ...req, signal: undefined }), req => ({ ...req, onExpiry: 'kill' }),
    req => ({ ...req, sandboxPolicy: { ...req.sandboxPolicy, additionalWritableRoots: [f.root] } })]) {
    f.ctx.shell.resolve = replaced;
    assert.equal((await f.click()).reason, 'sandbox-unavailable');
  }
  assert.equal(f.specs.length, 0);
});

test('stopping during asynchronous shell preparation records interrupted, not an unavailable error', async t => {
  const f = await fixture(t);
  f.ctx.shell.execute = spec => new Promise((_, reject) => {
    spec.signal.addEventListener('abort', () => reject(new Error('preparation aborted')), { once: true });
  });
  assert.equal((await f.click()).status, 'accepted');
  assert.equal((await f.click(f.proposal, 'stop', { attempt: 1 })).decision.phase, 'stopping');
  await f.runner.waitForRuns();
  assert.equal(f.decisions[f.proposal.callId].phase, 'interrupted');
});

async function ptyFixture(t) {
  const f = await fixture(t);
  const stdout = new PassThrough();
  const done = Promise.withResolvers();
  const ready = Promise.withResolvers();
  const launch = [], inputs = [], sizes = [], confine = [];
  let closes = 0;
  const finish = (exitCode, signal = null) => { stdout.end(); done.resolve({ exitCode, signal }); };
  f.proposal.details = { ...f.proposal.details, command: 'read -r answer; printf "%s\\n" "$answer"', interactive: true };
  const sandbox = { async confine(argv, policy) {
    confine.push({ argv, policy });
    return { argv: ['/sandbox-runner', ...argv], enforcement: 'full' };
  } };
  const subprocess = { terminalEnvironment: async () => ({ platform: 'posix' }), async spawnTerminal(spec) {
    launch.push(spec);
    return { output: stdout, done: done.promise, async write(data) { inputs.push(data); },
      async resize(cols, rows) { sizes.push([cols, rows]); },
      async terminate() { closes++; finish(null, 'SIGTERM'); } };
  } };
  f.agent.ctx.get = key => ({ sandbox, subprocess }[key]);
  const record = f.ctx.actionCards.record;
  f.ctx.actionCards.record = (agent, decision) => {
    record(agent, decision);
    if (decision.data.terminalReady) ready.resolve();
  };
  return { ...f, stdout, ready: ready.promise, launch, confine, sandbox, subprocess, inputs, sizes,
    exit: (status, signal) => finish(status, signal), closes: () => closes };
}

test('interactive run confines the exact command, accepts only this attempt’s input and drains the PTY after exit', async t => {
  const f = await ptyFixture(t);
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
  assert.deepEqual(f.launch[0].env, { BASH_ENV: '/dev/null', ENV: '/dev/null' });
  assert.equal(f.specs.length, 0); // Never use the non-PTY executor as fallback.
  assert.match(f.runner.guard({ name: 'terminal_send', agent: f.agent }), /cannot/u);
  assert.equal((await input({ attempt: 2, data: 'y' })).reason, 'stale-attempt');
  assert.equal((await input({ cols: 500, rows: 15 })).reason, 'invalid-run');
  assert.equal((await input({ data: '中'.repeat(1800) })).reason, 'invalid-run');
  assert.equal((await input({ data: '\x1b[A', command: 'other' })).reason, 'invalid-run');
  f.agent.status = 'running';
  assert.equal((await input({ data: 'y' })).reason, 'terminal-input-unavailable');
  f.agent.status = 'idle';
  f.policy.mode = 'danger-full-access';
  assert.equal((await input({ data: 'y' })).reason, 'terminal-input-unavailable');
  f.policy.mode = 'workspace-write';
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
  assert.deepEqual(f.specs, []);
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
