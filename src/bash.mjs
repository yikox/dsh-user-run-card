import { constants } from 'node:fs';
import { open, realpath, stat } from 'node:fs/promises';
import { isAbsolute, normalize, relative, sep } from 'node:path';
import { renderTerminalText } from './terminal-output.mjs';

export const SANDBOX_EXECUTOR = 'bash-sandbox';
export const isExecutor = value => value === SANDBOX_EXECUTOR || value === 'bash';
const allowsExecutor = (mode, executor) => executor === SANDBOX_EXECUTOR
  ? mode === 'workspace-write' || mode === 'danger-full-access'
  : executor === 'bash' && mode === 'danger-full-access';

const COMMAND_BYTES = 16384;
const OUTPUT_CHARS = 8192;
const LIVE_OUTPUT_MS = 400;
const CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;
const ESCAPES = new RegExp(CONTROLS.source, 'gu');

function reviewedPath(s) {
  return typeof s === 'string' && s.length <= 4096 && !/[\t\n]/u.test(s) && !CONTROLS.test(s)
    && isAbsolute(s) && normalize(s) === s;
}

export function isDraft(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (Object.keys(value).some(key => !['workdir', 'command', 'scriptPath', 'revises', 'interactive', 'executor'].includes(key))) return false;
  return reviewedPath(value.workdir) && typeof value.command === 'string' && value.command.trim() !== ''
    && !CONTROLS.test(value.command) && Buffer.byteLength(value.command, 'utf8') <= COMMAND_BYTES
    && (value.executor === undefined || isExecutor(value.executor))
    && (value.interactive === undefined || value.interactive === true)
    && (value.scriptPath === undefined || reviewedPath(value.scriptPath))
    && (value.revises === undefined || (typeof value.revises === 'string'
      && value.revises.length > 0 && value.revises.length <= 256 && !/\s/u.test(value.revises) && !CONTROLS.test(value.revises)));
}

function inWorkspace(path, root) {
  const rel = relative(root, path);
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep);
}

async function matchesScript(details, root) {
  const path = details.scriptPath;
  if (!inWorkspace(path, root) || await realpath(path) !== path) return false;
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    const expected = Buffer.from(details.command, 'utf8');
    if (!info.isFile() || info.size !== expected.length) return false;
    const bytes = Buffer.alloc(expected.length + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    return offset === expected.length && bytes.subarray(0, offset).equals(expected);
  } finally {
    await file.close();
  }
}

// Recheck the workspace policy after the file reads, and never inherit extra write roots.
export async function prepareRunPolicy(shell, draft, executor, readPolicy) {
  const { mode, workspaceRoot } = readPolicy();
  if (mode === 'read-only') return 'read-only';
  if (!allowsExecutor(mode, executor)) return 'full-access-required';
  if (executor === SANDBOX_EXECUTOR && !shell.sandboxMode) return 'sandbox-unavailable';
  if (!reviewedPath(workspaceRoot)) return 'outside-workspace';
  let root;
  try {
    root = await realpath(workspaceRoot);
    if (!inWorkspace(draft.workdir, root) || await realpath(draft.workdir) !== draft.workdir
      || !(await stat(draft.workdir)).isDirectory()) return 'outside-workspace';
  } catch {
    return 'outside-workspace';
  }
  if (draft.scriptPath !== undefined) {
    try {
      if (!await matchesScript(draft, root)) return 'script-changed';
    } catch {
      return 'script-changed';
    }
  }
  const latest = readPolicy();
  if (latest.mode !== mode || latest.workspaceRoot !== workspaceRoot) return 'workspace-changed';
  return { mode: executor === SANDBOX_EXECUTOR ? 'workspace-write' : 'danger-full-access', workspaceRoot: root, additionalWritableRoots: [] };
}

export function resolveReviewedRun(shell, draft, sandboxPolicy, signal) {
  const { command, workdir } = draft;
  const spec = shell.resolve({ command, workdir, onExpiry: 'none', dshEnv: {}, sandboxPolicy, signal });
  if (spec.workdir !== workdir || spec.command !== command || spec.onExpiry !== 'none' || spec.signal !== signal
    || spec.sandboxPolicy?.mode !== sandboxPolicy.mode || spec.sandboxPolicy.workspaceRoot !== sandboxPolicy.workspaceRoot
    || spec.sandboxPolicy.additionalWritableRoots?.length !== 0) return undefined;
  return spec;
}

function output(part) {
  const text = typeof part?.text === 'string' ? renderTerminalText(part.text).replace(ESCAPES, '') : '';
  const tail = text.slice(-OUTPUT_CHARS).replace(/^[\udc00-\udfff]/u, '');
  return { text: tail, truncated: part?.truncated === true || part?.lossy === true || text.length > OUTPUT_CHARS };
}

function retainedOutput(stdoutPart, stderrPart) {
  const stdout = output(stdoutPart);
  const stderr = output(stderrPart);
  return { stdout: stdout.text, stderr: stderr.text, truncated: stdout.truncated || stderr.truncated };
}

function terminalPhase(result, exitCode) {
  if (result.sandbox?.runnerFailed) return 'unavailable';
  if (result.sandbox?.denied) return 'sandbox-denied';
  if (result.timedOut) return 'timed-out';
  if (result.aborted) return 'interrupted';
  return exitCode === 0 ? 'succeeded' : 'failed';
}

function receipt(result) {
  const exitCode = Number.isInteger(result.exitCode) ? result.exitCode : null;
  return { phase: terminalPhase(result, exitCode), data: {
    exitCode, signal: result.signal ?? null, ...retainedOutput(result.stdout, result.stderr),
  } };
}

function sampleOutput({ stdout, stderr }, signal, publish, onError) {
  let previous = { stdout: '', stderr: '', truncated: false };
  const timer = setInterval(() => {
    if (signal.aborted) {
      clearInterval(timer);
      return;
    }
    try {
      const next = retainedOutput(stdout.readFrom(0), stderr.readFrom(0));
      if (next.stdout === previous.stdout && next.stderr === previous.stderr && next.truncated === previous.truncated) return;
      publish(next);
      previous = next;
    } catch (error) {
      clearInterval(timer);
      onError(error);
    }
  }, LIVE_OUTPUT_MS);
  timer.unref();
  return () => clearInterval(timer);
}

// The caller has already recorded and claimed the user-authorized run.
export async function runReviewedBash(shell, spec, onOutput, onOutputError) {
  const execution = await shell.execute(spec);
  const stopSampling = sampleOutput(execution.observed, spec.signal, onOutput, onOutputError);
  try {
    return receipt(await execution.result());
  } finally {
    stopSampling();
  }
}
