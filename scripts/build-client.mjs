import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = new URL('../', import.meta.url);
const licenses = await Promise.all(['@xterm/xterm', '@xterm/addon-fit', 'diff', 'zod'].map(name =>
  readFile(new URL('node_modules/' + name + '/LICENSE', root), 'utf8')));
await build({
  absWorkingDir: fileURLToPath(root), entryPoints: ['web/bootstrap.mjs'], outfile: 'dist/client.js',
  bundle: true, format: 'iife', platform: 'browser', target: 'es2022', minify: true,
  loader: { '.css': 'text' }, footer: { js: licenses.map(text => '/*\n' + text + '\n*/').join('\n') },
});
