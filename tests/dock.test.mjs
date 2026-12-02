import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { randomUUID } from 'node:crypto';
import { ACTION } from '../src/runner.mjs';

async function dockFixture(reply = () => ({ ok: true, value: { status: 'accepted' } }), executionAvailable = true) {
  let plugin, hook = 0;
  const entries = new Map();
  const values = [], calls = [], layoutEffects = [], appended = [];
  const binding = { sessionId: 'session' };
  let currentBinding = binding, draft = 'existing draft', draftResult = 'applied';
  const h = (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) });
  const react = {
    createElement: h, useId: () => 'script-panel', useCallback: fn => fn,
    useEffect() {},
    useLayoutEffect(fn) { layoutEffects.push(fn); },
    useRef(value) { const i = hook++; return values[i] ??= { current: value }; },
    useState(initial) {
      const i = hook++;
      if (!Object.hasOwn(values, i)) values[i] = initial;
      return [values[i], value => { values[i] = typeof value === 'function' ? value(values[i]) : value; }];
    },
  };
  runInNewContext(await readFile(new URL('../client.js', import.meta.url), 'utf8'), {
    crypto: { randomUUID }, window: { __ModuleLoader__: { load: spec => { plugin = spec.factory(() => react); } } },
  });
  const services = {
    effect: fn => fn(), locale: { register() {} }, actionCards: { register() {} },
    sessions: { binding: id => id === 'session' ? currentBinding : undefined },
    conversation: { input: { requestDraftInitialization(target, options) {
      assert.equal(target, binding);
      assert.equal(options.whenDraftExists, 'append');
      appended.push(options.prompt);
      if (draftResult === 'applied') draft += '\n\n' + options.prompt;
      return draftResult;
    } } },
    slots: {
      inject(_slot, fn) { fn(); },
      register(registration, component) { entries.set(registration.name, { registration, component }); },
    },
    remote: { actionCards: { async act(...args) {
      // The Typert gateway checks the positional count even for optional payloads.
      assert.equal(args.length, 4, 'actionCards/act expects four positional arguments');
      calls.push(args.map(value => typeof value === 'object' && value !== null ? JSON.parse(JSON.stringify(value)) : value));
      return reply(...args);
    } } },
  };
  plugin.apply(new Proxy(services, {
    get(target, key, receiver) {
      if (key !== 'effect' && !plugin.inject.includes(key)) throw new Error('undeclared Cordis service: ' + key);
      return Reflect.get(target, key, receiver);
    },
  }));
  const proposal = { action: ACTION, title: 'Review command', turn: 1, callId: 'card-1', details: { command: 'printf hello\nprintf world\n', workdir: '/workspace' } };
  const view = { proposals: { 'card-1': proposal }, decisions: {} };
  const walk = node => {
    if (Array.isArray(node)) return node.flatMap(walk);
    if (!node || typeof node !== 'object') return [];
    if (typeof node.type === 'function') return walk(node.type(node.props));
    return [node, ...node.children.flatMap(walk)];
  };
  const { registration: descriptor, component: dock } = entries.get('conversation.input.dock');
  const bound = descriptor.inject('session');
  const render = (busy = false, next = view) => {
    hook = 0;
    layoutEffects.length = 0;
    return walk(dock({ ...bound, useProjection: key => {
      if (key === 'agentPreset') return executionAvailable ? 'collaborative-editor' : 'standard';
      assert.equal(key, 'actionCards');
      return next;
    }, t: key => key, useSession: select => select({ running: busy }) }));
  };
  return { descriptor, calls, render, proposal, view, layoutEffects, appended, getDraft: () => draft,
    lockDraft: () => { draftResult = 'blocked'; }, replaceBinding: () => { currentBinding = { sessionId: 'session' }; } };
}
const by = (nodes, attr, value) => nodes.find(node => node.props[attr] === value);

