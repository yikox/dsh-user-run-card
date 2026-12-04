import { constants } from 'node:fs';
import { open, realpath, stat } from 'node:fs/promises';
import { isAbsolute, normalize, relative, sep } from 'node:path';

export const SANDBOX_EXECUTOR = 'bash-sandbox';
export const isExecutor = value => value === SANDBOX_EXECUTOR || value === 'bash';
const allowsExecutor = (mode, executor) => executor === SANDBOX_EXECUTOR
  ? mode === 'workspace-write' || mode === 'danger-full-access'
  : executor === 'bash' && mode === 'danger-full-access';

const COMMAND_BYTES = 16384;
const CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;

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
export async function prepareRunPolicy(draft, executor, readPolicy) {
  const { mode, workspaceRoot } = readPolicy();
  if (mode === 'read-only') return 'read-only';
  if (!allowsExecutor(mode, executor)) return 'full-access-required';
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
