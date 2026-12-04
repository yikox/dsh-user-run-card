const MIN_COLS = 30, MAX_COLS = 200, MIN_ROWS = 8, MAX_ROWS = 60;
const INPUT_BYTES = 4096, INPUT_LIMIT = 32, IME_WINDOW_MS = 250;
const TYPED_EVENTS = ['keydown', 'keypress', 'beforeinput', 'input', 'paste', 'compositionstart', 'compositionupdate', 'compositionend'];
const NON_INPUT_EVENTS = ['blur', 'wheel', 'mousedown', 'mouseup', 'mousemove', 'touchstart'];
const BLOCKED_BROWSER_EVENTS = ['dragover', 'drop'];
const INPUT_UNAVAILABLE = 'terminal-input-unavailable';
const INPUT_UNCONFIRMED = 'terminal-input-unconfirmed';
const FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const STYLE = `
dialog[data-run-terminal-page] {
  position:fixed; inset:0; box-sizing:border-box; margin:0; border:0;
  width:100%; height:100%; max-width:none; max-height:none; padding:clamp(8px, 2vw, 20px);
  background:var(--dsw-specific-menu,#17191d); color:var(--dsw-alias-label-primary,#eee);
}
dialog[data-run-terminal-page][open] { display:flex; flex-direction:column; gap:8px; }
.dsh-terminal-header { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.dsh-terminal-header h2 { margin:0; flex:1; font-size:1rem; overflow-wrap:anywhere; min-width:0; }
.dsh-terminal-header button {
  color:inherit; background:transparent; border:1px solid var(--dsw-alias-border-l1,#777);
  border-radius:var(--dsw-radius-sm,4px); padding:4px 8px; font:inherit; cursor:pointer;
}
.dsh-terminal-header button:hover { background:var(--dsw-alias-hover-l1,#8883); }
.dsh-terminal-meta { margin:0; max-height:12vh; overflow:auto; overflow-wrap:anywhere; }
.dsh-terminal-command,.dsh-terminal-screen,.dsh-terminal-text {
  box-sizing:border-box; margin:0; border-radius:var(--dsw-radius-sm,4px);
  background:#101114; color:#eaeaea; font:13px/1.4 ${FONT};
  overflow:auto; overscroll-behavior:contain;
}
.dsh-terminal-command,.dsh-terminal-text { padding:8px; white-space:pre-wrap; overflow-wrap:anywhere; }
.dsh-terminal-command { max-height:26vh; }
.dsh-terminal-screen,.dsh-terminal-text { flex:1; min-height:0; min-width:0; }
.dsh-terminal-screen > .xterm { width:max-content; min-width:100%; padding:0; }
.dsh-terminal-notice { margin:0; font-size:0.85em; }
.dsh-terminal-notice:empty { display:none; }
`;

const sameSize = (a, b) => a?.cols === b?.cols && a?.rows === b?.rows;
const validSize = ({ cols, rows }) => Number.isInteger(cols) && cols >= MIN_COLS && cols <= MAX_COLS
  && Number.isInteger(rows) && rows >= MIN_ROWS && rows <= MAX_ROWS;
const clamp = (value, min, max) => Math.max(min, Math.min(max, Math.floor(value)));

function splitInput(data, slots) {
  if (slots <= 0 || data.length > slots * INPUT_BYTES) return;
  const chunks = [];
  let start = 0, end = 0, bytes = 0;
  for (const char of data) {
    const code = char.codePointAt(0);
    const size = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    if (bytes + size > INPUT_BYTES) {
      chunks.push({ data: data.slice(start, end) });
      if (chunks.length === slots) return;
      start = end;
      bytes = 0;
    }
    end += char.length;
    bytes += size;
  }
  if (end > start) chunks.push({ data: data.slice(start) });
  return chunks;
}