test('the todo dock shows the reviewed script first and keeps execution options above a folded card', async () => {
  const f = await dockFixture();
  assert.equal(f.descriptor.name, 'conversation.input.dock');
  assert.equal(f.descriptor.order, 1);
  assert.deepEqual(f.render(false, undefined).filter(n => Object.hasOwn(n.props, 'data-user-run-dock')).length, 1);
  assert.deepEqual(f.render(false, { proposals: {} }), []);
  const expanded = f.render();
  assert.ok(by(expanded, 'data-run-icon', 'play'));
  const toggle = by(expanded, 'aria-expanded', true);
  assert.equal(toggle.props['aria-controls'], 'script-panel');
  assert.deepEqual(expanded.filter(node => node.type === 'pre').map(node => node.children[0]), [f.proposal.details.command]);
  assert.equal(by(expanded, 'aria-label', 'sendResult').props.checked, false);
  toggle.props.onClick();
  const collapsed = f.render();
  assert.equal(collapsed.some(node => node.type === 'pre'), false);
  assert.ok(by(collapsed, 'aria-label', 'sendResult'));
  assert.equal(collapsed.find(node => node.type === 'select').props.value, 'bash-sandbox');
  assert.deepEqual(f.calls, []);
});

test('only a trusted triangle click starts one request, showing a spinner while running', async () => {
  const f = await dockFixture();
  assert.equal(by(f.render(true), 'aria-label', 'run').props.disabled, true);
  const play = by(f.render(), 'aria-label', 'run');
  play.props.onClick({ nativeEvent: { isTrusted: false } });
  assert.deepEqual(f.calls, []);
  play.props.onClick({ nativeEvent: { isTrusted: true } });
  play.props.onClick({ nativeEvent: { isTrusted: true } });
  assert.deepEqual(f.calls, [['session', 'card-1', 'run', undefined]]);
  const submitting = f.render();
  assert.ok(by(submitting, 'data-run-icon', 'spinner'));
  assert.equal(by(submitting, 'className', 'dsh-run-code').props.open, false);
  assert.equal(by(submitting, 'className', 'dsh-run-output').props.open, true);
  assert.equal(by(submitting, 'aria-label', 'run'), undefined);
  f.view.decisions['card-1'] = { phase: 'running' };
  assert.ok(by(f.render(), 'data-run-icon', 'spinner'));
  f.view.decisions['card-1'] = { phase: 'succeeded', data: { exitCode: 0, stdout: 'hello\nworld\n' } };
  const done = f.render();
  assert.equal(by(done, 'data-run-icon', 'spinner'), undefined);
  assert.equal(by(done, 'aria-label', 'run'), undefined);
  assert.equal(by(done, 'className', 'dsh-run-output').props.open, true);
  assert.ok(done.some(node => node.type === 'pre' && node.children[0] === 'hello\nworld\n'));
});

test('an active run stays visible when a newer request is created', async () => {
  const f = await dockFixture();
  f.view.proposals['card-2'] = { ...f.proposal, turn: 2, callId: 'card-2', title: 'New command' };
  f.view.decisions['card-1'] = { phase: 'running' };
  const rows = f.render();
  assert.ok(by(rows, 'data-run-icon', 'spinner'));
  assert.ok(rows.some(node => node.type === 'summary' && node.children[0] === 'other'));
  assert.equal(by(rows, 'aria-label', 'run'), undefined);
});

test('delete icon is shown only for finished runs and removed cards stay out of the dock', async () => {
  const f = await dockFixture();
  assert.equal(by(f.render(), 'aria-label', 'remove'), undefined);
  f.view.decisions['card-1'] = { phase: 'running' };
  assert.equal(by(f.render(), 'aria-label', 'remove'), undefined);
  f.view.decisions['card-1'] = { phase: 'failed' };
  const nodes = f.render();
  const remove = by(nodes, 'aria-label', 'remove');
  assert.ok(by(nodes, 'data-run-icon', 'trash'));
  remove.props.onClick({ nativeEvent: { isTrusted: false } });
  assert.deepEqual(f.calls, []);
  remove.props.onClick({ nativeEvent: { isTrusted: true } });
  remove.props.onClick({ nativeEvent: { isTrusted: true } });
  assert.deepEqual(f.calls, [['session', 'card-1', 'remove', { attempt: 1 }]]);
  f.view.decisions['card-1'] = { phase: 'removed' };
  assert.equal(by(f.render(), 'data-user-run-dock', ''), undefined);
  assert.equal(by(f.render(), 'aria-label', 'run'), undefined);
  f.view.proposals['card-2'] = { ...f.proposal, callId: 'card-2', turn: 2 };
  assert.ok(by(f.render(), 'data-user-run-dock', ''));
  assert.equal(f.render().some(node => node.type === 'summary' && node.children[0] === 'other'), false);
});

