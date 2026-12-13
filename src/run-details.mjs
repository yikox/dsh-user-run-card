// The Host and the dock validate the same JSON from an answer, before any file access.
export const SANDBOX_EXECUTOR = 'bash-sandbox';
export const isExecutor = value => value === SANDBOX_EXECUTOR || value === 'bash';

const COMMAND_BYTES = 16384;
const utf8 = new TextEncoder();
const CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;

export function reviewedPath(s) {
  return typeof s === 'string' && s.length <= 4096 && !/[\t\n]/u.test(s) && !CONTROLS.test(s)
    && s.startsWith('/') && !s.includes('//') && !/\/\.{1,2}(?:\/|$)/u.test(s);
}

export function isDraft(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (Object.keys(value).some(key => !['workdir', 'command', 'scriptPath', 'revises', 'executor'].includes(key))) return false;
  return reviewedPath(value.workdir) && typeof value.command === 'string' && value.command.trim() !== ''
    && value.command.length <= COMMAND_BYTES && !CONTROLS.test(value.command) && utf8.encode(value.command).length <= COMMAND_BYTES
    && (value.executor === undefined || isExecutor(value.executor))
    && (value.scriptPath === undefined || reviewedPath(value.scriptPath))
    && (value.revises === undefined || (typeof value.revises === 'string'
      && value.revises.length > 0 && value.revises.length <= 256 && !/\s/u.test(value.revises) && !CONTROLS.test(value.revises)));
}
