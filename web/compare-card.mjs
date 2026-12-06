import { diffArrays } from 'diff';
import { COMPARE_ACTION, codeLines, compareDetails } from '../src/compare.mjs';
import { compareStyle } from './compare-style.mjs';

const zh = {
  compare: '代码对比', review: '查看对比', close: '关闭', files: '{count} 个文件',
  fileList: '文件', before: '修改前', after: '修改后', note: '变更备注', noNote: '没有备注',
  missing: '此侧没有文件', empty: '此侧文件为空', noNewline: '末尾无换行', unchanged: '文本无变化',
  invalid: '这张卡的对比内容不可用。',
};
const en = {
  compare: 'Code comparison', review: 'View comparison', close: 'Close', files: 'Files: {count}',
  fileList: 'Files', before: 'Before', after: 'After', note: 'Change note', noNote: 'No note',
  missing: 'No file on this side', empty: 'Empty file', noNewline: 'No trailing newline', unchanged: 'No text changes',
  invalid: 'The comparison content is unavailable.',
};

function align(file) {
  let beforeNumber = file.beforeStart ?? 1;
  let afterNumber = file.afterStart ?? 1;
  const before = [], after = [];
  let added = [], removed = [];
  let additions = 0, deletions = 0;
  const line = (number, text, kind) => ({ number, text: text.replace(/\n$/, ''), kind });
  function flush() {
    for (let i = 0; i < Math.max(removed.length, added.length); i++) {
      before.push(i < removed.length ? line(beforeNumber++, removed[i], 'removed') : null);
      after.push(i < added.length ? line(afterNumber++, added[i], 'added') : null);
    }
    added = [];
    removed = [];
  }
  for (const change of diffArrays(codeLines(file.before), codeLines(file.after))) {
    if (change.added) {
      added = change.value;
      additions += added.length;
    } else if (change.removed) {
      removed = change.value;
      deletions += removed.length;
    } else {
      flush();
      for (const text of change.value) {
        before.push(line(beforeNumber++, text, 'same'));
        after.push(line(afterNumber++, text, 'same'));
      }
    }
  }
  flush();
  return { before, after, additions, deletions, digits: String(Math.max(beforeNumber, afterNumber) - 1).length };
}

