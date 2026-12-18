/** The store browser panel (storeBrowser.tsx): a bar, and an empty content area the helper's WebView2 window is laid over. */
export const STORE_BROWSER_CSS = `
.gpe-store-host { position: fixed; left: 0; right: 0; bottom: 0; top: 0; z-index: 45; display: flex; flex-direction: column; background: rgb(23,26,33); color: #dcdedf; font-size: 13px; }
.gpe-store-panel { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.gpe-store-bar { display: flex; align-items: center; gap: 6px; height: 46px; padding: 0 10px; flex: none; background: rgba(0,0,0,.28); border-bottom: 1px solid rgba(255,255,255,.08); }
.gpe-store-btn { width: 32px; height: 32px; flex: none; display: grid; place-items: center; border: 0; border-radius: 6px; background: transparent; color: inherit; cursor: pointer; }
.gpe-store-btn:hover:not(:disabled) { background: rgba(255,255,255,.1); }
.gpe-store-btn:disabled { opacity: .3; cursor: default; }
.gpe-store-btn svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.gpe-store-where { flex: 1; min-width: 80px; display: flex; flex-direction: column; line-height: 1.25; padding: 0 6px; }
.gpe-store-where b { font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gpe-store-where span { font-size: 11px; opacity: .55; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gpe-store-seg { display: flex; gap: 2px; padding: 2px; border-radius: 7px; background: rgba(255,255,255,.07); }
.gpe-store-seg button { border: 0; border-radius: 5px; padding: 5px 10px; background: transparent; color: inherit; font: inherit; cursor: pointer; }
.gpe-store-seg button:hover:not(:disabled) { background: rgba(255,255,255,.1); }
.gpe-store-seg button.on { background: var(--gpe-accent); color: #fff; }
.gpe-store-seg button:disabled { opacity: .4; cursor: default; }
.gpe-store-extra { display: inline-flex; }
.gpe-store-view { flex: 1; min-height: 0; display: grid; place-items: center; background-size: 100% 100%; background-repeat: no-repeat; }
.gpe-store-note { opacity: .6; }
.gpe-store-link { border: 0; background: none; color: var(--gpe-accent); font: inherit; cursor: pointer; text-decoration: underline; }
`;