test('the dismiss button passes the optional payload slot without starting a run', async () => {
  const f = await dockFixture();
  const dismiss = f.render().find(node => node.type === 'button' && node.children[0] === 'cancel');
  assert.ok(dismiss);
  dismiss.props.onClick({ nativeEvent: { isTrusted: true } });
  assert.deepEqual(f.calls, [['session', 'card-1', 'dismiss', undefined]]);
});

test('submission spins immediately, then remains spinning on confirmed run until the recorded result', async () => {
  let reply;
  const f = await dockFixture(() => new Promise(resolve => { reply = resolve; }));
  by(f.render(), 'aria-label', 'run').props.onClick({ nativeEvent: { isTrusted: true } });
  const submitting = f.render();
  assert.equal(by(submitting, 'role', 'status').children[0], 'submitting');
  assert.ok(by(submitting, 'data-run-icon', 'spinner'));
  assert.equal(by(submitting, 'aria-label', 'run'), undefined);
  reply({ ok: true, value: { status: 'accepted' } });
  await new Promise(setImmediate);
  const running = f.render();
  assert.equal(by(running, 'role', 'status').children[0], 'running');
  assert.ok(by(running, 'data-run-icon', 'spinner'));
  f.view.decisions['card-1'] = { phase: 'succeeded', data: { exitCode: 0 } };
  const finished = f.render();
  assert.equal(by(finished, 'role', 'status').children[0], 'succeeded');
  assert.equal(by(finished, 'data-run-icon', 'spinner'), undefined);
  assert.equal(f.calls.length, 1);
});

test('a lost reply preserves its error code, never retries, and yields to later recorded progress', async () => {
  const f = await dockFixture(() => ({ ok: false, error: { code: 'gateway/context-unavailable' } }));
  const play = by(f.render(), 'aria-label', 'run');
  play.props.onClick({ nativeEvent: { isTrusted: true } });
  await new Promise(setImmediate);
  const unknown = f.render();
  assert.equal(by(unknown, 'role', 'status').children[0], 'unknown');
  assert.equal(by(unknown, 'data-run-icon', 'spinner'), undefined);
  assert.equal(by(unknown, 'aria-label', 'run'), undefined);
  assert.ok(unknown.some(node => node.type === 'code' && node.children[0] === 'gateway/context-unavailable'));
  f.view.decisions['card-1'] = { phase: 'running' };
  assert.equal(by(f.render(), 'role', 'status').children[0], 'running');
  assert.ok(by(f.render(), 'data-run-icon', 'spinner'));
  f.view.decisions['card-1'] = { phase: 'failed', data: { exitCode: 2 } };
  assert.equal(by(f.render(), 'role', 'status').children[0], 'failed');
  assert.equal(by(f.render(), 'data-run-icon', 'spinner'), undefined);
  assert.equal(f.calls.length, 1);
});

test('an explicit refusal does not masquerade as a missing receipt', async () => {
  const f = await dockFixture(() => ({ ok: true, value: { status: 'refused', reason: 'read-only' } }));
  by(f.render(), 'aria-label', 'run').props.onClick({ nativeEvent: { isTrusted: true } });
  await new Promise(setImmediate);
  assert.equal(by(f.render(), 'role', 'status').children[0], 'read-only');
  assert.equal(by(f.render(), 'data-run-icon', 'spinner'), undefined);
  assert.equal(f.calls.length, 1);
});

test('a settled receipt renders its result before the observation catches up', async () => {
  const f = await dockFixture((_session, callId) => ({ ok: true, value: { status: 'settled', decision: { callId, action: ACTION, phase: 'succeeded', data: { exitCode: 0 } } } }));
  by(f.render(), 'aria-label', 'run').props.onClick({ nativeEvent: { isTrusted: true } });
  await new Promise(setImmediate);
  assert.equal(by(f.render(), 'role', 'status').children[0], 'succeeded');
  assert.equal(by(f.render(), 'data-run-icon', 'spinner'), undefined);
  assert.equal(by(f.render(), 'aria-label', 'run'), undefined);
});