export function registerCompareCard(ctx, { createElement: h, useId, useLayoutEffect, useMemo, useRef, useState }) {
  function FileNav({ files, selected, select, t }) {
    const groups = new Map();
    for (const { path } of files) {
      const slash = path.lastIndexOf('/');
      const directory = slash === -1 ? '' : path.slice(0, slash + 1);
      if (!groups.has(directory)) groups.set(directory, []);
      groups.get(directory).push(path);
    }
    return h('nav', { className: 'dsh-compare-files', 'aria-label': t('fileList') },
      h('strong', { className: 'dsh-compare-label' }, t('fileList')),
      [...groups].map(([directory, paths]) => {
        const entries = paths.map(path => h('li', { key: path }, h('button', {
          type: 'button', title: path, 'aria-label': path, 'aria-current': path === selected ? 'true' : undefined,
          onClick: () => select(path),
        }, path.slice(directory.length) || path)));
        return h('div', { key: directory }, directory && h('div', { className: 'dsh-compare-directory' }, directory),
          h('ul', null, entries));
      }));
  }

  function CodePane({ elements, rows, label, source, otherPane, sync, t }) {
    const state = source === null ? 'missing' : source === '' ? 'empty' : !/[\r\n]$/.test(source) ? 'noNewline' : null;
    return h('section', { className: 'dsh-compare-column' },
      h('h3', { className: 'dsh-compare-label' }, label, state && h('small', null, t(state))),
      h('div', {
        className: 'dsh-compare-pane', role: 'region', 'aria-label': label, tabIndex: 0, dir: 'ltr', ref: elements,
        onScroll: event => sync(event.currentTarget, otherPane.current),
      }, rows.map((row, index) => h('div', {
        key: index, className: 'dsh-compare-line', 'data-change': row?.kind ?? 'gap', 'aria-hidden': row ? undefined : true,
      }, h('span', { className: 'dsh-compare-number' },
        row && h('b', { className: 'dsh-compare-marker' }, row.kind === 'added' ? '+' : row.kind === 'removed' ? '−' : ''),
        row?.number), h('code', null, row?.text)))));
  }

  function FileComparison({ file, t }) {
    const data = useMemo(() => align(file), [file]);
    const left = useRef(null), right = useRef(null), mirrored = useRef(new WeakMap());
    useLayoutEffect(() => {
      const panes = [left.current, right.current];
      function fitWidths() {
        // Reserve the longer side's width on both sides, without including the gutters in the measurement.
        let width = 0;
        for (const pane of panes) for (const line of pane.querySelectorAll('code')) {
          width = Math.max(width, Math.ceil(line.getBoundingClientRect().width));
        }
        for (const pane of panes) pane.style.setProperty('--dsh-compare-code-width', width + 'px');
      }
      fitWidths();
      const observer = new ResizeObserver(fitWidths);
      for (const pane of panes) observer.observe(pane);
      return () => observer.disconnect();
    }, [file]);

    function sync(source, target) {
      if (!target) return;
      const last = mirrored.current.get(source);
      mirrored.current.delete(source);
      const { scrollLeft: x, scrollTop: y } = source;
      if ((last?.x === x && last.y === y) || (target.scrollLeft === x && target.scrollTop === y)) return;
      target.scrollLeft = x;
      target.scrollTop = y;
      mirrored.current.set(target, { x: target.scrollLeft, y: target.scrollTop });
    }

    const unchanged = file.before !== null && file.after !== null && !data.additions && !data.deletions;
    return h('div', { className: 'dsh-compare-file', style: { '--dsh-compare-gutter': (data.digits + 3) + 'ch' } },
      h('header', { className: 'dsh-compare-path', 'aria-live': 'polite' },
        h('code', { title: file.path }, file.path),
        unchanged ? h('small', null, t('unchanged')) : h('span', { className: 'dsh-compare-counts' },
          h('b', { 'data-change': 'added' }, '+' + data.additions),
          h('b', { 'data-change': 'removed' }, '−' + data.deletions))),
      h('div', { className: 'dsh-compare-columns' },
        h(CodePane, { elements: left, rows: data.before, label: t('before'), source: file.before, otherPane: right, sync, t }),
        h(CodePane, { elements: right, rows: data.after, label: t('after'), source: file.after, otherPane: left, sync, t }),
        h('aside', { className: 'dsh-compare-note', 'aria-label': t('note') },
          h('h3', { className: 'dsh-compare-label' }, t('note')),
          h('p', { tabIndex: file.note?.trim() ? 0 : undefined }, file.note?.trim() || t('noNote')))));
  }

  function Viewer({ files, t }) {
    const [selected, select] = useState(files[0].path);
    const file = files.find(item => item.path === selected) ?? files[0];
    return h('div', { className: 'dsh-compare-workspace' },
      h(FileNav, { files, selected: file.path, select, t }), h(FileComparison, { key: file.path, file, t }));
  }

  function Body({ proposal, summary, t }) {
    const parsed = useMemo(() => compareDetails.safeParse(proposal.details), [proposal.details]);
    const dialog = useRef(null), launcher = useRef(null);
    const [open, setOpen] = useState(false);
    const heading = useId();
    // Historical cards are still viewable: opening the dialog is purely local, not a card action.
    return h('div', { className: 'dsh-compare-card' }, h('style', null, compareStyle), summary,
      !parsed.success ? h('p', null, t('invalid')) : h('div', { className: 'dsh-compare-footer' },
        h('span', null, t('files', { count: parsed.data.files.length })),
        h('button', { ref: launcher, type: 'button', 'aria-haspopup': 'dialog', onClick() {
          dialog.current.showModal();
          setOpen(true);
        } }, t('review')),
        h('dialog', {
          ref: dialog, className: 'dsh-compare-dialog', role: open ? 'dialog' : undefined,
          'aria-modal': open || undefined, 'aria-labelledby': heading,
          onClose(event) {
            if (event.currentTarget.open) return;
            setOpen(false);
            launcher.current?.focus({ preventScroll: true });
          },
        },
          h('header', { className: 'dsh-compare-heading' },
            h('div', null, h('small', null, t('compare')), h('h2', { id: heading }, proposal.title)),
            h('button', { type: 'button', onClick: () => dialog.current.close(), autoFocus: true }, t('close'))),
          open && h(Viewer, { files: parsed.data.files, t }))));
  }

  ctx.effect(() => ctx.locale.register('codeCompareCard', { zh, en }), 'code-compare: messages');
  ctx.effect(() => ctx.actionCards.register({ action: COMPARE_ACTION, locale: 'codeCompareCard', Body }), 'code-compare: body');
}
