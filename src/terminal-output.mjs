// These are logs, not an interactive terminal. Honor common line redraw controls,
// keep literal newlines, and never forward ANSI metadata or styling to the card.
const HAS_CONTROLS = /[\u0008\u000d\u001b\u0090\u0098\u009b-\u009f]/u;
const CSI = /(?:\u001b\[|\u009b)([0-?]*)([ -/]*)([@-~])?/uy;
const ESCAPE = /\u001b[ -/]*[0-~]?/uy;
const CONTROL_STRING = /\u001b[P\]X^_]|[\u0090\u0098\u009d-\u009f]/uy;

function skipControlString(text, start) {
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (char === '\u0007' || char === '\u009c') return i + 1;
    if (char === '\u001b' && text[i + 1] === '\\') return i + 2;
    // Don't swallow subsequent log lines if a control string never terminates.
    if (char === '\r' || char === '\n') return i;
  }
  return text.length;
}

export function renderTerminalText(text) {
  if (!HAS_CONTROLS.test(text)) return text;
  const lines = [[]];
  let row = 0, column = 0;

  function applyCsi(parameter, intermediate, verb) {
    if (intermediate || !/^\d*$/u.test(parameter)) return;
    const count = Number(parameter) || 1;
    const line = lines[row];
    // A pipe has no terminal size. Don't create screenfuls of synthetic blanks
    // in response to cursor movement; only edit rows and cells already present.
    switch (verb) {
      case 'A': case 'F': row = Math.max(0, row - count); break;
      case 'B': case 'E': row = Math.min(lines.length - 1, row + count); break;
      case 'C': column = Math.min(line.length, column + count); break;
      case 'D': column = Math.max(0, column - count); break;
      case 'G': column = Math.min(line.length, count - 1); break;
      case 'K': {
        const mode = Number(parameter);
        if (mode === 0) line.length = Math.min(line.length, column);
        else if (mode === 1) line.fill(' ', 0, Math.min(line.length, column + 1));
        else if (mode === 2) line.length = 0;
        break;
      }
    }
    if (verb === 'E' || verb === 'F') column = 0;
  }

  for (let i = 0; i < text.length;) {
    const char = text[i];
    if (char === '\u001b' || char >= '\u0090' && char <= '\u009f') {
      CSI.lastIndex = i;
      const code = CSI.exec(text);
      if (code) {
        applyCsi(code[1], code[2], code[3]);
        i = CSI.lastIndex;
        continue;
      }
      CONTROL_STRING.lastIndex = i;
      if (CONTROL_STRING.test(text)) {
        i = skipControlString(text, CONTROL_STRING.lastIndex);
        continue;
      }
      ESCAPE.lastIndex = i;
      i = ESCAPE.test(text) ? ESCAPE.lastIndex : i + 1;
      continue;
    }
    i++;
    if (char === '\r') column = 0;
    else if (char === '\n') {
      if (++row === lines.length) lines.push([]);
      column = 0;
    } else if (char === '\b') column = Math.max(0, column - 1);
    else if (char === '\t' || char >= ' ' && (char < '\u007f' || char > '\u009f')) {
      const index = i - 1;
      if (text.codePointAt(index) > 0xffff) i++;
      const line = lines[row];
      column = Math.min(column, line.length);
      line[column++] = text.slice(index, i);
    }
  }
  return lines.map(line => line.join('')).join('\n');
}
