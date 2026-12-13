import { constants } from 'node:fs';
import { open, realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, sep } from 'node:path';
import { reviewedPath, SANDBOX_EXECUTOR } from './run-details.mjs';

const allowsExecutor = (mode, executor) => executor === SANDBOX_EXECUTOR
  ? mode === 'workspace-write' || mode === 'danger-full-access'
  : executor === 'bash' && mode === 'danger-full-access';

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
