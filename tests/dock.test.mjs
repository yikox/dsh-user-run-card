import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { createClient } from '../client.js';
import { ACTION } from '../src/runner.mjs';

async function dockFixture(reply = () => ({ ok: true, value: { status: 'accepted' } }), executionAvailable = true) {
  let hook = 0;
  const entries = new Map();
  const values = [], calls = [], effects = [], layoutEffects = [], appended = [];
  const binding = { sessionId: 'session' };
  let currentBinding = binding, draft = 'existing draft', draftResult = 'applied';
  const h = (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) });
  const react = {
    createElement: h, useId: () => 'script-panel', useCallback: fn => fn,
    useEffect(fn) { effects.push(fn); },
    useLayoutEffect(fn) { layoutEffects.push(fn); },
    useRef(value) { const i = hook++; return values[i] ??= { current: value }; },
    useState(initial) {
      const i = hook++;
      if (!Object.hasOwn(values, i)) values[i] = initial;
      return [values[i], value => { values[i] = typeof value === 'function' ? value(values[i]) : value; }];
    },
  };
  const cardTerminal = props => h('card-terminal', props);
  const plugin = createClient(react, cardTerminal);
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
    effects.length = layoutEffects.length = 0;
    return walk(dock({ ...bound, useProjection: key => {
      if (key === 'agentPreset') return executionAvailable ? 'collaborative-editor' : 'standard';
      assert.equal(key, 'actionCards');
      return next;
    }, t: key => key, useSession: select => select({ running: busy }) }));
  };
  return { descriptor, calls, render, proposal, view, effects, layoutEffects, appended, cardTerminal, getDraft: () => draft,
    lockDraft: () => { draftResult = 'blocked'; }, replaceBinding: () => { currentBinding = { sessionId: 'session' }; } };
}
const by = (nodes, attr, value) => nodes.find(node => node.props[attr] === value);
const terminal = nodes => nodes.find(node => node.type === 'card-terminal');
const frame = screen => ({ cols: 100, rows: 18, screen });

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
  assert.equal(terminal(submitting).props.active, true);
  assert.equal(terminal(submitting).props.enabled, false);
  assert.equal(by(submitting, 'aria-label', 'run'), undefined);
  f.view.decisions['card-1'] = { phase: 'running' };
  assert.ok(by(f.render(), 'data-run-icon', 'spinner'));
  f.view.decisions['card-1'] = { phase: 'succeeded', data: { terminalMode: 'command', exitCode: 0, terminalFrame: frame('Done') } };
  const done = f.render();
  assert.equal(by(done, 'data-run-icon', 'spinner'), undefined);
  assert.equal(by(done, 'aria-label', 'run'), undefined);
  assert.equal(terminal(done).props.active, false);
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

test('saved stdio renders its foldable text streams and exit code without a terminal', async () => {
  const f = await dockFixture();
  f.view.decisions['card-1'] = { phase: 'succeeded', data: { exitCode: 0, stdout: 'first\nsecond\n', stderr: 'warning\n' } };
  const pane = nodes => by(nodes, 'className', 'dsh-run-output');
  const nodes = f.render();
  assert.equal(terminal(nodes), undefined);
  assert.equal(pane(nodes).props.open, true);
  assert.ok(nodes.some(node => node.children.includes('exitCode') && node.children.includes('0')));
  const stdout = by(nodes, 'aria-label', 'stdout');
  const area = { scrollHeight: 200, scrollTop: 0 };
  stdout.props.ref.current = area;
  f.layoutEffects[0]();
  assert.equal(area.scrollTop, 200);

  pane(nodes).props.onToggle({ currentTarget: { open: false } });
  const folded = f.render();
  assert.equal(pane(folded).props.open, false);
  assert.equal(by(folded, 'aria-label', 'stdout'), undefined);
  pane(folded).props.onToggle({ currentTarget: { open: true } });
  const reopened = f.render();
  assert.equal(by(reopened, 'aria-label', 'stdout').children[0], 'first\nsecond\n');
  assert.equal(by(reopened, 'aria-label', 'stderr').children[0], 'warning\n');
  assert.deepEqual(f.calls, []);
});

