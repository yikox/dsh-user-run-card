const BASH = '/bin/bash';
const COLS = 100, ROWS = 18, SCROLLBACK = 120;
const OUTPUT_CHARS = 8192;
const SAMPLE_MS = 400;
const UNSAFE_TEXT = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;
const KEYS = Object.freeze({ Enter: '\r', Backspace: '\x7f', Escape: '\x1b', Delete: '\x1b[3~',
  PageUp: '\x1b[5~', PageDown: '\x1b[6~', Interrupt: '\x03', EndOfInput: '\x04' });
const CURSOR = Object.freeze({ ArrowUp: 'A', ArrowDown: 'B', ArrowRight: 'C', ArrowLeft: 'D', Home: 'H', End: 'F' });

function snapshot(terminal, lost) {
  const buffer = terminal.buffer.active;
  const lines = [];
  for (let index = 0; index < buffer.length; index++) {
    const line = buffer.getLine(index);
    if (!line) continue;
    const continues = buffer.getLine(index + 1)?.isWrapped;
    const text = line.translateToString(!continues);
    if (line.isWrapped && lines.length) lines[lines.length - 1] += text;
    else lines.push(text);
  }
  const text = lines.join('\n').trimEnd().replace(UNSAFE_TEXT, '');
  return { stdout: text.slice(-OUTPUT_CHARS).replace(/^[\udc00-\udfff]/u, ''), stderr: '',
    truncated: lost || text.length > OUTPUT_CHARS };
}

export function terminalInput(payload) {
  if (!payload || Object.keys(payload).length !== 3 || !Number.isSafeInteger(payload.attempt) || payload.attempt <= 0
    || !Object.hasOwn(payload, 'attempt') || !Object.hasOwn(payload, 'id')
    || typeof payload.id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(payload.id)) return undefined;
  if (Object.hasOwn(payload, 'key') && typeof payload.key === 'string' && (Object.hasOwn(KEYS, payload.key) || Object.hasOwn(CURSOR, payload.key))) {
    return { key: payload.key };
  }
  if (Object.hasOwn(payload, 'text') && typeof payload.text === 'string' && payload.text !== '' && Buffer.byteLength(payload.text, 'utf8') <= 4096
    && !/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u.test(payload.text)) return { text: payload.text };
}

// This is a PTY for one reviewed command, not an unrestricted sidebar shell.
export async function runReviewedTerminal({ sandbox, subprocess }, draft, policy, signal, { current, ready, output, onError }) {
  if (!subprocess?.spawnTerminal || !subprocess?.terminalEnvironment) return { phase: 'terminal-unavailable' };
  const { platform } = await subprocess.terminalEnvironment(signal);
  if (platform !== 'posix') return { phase: 'terminal-unavailable' };
  const argv = [BASH, '--noprofile', '--norc', '-p', '-c', draft.command];
  let launchArgv = argv;
  if (policy.mode === 'workspace-write') {
    const confined = await sandbox?.confine?.(argv, policy, signal);
    if (confined?.enforcement !== 'full' || !Array.isArray(confined.argv) || confined.argv.length <= argv.length
      || !argv.every((arg, index) => confined.argv[confined.argv.length - argv.length + index] === arg)) {
      return { phase: 'terminal-unavailable' };
    }
    launchArgv = confined.argv;
  } else if (policy.mode !== 'danger-full-access') return { phase: 'terminal-unavailable' };
  const { default: { Terminal } } = await import('@xterm/headless');
  signal.throwIfAborted();
  if (!current()) return { phase: 'workspace-changed' };
  const terminal = new Terminal({ cols: COLS, rows: ROWS, scrollback: SCROLLBACK, allowProposedApi: true });
  let lost = false, timer, drain, handle, stop, live = true;
  const stopFailure = Promise.withResolvers();
  const abort = () => {
    live = false;
    void close().catch(stopFailure.reject);
  };
  const close = () => stop ??= Promise.resolve().then(() => handle?.terminate());
  try {
    handle = await subprocess.spawnTerminal({ argv: launchArgv, cwd: draft.workdir,
      env: { BASH_ENV: '/dev/null', ENV: '/dev/null' }, cols: COLS, rows: ROWS, terminalType: 'xterm-256color', graceMs: 2000, signal });
    const done = handle.done.finally(() => { live = false; });
    // Await each parser write before reading the next chunk to apply stream backpressure.
    drain = (async () => {
      for await (const chunk of handle.output) {
        await new Promise(resolve => terminal.write(chunk, resolve));
        const buffer = terminal.buffer.active;
        if (buffer.type === 'normal' && buffer.baseY >= SCROLLBACK) lost = true;
      }
    })();
    const completed = Promise.race([Promise.all([done, drain]), stopFailure.promise]);
    // Both provider failure and stop must still drain and release the PTY.
    void completed.catch(() => {});
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    ready(async input => {
      if (!live || signal.aborted) throw new Error('Terminal is not running');
      if (input.text !== undefined) await handle.write(input.text.replace(/\n/g, '\r'));
      else if (Object.hasOwn(KEYS, input.key)) await handle.write(KEYS[input.key]);
      else await handle.write('\x1b' + (terminal.modes.applicationCursorKeysMode ? 'O' : '[') + CURSOR[input.key]);
    });
    let previous;
    const sample = () => {
      if (signal.aborted) return;
      try {
        const next = snapshot(terminal, lost);
        if (next.stdout === previous?.stdout && next.truncated === previous?.truncated) return;
        output(next);
        previous = next;
      } catch (error) { onError(error); }
    };
    sample();
    timer = setInterval(sample, SAMPLE_MS);
    timer.unref();
    const [result] = await completed;
    const exitCode = Number.isInteger(result.exitCode) ? result.exitCode : null;
    const phase = signal.aborted ? 'interrupted' : exitCode === 0 ? 'succeeded' : 'failed';
    return { phase, data: { exitCode, signal: result.signal ?? null, ...snapshot(terminal, lost) } };
  } finally {
    live = false;
    signal.removeEventListener('abort', abort);
    clearInterval(timer);
    try { await close(); }
    catch (error) {
      // Don't wait on a disconnected provider's output after a failed termination.
      handle?.output.destroy();
      throw new Error('PTY cleanup could not be confirmed', { cause: error });
    } finally {
      if (drain) await Promise.allSettled([drain]);
      terminal.dispose();
    }
  }
}
