export const compareStyle = `
.dsh-compare-card {
  padding:12px 20px 16px; color:var(--dsw-alias-label-primary,CanvasText);
}
.dsh-compare-footer { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-top:12px; }
.dsh-compare-footer > span,.dsh-compare-heading small,.dsh-compare-path small {
  color:var(--dsw-alias-label-secondary,GrayText); font-size:12px;
}
.dsh-compare-card button {
  border:1px solid var(--dsw-alias-border-l2,ButtonBorder); border-radius:var(--dsw-radius-sm,6px);
  padding:4px 10px; background:transparent; color:inherit; font:inherit; font-size:13px; cursor:pointer;
}
.dsh-compare-card button:hover { background:var(--dsw-alias-hover-l1,ButtonFace); }
.dsh-compare-card :focus-visible { outline:2px solid Highlight; outline-offset:-2px; }
.dsh-compare-dialog {
  --dsh-compare-paper:var(--dsw-alias-bg-layer-1,Canvas);
  --dsh-compare-rule:var(--dsw-alias-border-l2,color-mix(in srgb, CanvasText 20%, Canvas));
  --dsh-compare-muted:var(--dsw-alias-label-secondary,GrayText);
  --dsh-compare-panel:color-mix(in srgb, currentColor 4%, var(--dsh-compare-paper));
  --dsh-compare-add:color-mix(in srgb, #1c9b58 18%, var(--dsh-compare-paper));
  --dsh-compare-del:color-mix(in srgb, #d84550 18%, var(--dsh-compare-paper));
  box-sizing:border-box; width:min(1440px,calc(100dvw - 32px)); height:min(88dvh,960px);
  max-width:none; max-height:none; padding:0; overflow:hidden;
  border:1px solid var(--dsh-compare-rule); border-radius:var(--dsw-radius-lg,12px);
  background:var(--dsh-compare-paper); color:inherit; font-family:inherit;
}
.dsh-compare-dialog[open] { display:grid; grid-template-rows:auto minmax(0,1fr); }
.dsh-compare-dialog::backdrop { background:#0008; }
.dsh-compare-heading {
  display:flex; align-items:center; justify-content:space-between; gap:12px;
  padding:10px 16px; border-bottom:1px solid var(--dsh-compare-rule);
}
.dsh-compare-heading > div { min-width:0; }
.dsh-compare-heading h2 {
  margin:0; font-size:16px; line-height:1.4; text-overflow:ellipsis; white-space:nowrap; overflow:hidden;
}
.dsh-compare-workspace { display:grid; grid-template-columns:clamp(130px,16%,220px) minmax(0,1fr); min-height:0; }
.dsh-compare-files {
  box-sizing:border-box; overflow:auto; overscroll-behavior:contain;
  background:var(--dsh-compare-panel); border-inline-end:1px solid var(--dsh-compare-rule); padding:0 6px 8px;
}
.dsh-compare-files ul { list-style:none; margin:0; padding:0; }
.dsh-compare-directory {
  padding:8px 8px 2px; font-size:11px; overflow-wrap:anywhere; color:var(--dsh-compare-muted);
}
.dsh-compare-files button {
  display:block; width:100%; border:none; text-align:start; text-overflow:ellipsis; overflow:hidden; white-space:pre;
}
.dsh-compare-files button[aria-current] {
  font-weight:650; box-shadow:inset 3px 0 Highlight; background:color-mix(in srgb, Highlight 13%, var(--dsh-compare-paper));
}
.dsh-compare-file { display:grid; grid-template-rows:auto minmax(0,1fr); min-width:0; min-height:0; }
.dsh-compare-path {
  display:flex; align-items:center; gap:8px; justify-content:space-between; min-width:0;
  padding:7px 12px; border-bottom:1px solid var(--dsh-compare-rule); font-size:12px;
}
.dsh-compare-path > code { min-width:0; text-overflow:ellipsis; overflow:hidden; white-space:pre; }
.dsh-compare-counts { display:flex; gap:4px; }
.dsh-compare-counts b { border-radius:4px; padding:0 5px; background:var(--dsh-compare-row); }
.dsh-compare-dialog [data-change="added"] { --dsh-compare-row:var(--dsh-compare-add); }
.dsh-compare-dialog [data-change="removed"] { --dsh-compare-row:var(--dsh-compare-del); }
.dsh-compare-columns {
  display:grid; grid-template-columns:repeat(2,minmax(0,1fr)) clamp(140px,23%,240px);
  grid-template-rows:auto minmax(0,1fr); min-height:0;
}
.dsh-compare-column,.dsh-compare-note { display:grid; grid-template-rows:auto minmax(0,1fr); min-width:0; min-height:0; }
.dsh-compare-columns > * + * { border-inline-start:1px solid var(--dsh-compare-rule); }
.dsh-compare-label {
  display:flex; flex-wrap:wrap; gap:0 6px; align-items:baseline;
  margin:0; padding:6px 10px; background:var(--dsh-compare-panel); border-bottom:1px solid var(--dsh-compare-rule);
  font-size:12px; line-height:18px; font-weight:650;
}
.dsh-compare-label small { font-size:11px; font-weight:400; color:var(--dsh-compare-muted); }
/* Keep code rows level even if one side’s status wraps to another heading line. */
.dsh-compare-columns > * { grid-row:span 2; grid-template-rows:subgrid; }
.dsh-compare-pane {
  overflow:scroll; overscroll-behavior:contain;
  font:12px/22px ui-monospace,SFMono-Regular,Consolas,monospace;
}
.dsh-compare-line {
  display:grid; grid-template-columns:var(--dsh-compare-gutter) minmax(0,1fr); height:22px;
  min-width:calc(var(--dsh-compare-gutter) + var(--dsh-compare-code-width,0px));
  background:var(--dsh-compare-row,var(--dsh-compare-paper));
}
.dsh-compare-line[data-change="gap"] { --dsh-compare-row:var(--dsh-compare-panel); }
.dsh-compare-line code {
  display:block; justify-self:start; width:max-content; padding-inline:8px;
  font:inherit; white-space:pre; tab-size:4; unicode-bidi:isolate;
}
.dsh-compare-number {
  box-sizing:border-box; display:flex; justify-content:flex-end; gap:.5ch; padding-inline:3px 5px;
  position:sticky; inset-inline-start:0; z-index:1; user-select:none; color:var(--dsh-compare-muted);
  background:var(--dsh-compare-row,var(--dsh-compare-panel)); border-inline-end:1px solid var(--dsh-compare-rule);
}
.dsh-compare-marker { font-weight:600; }
.dsh-compare-note { background:var(--dsh-compare-panel); }
.dsh-compare-note p {
  margin:0; padding:10px; overflow:auto; overscroll-behavior:contain; white-space:pre-wrap; overflow-wrap:anywhere;
  font-size:13px; line-height:1.55;
}
@media (max-width:720px) {
  .dsh-compare-dialog { width:calc(100dvw - 16px); height:calc(100dvh - 16px); }
  .dsh-compare-workspace { grid-template-columns:minmax(0,1fr); grid-template-rows:auto minmax(0,1fr); }
  .dsh-compare-files { max-height:18dvh; border-inline-end:0; border-bottom:1px solid var(--dsh-compare-rule); }
  .dsh-compare-columns { grid-template-columns:repeat(2,minmax(0,1fr)); grid-template-rows:auto minmax(0,1fr) auto; }
  .dsh-compare-columns > .dsh-compare-note {
    grid-column:1 / -1; grid-row:3; grid-template-rows:auto minmax(0,1fr); max-height:20dvh;
    border-inline-start:0; border-top:1px solid var(--dsh-compare-rule);
  }
}
`;
