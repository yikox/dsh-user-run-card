window.__ModuleLoader__.load({ id: 'dsh-user-run-card', factory: require => {
  const { createElement: h, useId, useLayoutEffect, useRef, useState } = require('react');
  const zh = {
    panel: '运行请求', pending: '待运行', busy: '等会话空闲后再运行', other: '其他运行请求', dismissed: '未运行', replaced: '已被新请求替换',
    executor: '执行器', workdir: '目录', script: '脚本', command: '命令',
    scope: '工作区沙箱 · 最长 2 分钟', run: '运行一次', cancel: '不运行',
    remove: '删除运行请求', removeHint: '从列表删除，保留会话记录', removing: '正在删除', removeError: '未能确认删除，请刷新查看或重试。',
    submitting: '提交中', unknown: '状态待确认',
    unknownHelp: '未确认启动。刷新查看原卡，勿重复提交。', errorCode: '错误码',
    requestUnavailable: '运行请求暂不可用，未启动。', 'read-only': '当前会话为只读，未启动。',
    exitCode: '退出码', signal: '信号', stdout: '标准输出', stderr: '错误输出', truncated: '仅保留末尾输出。',
    output: '输出', waitingOutput: '等待输出…', emptyOutput: '无输出',
    running: '运行中', succeeded: '成功', failed: '失败', 'timed-out': '超时',
    interrupted: '已中断，未自动重跑', unavailable: '未能启动或取得结果', 'sandbox-denied': '沙箱拒绝了操作，未提权',
    'script-changed': '脚本已变化、无法读取或不在工作区，请重新准备一张卡。',
    'outside-workspace': '工作目录不在当前工作区或已不可用，请重新准备。',
    'workspace-changed': '工作区或权限已变化，请重新准备。', 'workspace-write-required': '本卡仅支持「工作区内修改」权限。',
    'wrong-preset': '请在协作编辑预设中使用。', 'session-busy': '会话正忙，空闲后再点运行。',
    'sandbox-unavailable': '未能建立符合要求的沙箱，没有运行。', 'access-denied': '此连接没有运行权限。',
    'invalid-run': '运行内容不合法，没有运行。', refused: '运行请求被拒绝。',
  };
  const en = {
    panel: 'Run request', pending: 'Ready', busy: 'Wait for this conversation to be idle', other: 'Other run requests', dismissed: 'Not run', replaced: 'Replaced by another request',
    executor: 'Executor', workdir: 'Directory', script: 'Script', command: 'Command',
    scope: 'Workspace sandbox · up to 2 minutes', run: 'Run once', cancel: 'Do not run',
    remove: 'Delete run request', removeHint: 'Remove from the list, keep the session record', removing: 'Removing', removeError: 'Removal could not be confirmed. Refresh or try again.',
    submitting: 'Submitting', unknown: 'Status unconfirmed',
    unknownHelp: 'Start unconfirmed. Refresh this card; do not resubmit.', errorCode: 'Error code',
    requestUnavailable: 'The request is unavailable. Nothing started.', 'read-only': 'The session is read-only. Nothing started.',
    exitCode: 'Exit code', signal: 'Signal', stdout: 'Standard output', stderr: 'Standard error', truncated: 'Only the tail of the output is shown.',
    output: 'Output', waitingOutput: 'Waiting for output…', emptyOutput: 'No output',
    running: 'Running', succeeded: 'Succeeded', failed: 'Failed', 'timed-out': 'Timed out',
    interrupted: 'Interrupted; not retried', unavailable: 'Could not start or retrieve the result', 'sandbox-denied': 'Sandbox denied the operation; no escalation',
    'script-changed': 'The script changed, is unreadable, or is outside the workspace. Ask for a new card.',
    'outside-workspace': 'The directory is outside the workspace or no longer available. Ask for a new card.',
    'workspace-changed': 'The workspace or permissions changed. Ask for a new card.', 'workspace-write-required': 'This card requires workspace-write mode.',
    'wrong-preset': 'Use the collaborative editor preset.', 'session-busy': 'Wait until the session is idle, then click Run.',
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
.dsh-run-toggle:focus-visible,.dsh-run-icon:focus-visible,.dsh-run-output > summary:focus-visible,.dsh-run-other > summary:focus-visible { outline:2px solid currentColor; outline-offset:-2px; }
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
.dsh-run-output > summary { padding:4px 0; cursor:pointer; color:var(--dsw-alias-label-secondary); }
.dsh-run-output p { margin:0 0 4px; color:var(--dsw-alias-label-tertiary); }
.dsh-run-output .dsh-run-stream { max-height:min(21vh,168px); overflow:auto; overflow-anchor:none; }
.dsh-run-foot { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:4px 10px; color:var(--dsw-alias-label-tertiary); }
.dsh-run-other { border-top:1px solid var(--dsw-alias-border-l1); max-height:min(44vh,380px); overflow:auto; }
.dsh-run-other > summary { padding:4px 12px; font-size:12px; color:var(--dsw-alias-label-tertiary); cursor:pointer; }
@media (max-width:520px) { .dsh-run-toggle { gap:5px; } }
`;

  const DOCK = 'conversation.input.dock';
  const FINISHED_PHASES = new Set(['succeeded', 'failed', 'timed-out', 'interrupted', 'unavailable', 'sandbox-denied']);
  const svg = (variant, ...children) => h('svg', { viewBox: '0 0 16 16', width: 16, height: 16, 'aria-hidden': true, 'data-run-icon': variant }, ...children);
  const playIcon = () => svg('play', h('path', { d: 'M5 3.5 13 8 5 12.5Z', fill: 'currentColor' }));
  const removeIcon = () => svg('trash', h('path', { d: 'M3 4.5h10 M6 4.5v-2h4v2 M4.5 4.5l.6 9h5.8l.6-9 M7 7v4 M9 7v4', stroke: 'currentColor', strokeWidth: 1.15, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' }));
  const chevronIcon = expanded => svg('chevron', h('path', { d: expanded ? 'm4.5 6.5 3.5 3.5 3.5-3.5' : 'M4.5 9.5 8 6l3.5 3.5', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' }));
  const spinner = () => h('span', { className: 'dsh-run-icon', 'aria-hidden': true },
    h('span', { className: 'dsh-run-spin', style: { display: 'grid' } }, svg('spinner',
      h('circle', { cx: 8, cy: 8, r: 5.5, fill: 'none', stroke: 'currentColor', strokeOpacity: 0.25, strokeWidth: 1.75 }),
      h('path', { d: 'M8 2.5A5.5 5.5 0 0 1 13.5 8', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round' }))));
  function OutputText({ label, text }) {
    const ref = useRef(null);
    const following = useRef(true);
    useLayoutEffect(() => {
      if (ref.current && following.current) ref.current.scrollTop = ref.current.scrollHeight;
    }, [text]);
    return h('div', null, h('b', null, label), h('pre', {
      ref, dir: 'ltr', tabIndex: 0, className: 'dsh-run-stream', 'aria-label': label,
      onScroll: ({ currentTarget: area }) => {
        following.current = area.scrollHeight - area.clientHeight - area.scrollTop <= 8;
      },
    }, text));
  }
  function OutputPane({ data, open, setOpen, spinning, t }) {
    const stdout = typeof data?.stdout === 'string' ? data.stdout : '';
    const stderr = typeof data?.stderr === 'string' ? data.stderr : '';
    return h('details', { className: 'dsh-run-output', open, onToggle: event => setOpen(event.currentTarget.open) },
      h('summary', null, t('output')),
      open ? [
        stdout ? h(OutputText, { key: 'stdout', label: t('stdout'), text: stdout }) : null,
        stderr ? h(OutputText, { key: 'stderr', label: t('stderr'), text: stderr }) : null,
        !stdout && !stderr && data?.truncated !== true ? h('p', { key: 'empty' }, t(spinning ? 'waitingOutput' : 'emptyOutput')) : null,
        data?.truncated === true ? h('p', { key: 'truncated' }, t('truncated')) : null,
      ] : null);
  }
  const unavailableReasons = new Set(['unknown', 'unavailable', 'not-live-root', 'closing']);
  const errorCodePattern = /^[a-z][a-z0-9-]{0,31}\/[a-z][a-z0-9-]{0,63}$/;
  const hasRunDetails = proposal => typeof proposal.details?.command === 'string' && typeof proposal.details?.workdir === 'string';

  function useRunActions({ proposal, decision, agentBusy, send, revealOutput }) {
    const { callId, action } = proposal;
    const [submission, setSubmission] = useState({ state: 'idle' });
    const [removal, setRemoval] = useState(null);
    // Refs close the double-click window before React renders the new state.
    const submitGate = useRef(false);
    const removalGate = useRef(false);
    const receipt = submission.state === 'settled' ? submission.decision : undefined;
    const current = decision?.phase === 'running' && receipt && receipt.phase !== 'running' ? receipt : decision ?? receipt;
    const phase = current?.phase;
    const pending = phase === undefined;
    const canRemove = FINISHED_PHASES.has(phase);
    const running = phase === 'running' || (pending && submission.state === 'accepted');
    const submitting = pending && submission.state === 'requesting' && submission.verb === 'run';
    const spinning = running || submitting;
    const unconfirmed = pending && submission.state === 'unconfirmed';
    const canSubmit = pending && (submission.state === 'idle' || submission.state === 'refused');
    const canRun = canSubmit && !agentBusy;
    const visiblePhase = phase ?? (running ? 'running' : submitting ? 'submitting' : unconfirmed ? 'unconfirmed' : 'pending');
    const notice = submission.state === 'unconfirmed' ? 'unknown' : submission.notice;
    const status = removal ?? (phase && Object.hasOwn(en, phase) ? phase : running ? 'running' : submitting ? 'submitting' : notice ?? 'pending');

    function markUnconfirmed(code) {
      const errorCode = typeof code === 'string' && errorCodePattern.test(code) ? code : undefined;
      setSubmission({ state: 'unconfirmed', errorCode });
    }

    async function submit(verb, event) {
      if (!event.nativeEvent?.isTrusted || submitGate.current || !canSubmit || (verb === 'run' && !canRun)) return;
      submitGate.current = true;
      if (verb === 'run') revealOutput();
      setSubmission({ state: 'requesting', verb });
      try {
        const result = await send(callId, verb);
        if (result?.status === 'refused') {
          const reason = result.reason;
          const notice = unavailableReasons.has(reason) ? 'requestUnavailable' : Object.hasOwn(en, reason) ? reason : 'refused';
          submitGate.current = false;
          setSubmission({ state: 'refused', notice });
        } else if (result?.status === 'accepted' && verb === 'run') {
          setSubmission({ state: 'accepted' });
        } else if (result?.status === 'settled' && result.decision?.callId === callId && result.decision.action === action) {
          setSubmission({ state: 'settled', decision: result.decision });
        } else {
          markUnconfirmed(result?.errorCode);
        }
      } catch {
        markUnconfirmed('client/request-failed');
      }
    }

    async function remove(event) {
      if (!event.nativeEvent?.isTrusted || !canRemove || removalGate.current) return;
      removalGate.current = true;
      setRemoval('removing');
      try {
        const result = await send(callId, 'remove');
        if (result?.status === 'settled' && result.decision?.phase === 'removed') return;
      } catch {
        // The receipt can be lost even when the request was removed.
      }
      removalGate.current = false;
      setRemoval('removeError');
    }

    return { phase, pending, visiblePhase, status, spinning, unconfirmed, canSubmit, canRun, canRemove, removal,
      errorCode: submission.errorCode, data: current?.data ?? {}, submit, remove };
  }

  function RowAction({ run, agentBusy, t }) {
    if (run.spinning) return spinner();
    if (run.pending && !run.unconfirmed) {
      return h('button', { type: 'button', className: 'dsh-run-icon', disabled: !run.canRun,
        'aria-label': t('run'), title: t(agentBusy ? 'busy' : 'run'), onClick: event => void run.submit('run', event) }, playIcon());
    }
    if (run.canRemove) {
      return h('button', { type: 'button', className: 'dsh-run-icon', disabled: run.removal === 'removing',
        'aria-label': t('remove'), title: t('removeHint'), onClick: event => void run.remove(event) }, removeIcon());
    }
    return null;
  }

  function RunDetails({ id, expanded, details, run, outputOpen, setOutputOpen, t }) {
    const { workdir, command, scriptPath } = details;
    const { phase, pending, unconfirmed, canSubmit, data, errorCode } = run;
    return h('div', { id, className: 'dsh-run-content', hidden: !expanded }, expanded ? [
      h('div', { key: 'inputs', className: 'dsh-run-inputs' },
        h('span', null, t('executor'), ': ', h('code', { dir: 'ltr' }, 'Bash')),
        h('span', null, t('workdir'), ': ', h('code', { dir: 'ltr' }, workdir)),
        typeof scriptPath === 'string' ? h('span', null, t('script'), ': ', h('code', { dir: 'ltr' }, scriptPath)) : null),
      h('pre', { key: 'command', dir: 'ltr', 'aria-label': t('command') }, command),
      pending && !unconfirmed ? h('div', { key: 'footer', className: 'dsh-run-foot' }, t('scope'),
        canSubmit ? h('button', { type: 'button', onClick: event => void run.submit('dismiss', event) }, t('cancel')) : null) : null,
      unconfirmed ? h('p', { key: 'unconfirmed' }, t('unknownHelp')) : null,
      unconfirmed && errorCode !== undefined ? h('p', { key: 'errorCode' }, t('errorCode'), ': ', h('code', null, errorCode)) : null,
      typeof data.exitCode === 'number' ? h('div', { key: 'exit' }, t('exitCode'), ': ', String(data.exitCode)) : null,
      typeof data.signal === 'string' ? h('div', { key: 'signal' }, t('signal'), ': ', data.signal) : null,
      run.spinning || run.canRemove ? h(OutputPane, { key: 'output', data: phase === 'running' ? data.liveOutput : data,
        open: outputOpen, setOpen: setOutputOpen, spinning: run.spinning, t }) : null,
    ] : null);
  }

  function RunRow({ proposal, decision, agentBusy, send, t }) {
    const controls = useId();
    const [expanded, setExpanded] = useState(false);
    const [outputOpen, setOutputOpen] = useState(true);
    const run = useRunActions({ proposal, decision, agentBusy, send, revealOutput() {
      setExpanded(true);
      setOutputOpen(true);
    } });
    return h('section', { className: 'dsh-run-row', 'data-user-run-card': '', 'data-run-phase': run.visiblePhase, 'aria-busy': run.spinning },
      h('div', { className: 'dsh-run-head' },
        h('button', { type: 'button', className: 'dsh-run-toggle', 'aria-expanded': expanded, 'aria-controls': controls,
          onClick: () => setExpanded(value => !value) },
          h('span', { className: 'dsh-run-title', title: proposal.title }, proposal.title),
          h('span', { className: 'dsh-run-phase', role: 'status' }, t(run.status)),
          h('span', { className: 'dsh-run-chevron' }, chevronIcon(expanded))),
        h(RowAction, { run, agentBusy, t })),
      h(RunDetails, { id: controls, expanded, details: proposal.details, run, outputOpen, setOutputOpen, t }));
  }
  function RunHistory({ history, decisions, t, send, agentBusy }) {
    const [expanded, setExpanded] = useState(false);
    return h('details', { className: 'dsh-run-other', onToggle: event => setExpanded(event.currentTarget.open) },
      h('summary', null, t('other'), ' (', history.length, ')'),
      expanded ? history.map(proposal => h(RunRow, { key: proposal.callId, proposal, decision: decisions[proposal.callId], t, send, agentBusy })) : null);
  }
  function Dock({ useProjection, useSession, send, t }) {
    const view = useProjection('actionCards');
    const agentBusy = useSession(session => session.running) ?? false;
    const decisions = view?.decisions ?? {};
    const all = Object.values(view?.proposals ?? {}).filter(p => p.action === 'user_run' && hasRunDetails(p));
    const proposals = all.filter(p => decisions[p.callId]?.phase !== 'removed')
      .sort((a, b) => b.turn - a.turn || a.callId.localeCompare(b.callId));
    const primary = proposals.find(p => decisions[p.callId]?.phase === 'running') ?? proposals[0];
    if (!primary) return all.length ? h('style', null, STYLE) : null;
    const history = proposals.filter(p => p !== primary);
    return h('section', { 'data-user-run-dock': '', 'aria-label': t('panel') },
      h('style', null, STYLE),
      h(RunRow, { key: primary.callId, proposal: primary, decision: decisions[primary.callId], agentBusy, send, t }),
      history.length ? h(RunHistory, { history, decisions, t, send, agentBusy }) : null);
  }
  function TailFallback({ proposal, decision, act, t }) {
    if (decision?.phase === 'removed' || !hasRunDetails(proposal)) return null;
    return h(RunRow, { key: proposal.callId, proposal, decision, agentBusy: false, send: (_id, verb) => act(verb), t });
  }
  return {
    inject: ['locale', 'slots', 'actionCards', 'remote', 'remote.actionCards'],
    apply(ctx) {
      ctx.effect(() => ctx.locale.register('userRunCard', { en, zh }), 'user-run-card: messages');
      ctx.effect(() => ctx.actionCards.register({ action: 'user_run', locale: 'userRunCard', Body: TailFallback }), 'user-run-card: fallback body');
      ctx.slots.inject(DOCK, () => ctx.slots.register({
        name: DOCK, id: 'dsh-user-run-card', order: 1, locale: 'userRunCard',
        inject: sessionId => ({ send: async (callId, verb) => {
          // Typert expects the optional payload to occupy its own argument slot.
          const result = await ctx.remote.actionCards.act(sessionId, callId, verb, undefined);
          return result.ok ? result.value : { status: 'unconfirmed', errorCode: result.error?.code };
        } }),
      }, Dock));
    },
  };
} });