function openScreen(node, dialog, initialFocus, { Terminal, FitAddon }, callId, attempt, setNotice) {
  const xterm = new Terminal({
    disableStdin: true, scrollback: 120, fontFamily: FONT, fontSize: 13, minimumContrastRatio: 4.5,
    theme: { background: '#101114', foreground: '#eaeaea' },
    linkHandler: { activate: event => event.preventDefault() },
  });
  const fit = new FitAddon();
  xterm.loadAddon(fit);
  xterm.open(node);
  // No link or clipboard addons; also consume OSC link and clipboard commands explicitly.
  const guards = [8, 52].map(code => xterm.parser.registerOscHandler(code, () => true));
  const queue = [];
  let disposed = false, pending = false, blocked = false, transmit, lastSize;
  let painting = false, nextFrame, paintedFrame, focused = false;
  let gesture, gestureAt = -Infinity, imeAt = -Infinity;
  const live = () => !disposed && dialog.open;
  const writable = () => live() && !!transmit && !blocked;
  const typing = () => writable() && !!paintedFrame && !painting;
  const room = () => INPUT_LIMIT - queue.length - Number(pending);

  function disarm() {
    gesture = undefined;
    imeAt = -Infinity;
  }

  function syncStdin() {
    xterm.options.disableStdin = !typing();
    if (!focused && typing()) {
      focused = true;
      if (node.ownerDocument.activeElement === initialFocus) xterm.focus();
    }
  }

  async function drain() {
    if (pending) return;
    while (writable() && queue.length) {
      const input = queue.shift();
      let id;
      try { id = globalThis.crypto.randomUUID(); } catch {
        queue.length = 0;
        setNotice(INPUT_UNAVAILABLE);
        return;
      }
      pending = true;
      if (input.cols !== undefined) lastSize = input;
      let result;
      try { result = await transmit(callId, 'terminal-input', { attempt, id, ...input }); } catch {
        // The request may have reached the program even when its reply was lost.
      } finally { pending = false; }
      if (!live()) return;
      if (result?.status === 'settled' && result.decision?.callId === callId && result.decision.data?.inputId === id) continue;
      queue.length = 0;
      blocked = result?.status !== 'refused' || result.reason === INPUT_UNCONFIRMED;
      disarm();
      syncStdin();
      setNotice(blocked ? INPUT_UNCONFIRMED : INPUT_UNAVAILABLE);
      return;
    }
  }

  function measure() {
    if (!typing() || !node.clientWidth || !node.clientHeight) return;
    const size = fit.proposeDimensions();
    if (!size || !Number.isFinite(size.cols) || !Number.isFinite(size.rows)) return;
    const input = { cols: clamp(size.cols, MIN_COLS, MAX_COLS), rows: clamp(size.rows, MIN_ROWS, MAX_ROWS) };
    if (sameSize(input, queue.findLast(item => item.cols !== undefined) ?? lastSize ?? paintedFrame)) return;
    if (queue.at(-1)?.cols !== undefined) queue.pop();
    if (!room()) return;
    queue.push(input);
    void drain();
  }

  function arm(event) {
    if (!event.isTrusted) {
      disarm();
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!typing() || (event.type !== 'paste' && event.target !== xterm.textarea)) return;
    gesture = event;
    gestureAt = performance.now();
    if (event.type === 'compositionend' || (event.type === 'keydown' && event.keyCode === 229)) imeAt = gestureAt;
  }

  for (const type of TYPED_EVENTS) node.addEventListener(type, arm, true);
  for (const type of NON_INPUT_EVENTS) node.addEventListener(type, disarm, true);
  const input = xterm.onData(data => {
    if (!typing() || !data || data === '\x1b[I' || data === '\x1b[O') return;
    const now = performance.now();
    // Ordinary input must be emitted during the trusted DOM event. xterm's IME commit can arrive in the next task.
    if (!(gesture?.eventPhase && now - gestureAt < IME_WINDOW_MS)) {
      if (now - imeAt >= IME_WINDOW_MS || node.ownerDocument.activeElement !== xterm.textarea) return;
      imeAt = -Infinity;
    }
    const chunks = splitInput(data, room());
    if (!chunks) {
      setNotice(INPUT_UNAVAILABLE);
      return;
    }
    setNotice(null);
    queue.push(...chunks);
    void drain();
  });

  function paint() {
    if (!live() || painting || !nextFrame) return;
    const frame = nextFrame;
    nextFrame = undefined;
    painting = true;
    disarm();
    syncStdin();
    const { type, baseY, viewportY } = xterm.buffer.active;
    xterm.reset();
    if (!sameSize(xterm, frame)) xterm.resize(frame.cols, frame.rows);
    // Only the backend's serialized snapshot reaches the parser, never the command or the text receipt.
    xterm.write(frame.screen, () => {
      if (!live()) return;
      const buffer = xterm.buffer.active;
      if (buffer.type === type) xterm.scrollToLine(Math.max(0, buffer.baseY - (baseY - viewportY)));
      paintedFrame = frame;
      painting = false;
      if (nextFrame) paint();
      else {
        syncStdin();
        measure();
      }
    });
  }

  const observer = new ResizeObserver(measure);
  observer.observe(node);
  return {
    setSend(send) {
      transmit = send;
      if (!transmit) {
        disarm();
        queue.length = 0;
      }
      syncStdin();
      measure();
    },
    setFrame(frame) {
      nextFrame = frame;
      paint();
    },
    setLabel(label) { xterm.textarea?.setAttribute('aria-label', label); },
    dispose() {
      disposed = true;
      queue.length = 0;
      observer.disconnect();
      for (const type of TYPED_EVENTS) node.removeEventListener(type, arm, true);
      for (const type of NON_INPUT_EVENTS) node.removeEventListener(type, disarm, true);
      input.dispose();
      for (const guard of guards) guard.dispose();
      xterm.dispose();
    },
  };
}

