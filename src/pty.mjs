const BASH = '/bin/bash';
const BASH_OPTIONS = ['--noprofile', '--norc', '-p'];
// Run the reviewed bytes once as a foreground child. A script's exit, exec, or set -e cannot exit the parent Bash.
const FIRST_COMMAND = 'unset PROMPT_COMMAND; /bin/bash --noprofile --norc -p -c "$1"; '
  + '__dsh_status=$?; set --; if (( __dsh_status != 0 )); then printf "\\n[exit %d]\\n" "$__dsh_status"; fi; unset __dsh_status';
const COLS = 100, ROWS = 18, SCROLLBACK = 120;
const OUTPUT_CHARS = 8192;
const SAMPLE_MS = 400;
const UNSAFE_TEXT = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;
const FRAME_BYTES = 32768;

function snapshot(terminal, serialize, lost) {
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
  const stdout = text.slice(-OUTPUT_CHARS).replace(/^[\udc00-\udfff]/u, '');
  // Replay emulator state instead of forwarding arbitrary control sequences from the process.
  let screen = serialize.serialize();
  const clipped = Buffer.byteLength(screen, 'utf8') > FRAME_BYTES;
  if (clipped) screen = serialize.serialize({ scrollback: 0 });
  // Dense frames still leave a usable keyboard, with a plain-text view until the next smaller frame.
  if (Buffer.byteLength(screen, 'utf8') > FRAME_BYTES) screen = stdout.replace(/\n/g, '\r\n');
  return { stdout, stderr: '', truncated: lost || clipped || text.length > OUTPUT_CHARS,
    terminalFrame: { cols: terminal.cols, rows: terminal.rows, screen } };
}

export function terminalInput(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)
    || !Object.hasOwn(payload, 'attempt') || !Object.hasOwn(payload, 'id')
    || !Number.isSafeInteger(payload.attempt) || payload.attempt <= 0
    || typeof payload.id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(payload.id)) return undefined;
  const { data, cols, rows } = payload;
  const fields = Object.keys(payload).length;
  if (fields === 3 && Object.hasOwn(payload, 'data') && typeof data === 'string' && data !== ''
    && Buffer.byteLength(data, 'utf8') <= 4096) return { data };
  if (fields === 4 && Object.hasOwn(payload, 'cols') && Object.hasOwn(payload, 'rows')
    && Number.isInteger(cols) && cols >= 30 && cols <= 200 && Number.isInteger(rows) && rows >= 8 && rows <= 60) {
    return { cols, rows };
  }
}

export async function runReviewedTerminal({ sandbox, subprocess }, draft, policy, controller, { current, ready, output, onError }) {
  const { signal } = controller;
  if (!subprocess?.spawnTerminal || !subprocess?.terminalEnvironment) return { phase: 'terminal-unavailable' };
  const { platform } = await subprocess.terminalEnvironment(signal);
  if (platform !== 'posix') return { phase: 'terminal-unavailable' };
  const interactive = draft.interactive === true;
  const argv = [BASH, ...BASH_OPTIONS, ...(interactive ? ['-i', '-s', '--'] : ['-c']), draft.command];
  const env = { BASH_ENV: '/dev/null', ENV: '/dev/null', HISTFILE: '/dev/null', INPUTRC: '/dev/null' };
  if (interactive) Object.assign(env, { PROMPT_COMMAND: FIRST_COMMAND, PS1: '\\w\\$ ', PS2: '> ', BASH_SILENCE_DEPRECATION_WARNING: '1' });
  let launchArgv = argv;
  if (policy.mode === 'workspace-write') {
    const confined = await sandbox?.confine?.(argv, policy, signal);
    if (confined?.enforcement !== 'full' || !Array.isArray(confined.argv) || confined.argv.length <= argv.length
      || !argv.every((arg, index) => confined.argv[confined.argv.length - argv.length + index] === arg)) {
      return { phase: 'terminal-unavailable' };
    }
    launchArgv = confined.argv;
  } else if (policy.mode !== 'danger-full-access') return { phase: 'terminal-unavailable' };
  const [{ default: { Terminal } }, { SerializeAddon }] = await Promise.all([
    import('@xterm/headless'), import('@xterm/addon-serialize'),
  ]);
  signal.throwIfAborted();
  if (!current()) return { phase: 'workspace-changed' };
  const terminal = new Terminal({ cols: COLS, rows: ROWS, scrollback: SCROLLBACK, allowProposedApi: true });
  const serialize = new SerializeAddon();
  terminal.loadAddon(serialize);
  let lost = false, timer, drain, handle, stop, live = true;
  let revision = 0, sampled = -1;
  const stopFailure = Promise.withResolvers();
  const abort = () => {
    live = false;
    void close().catch(stopFailure.reject);
  };
  const close = () => stop ??= Promise.resolve().then(() => handle?.terminate());
  try {
    handle = await subprocess.spawnTerminal({ argv: launchArgv, cwd: draft.workdir,
      env, cols: COLS, rows: ROWS, terminalType: 'xterm-256color', graceMs: 2000, signal });
    const done = handle.done.finally(() => { live = false; });
    // Await each parser write before reading the next chunk to apply stream backpressure.
    drain = (async () => {
      for await (const chunk of handle.output) {
        await new Promise(resolve => terminal.write(chunk, resolve));
        revision++;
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
      if (input.data !== undefined) await handle.write(input.data);
      else if (input.cols !== terminal.cols || input.rows !== terminal.rows) {
        await handle.resize(input.cols, input.rows);
        terminal.resize(input.cols, input.rows);
        revision++;
      }
    });
    let previous;
    const sample = () => {
      if (signal.aborted) return;
      // A PTY cannot change its sandbox after creation, so end it if its authorization has changed.
      let authorized = false;
      try { authorized = current(); } catch (error) { onError(error); }
      if (!authorized) { controller.abort(); return; }
      if (sampled === revision) return;
      try {
        const next = snapshot(terminal, serialize, lost);
        sampled = revision;
        const a = previous?.terminalFrame, b = next.terminalFrame;
        if (next.stdout === previous?.stdout && next.truncated === previous?.truncated
          && a?.screen === b?.screen && a?.cols === b?.cols && a?.rows === b?.rows) return;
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
    return { phase, data: { exitCode, signal: result.signal ?? null, ...snapshot(terminal, serialize, lost) } };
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
