import * as z from 'zod/mini';

export const COMPARE_ACTION = 'code_compare';
const MAX_BYTES = 64 * 1024;
const MAX_LINES = 500;

export function codeLines(text) {
  // Keep the line terminator in the token so a missing final newline remains a difference.
  return text?.replace(/\r\n?/g, '\n').match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

const code = z.nullable(z.string().check(z.maxLength(MAX_BYTES), z.refine(
  text => !text.includes('\0') && codeLines(text).length <= MAX_LINES, 'Provide plain text with at most 500 lines per side.')));
const start = z.optional(z.int().check(z.minimum(1), z.maximum(Number.MAX_SAFE_INTEGER - MAX_LINES)));
const file = z.strictObject({
  path: z.string().check(z.maxLength(1024), z.refine(
    path => path.trim() !== '' && !/[\0\r\n]/.test(path), 'Provide a file or snippet name.')),
  before: code,
  after: code,
  beforeStart: start,
  afterStart: start,
  note: z.optional(z.string().check(z.maxLength(2000))),
}).check(z.refine(({ before, after }) => before !== null || after !== null, 'At least one side must contain text (an empty string is allowed).'));

export const compareDetails = z.strictObject({ files: z.array(file).check(z.minLength(1), z.maxLength(24)) }).check(
  z.refine(({ files }) => new Set(files.map(({ path }) => path)).size === files.length, 'Give each file or snippet a unique path.'),
  z.refine(details => new TextEncoder().encode(JSON.stringify(details)).length <= MAX_BYTES, 'Keep the details within 64 KiB.'),
);