function preventBrowserAction(event) {
  event.preventDefault();
  event.stopPropagation();
}

export function createTerminalPage(React, { Terminal, FitAddon, terminalCss }) {
  const { createElement: h, useId, useLayoutEffect, useRef, useState } = React;
  const css = terminalCss + '\n' + STYLE;

  function Page({ callId, attempt, title, command, workdir, status, frame, text, truncated, enabled, send, close, canStop, stop, appendOutput, t }) {
    const heading = useId();
    const dialog = useRef(null), host = useRef(null), closeButton = useRef(null), screen = useRef(null);
    const [notice, setNotice] = useState(null);
    const [feedback, setFeedback] = useState(null);
    const hasFrame = !!frame && validSize(frame) && typeof frame.screen === 'string';
    const { cols, rows, screen: snapshot } = hasFrame ? frame : {};
    const active = enabled || canStop || status === 'running' || status === 'stopping' || status === 'submitting';
    const transmit = enabled && hasFrame ? send : undefined;
    const inputLabel = t('terminalInput');

    useLayoutEffect(() => {
      const modal = dialog.current;
      modal.showModal();
      for (const type of BLOCKED_BROWSER_EVENTS) modal.addEventListener(type, preventBrowserAction, true);
      return () => {
        for (const type of BLOCKED_BROWSER_EVENTS) modal.removeEventListener(type, preventBrowserAction, true);
        modal.close();
      };
    }, []);
    useLayoutEffect(() => {
      if (!hasFrame) return;
      const controller = openScreen(host.current, dialog.current, closeButton.current, { Terminal, FitAddon }, callId, attempt, setNotice);
      screen.current = controller;
      return () => {
        screen.current = null;
        controller.dispose();
      };
    }, [callId, attempt, hasFrame]);
    useLayoutEffect(() => { screen.current?.setLabel(inputLabel); }, [callId, attempt, hasFrame, inputLabel]);
    // Revoke writes before painting the next frame (xterm may invoke its write callback synchronously).
    useLayoutEffect(() => { screen.current?.setSend(transmit); }, [callId, attempt, transmit]);
    useLayoutEffect(() => {
      screen.current?.setFrame({ cols, rows, screen: snapshot });
    }, [callId, attempt, hasFrame, cols, rows, snapshot]);

    function closePage() {
      screen.current?.setSend(undefined);
      close();
    }

    function insert(event) {
      if (!event.nativeEvent?.isTrusted) return;
      try { setFeedback(appendOutput(text) ? 'inserted' : 'insertBlocked'); } catch { setFeedback('insertBlocked'); }
    }

    return h('dialog', { ref: dialog, 'data-run-terminal-page': '', 'aria-labelledby': heading,
      onCancel: event => event.preventDefault() },
    h('style', null, css),
    h('header', { className: 'dsh-terminal-header' },
      h('h2', { id: heading }, t('terminalPage'), title ? ' · ' + title : ''),
      h('button', { ref: closeButton, type: 'button', onClick: closePage }, t('closeTerminal')),
      canStop ? h('button', { type: 'button', disabled: status === 'stopping',
        onClick: event => { if (event.nativeEvent?.isTrusted) stop(event); } }, t('stop')) : null,
      !active && text && typeof appendOutput === 'function' ? h('button', { type: 'button', onClick: insert }, t('insertTerminal')) : null),
    h('p', { className: 'dsh-terminal-meta' }, t(status), ' · ', h('code', { dir: 'ltr' }, workdir)),
    h('pre', { className: 'dsh-terminal-command', dir: 'ltr', tabIndex: 0 }, '$ ' + command),
    h('div', { ref: host, hidden: !hasFrame, className: 'dsh-terminal-screen', dir: 'ltr' }),
    !hasFrame ? h('pre', { className: 'dsh-terminal-text', dir: 'ltr', tabIndex: 0 }, text || t(active ? 'waitingOutput' : 'emptyOutput')) : null,
    truncated ? h('p', { className: 'dsh-terminal-notice' }, t('truncated')) : null,
    h('p', { className: 'dsh-terminal-notice', role: 'status' },
      feedback ? t(feedback) : notice ? t(notice) : active && !transmit ? t('terminalInputPaused') : ''));
  }

  return function TerminalPage(props) {
    return h(Page, { ...props, key: JSON.stringify([props.callId, props.attempt]) });
  };
}