test('the top executor selector precedes the directory and intact command block', async () => {
  const f = await dockFixture();
  f.proposal.brief = 'Waits without writing files.';
  f.proposal.details.command = '  sleep 10\n';
  const expanded = f.render();
  assert.equal(by(expanded, 'data-user-run-dock', '').props['aria-label'], 'panel');
  assert.equal(expanded.some(node => node.children.includes('panel')), false);
  assert.equal(expanded.filter(node => node.children.includes(f.proposal.title)).length, 1);
  assert.equal(expanded.some(node => node.children.includes(f.proposal.brief)), false);
  const row = by(expanded, 'className', 'dsh-run-inputs');
  const entries = row.children.filter(Boolean).map(span => [span.children[0], span.children[2].children[0]]);
  assert.deepEqual(entries, [['workdir', '/workspace']]);
  const selector = expanded.find(node => node.type === 'select');
  assert.equal(selector.props.value, 'bash-sandbox');
  assert.ok(expanded.indexOf(selector) < expanded.indexOf(row));
  const commandBlock = by(expanded, 'aria-label', 'command');
  assert.equal(commandBlock.type, 'pre');
  assert.equal(commandBlock.children[0], '  sleep 10\n');
  const detail = by(expanded, 'id', by(expanded, 'aria-expanded', true).props['aria-controls']);
  assert.equal(detail.children[detail.children.indexOf(row) + 1].props.className, 'dsh-run-code');
  assert.equal(f.calls.length, 0);
});

test('multiline command content and the optional source path remain complete', async () => {
  const f = await dockFixture();
  f.proposal.brief = 'Writes a report to the workspace.';
  f.proposal.details.scriptPath = '/workspace/check.sh';
  f.proposal.details.command = 'printf hello\n\n  printf world\n';
  const expanded = f.render();
  const row = by(expanded, 'className', 'dsh-run-inputs');
  const entries = row.children.filter(Boolean).map(span => [span.children[0], span.children[2].children[0]]);
  assert.deepEqual(entries, [['workdir', '/workspace'], ['script', '/workspace/check.sh']]);
  assert.deepEqual(expanded.filter(node => node.type === 'pre').map(node => node.children[0]), [f.proposal.details.command]);
  assert.equal(expanded.some(node => node.children.includes(f.proposal.brief)), false);
  assert.equal(f.calls.length, 0);
});

test('the output panel can be folded during a run and reopened with the latest text', async () => {
  const f = await dockFixture();
  by(f.render(), 'aria-label', 'run').props.onClick({ nativeEvent: { isTrusted: true } });
  let nodes = f.render();
  const pane = () => by(nodes, 'className', 'dsh-run-output');
  assert.equal(pane().props.open, true);
  assert.ok(nodes.some(node => node.children.includes('waitingOutput')));
  const push = (stdout, stderr = '') => {
    f.view.decisions['card-1'] = { phase: 'running', data: { liveOutput: { stdout, stderr } } };
    nodes = f.render();
  };
  push('first\n');
  assert.equal(by(nodes, 'aria-label', 'stdout').children[0], 'first\n');
  pane().props.onToggle({ currentTarget: { open: false } });
  push('first\nsecond\n', 'warning\n');
  assert.equal(pane().props.open, false);
  assert.equal(by(nodes, 'aria-label', 'stdout'), undefined);
  assert.ok(by(nodes, 'data-run-icon', 'spinner'));
  pane().props.onToggle({ currentTarget: { open: true } });
  nodes = f.render();
  assert.equal(by(nodes, 'aria-label', 'stdout').children[0], 'first\nsecond\n');
  assert.equal(by(nodes, 'aria-label', 'stderr').children[0], 'warning\n');
  f.view.decisions['card-1'] = { phase: 'succeeded', data: { exitCode: 0, stdout: 'first\nsecond\nlast\n', stderr: 'warning\n' } };
  nodes = f.render();
  assert.equal(by(nodes, 'aria-label', 'stdout').children[0], 'first\nsecond\nlast\n');
  assert.ok(nodes.some(node => node.children.includes('exitCode') && node.children.includes('0')));
  assert.equal(f.calls.length, 1);
});