test('a new terminal startup failure without a frame does not fall back to stdio', async () => {
  const f = await dockFixture();
  f.view.decisions['card-1'] = { phase: 'terminal-unavailable', data: { terminalMode: 'command' } };
  const nodes = f.render();
  assert.equal(by(nodes, 'role', 'status').children[0], 'terminal-unavailable');
  assert.equal(by(nodes, 'className', 'dsh-run-output'), undefined);
  assert.equal(terminal(nodes).props.frame, undefined);
  assert.equal(terminal(nodes).props.active, false);
  assert.equal(terminal(nodes).props.enabled, false);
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
  const terminalFrame = frame('next');
  const liveData = { attempt: 2, terminalMode: 'command', terminalReady: true, liveOutput: { stdout: 'next', terminalFrame } };
  const f = await dockFixture((_session, callId, verb) => ({ ok: true, value: verb === 'stop'
    ? { status: 'settled', decision: { callId, action: ACTION, phase: 'stopping', data: liveData } }
    : { status: 'accepted' } }));
  f.view.decisions['card-1'] = { phase: 'failed', data: { attempt: 1, terminalMode: 'command', exitCode: 1, stdout: 'previous', terminalFrame: frame('previous') } };
  assert.equal(by(f.render(true), 'aria-label', 'rerun').props.disabled, true);
  const rerun = by(f.render(), 'aria-label', 'rerun');
  const trusted = { nativeEvent: { isTrusted: true } };
  rerun.props.onClick(trusted);
  rerun.props.onClick(trusted);
  assert.deepEqual(f.calls, [['session', 'card-1', 'run', { attempt: 1 }]]);
  const submitting = f.render();
  assert.equal(by(submitting, 'role', 'status').children[0], 'submitting');
  assert.equal(terminal(submitting).props.attempt, 2);
  assert.equal(terminal(submitting).props.frame, undefined);
  assert.equal(terminal(submitting).props.text, undefined);
  assert.equal(terminal(submitting).props.appendOutput, undefined);
  await new Promise(setImmediate);
  assert.equal(by(f.render(), 'role', 'status').children[0], 'running');
  f.view.decisions['card-1'] = { phase: 'running', data: liveData };
  const running = f.render();
  assert.ok(running.some(node => node.children.includes('#2')));
  assert.equal(terminal(running).props.frame, terminalFrame);
  assert.equal(terminal(running).props.enabled, true);
  assert.equal(terminal(running).props.appendOutput, undefined);
  const stop = by(running, 'aria-label', 'stop');
  stop.props.onClick({ nativeEvent: { isTrusted: false } });
  stop.props.onClick(trusted);
  stop.props.onClick(trusted);
  assert.deepEqual(f.calls.at(-1), ['session', 'card-1', 'stop', { attempt: 2 }]);
  assert.equal(f.calls.length, 2);
  const stopping = f.render();
  assert.equal(by(stopping, 'role', 'status').children[0], 'stopping');
  assert.ok(by(stopping, 'data-run-icon', 'spinner'));
  assert.equal(terminal(stopping).props.enabled, false);
  await new Promise(setImmediate);
  const stopReceipt = f.render();
  assert.equal(by(stopReceipt, 'data-run-phase', 'stopping').props['aria-busy'], true);
  assert.equal(by(stopReceipt, 'aria-label', 'stop'), undefined);
  assert.equal(terminal(stopReceipt).props.enabled, false);
  f.view.decisions['card-1'] = { phase: 'interrupted', data: { attempt: 2, terminalMode: 'command', terminalFrame } };
  const stopped = f.render();
  assert.equal(by(stopped, 'role', 'status').children[0], 'interrupted');
  assert.ok(by(stopped, 'aria-label', 'rerun'));
  assert.equal(by(stopped, 'aria-label', 'stop'), undefined);
  assert.equal(terminal(stopped).props.active, false);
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

test('a normal card accepts input on the inline command PTY and keeps the final frame read-only', async () => {
  const f = await dockFixture((_session, callId, verb, payload) => ({ ok: true, value: verb === 'terminal-input'
    ? { status: 'settled', decision: { callId, phase: 'running', data: { inputId: payload.id } } }
    : { status: 'accepted' } }));
  const trusted = { nativeEvent: { isTrusted: true } };
  const pending = f.render();
  assert.equal(terminal(pending), undefined);
  assert.equal(pending.some(n => n.children.includes('interactiveShellHint')), false);
  assert.ok(by(pending, 'aria-label', 'sendResult'));
  by(pending, 'aria-label', 'run').props.onClick(trusted);

  const liveFrame = frame('\x1b[32mContinue?\x1b[0m');
  const data = { attempt: 1, terminalMode: 'command', liveOutput: { stdout: 'Continue?', terminalFrame: liveFrame } };
  f.view.decisions['card-1'] = { phase: 'running', data };
  assert.equal(terminal(f.render()).props.enabled, false);
  data.terminalReady = true;
  assert.equal(terminal(f.render(true)).props.enabled, false);
  const running = f.render();
  const { props: live } = terminal(running);
  const detail = by(running, 'className', 'dsh-run-content');
  assert.equal(detail.children.filter(n => n?.type === f.cardTerminal).length, 1);
  assert.equal(by(running, 'className', 'dsh-run-output'), undefined);
  assert.equal(running.some(n => n.children.includes('interactiveShellActive')), false);
  assert.equal(live.callId, 'card-1');
  assert.equal(live.command, f.proposal.details.command);
  assert.equal(live.attempt, 1);
  assert.equal(live.frame, liveFrame);
  assert.equal(live.enabled, true);
  assert.equal(live.appendOutput, undefined);
  const payload = { attempt: 1, id: randomUUID(), data: 'y\r' };
  await live.send(live.callId, 'terminal-input', payload);

  const finalFrame = frame('Continue? y\r\nDone');
  // Final projections revoke input even if readiness has not been cleared.
  f.view.decisions['card-1'] = { phase: 'succeeded', data: { attempt: 1, terminalMode: 'command', terminalReady: true,
    stdout: 'Done', terminalFrame: finalFrame, exitCode: 0, truncated: true } };
  const finished = f.render();
  const { props: result } = terminal(finished);
  assert.equal(result.frame, finalFrame);
  assert.equal(result.enabled, false);
  assert.equal(result.active, false);
  assert.equal(result.truncated, true);
  assert.ok(finished.some(n => n.children.includes('exitCode') && n.children.includes('0')));
  assert.equal(result.appendOutput(result.text), true);
  assert.deepEqual(f.appended, ['Done']);
  f.replaceBinding();
  const refused = await live.send(live.callId, 'terminal-input', { ...payload, id: randomUUID() });
  assert.equal(refused.reason, 'stale-attempt');
  assert.deepEqual(f.calls, [['session', 'card-1', 'run', undefined], ['session', 'card-1', 'terminal-input', payload]]);
});

test('the interactive card keeps the same Bash terminal writable after its first command exits', async () => {
  const f = await dockFixture((_session, callId, verb, payload) => ({ ok: true, value: verb === 'terminal-input'
    ? { status: 'settled', decision: { callId, phase: 'running', data: { inputId: payload.id } } }
    : { status: 'accepted' } }));
  Object.assign(f.proposal.details, { interactive: true, command: 'bash run.sh' });
  const trusted = { nativeEvent: { isTrusted: true } };
  const initial = f.render();
  assert.ok(initial.some(n => n.children.includes('interactiveShellHint')));
  assert.equal(by(initial, 'aria-label', 'syncShellResult').props.checked, false);
  initial.find(n => n.type === 'select').props.onChange({ ...trusted, currentTarget: { value: 'bash' } });
  const plainBash = f.render();
  assert.ok(plainBash.some(n => n.children.includes('interactiveShellHint')));
  assert.ok(plainBash.some(n => n.children.includes('bashHint')));
  assert.equal(by(plainBash, 'className', 'dsh-run-send-result').props.title, 'sendShellResultHint');
  by(plainBash, 'aria-label', 'syncShellResult').props.onChange({ ...trusted, currentTarget: { checked: true } });
  by(f.render(), 'aria-label', 'run').props.onClick(trusted);
  const submitting = terminal(f.render()).props;
  assert.equal(submitting.command, 'bash run.sh');
  assert.equal(submitting.attempt, 1);
  assert.equal(submitting.enabled, false);

  const data = { attempt: 1, executor: 'bash', terminalMode: 'shell', terminalReady: true,
    liveOutput: { terminalFrame: frame('Running the reviewed command…') } };
  f.view.decisions['card-1'] = { phase: 'running', data };
  assert.equal(terminal(f.render()).props.enabled, true);
  const prompt = frame('Reviewed command exited with status 7\r\n$ ');
  data.liveOutput = { terminalFrame: prompt };
  const afterFirst = f.render();
  const { props: ongoing } = terminal(afterFirst);
  assert.equal(ongoing.key, submitting.key);
  assert.equal(ongoing.frame, prompt);
  assert.equal(ongoing.enabled, true);
  assert.equal(ongoing.active, true);
  assert.ok(by(afterFirst, 'aria-label', 'stop'));
  assert.equal(by(afterFirst, 'aria-label', 'rerun'), undefined);
  assert.ok(afterFirst.some(n => n.children.includes('interactiveShellActive')));
  assert.equal(afterFirst.some(n => n.children.includes('shellExitCode') || n.children.includes('exitCode')), false);
  const payload = { attempt: 1, id: randomUUID(), data: 'echo more\r' };
  await ongoing.send(ongoing.callId, 'terminal-input', payload);

  const shellFrame = frame('$ echo more\r\nmore\r\n$ exit');
  f.view.decisions['card-1'] = { phase: 'succeeded', data: { attempt: 1, executor: 'bash', terminalMode: 'shell',
    terminalFrame: shellFrame, stdout: '$ echo more\nmore\n$ exit', exitCode: 0 } };
  const exited = f.render();
  assert.equal(terminal(exited).props.frame, shellFrame);
  assert.equal(terminal(exited).props.enabled, false);
  assert.equal(terminal(exited).props.active, false);
  assert.ok(exited.some(n => n.children.includes('shellExitCode') && n.children.includes('0')));
  assert.equal(by(exited, 'aria-label', 'syncShellResult').props.checked, false);
  assert.equal(by(exited, 'aria-label', 'stop'), undefined);
  assert.deepEqual(f.calls, [['session', 'card-1', 'run', { executor: 'bash', sendResult: true }], ['session', 'card-1', 'terminal-input', payload]]);
});

test('only a pointer click outside the card folds the active inline terminal', async () => {
  const f = await dockFixture();
  const terminalFrame = frame('Waiting');
  f.view.decisions['card-1'] = { phase: 'running', data: { attempt: 1, terminalMode: 'command', terminalReady: true,
    liveOutput: { terminalFrame } } };
  const nodes = f.render();
  let onClick;
  const doc = {
    addEventListener(type, callback, capture) {
      assert.equal(type, 'click');
      assert.equal(capture, true);
      onClick = callback;
    },
    removeEventListener(type, callback, capture) {
      assert.deepEqual([type, callback, capture], ['click', onClick, true]);
    },
  };
  const card = { ownerDocument: doc };
  by(nodes, 'data-user-run-card', '').props.ref.current = card;
  const cleanup = f.effects[0]();
  onClick({ detail: 1, composedPath: () => [terminal(nodes), card, doc] });
  assert.equal(terminal(f.render()).props.frame, terminalFrame);
  onClick({ detail: 0, composedPath: () => [doc] });
  assert.ok(terminal(f.render()));
  onClick({ detail: 1, composedPath: () => [doc] });
  const folded = f.render();
  assert.equal(terminal(folded), undefined);
  assert.ok(by(folded, 'aria-label', 'stop'));
  cleanup();
  by(folded, 'aria-expanded', false).props.onClick();
  assert.equal(terminal(f.render()).props.frame, terminalFrame);
  assert.deepEqual(f.calls, []);
});

test('an active inline terminal stays on its own card when a new card arrives', async () => {
  const f = await dockFixture();
  f.proposal.details.interactive = true;
  by(f.render(), 'aria-label', 'run').props.onClick({ nativeEvent: { isTrusted: true } });
  const terminalFrame = frame('Still running');
  f.view.decisions['card-1'] = { phase: 'running', data: { attempt: 1, terminalMode: 'shell', terminalReady: true,
    liveOutput: { terminalFrame } } };
  f.view.proposals['card-2'] = { ...f.proposal, title: 'New card', callId: 'card-2', turn: 2 };
  const active = terminal(f.render()).props;
  assert.equal(active.callId, 'card-1');
  assert.equal(active.frame, terminalFrame);
  assert.equal(active.enabled, true);
  assert.equal(f.calls.length, 1);
});
