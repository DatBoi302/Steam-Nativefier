/** The store browser panel (storeBrowser.tsx): a bar, and an empty content area the helper's WebView2 window is laid over. */
export const STORE_BROWSER_CSS = `
.gpe-store-host { position: fixed; left: 0; right: 0; bottom: 0; top: 0; display: flex; flex-direction: column; background: rgb(23,26,33); color: #dcdedf; font-size: 13px; }
.gpe-store-panel { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.gpe-store-bar { display: flex; align-items: center; gap: 6px; height: 46px; padding: 0 10px; flex: none; background: rgba(0,0,0,.28); border-bottom: 1px solid rgba(255,255,255,.08); }
.gpe-store-btn { width: 32px; height: 32px; flex: none; display: grid; place-items: center; border: 0; border-radius: 6px; background: transparent; color: inherit; cursor: pointer; }
.gpe-store-btn:hover:not(:disabled) { background: rgba(255,255,255,.1); }
.gpe-store-btn:disabled { opacity: .3; cursor: default; }
.gpe-store-btn svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.gpe-store-btn.on { color: var(--gpe-accent); }
.gpe-store-btn:focus-visible, .gpe-store-seg button:focus-visible, .gpe-store-field button:focus-visible { outline: 2px solid var(--gpe-accent); outline-offset: 1px; }
.gpe-store-gap { width: 1px; height: 20px; margin: 0 4px; flex: none; background: rgba(255,255,255,.1); }
.gpe-store-field { position: relative; flex: 1; min-width: 80px; height: 32px; margin: 0 4px; border-radius: 8px; overflow: hidden; background: rgba(255,255,255,.06); }
.gpe-store-field button, .gpe-store-field input { width: 100%; height: 100%; box-sizing: border-box; margin: 0; padding: 0 12px 0 36px; border: 0; background: transparent; color: inherit; font: inherit; }
.gpe-store-field button { display: flex; align-items: center; gap: 10px; text-align: left; cursor: text; transition: background-color .12s ease-out; }
.gpe-store-field button:hover:not(:disabled) { background: rgba(255,255,255,.05); }
.gpe-store-field button:disabled { cursor: default; }
.gpe-store-field input { outline: none; border-radius: 8px; box-shadow: inset 0 0 0 1px var(--gpe-accent); }
.gpe-store-field input::placeholder { color: inherit; opacity: .5; }
.gpe-store-field svg { position: absolute; left: 11px; top: 8px; width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; opacity: .55; }
.gpe-store-field b { min-width: 0; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gpe-store-field span { flex: none; margin-left: auto; font-size: 12px; opacity: .55; }
.gpe-store-load { position: absolute; left: 0; bottom: 0; width: 30%; height: 2px; background: var(--gpe-accent); animation: gpe-store-load 1.1s ease-in-out infinite; }
@keyframes gpe-store-load { from { transform: translateX(-100%); } to { transform: translateX(340%); } }
@media (prefers-reduced-motion: reduce) { .gpe-store-load { width: 100%; animation: none; opacity: .6; } }
.gpe-store-seg { display: flex; gap: 2px; padding: 2px; border-radius: 8px; background: rgba(255,255,255,.07); }
.gpe-store-seg button { border: 0; border-radius: 6px; padding: 5px 10px; background: transparent; color: inherit; font: inherit; cursor: pointer; }
.gpe-store-seg button:hover:not(:disabled) { background: rgba(255,255,255,.1); }
.gpe-store-seg button.on { background: var(--gpe-accent); color: #fff; }
.gpe-store-seg button:disabled { opacity: .4; cursor: default; }
.gpe-store-extra { display: inline-flex; }
.gpe-store-key { height: 28px; padding: 0 12px; border: 0; border-radius: 6px; background: rgba(255,255,255,.1); color: inherit; font: inherit; font-size: 13px; white-space: nowrap; cursor: pointer; }
.gpe-store-key:hover { background: rgba(255,255,255,.18); }
.gpe-store-host.loose .gpe-store-view { margin: 0 5px 5px; }
.gpe-store-view { flex: 1; min-height: 0; display: grid; place-items: center; background-size: 100% 100%; background-repeat: no-repeat; }
.gpe-store-note { opacity: .6; }
.gpe-store-link { border: 0; background: none; color: var(--gpe-accent); font: inherit; cursor: pointer; text-decoration: underline; }
`;