test('output follows the end only while the viewer is near the bottom', async () => {
  const f = await dockFixture();
  by(f.render(), 'aria-label', 'run').props.onClick({ nativeEvent: { isTrusted: true } });
  const log = stdout => {
    f.view.decisions['card-1'] = { phase: 'running', data: { liveOutput: { stdout } } };
    return by(f.render(), 'aria-label', 'stdout');
  };
  const area = { scrollHeight: 200, clientHeight: 80, scrollTop: 0 };
  const first = log('first');
  first.props.ref.current = area;
  f.layoutEffects[0]();
  assert.equal(area.scrollTop, 200);
  area.scrollTop = 25;
  first.props.onScroll({ currentTarget: area });
  area.scrollHeight = 300;
  const second = log('first\nsecond');
  f.layoutEffects[0]();
  assert.equal(area.scrollTop, 25);
  area.scrollTop = 220;
  second.props.onScroll({ currentTarget: area });
  area.scrollHeight = 400;
  log('first\nsecond\nthird');
  f.layoutEffects[0]();
  assert.equal(area.scrollTop, 400);
});

test('outside the collaborative editor the card displays without execution controls', async () => {
  const f = await dockFixture(undefined, false);
  const expanded = f.render();
  assert.equal(by(expanded, 'role', 'status').children[0], 'previewOnly');
  assert.equal(by(expanded, 'aria-label', 'run'), undefined);
  assert.equal(expanded.some(node => node.type === 'select'), false);
  assert.equal(by(expanded, 'aria-label', 'command').children[0], f.proposal.details.command);
  assert.ok(expanded.some(n => n.children.includes('wrong-preset')));
  assert.equal(f.calls.length, 0);
  f.view.decisions['card-1'] = { phase: 'succeeded', data: { exitCode: 0, stdout: 'previous output\n' } };
  assert.equal(by(f.render(), 'aria-label', 'stdout').children[0], 'previous output\n');
});

test('each output box has an arrow that appends only that stream, without sending', async () => {
  const f = await dockFixture();
  const stdout = '  build output\nsecond line\n';
  const stderr = 'error output\tfrom tool\n';
  f.view.decisions['card-1'] = { phase: 'failed', data: { attempt: 2, exitCode: 1, stdout, stderr, truncated: true } };
  const expanded = f.render();
  const frames = expanded.filter(node => node.props.className === 'dsh-run-stream-wrap');
  const stdoutArrow = by(expanded, 'aria-label', 'insertStdout');
  const stderrArrow = by(expanded, 'aria-label', 'insertStderr');
  assert.equal(frames.length, 2);
  for (const [index, channel, arrow] of [[0, 'stdout', stdoutArrow], [1, 'stderr', stderrArrow]]) {
    assert.equal(frames[index].children[0].props['aria-label'], channel);
    assert.equal(frames[index].children[1], arrow);
    assert.equal(arrow.props.type, 'button');
    assert.equal(arrow.children[0].props['data-run-icon'], 'insert');
  }
  const trusted = { nativeEvent: { isTrusted: true } };
  stdoutArrow.props.onClick({ nativeEvent: { isTrusted: false } });
  assert.equal(f.getDraft(), 'existing draft');
  stderrArrow.props.onClick(trusted);
  assert.deepEqual(f.appended, [stderr]);
  assert.equal(f.getDraft(), 'existing draft\n\n' + stderr);
  stdoutArrow.props.onClick(trusted);
  assert.deepEqual(f.appended, [stderr, stdout]);
  assert.equal(f.getDraft(), 'existing draft\n\n' + stderr + '\n\n' + stdout);
  assert.ok(f.render().some(node => node.props['aria-live'] === 'polite' && node.children.includes('inserted')));
  assert.deepEqual(f.calls, []);
});

test('a blocked draft or a stale session binding never replaces or submits text', async () => {
  const f = await dockFixture();
  f.view.decisions['card-1'] = { phase: 'succeeded', data: { exitCode: 0, stdout: 'done' } };
  f.lockDraft();
  assert.equal(by(f.render(), 'aria-label', 'insertStderr'), undefined);
  const click = () => by(f.render(), 'aria-label', 'insertStdout').props.onClick({ nativeEvent: { isTrusted: true } });
  click();
  assert.ok(f.render().some(node => node.children.includes('insertBlocked')));
  assert.equal(f.appended.length, 1);
  f.replaceBinding();
  click();
  assert.equal(f.appended.length, 1);
  assert.equal(f.getDraft(), 'existing draft');
  assert.deepEqual(f.calls, []);
});

