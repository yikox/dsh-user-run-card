window.__ModuleLoader__.load({ id: 'dsh-user-run-card', factory: require => {
  const { createElement: h, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } = require('react');
  const zh = {
    panel: '运行请求', pending: '待运行', busy: '等会话空闲后再运行', other: '其他运行请求', dismissed: '未运行', replaced: '已被新请求替换',
    executor: '执行器', workdir: '目录', script: '脚本', command: '命令',
    'bash-sandbox': 'Bash（沙箱）', bash: 'Bash', lastExecutor: '上次执行器',
    bashHint: '无沙箱，仅在会话已开启「完全权限」时可运行。',
    scope: '不限时', run: '运行', rerun: '重跑', stop: '停止', stopping: '正在停止', cancel: '不运行',
    remove: '删除运行请求', removeHint: '从列表删除，保留会话记录', removing: '正在删除', removeError: '未能确认删除，请刷新查看或重试。',
    submitting: '提交中', unknown: '状态待确认', previewOnly: '仅查看',
    'wrong-preset': '请在「协作编辑（只改不测）」中运行。', 'stale-attempt': '运行状态已变化，请查看当前卡片。',
    'not-finished': '运行尚未结束。', stopError: '未能确认停止，请查看运行状态。',
    unknownHelp: '未确认启动。刷新查看原卡，勿重复提交。', errorCode: '错误码',
    requestUnavailable: '运行请求暂不可用，未启动。', 'read-only': '当前会话为只读，未启动。',
    exitCode: '退出码', signal: '信号', stdout: '标准输出', stderr: '错误输出', truncated: '仅保留末尾输出。',
    output: '输出', waitingOutput: '等待输出…', emptyOutput: '无输出',
    syncResult: '同步结果给 AI', sendResult: '本次运行结束后自动发送结果给 AI', sendResultHint: '只在确认本次输出可发送时勾选。',
    autoSendUnconfirmed: '未能确认自动发送，请先查看会话，再按需手动发送。',
    cardRunning: '运行卡执行中', cardFinished: '运行卡已结束',
    insertStdout: '将标准输出填入输入框', insertStderr: '将错误输出填入输入框', inserted: '已填入', insertBlocked: '输入框暂不可用',
    interactive: '交互', terminal: '终端', insertTerminal: '将终端输出填入输入框', terminalInput: '终端键盘输入',
    terminalInputHint: '点击此处输入 · 支持方向键、回车、Ctrl+C', terminalInputPaused: '终端输入暂不可用',
    'terminal-unavailable': '交互终端不可用。未切换到普通终端。',
    'terminal-input-unavailable': '输入未送出。请查看当前运行状态。', 'terminal-input-unconfirmed': '未确认输入，请先查看终端；未自动重发。',
    attempt: '运行次数', revision: '修订', revisedFrom: '修订自',
    running: '运行中', succeeded: '成功', failed: '失败', 'timed-out': '超时',
    interrupted: '已中断，未自动重跑', unavailable: '未能启动或取得结果', 'sandbox-denied': '沙箱拒绝了操作，未提权',
    'script-changed': '脚本已变化、无法读取或不在工作区，请重新准备一张卡。',
    'outside-workspace': '工作目录不在当前工作区或已不可用，请重新准备。',
    'workspace-changed': '工作区或权限已变化，请重新准备。',
    'full-access-required': '会话未授权「完全权限」，没有运行无沙箱 Bash。',
    'executor-required': '请在卡片上重新选择执行器后运行。',
    'executor-unavailable': '未能使用所选的 Bash 执行器，没有运行。',
    'session-busy': '会话正忙，空闲后再点运行。',
    'sandbox-unavailable': '未能建立符合要求的沙箱，没有运行。', 'access-denied': '此连接没有运行权限。',
    'invalid-run': '运行内容不合法，没有运行。', refused: '运行请求被拒绝。',
  };
  const en = {
    panel: 'Run request', pending: 'Ready', busy: 'Wait for this conversation to be idle', other: 'Other run requests', dismissed: 'Not run', replaced: 'Replaced by another request',
    executor: 'Executor', workdir: 'Directory', script: 'Script', command: 'Command',
    'bash-sandbox': 'Bash (sandboxed)', bash: 'Bash', lastExecutor: 'Last executor',
    bashHint: 'No sandbox. Requires Full access for this session.',
    scope: 'No time limit', run: 'Run', rerun: 'Run again', stop: 'Stop', stopping: 'Stopping', cancel: 'Do not run',
    remove: 'Delete run request', removeHint: 'Remove from the list, keep the session record', removing: 'Removing', removeError: 'Removal could not be confirmed. Refresh or try again.',
    submitting: 'Submitting', unknown: 'Status unconfirmed', previewOnly: 'Review only',
    'wrong-preset': 'Run this card in the collaborative editor preset.', 'stale-attempt': 'The run changed. Check the current card.',
    'not-finished': 'The run has not ended.', stopError: 'Stop could not be confirmed. Check the run status.',
    unknownHelp: 'Start unconfirmed. Refresh this card; do not resubmit.', errorCode: 'Error code',
    requestUnavailable: 'The request is unavailable. Nothing started.', 'read-only': 'The session is read-only. Nothing started.',
    exitCode: 'Exit code', signal: 'Signal', stdout: 'Standard output', stderr: 'Standard error', truncated: 'Only the tail of the output is shown.',
    output: 'Output', waitingOutput: 'Waiting for output…', emptyOutput: 'No output',
    syncResult: 'Send result to AI', sendResult: 'Automatically send this run’s result to AI', sendResultHint: 'Only check this if the output is safe to share.',
    autoSendUnconfirmed: 'Automatic delivery could not be confirmed. Check the conversation before sending manually.',
    cardRunning: 'Run card in progress', cardFinished: 'Run card finished',
    insertStdout: 'Add standard output to the prompt', insertStderr: 'Add standard error to the prompt', inserted: 'Added', insertBlocked: 'The input is unavailable',
    interactive: 'Interactive', terminal: 'Terminal', insertTerminal: 'Add terminal output to the prompt', terminalInput: 'Terminal keyboard input',
    terminalInputHint: 'Click to type · Arrow keys, Enter, Ctrl+C', terminalInputPaused: 'Terminal input unavailable',
    'terminal-unavailable': 'The interactive terminal is unavailable. No ordinary shell was opened.',
    'terminal-input-unavailable': 'Input was not sent. Check the current run.', 'terminal-input-unconfirmed': 'Input unconfirmed. Check the terminal; nothing was resent.',
    attempt: 'Attempt', revision: 'Revision', revisedFrom: 'Revises',
    running: 'Running', succeeded: 'Succeeded', failed: 'Failed', 'timed-out': 'Timed out',
    interrupted: 'Interrupted; not retried', unavailable: 'Could not start or retrieve the result', 'sandbox-denied': 'Sandbox denied the operation; no escalation',
    'script-changed': 'The script changed, is unreadable, or is outside the workspace. Ask for a new card.',
    'outside-workspace': 'The directory is outside the workspace or no longer available. Ask for a new card.',
    'workspace-changed': 'The workspace or permissions changed. Ask for a new card.',
    'full-access-required': 'Unsandboxed Bash did not run. This session does not have Full access.',
    'executor-required': 'Select an executor on this card before running.',
    'executor-unavailable': 'The selected Bash executor is unavailable. Nothing ran.',
    'session-busy': 'Wait until the session is idle, then click Run.',
    'sandbox-unavailable': 'Could not establish a suitable sandbox. Nothing ran.', 'access-denied': 'This connection has no permission to run.',
    'invalid-run': 'Invalid run details. Nothing ran.', refused: 'The run request was refused.',
  };
  const STYLE = `
[data-action-card][data-action="user_run"] { display:none; }
[data-user-run-dock] {
  box-sizing:border-box; flex:none; margin:0 auto; overflow:hidden;
  --run-clearance:var(--dsh-composer-side-clearance,0px); --run-inset:var(--dsh-composer-dock-inset,0px);
  width:calc(100% - 2 * var(--run-clearance) - 4 * var(--run-inset));
  max-width:calc(var(--dsh-composer-card-max-width,760px) - 4 * var(--run-inset));
  border-radius:var(--dsw-radius-lg); background:var(--dsw-specific-menu);
  backdrop-filter:var(--dsw-menu-backdrop-filter); --dsw-elevation-stroke-color:var(--dsw-alias-border-l1);
  box-shadow:var(--dsw-elevation-panel); color:var(--dsw-alias-label-primary);
}
.dsh-run-row { padding:6px 12px; }
.dsh-run-head { display:flex; align-items:center; gap:6px; min-width:0; }
.dsh-run-toggle,.dsh-run-icon {
  border:0; background:transparent; color:inherit; cursor:pointer; border-radius:var(--dsw-radius-sm);
}
.dsh-run-toggle { display:flex; flex:1; min-width:0; align-items:center; gap:9px; padding:0; text-align:left; font:inherit; font-size:13px; line-height:24px; }
.dsh-run-title { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:500; color:var(--dsw-alias-label-primary); }
.dsh-run-phase,.dsh-run-chevron { flex:none; color:var(--dsw-alias-label-tertiary); }
.dsh-run-phase { font-size:12px; }
.dsh-run-chevron,.dsh-run-icon { display:grid; place-items:center; }
.dsh-run-icon { width:28px; height:28px; flex:none; padding:0; color:var(--dsw-alias-label-primary); }
.dsh-run-icon:not(:disabled):hover { background:var(--dsw-alias-hover-l1,var(--dsw-alias-border-l1)); }
.dsh-run-icon:disabled { cursor:default; color:var(--dsw-alias-label-tertiary); }
.dsh-run-toggle:focus-visible,.dsh-run-icon:focus-visible,.dsh-run-output > summary:focus-visible,.dsh-run-code > summary:focus-visible,.dsh-run-other > summary:focus-visible { outline:2px solid currentColor; outline-offset:-2px; }
.dsh-run-spin { animation:dsh-run-spin 0.85s linear infinite; }
@keyframes dsh-run-spin { to { transform:rotate(360deg); } }
@media (prefers-reduced-motion:reduce) { .dsh-run-spin { animation:none; } }
.dsh-run-content { padding:5px 0 2px; overflow:auto; max-height:min(38vh,340px); font-size:12px; line-height:1.6; }
.dsh-run-content p { margin:4px 0 8px; overflow-wrap:anywhere; }
.dsh-run-content code { overflow-wrap:anywhere; }
.dsh-run-inputs { display:flex; flex-wrap:wrap; align-items:baseline; gap:2px 14px; }
.dsh-run-inputs > span { min-width:0; max-width:100%; }
.dsh-run-inputs code { white-space:pre-wrap; }
.dsh-run-content pre { margin:4px 0 8px; padding:6px 8px; border:1px solid var(--dsw-alias-border-l1); border-radius:var(--dsw-radius-sm); white-space:pre-wrap; overflow-wrap:anywhere; text-align:left; }
.dsh-run-content b { font-weight:500; }
.dsh-run-output { margin:4px 0 0; border-top:1px solid var(--dsw-alias-border-l1); }
.dsh-run-output > summary,.dsh-run-code > summary { padding:4px 0; cursor:pointer; color:var(--dsw-alias-label-secondary); }
.dsh-run-output p { margin:0 0 4px; color:var(--dsw-alias-label-tertiary); }
.dsh-run-stream-wrap { position:relative; margin:4px 0 8px; }
.dsh-run-output .dsh-run-stream { margin:0; max-height:min(21vh,168px); overflow:auto; overflow-anchor:none; }
.dsh-run-stream-wrap[data-insertable] .dsh-run-stream { padding-right:40px; }
.dsh-run-insert { position:absolute; top:4px; right:9px; width:24px; height:24px; }
.dsh-run-insert-feedback { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }
[data-run-terminal] { padding-top:6px; }
[data-run-terminal] pre.dsh-run-stream { max-height:min(32vh,255px); white-space:pre; overflow-wrap:normal; }
.dsh-run-terminal-keys { display:grid; gap:4px; margin-top:5px; }
.dsh-run-terminal-keys textarea { box-sizing:border-box; width:100%; resize:none; padding:6px 8px; color:inherit; background:transparent; border:1px solid var(--dsw-alias-border-l1); border-radius:var(--dsw-radius-sm); font:inherit; }
.dsh-run-tag { flex:none; font-size:11px; color:var(--dsw-alias-label-tertiary); }
.dsh-run-options { display:flex; flex-wrap:wrap; align-items:center; gap:4px 14px; margin:4px 0 2px; font-size:12px; }
.dsh-run-options label { display:inline-flex; align-items:center; gap:6px; }
.dsh-run-options select { font:inherit; color:inherit; background:var(--dsw-specific-menu); border:1px solid var(--dsw-alias-border-l1); border-radius:var(--dsw-radius-sm); }
.dsh-run-executor-hint { flex-basis:100%; color:var(--dsw-alias-label-secondary); }
.dsh-run-send-result input { margin:0; flex:none; }
.dsh-run-foot { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:4px 10px; color:var(--dsw-alias-label-tertiary); }
.dsh-run-other { border-top:1px solid var(--dsw-alias-border-l1); max-height:min(44vh,380px); overflow:auto; }
.dsh-run-other > summary { padding:4px 12px; font-size:12px; color:var(--dsw-alias-label-tertiary); cursor:pointer; }
@media (max-width:520px) { .dsh-run-toggle { gap:5px; } }
`;

  const DOCK = 'conversation.input.dock';
  const ACTION = 'user_run';
  const PRESET = 'collaborative-editor';
  const SANDBOX_EXECUTOR = 'bash-sandbox';
  const isExecutor = value => value === SANDBOX_EXECUTOR || value === 'bash';
  const FINISHED_PHASES = new Set(['succeeded', 'failed', 'timed-out', 'interrupted', 'unavailable', 'sandbox-denied', 'terminal-unavailable']);
  const svg = (variant, ...children) => h('svg', { viewBox: '0 0 16 16', width: 16, height: 16, 'aria-hidden': true, 'data-run-icon': variant }, ...children);
  const playIcon = () => svg('play', h('path', { d: 'M5 3.5 13 8 5 12.5Z', fill: 'currentColor' }));
  const insertIcon = () => svg('insert', h('path', { d: 'M8 3.5v9m-3.5-3.5L8 12.5 11.5 9', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' }));
  const stopIcon = () => svg('stop', h('rect', { x: 4, y: 4, width: 8, height: 8, rx: 1, fill: 'currentColor' }));
  const rerunIcon = () => svg('rerun', h('path', { d: 'M3.5 7a4.7 4.7 0 1 1 .5 4.2M3.5 3.8V7h3.2', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' }));
  const removeIcon = () => svg('trash', h('path', { d: 'M3 4.5h10 M6 4.5v-2h4v2 M4.5 4.5l.6 9h5.8l.6-9 M7 7v4 M9 7v4', stroke: 'currentColor', strokeWidth: 1.15, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' }));
  const chevronIcon = expanded => svg('chevron', h('path', { d: expanded ? 'm4.5 6.5 3.5 3.5 3.5-3.5' : 'M4.5 9.5 8 6l3.5 3.5', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' }));
  const spinner = () => h('span', { key: 'spinner', className: 'dsh-run-icon', 'aria-hidden': true },
    h('span', { className: 'dsh-run-spin', style: { display: 'grid' } }, svg('spinner',
      h('circle', { cx: 8, cy: 8, r: 5.5, fill: 'none', stroke: 'currentColor', strokeOpacity: 0.25, strokeWidth: 1.75 }),
      h('path', { d: 'M8 2.5A5.5 5.5 0 0 1 13.5 8', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round' }))));
  function OutputText({ channel, text, appendOutput, t }) {
    const ref = useRef(null);
    const following = useRef(true);
    const [feedback, setFeedback] = useState(null);
    const label = t(channel);
    const insertLabel = t({ stdout: 'insertStdout', stderr: 'insertStderr', terminal: 'insertTerminal' }[channel]);
    useLayoutEffect(() => {
      if (ref.current && following.current) ref.current.scrollTop = ref.current.scrollHeight;
    }, [text]);
    function insert(event) {
      if (!event.nativeEvent?.isTrusted) return;
      try {
        setFeedback(appendOutput(text) ? 'inserted' : 'insertBlocked');
      } catch {
        setFeedback('insertBlocked');
      }
    }
    return h('div', null, h('b', null, label),
      h('div', { className: 'dsh-run-stream-wrap', 'data-insertable': appendOutput ? '' : undefined },
        h('pre', {
          ref, dir: 'ltr', tabIndex: 0, className: 'dsh-run-stream', 'aria-label': label,
          onScroll: ({ currentTarget: area }) => {
            following.current = area.scrollHeight - area.clientHeight - area.scrollTop <= 8;
          },
        }, text),
        appendOutput ? h('button', { type: 'button', className: 'dsh-run-icon dsh-run-insert', 'aria-label': insertLabel,
          title: feedback === 'insertBlocked' ? t(feedback) : insertLabel, onClick: insert }, insertIcon()) : null,
        appendOutput ? h('span', { className: 'dsh-run-insert-feedback', 'aria-live': 'polite' }, feedback ? t(feedback) : '') : null));
  }
  function OutputPane({ data, open, setOpen, spinning, appendOutput, t }) {
    const stdout = typeof data?.stdout === 'string' ? data.stdout : '';
    const stderr = typeof data?.stderr === 'string' ? data.stderr : '';
    return h('details', { className: 'dsh-run-output', open, onToggle: event => setOpen(event.currentTarget.open) },
      h('summary', null, t('output')),
      open ? [
        stdout ? h(OutputText, { key: 'stdout', channel: 'stdout', text: stdout, appendOutput, t }) : null,
        stderr ? h(OutputText, { key: 'stderr', channel: 'stderr', text: stderr, appendOutput, t }) : null,
        !stdout && !stderr && data?.truncated !== true ? h('p', { key: 'empty' }, t(spinning ? 'waitingOutput' : 'emptyOutput')) : null,
        data?.truncated === true ? h('p', { key: 'truncated' }, t('truncated')) : null,
      ] : null);
  }
  const TERMINAL_KEYS = new Set(['Enter', 'Backspace', 'Escape', 'Delete', 'ArrowUp', 'ArrowDown', 'ArrowLeft',
    'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);

  function TerminalInput({ callId, attempt, send, enabled, t }) {
    const [error, setError] = useState(null);
    const active = useRef(null);
    const composing = useRef(false);
    useLayoutEffect(() => {
      const state = { queue: [], sending: false };
      active.current = enabled ? state : null;
      setError(null);
      return () => {
        if (active.current === state) active.current = null;
        state.queue.length = 0;
      };
    }, [enabled, callId, attempt]);

    async function sendInput(event, input) {
      const state = active.current;
      if (!state || !event.nativeEvent?.isTrusted) return;
      if (state.queue.length >= 32) {
        setError('terminal-input-unavailable');
        return;
      }
      state.queue.push({ ...input, attempt, id: crypto.randomUUID() });
      if (state.sending) return;
      state.sending = true;
      while (active.current === state && state.queue.length) {
        const message = state.queue.shift();
        try {
          const result = await send(callId, 'terminal-input', message);
          if (active.current !== state) return;
          if (result?.status === 'settled' && result.decision?.callId === callId && result.decision.data?.inputId === message.id) {
            setError(null);
            continue;
          }
          setError(result?.status === 'refused' && result.reason !== 'terminal-input-unconfirmed'
            ? 'terminal-input-unavailable' : 'terminal-input-unconfirmed');
        } catch {
          if (active.current === state) setError('terminal-input-unconfirmed');
        }
        // A lost reply doesn't tell us whether bytes reached the program. Don't replay or send the queued tail.
        state.queue.length = 0;
        break;
      }
      state.sending = false;
    }

    function consumeText(event) {
      if (composing.current || event.nativeEvent?.isComposing) return;
      const { currentTarget: input } = event;
      const text = input.value;
      input.value = '';
      if (text) void sendInput(event, { text });
    }
    function keyDown(event) {
      if (!enabled || !event.nativeEvent?.isTrusted || composing.current || event.nativeEvent?.isComposing || event.altKey || event.metaKey) return;
      const lower = event.key.toLowerCase();
      const key = event.ctrlKey ? lower === 'c' ? 'Interrupt' : lower === 'd' ? 'EndOfInput' : null : event.key;
      if (key === null || (!TERMINAL_KEYS.has(key) && !event.ctrlKey)) return;
      event.preventDefault();
      event.stopPropagation();
      void sendInput(event, { key });
    }

    return h('div', { className: 'dsh-run-terminal-keys' },
      h('textarea', { rows: 1, dir: 'ltr', spellCheck: false, autoComplete: 'off', autoCapitalize: 'off',
        'aria-label': t('terminalInput'), placeholder: t(enabled ? 'terminalInputHint' : 'terminalInputPaused'), disabled: !enabled,
        onKeyDown: keyDown, onChange: consumeText,
        onCompositionStart: () => { composing.current = true; },
        onCompositionEnd: event => { composing.current = false; consumeText(event); } }),
      error ? h('small', { role: 'status' }, t(error)) : null);
  }

  function TerminalPane({ proposal, run, busy, send, appendOutput, open, setOpen, t }) {
    const active = isActive(run.phase);
    const text = active ? run.data.liveOutput?.stdout : run.data.stdout;
    const truncated = active ? run.data.liveOutput?.truncated : run.data.truncated;
    const enabled = !!send && run.canStop && run.data.terminalReady === true && !busy && run.auxiliary !== 'stopping';
    return h('details', { className: 'dsh-run-output', 'data-run-terminal': '', open, onToggle: event => setOpen(event.currentTarget.open) },
      h('summary', null, t('terminal')), open ? [
        text ? h(OutputText, { key: 'text', channel: 'terminal', text, appendOutput: active ? undefined : appendOutput, t })
          : h('p', { key: 'empty' }, t(run.spinning ? 'waitingOutput' : 'emptyOutput')),
        truncated ? h('p', { key: 'truncated' }, t('truncated')) : null,
        active ? h(TerminalInput, { key: 'keys', callId: proposal.callId, attempt: run.attempt, send, enabled, t }) : null,
      ] : null);
  }

  const unavailableReasons = new Set(['unknown', 'unavailable', 'not-live-root', 'closing']);
  const errorCodePattern = /^[a-z][a-z0-9-]{0,31}\/[a-z][a-z0-9-]{0,63}$/;
  const hasRunDetails = proposal => typeof proposal.details?.command === 'string' && typeof proposal.details?.workdir === 'string';

  const INVALIDATED_PHASES = new Set(['script-changed', 'outside-workspace', 'workspace-changed']);
  const attemptOf = decision => !decision ? 0 : Number.isSafeInteger(decision.data?.attempt) && decision.data.attempt > 0 ? decision.data.attempt : 1;
  const isActive = phase => phase === 'running' || phase === 'stopping';

  function chooseDecision(observed, receipt) {
    if (!observed || !receipt) return observed ?? receipt;
    if (observed.phase !== 'removed' && (attemptOf(receipt) > attemptOf(observed)
      || (attemptOf(receipt) === attemptOf(observed) && (receipt.phase === 'removed'
        || (isActive(observed.phase) && !isActive(receipt.phase))
        || (observed.phase === 'running' && receipt.phase === 'stopping'))))) return receipt;
    return observed;
  }

  function useRunActions({ proposal, decision, agentBusy, send, executionAvailable }) {
    const { callId, action } = proposal;
    const [submission, setSubmission] = useState(null);
    const [other, setOther] = useState(null);
    const [sendResultAttempt, setSendResultAttempt] = useState(null);
    const [executorChoice, setExecutorChoice] = useState(null);
    // Refs close the double-click window before React renders. The next attempt has a new key.
    const submitGate = useRef(null);
    const otherGate = useRef(null);
    const current = chooseDecision(decision, submission?.receipt);
    const phase = current?.phase;
    const attempt = attemptOf(current);
    const pending = phase === undefined;
    const waiting = submission?.attempt === attempt ? submission : undefined;
    const submitting = waiting?.state === 'requesting' && waiting.verb === 'run';
    const running = isActive(phase) || (waiting?.state === 'accepted' && waiting.verb === 'run');
    const spinning = submitting || running;
    const unconfirmed = waiting?.state === 'unconfirmed';
    const rerunnable = FINISHED_PHASES.has(phase);
    const final = rerunnable || INVALIDATED_PHASES.has(phase);
    const canUseCard = !spinning && !unconfirmed && waiting?.state !== 'requesting';
    const removing = other?.attempt === attempt && other.status === 'removing';
    const showRun = executionAvailable && !spinning && !unconfirmed && (pending || rerunnable);
    const canConfigure = showRun && canUseCard && !removing;
    const canRun = canConfigure && !agentBusy;
    const suggested = isExecutor(proposal.details.executor) ? proposal.details.executor : SANDBOX_EXECUTOR;
    const executor = executorChoice?.attempt === attempt ? executorChoice.value : suggested;
    const sendResult = sendResultAttempt === attempt;
    const canDismiss = canUseCard && pending;
    const canRemove = canUseCard && final;
    const canStop = phase === 'running';
    const auxiliary = other?.attempt === attempt && (other.verb === 'stop' ? canStop : canRemove) ? other.status : null;
    const visiblePhase = phase === 'stopping' ? 'stopping' : running ? 'running' : submitting ? 'submitting'
      : unconfirmed ? 'unconfirmed' : phase ?? (executionAvailable ? 'pending' : 'previewOnly');
    const status = auxiliary ?? (unconfirmed ? 'unknown' : waiting?.notice ?? visiblePhase);
    const data = spinning && !isActive(phase) ? {} : current?.data ?? {};
    const actualExecutor = spinning && !isActive(phase) ? waiting?.executor : data.executor;
    const matches = receipt => receipt?.callId === callId && receipt.action === action;

    async function submit(verb, event) {
      if (!event.nativeEvent?.isTrusted || (verb === 'run' ? !canRun : !canDismiss)
        || (submitGate.current && submitGate.current.attempt >= attempt)) return;
      const marker = verb === 'run' ? { attempt, verb, executor } : { attempt, verb };
      submitGate.current = marker;
      let payload;
      if (verb === 'run') {
        if (!pending) payload = { attempt };
        if (executorChoice?.attempt === attempt || suggested !== SANDBOX_EXECUTOR) payload = { ...payload, executor };
        if (sendResult) payload = { ...payload, sendResult: true };
        setSendResultAttempt(null);
      }
      setSubmission({ ...marker, state: 'requesting' });
      const markUnconfirmed = code => {
        const errorCode = typeof code === 'string' && errorCodePattern.test(code) ? code : undefined;
        setSubmission({ ...marker, state: 'unconfirmed', errorCode });
      };
      try {
        const result = await send(callId, verb, payload);
        if (submitGate.current !== marker) return;
        if (result?.status === 'refused') {
          const reason = result.reason;
          const notice = unavailableReasons.has(reason) ? 'requestUnavailable' : Object.hasOwn(en, reason) ? reason : 'refused';
          submitGate.current = null;
          setSubmission({ ...marker, state: 'refused', notice });
        } else if (result?.status === 'accepted' && verb === 'run') {
          setSubmission({ ...marker, state: 'accepted' });
        } else if (result?.status === 'settled' && matches(result.decision)) {
          if (attemptOf(result.decision) === attempt) submitGate.current = null;
          setSubmission({ ...marker, state: 'settled', receipt: result.decision });
        } else {
          markUnconfirmed(result?.errorCode);
        }
      } catch {
        if (submitGate.current === marker) markUnconfirmed('client/request-failed');
      }
    }

    async function control(verb, event) {
      if (!event.nativeEvent?.isTrusted || (verb === 'stop' ? !canStop : !canRemove)
        || (otherGate.current?.attempt === attempt && otherGate.current.verb === verb)) return;
      const marker = { attempt, verb };
      otherGate.current = marker;
      setOther({ ...marker, status: verb === 'stop' ? 'stopping' : 'removing' });
      try {
        const result = await send(callId, verb, { attempt });
        if (otherGate.current !== marker) return;
        if (result?.status === 'settled' && matches(result.decision)
          && (verb === 'stop' ? result.decision.phase !== 'running' : result.decision.phase === 'removed')) {
          setSubmission({ state: 'settled', receipt: result.decision });
          setOther(null);
          return;
        }
      } catch {
        // The request can take effect even if its reply is lost.
      }
      if (otherGate.current === marker) {
        otherGate.current = null;
        setOther({ ...marker, status: verb === 'stop' ? 'stopError' : 'removeError' });
      }
    }

    function changeSendResult(event) {
      if (canConfigure && event.nativeEvent?.isTrusted) setSendResultAttempt(event.currentTarget.checked ? attempt : null);
    }

    function changeExecutor(event) {
      if (!canConfigure || !event.nativeEvent?.isTrusted) return;
      const value = event.currentTarget.value;
      if (isExecutor(value)) setExecutorChoice({ attempt, value });
    }

    return { phase, pending, visiblePhase, status, spinning, unconfirmed, executionAvailable, canDismiss, canRun,
      showRun, canConfigure, executor, actualExecutor, changeExecutor, sendResult, changeSendResult,
      canRemove, canStop, auxiliary, attempt, final,
      errorCode: waiting?.errorCode, data, submit, control };
  }

  function RowAction({ run, agentBusy, t }) {
    const icon = (label, hint, disabled, onClick, image) => h('button', {
      key: label, type: 'button', className: 'dsh-run-icon', disabled, 'aria-label': t(label), title: t(hint), onClick,
    }, image);
    if (run.spinning) return [spinner(), run.canStop
      ? icon('stop', 'stop', run.auxiliary === 'stopping', event => void run.control('stop', event), stopIcon()) : null];
    const runLabel = run.pending ? 'run' : 'rerun';
    return [run.showRun ? icon(runLabel, agentBusy ? 'busy' : runLabel, !run.canRun,
      event => void run.submit('run', event), run.pending ? playIcon() : rerunIcon()) : null,
    run.canRemove ? icon('remove', 'removeHint', run.auxiliary === 'removing',
      event => void run.control('remove', event), removeIcon()) : null];
  }

  function RunOptions({ run, t }) {
    return h('div', { className: 'dsh-run-options' },
      run.showRun ? h('label', null, t('executor'), h('select', { value: run.executor, disabled: !run.canConfigure, onChange: run.changeExecutor },
        h('option', { value: SANDBOX_EXECUTOR }, t(SANDBOX_EXECUTOR)), h('option', { value: 'bash' }, t('bash'))))
        : h('span', null, t('executor'), ': ', t(run.actualExecutor ?? (run.final ? SANDBOX_EXECUTOR : run.executor))),
      run.showRun ? h('label', { className: 'dsh-run-send-result', title: t('sendResultHint') },
        h('input', { type: 'checkbox', 'aria-label': t('sendResult'), checked: run.sendResult, disabled: !run.canConfigure, onChange: run.changeSendResult }),
        t('syncResult')) : null,
      run.showRun && run.executor === 'bash' ? h('small', { className: 'dsh-run-executor-hint' }, t('bashHint')) : null);
  }

  function RunDetails({ id, expanded, proposal, revisedFrom, run, busy, terminalSend, viewAttempt, codeOpen, setCodeOpen,
    outputOpen, setOutputOpen, appendOutput, t }) {
    const { workdir, command, scriptPath } = proposal.details;
    const { phase, pending, unconfirmed, canDismiss, data, errorCode } = run;
    return h('div', { id, className: 'dsh-run-content', hidden: !expanded }, expanded ? [
      h('div', { key: 'inputs', className: 'dsh-run-inputs' },
        h('span', null, t('workdir'), ': ', h('code', { dir: 'ltr' }, workdir)),
        typeof scriptPath === 'string' ? h('span', null, t('script'), ': ', h('code', { dir: 'ltr' }, scriptPath)) : null),
      h('details', { key: 'command-' + viewAttempt, className: 'dsh-run-code', open: codeOpen,
        onToggle: event => setCodeOpen(event.currentTarget.open) },
        h('summary', null, t('command')), codeOpen ? h('pre', { dir: 'ltr', 'aria-label': t('command') }, command) : null),
      revisedFrom ? h('div', { key: 'revisedFrom' }, t('revisedFrom'), ': ', revisedFrom.title) : null,
      run.final && run.showRun ? h('div', { key: 'lastExecutor' }, t('lastExecutor'), ': ', t(run.actualExecutor ?? SANDBOX_EXECUTOR)) : null,
      pending && !unconfirmed ? h('div', { key: 'footer', className: 'dsh-run-foot' }, t(run.executionAvailable ? 'scope' : 'wrong-preset'),
        canDismiss ? h('button', { type: 'button', onClick: event => void run.submit('dismiss', event) }, t('cancel')) : null) : null,
      unconfirmed ? h('p', { key: 'unconfirmed' }, t('unknownHelp')) : null,
      unconfirmed && errorCode !== undefined ? h('p', { key: 'errorCode' }, t('errorCode'), ': ', h('code', null, errorCode)) : null,
      typeof data.exitCode === 'number' ? h('div', { key: 'exit' }, t('exitCode'), ': ', String(data.exitCode)) : null,
      typeof data.signal === 'string' ? h('div', { key: 'signal' }, t('signal'), ': ', data.signal) : null,
      data.autoSendUnconfirmed === true ? h('p', { key: 'autoSendUnconfirmed', role: 'status' }, t('autoSendUnconfirmed')) : null,
      run.spinning || run.final ? proposal.details.interactive === true
        ? h(TerminalPane, { key: 'terminal-' + viewAttempt, proposal, run, busy, send: terminalSend, appendOutput, open: outputOpen, setOpen: setOutputOpen, t })
        : h(OutputPane, { key: 'output-' + viewAttempt, data: isActive(phase) ? data.liveOutput : data,
          appendOutput, open: outputOpen, setOpen: setOutputOpen, spinning: run.spinning, t }) : null,
    ] : null);
  }

  function RunRow({ proposal, decision, revisedFrom, agentBusy, send, appendOutput, t, primary = false, executionAvailable = false }) {
    const controls = useId();
    const cardRef = useRef(null);
    const [panes, setPanes] = useState(null);
    const run = useRunActions({ proposal, decision, agentBusy, send, executionAvailable });
    const viewAttempt = run.spinning && !isActive(run.phase) ? run.attempt + 1 : run.attempt;
    const choices = panes?.attempt === viewAttempt ? panes : undefined;
    const expanded = run.phase !== 'removed' && (choices?.expanded ?? (run.spinning || (primary && (run.pending || run.final))));
    const codeOpen = choices?.code ?? (!run.spinning && !FINISHED_PHASES.has(run.phase));
    const setPane = useCallback((name, open) => setPanes(previous => ({
      ...(previous?.attempt === viewAttempt ? previous : { attempt: viewAttempt }), [name]: open,
    })), [viewAttempt]);
    useEffect(() => {
      const card = cardRef.current;
      if (!expanded || !card) return;
      const doc = card.ownerDocument;
      const collapse = event => {
        if (event.detail > 0 && !event.composedPath().includes(card)) setPane('expanded', false);
      };
      // On click the target is already determined; don't collapse on pointerdown.
      doc.addEventListener('click', collapse, true);
      return () => doc.removeEventListener('click', collapse, true);
    }, [expanded, setPane]);
    if (run.phase === 'removed') return null;
    return h('section', { ref: cardRef, className: 'dsh-run-row', 'data-user-run-card': '', 'data-run-phase': run.visiblePhase, 'aria-busy': run.spinning },
      h('div', { className: 'dsh-run-head' },
        h('button', { type: 'button', className: 'dsh-run-toggle', 'aria-expanded': expanded, 'aria-controls': controls,
          onClick: () => setPane('expanded', !expanded) },
          h('span', { className: 'dsh-run-title', title: proposal.title }, proposal.title),
          revisedFrom ? h('span', { className: 'dsh-run-tag' }, t('revision')) : null,
          proposal.details.interactive === true ? h('span', { className: 'dsh-run-tag' }, t('interactive')) : null,
          run.attempt > 1 ? h('span', { className: 'dsh-run-tag', title: t('attempt') }, '#' + run.attempt) : null,
          h('span', { className: 'dsh-run-phase', role: 'status' }, t(run.status)),
          h('span', { className: 'dsh-run-chevron' }, chevronIcon(expanded))),
        h(RowAction, { run, agentBusy, t })),
      h(RunOptions, { run, t }),
      h(RunDetails, { id: controls, expanded, proposal, revisedFrom, run, busy: agentBusy, viewAttempt, codeOpen,
        setCodeOpen: value => setPane('code', value), outputOpen: choices?.output ?? true, setOutputOpen: value => setPane('output', value),
        terminalSend: executionAvailable ? send : undefined, appendOutput, t }));
  }

  function RunHistory({ history, row, t }) {
    const [expanded, setExpanded] = useState(false);
    return h('details', { className: 'dsh-run-other', onToggle: event => setExpanded(event.currentTarget.open) },
      h('summary', null, t('other'), ' (', history.length, ')'),
      expanded ? history.map(row) : null);
  }

  function Dock({ useProjection, useSession, send, appendOutput, t }) {
    const view = useProjection('actionCards');
    const executionAvailable = useProjection('agentPreset') === PRESET;
    const agentBusy = useSession(session => session.running) ?? false;
    const decisions = view?.decisions ?? {};
    const all = Object.values(view?.proposals ?? {}).filter(p => p.action === ACTION && hasRunDetails(p));
    const byId = new Map(all.map(proposal => [proposal.callId, proposal]));
    const proposals = all.filter(p => decisions[p.callId]?.phase !== 'removed')
      .sort((a, b) => b.turn - a.turn || a.callId.localeCompare(b.callId));
    const primary = proposals.find(p => isActive(decisions[p.callId]?.phase)) ?? proposals[0];
    if (!primary) return all.length ? h('style', null, STYLE) : null;
    const history = proposals.filter(p => p !== primary);
    const row = proposal => h(RunRow, { key: proposal.callId, proposal, decision: decisions[proposal.callId], agentBusy,
      revisedFrom: byId.get(proposal.details.revises), send, appendOutput, t, primary: proposal === primary, executionAvailable });
    return h('section', { 'data-user-run-dock': '', 'aria-label': t('panel') },
      h('style', null, STYLE), row(primary), history.length ? h(RunHistory, { history, row, t }) : null);
  }

  function SessionRunStatus({ sessionId, useSessions, t, showLabel = false }) {
    // The global control stream carries attached sessions' projections without opening each row's session.
    const state = useSessions(s => {
      const decisions = s.projectionsBySession[sessionId]?.values.actionCards?.decisions;
      let finished = false;
      for (const { action, phase } of Object.values(decisions ?? {})) {
        if (action !== ACTION) continue;
        if (isActive(phase)) return 'running';
        if (FINISHED_PHASES.has(phase)) finished = true;
      }
      return finished ? 'finished' : null;
    });
    if (state === null) return null;
    const label = t(state === 'running' ? 'cardRunning' : 'cardFinished');
    const dot = h('svg', { width: 12, height: 12, viewBox: '0 0 12 12',
      role: showLabel ? undefined : 'img', 'aria-label': showLabel ? undefined : label, 'aria-hidden': showLabel || undefined,
      'data-run-session-state': state, style: { flex: 'none' } },
      h('circle', { cx: 6, cy: 6, r: 3.5, fill: state === 'running' ? '#3b82f6' : '#16a34a' }));
    return showLabel ? h('div', { style: { display: 'flex', alignItems: 'center', gap: 4 } }, dot, label) : dot;
  }

  function TailFallback({ proposal, decision, act, t }) {
    if (decision?.phase === 'removed' || !hasRunDetails(proposal)) return null;
    return h(RunRow, { key: proposal.callId, proposal, decision, agentBusy: false, send: (_id, verb, payload) => act(verb, payload), t });
  }
  return {
    inject: ['locale', 'slots', 'actionCards', 'remote', 'remote.actionCards', 'conversation', 'sessions'],
    apply(ctx) {
      ctx.effect(() => ctx.locale.register('userRunCard', { en, zh }), 'user-run-card: messages');
      ctx.effect(() => ctx.actionCards.register({ action: ACTION, locale: 'userRunCard', Body: TailFallback }), 'user-run-card: fallback body');
      for (const [name, showLabel] of [['sidebar.session.row.trailing', false], ['sidebar.session.row.hover', true]]) {
        ctx.slots.inject(name, () => ctx.slots.register({ name, id: 'dsh-user-run-card.status', order: 20, locale: 'userRunCard' },
          props => h(SessionRunStatus, { ...props, showLabel })));
      }
      ctx.slots.inject(DOCK, () => ctx.slots.register({
        name: DOCK, id: 'dsh-user-run-card', order: 1, locale: 'userRunCard',
        inject(sessionId) {
          const binding = ctx.sessions.binding(sessionId);
          return {
            async send(callId, verb, payload) {
              // Runs and terminal input belong to the exact session binding that rendered the control.
              if ((verb === 'terminal-input' || verb === 'run')
                && (!binding || ctx.sessions.binding(sessionId) !== binding)) return { status: 'refused', reason: 'stale-attempt' };
              // Typert expects the optional payload to occupy its own argument slot.
              const result = await ctx.remote.actionCards.act(sessionId, callId, verb, payload);
              return result.ok ? result.value : { status: 'unconfirmed', errorCode: result.error?.code };
            },
            appendOutput(prompt) {
              return binding && ctx.sessions.binding(sessionId) === binding
                && ctx.conversation.input.requestDraftInitialization(binding, { prompt, whenDraftExists: 'append' }) === 'applied';
            },
          };
        },
      }, Dock));
    },
  };
} });
