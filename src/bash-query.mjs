const MAX_TEXT_BYTES = 32 * 1024;
const MAX_ENTRIES = 100;
const UNSUPPORTED = /[\u0000-\u0008\u000a-\u001f\u007f-\u009f\u2028\u2029\u0024\u0060\\;|&<>()*?\[\]{}~!#]/u;
const WORD = /^(?:"([^"]+)"|'([^']+)'|([^\s"']+))$/u;
const success = (text, truncated = false) => ({ status: 'ok', text, truncated });
const refused = reason => ({ status: 'refused', reason });

// Recognize a few query forms, not Bash grammar. No part of the input goes to a shell.
function parse(command) {
  if (UNSUPPORTED.test(command)) return;
  const match = /^(pwd|ls|cat)(?:[ \t]+(.+))?$/u.exec(command.trim());
  if (!match) return;
  const [, verb, args = ''] = match;
  if (verb === 'pwd') return args === '' ? { verb } : undefined;
  const all = verb === 'ls' && /^-a(?:[ \t]|$)/u.test(args);
  const operand = all ? args.slice(2).trimStart() : args;
  if (operand === '') return verb === 'ls' ? { verb, all, path: '.' } : undefined;
  const path = WORD.exec(operand)?.slice(1).find(value => value !== undefined);
  if (!path || path.startsWith('-') || path.trim() === '') return;
  return { verb, all, path };
}

export async function queryWorkspace(ctx, command, session, signal) {
  const query = parse(command);
  if (!query) return refused('Only pwd, ls [-a] [directory], or cat <file> is supported. Use a run card for commands that need execution.');
  const { fs, workingDirectory, sandboxPolicy } = ctx;
  const control = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
  try {
    const { workspaceRoot } = sandboxPolicy.resolve({ session });
    const cwd = workingDirectory.get(session);
    const root = await fs.resolve(workspaceRoot, { signal: control });
    const directory = await fs.resolve(cwd, { signal: control });
    if (!fs.contains(root, directory) || (await fs.stat(directory, control))?.type !== 'directory') {
      return refused('The working directory is not an available directory in the workspace.');
    }
    control.throwIfAborted();
    if (query.verb === 'pwd') return success(fs.processPath(directory) + '\n');

    const target = await fs.resolve(query.path, { cwd: fs.processPath(directory), signal: control });
    if (!fs.contains(root, target)) return refused('The requested path is outside the workspace.');
    const info = await fs.stat(target, control);
    if (query.verb === 'ls') {
      if (info?.type !== 'directory') return refused('ls requires a directory in the workspace.');
      const entries = await fs.listDir(target, control);
      control.throwIfAborted();
      const names = entries.filter(entry => query.all || !entry.name.startsWith('.'));
      const lines = names.slice(0, MAX_ENTRIES).map(entry => /[\x00-\x1f\x7f-\x9f]/u.test(entry.name) ? JSON.stringify(entry.name) : entry.name);
      return success(lines.length ? lines.join('\n') + '\n' : '', names.length > MAX_ENTRIES);
    }
    if (info?.type !== 'file') return refused('cat requires one regular text file in the workspace.');
    const bytes = await fs.readBytes(target, control, MAX_TEXT_BYTES);
    control.throwIfAborted();
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      return refused('cat only supports UTF-8 text files.');
    }
    return text.includes('\0') ? refused('cat only supports UTF-8 text files.') : success(text);
  } catch (error) {
    if (control.aborted) return refused('The query was cancelled or did not finish in time.');
    if (error?.code === 'FS_TOO_LARGE') return refused('The file exceeds 32 KiB. Use read with line ranges.');
    return refused('The requested path could not be read.');
  }
}