test('rerun and stop use the projected attempt, keep the spinner through acknowledgements, and do not show stale output', async () => {
  const f = await dockFixture((_session, callId, verb, payload) => ({ ok: true, value: verb === 'stop'
    ? { status: 'settled', decision: { callId, action: ACTION, phase: 'stopping', data: { attempt: payload.attempt, liveOutput: { stdout: 'next' } } } }
    : { status: 'accepted' } }));
  f.view.decisions['card-1'] = { phase: 'failed', data: { attempt: 1, exitCode: 1, stdout: 'previous' } };
  assert.equal(by(f.render(true), 'aria-label', 'rerun').props.disabled, true);
  const rerun = by(f.render(), 'aria-label', 'rerun');
  const trusted = { nativeEvent: { isTrusted: true } };
  rerun.props.onClick(trusted);
  rerun.props.onClick(trusted);
  assert.deepEqual(f.calls, [['session', 'card-1', 'run', { attempt: 1 }]]);
  const submitting = f.render();
  assert.equal(by(submitting, 'role', 'status').children[0], 'submitting');
  assert.equal(by(submitting, 'data-run-icon', 'insert'), undefined);
  assert.equal(by(submitting, 'aria-label', 'stdout'), undefined);
  await new Promise(setImmediate);
  assert.equal(by(f.render(), 'role', 'status').children[0], 'running');
  f.view.decisions['card-1'] = { phase: 'running', data: { attempt: 2, liveOutput: { stdout: 'next' } } };
  const running = f.render();
  assert.ok(running.some(node => node.children.includes('#2')));
  assert.equal(by(running, 'aria-label', 'stdout').children[0], 'next');
  by(running, 'aria-label', 'insertStdout').props.onClick(trusted);
  assert.deepEqual(f.appended, ['next']);
  assert.equal(by(running, 'aria-label', 'insertStderr'), undefined);
  const stop = by(running, 'aria-label', 'stop');
  stop.props.onClick({ nativeEvent: { isTrusted: false } });
  stop.props.onClick(trusted);
  stop.props.onClick(trusted);
  assert.deepEqual(f.calls.at(-1), ['session', 'card-1', 'stop', { attempt: 2 }]);
  assert.equal(f.calls.length, 2);
  assert.equal(by(f.render(), 'role', 'status').children[0], 'stopping');
  assert.ok(by(f.render(), 'data-run-icon', 'spinner'));
  await new Promise(setImmediate);
  assert.equal(by(f.render(), 'data-run-phase', 'stopping').props['aria-busy'], true);
  assert.equal(by(f.render(), 'aria-label', 'stop'), undefined);
  f.view.decisions['card-1'] = { phase: 'interrupted', data: { attempt: 2, stdout: 'next' } };
  const stopped = f.render();
  assert.equal(by(stopped, 'role', 'status').children[0], 'interrupted');
  assert.ok(by(stopped, 'aria-label', 'rerun'));
  assert.equal(by(stopped, 'aria-label', 'stop'), undefined);
});

test('a revision shows its original title and its own separate, unapproved command', async () => {
  const f = await dockFixture();
  f.view.decisions['card-1'] = { phase: 'failed', data: { attempt: 1, exitCode: 1, stdout: 'previous' } };
  f.view.proposals['card-2'] = { ...f.proposal, title: 'Fixed command', callId: 'card-2', turn: 2,
    details: { ...f.proposal.details, command: 'printf fixed', revises: 'card-1' } };
  const nodes = f.render();
  assert.ok(nodes.some(node => node.children.includes('revision')));
  assert.ok(nodes.some(node => node.type === 'summary' && node.children.includes('other')));
  assert.ok(nodes.some(node => node.children.includes('revisedFrom') && node.children.includes(f.proposal.title)));
  assert.equal(by(nodes, 'aria-label', 'command').children[0], 'printf fixed');
  assert.ok(by(nodes, 'aria-label', 'run'));
  assert.deepEqual(f.calls, []);
});

