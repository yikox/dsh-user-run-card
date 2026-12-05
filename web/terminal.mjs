const MIN_COLS = 30, MAX_COLS = 200, MIN_ROWS = 8, MAX_ROWS = 60;
const INPUT_BYTES = 4096, INPUT_LIMIT = 32, IME_WINDOW_MS = 250;
const TYPED_EVENTS = ['keydown', 'keypress', 'beforeinput', 'input', 'paste', 'compositionstart', 'compositionupdate', 'compositionend'];
const NON_INPUT_EVENTS = ['blur', 'wheel', 'mousedown', 'mouseup', 'mousemove', 'touchstart'];
const BLOCKED_BROWSER_EVENTS = ['dragover', 'drop'];
const INPUT_UNAVAILABLE = 'terminal-input-unavailable';
const INPUT_UNCONFIRMED = 'terminal-input-unconfirmed';
const FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const BACKGROUND = '#101114', FOREGROUND = '#eaeaea';
const STYLE = `
.dsh-card-terminal { margin:4px 0 0; min-width:0; overflow:hidden; }
.dsh-terminal-surface {
  background:${BACKGROUND}; color:${FOREGROUND}; font:13px/1.4 ${FONT};
  border-radius:var(--dsw-radius-sm,4px); overflow:hidden; padding:6px 8px; color-scheme:dark;
}
.dsh-card-terminal .dsh-terminal-surface > pre {
  margin:0; border:0; border-radius:0; padding:0; background:none; font:inherit; color:inherit;
  white-space:pre-wrap; overflow-wrap:anywhere;
}
.dsh-terminal-command,.dsh-terminal-screen,.dsh-terminal-text { box-sizing:border-box; overflow:auto; overscroll-behavior:contain; }
.dsh-terminal-command { max-height:6em; }
.dsh-terminal-screen,.dsh-terminal-text { height:clamp(120px,25vh,240px); }
.dsh-terminal-screen > .xterm { width:max-content; min-width:100%; padding:0; }
.dsh-card-terminal .dsh-terminal-notice { margin:4px 0; color:var(--dsw-alias-label-secondary); }
.dsh-terminal-notice:empty { display:none; }
.dsh-terminal-insert { margin-top:4px; font:inherit; color:var(--dsw-alias-label-secondary); }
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

function openScreen(node, { Terminal, FitAddon }, callId, attempt, setNotice) {
  const xterm = new Terminal({
    disableStdin: true, scrollback: 120, fontFamily: FONT, fontSize: 13, minimumContrastRatio: 4.5,
    theme: { background: BACKGROUND, foreground: FOREGROUND },
    linkHandler: { activate: event => event.preventDefault() },
  });
  const fit = new FitAddon();
  xterm.loadAddon(fit);
  xterm.open(node);
  // No link or clipboard addons; also consume OSC link and clipboard commands explicitly.
  const guards = [8, 52].map(code => xterm.parser.registerOscHandler(code, () => true));
  const queue = [];
  let disposed = false, pending = false, blocked = false, transmit, lastSize;
  let painting = false, nextFrame, paintedFrame;
  let gesture, gestureAt = -Infinity, imeAt = -Infinity;
  const live = () => !disposed;
  const writable = () => live() && !!transmit && !blocked;
  const typing = () => writable() && !!paintedFrame && !painting;
  const room = () => INPUT_LIMIT - queue.length - Number(pending);

  function disarm() {
    gesture = undefined;
    imeAt = -Infinity;
  }

  function syncStdin() {
    xterm.options.disableStdin = !typing();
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

  for (const type of BLOCKED_BROWSER_EVENTS) node.addEventListener(type, preventBrowserAction, true);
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
      for (const type of BLOCKED_BROWSER_EVENTS) node.removeEventListener(type, preventBrowserAction, true);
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

export function createCardTerminal(React, { Terminal, FitAddon, terminalCss }) {
  const { createElement: h, useLayoutEffect, useRef, useState } = React;
  const css = terminalCss + '\n' + STYLE;

  return function CardTerminal({ callId, attempt, command, frame, text, truncated, active, enabled, send, appendOutput, t }) {
    const host = useRef(null), screen = useRef(null);
    const [notice, setNotice] = useState(null);
    const [feedback, setFeedback] = useState(null);
    const hasFrame = !!frame && validSize(frame) && typeof frame.screen === 'string';
    const { cols, rows, screen: snapshot } = hasFrame ? frame : {};
    const transmit = enabled && hasFrame ? send : undefined;
    const inputLabel = t('terminalInput');

    useLayoutEffect(() => {
      if (!hasFrame) return;
      const controller = openScreen(host.current, { Terminal, FitAddon }, callId, attempt, setNotice);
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

    function insert(event) {
      if (!event.nativeEvent?.isTrusted) return;
      try { setFeedback(appendOutput(text) ? 'inserted' : 'insertBlocked'); } catch { setFeedback('insertBlocked'); }
    }

    return h('section', { className: 'dsh-card-terminal', 'data-run-terminal': '', 'aria-label': t('terminal') },
      h('style', null, css),
      h('div', { className: 'dsh-terminal-surface', dir: 'ltr' },
        h('pre', { className: 'dsh-terminal-command', tabIndex: 0 }, '$ ' + command),
        hasFrame ? h('div', { ref: host, className: 'dsh-terminal-screen' })
          : h('pre', { className: 'dsh-terminal-text', tabIndex: 0 }, text || t(active ? 'waitingOutput' : 'emptyOutput'))),
      !active && text && typeof appendOutput === 'function'
        ? h('button', { type: 'button', className: 'dsh-terminal-insert', onClick: insert }, t('insertTerminal')) : null,
      truncated ? h('p', { className: 'dsh-terminal-notice' }, t('truncated')) : null,
      h('p', { className: 'dsh-terminal-notice', role: 'status' },
        feedback ? t(feedback) : notice ? t(notice) : active && !transmit ? t('terminalInputPaused') : ''));
  };
}