test('interactive cards show an inline terminal and only send real keys to the current attempt', async () => {
  const f = await dockFixture((_sessionId, callId, verb, payload) => ({ ok: true, value: verb === 'terminal-input'
    ? { status: 'settled', decision: { callId, phase: 'running', data: { inputId: payload.id } } }
    : { status: 'accepted' } }));
  f.proposal.details.interactive = true;
  const pending = f.render();
  assert.ok(pending.some(n => n.children.includes('interactive')));
  assert.equal(by(pending, 'data-run-terminal', ''), undefined);
  by(pending, 'aria-label', 'run').props.onClick({ nativeEvent: { isTrusted: true } });
  f.view.decisions['card-1'] = { phase: 'running', data: { attempt: 2, terminalReady: true, liveOutput: { stdout: 'Continue? [y/N]' } } };
  const running = f.render();
  for (const effect of f.layoutEffects) effect();
  assert.equal(by(running, 'aria-label', 'terminal').children[0], 'Continue? [y/N]');
  assert.equal(by(running, 'aria-label', 'stdout'), undefined);
  const field = by(running, 'aria-label', 'terminalInput');
  assert.equal(field.props.disabled, false);
  const fake = { nativeEvent: { isTrusted: false }, currentTarget: { value: 'fake' } };
  field.props.onChange(fake);
  assert.equal(f.calls.length, 1);
  field.props.onChange({ nativeEvent: { isTrusted: true }, currentTarget: { value: 'y' } });
  for (const [key, ctrlKey] of [['Enter', false], ['ArrowDown', false], ['c', true]]) {
    field.props.onKeyDown({ key, ctrlKey, nativeEvent: { isTrusted: true }, preventDefault() {}, stopPropagation() {} });
  }
  await new Promise(setImmediate);
  assert.deepEqual(f.calls.slice(1).map(([session, id, verb, p]) => [session, id, verb, p.attempt, p.text ?? p.key]), [
    ['session', 'card-1', 'terminal-input', 2, 'y'], ['session', 'card-1', 'terminal-input', 2, 'Enter'],
    ['session', 'card-1', 'terminal-input', 2, 'ArrowDown'], ['session', 'card-1', 'terminal-input', 2, 'Interrupt'],
  ]);
  f.replaceBinding();
  field.props.onChange({ nativeEvent: { isTrusted: true }, currentTarget: { value: 'stale' } });
  await new Promise(setImmediate);
  assert.equal(f.calls.length, 5);
  by(running, 'aria-expanded', true).props.onClick();
  const collapsed = f.render();
  assert.equal(by(collapsed, 'aria-label', 'terminalInput'), undefined);
  assert.equal(f.calls.length, 5); // Folding never sends Stop.
  by(collapsed, 'aria-expanded', false).props.onClick();
  f.view.decisions['card-1'] = { phase: 'succeeded', data: { attempt: 2, stdout: 'Done', exitCode: 0 } };
  const result = f.render();
  assert.equal(by(result, 'aria-label', 'terminalInput'), undefined);
  assert.equal(by(result, 'aria-label', 'terminal').children[0], 'Done');
  assert.ok(by(result, 'aria-label', 'insertTerminal'));
});

test('ambiguous terminal replies discard queued keys without replay', async () => {
  let reply;
  const f = await dockFixture(() => new Promise(resolve => { reply = resolve; }));
  f.proposal.details.interactive = true;
  f.view.decisions['card-1'] = { phase: 'running', data: { attempt: 1, terminalReady: true } };
  const nodes = f.render();
  for (const effect of f.layoutEffects) effect();
  const input = by(nodes, 'aria-label', 'terminalInput');
  const type = value => input.props.onChange({ nativeEvent: { isTrusted: true }, currentTarget: { value } });
  type('y');
  type('other');
  assert.equal(f.calls.length, 1);
  reply({ ok: true, value: { status: 'settled', decision: { callId: 'card-1', phase: 'stopping' } } });
  await new Promise(setImmediate);
  assert.equal(f.calls.length, 1);
  assert.ok(f.render().some(n => n.children.includes('terminal-input-unconfirmed')));
});
