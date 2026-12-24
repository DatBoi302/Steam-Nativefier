/**
 * Styles of the art studio window (SteamGridDB browser + Stylizer). Everything lives under `.gpe-st`; classes are `gst-*`. Ported from the approved
 * mock-up (Docs/mockups/art-studio.html). Durations are multiplied by `--k` (1 normally; the mock-up's slow-motion switch is not in the plugin, but
 * the variable stays so a debug value can slow everything down: `document.documentElement.style.setProperty('--k', 5)`).
 */
export const STUDIO_CSS = `
.gpe-st { --st-line: rgba(255,255,255,.08); --st-line2: rgba(255,255,255,.16); --st-mut: rgba(255,255,255,.55); --st-ease: cubic-bezier(.22,1,.36,1); --k: 1; --morph: calc(1000ms * var(--k)); --st-morph: cubic-bezier(.66,.04,.2,1); --lw: 300px; --rw: 1154px; --pw: 300px; --bw: 1154px; --ow: 800px; position: relative; font-size: 16px; /* never the size around the window: that is the Steam theme's */ display: grid; grid-template-columns: var(--lw) var(--rw); gap: 12px; width: min(1760px, 100%); height: min(960px, 100%); min-height: 0; transition: grid-template-columns var(--morph) var(--st-morph); }
.gpe-st.noanim { transition: none; }
.gpe-st, .gpe-st *, .gpe-st *::before, .gpe-st *::after { box-sizing: border-box; }
.gpe-st.busy { pointer-events: none; }
.gpe-st .gst-pane { position: relative; overflow: hidden; min-width: 0; min-height: 0; width: auto; height: 100%; }
.gpe-st .gst-layer { position: absolute; top: 0; bottom: 0; display: flex; flex-direction: column; opacity: 0; visibility: hidden; pointer-events: none; contain: layout paint; will-change: opacity; transition: opacity calc(170ms*var(--k)) ease-out, visibility calc(170ms*var(--k)) linear; }
.gpe-st[data-mode="browse"] .gst-lb, .gpe-st[data-mode="style"] .gst-ls, .gpe-st[data-mode="style"] .gst-lo { opacity: 1; visibility: visible; pointer-events: auto; transition-duration: calc(520ms*var(--k)); transition-delay: calc(440ms*var(--k)); }
.gpe-st .gst-lb { right: 0; width: var(--bw); container: gstlb / inline-size; }
.gpe-st .gst-ls { right: 0; width: var(--nw, 470px); }
.gpe-st .gst-lo { left: var(--pw); width: var(--ow); }
.gpe-st .gst-pcol { contain: layout paint; position: absolute; left: 0; top: 0; bottom: 0; width: var(--pw); display: flex; flex-direction: column; transition: width var(--morph) var(--st-morph); }
.gpe-st.noanim .gst-pcol { transition: none; }
.gpe-st .gst-pcol::after { content: ''; position: absolute; right: 0; top: 0; bottom: 0; width: 1px; background: var(--st-line); opacity: 0; transition: opacity .3s; }
.gpe-st[data-mode="style"] .gst-pcol::after { opacity: 1; }
.gpe-st button { font: inherit; color: inherit; }
.gpe-st .gst-mut { color: var(--st-mut); }
.gpe-st .gst-tiny { font-size: 11px; }
.gpe-st .gpe-btn.sm { height: 26px; padding: 0 10px; font-size: 11.5px; }
.gpe-st .gpe-btn.ico { width: 30px; padding: 0; display: inline-flex; align-items: center; justify-content: center; }
.gpe-st .gpe-btn.sm.ico { width: 26px; }
.gpe-st .gpe-btn.dis, .gpe-st .gpe-btn[disabled] { opacity: .38; pointer-events: none; }
.gpe-st .gpe-btn:active { transform: scale(.96); }
.gpe-st .gst-cnt { display: inline-grid; place-items: center; min-width: 17px; height: 17px; padding: 0 4px; margin-left: 4px; border-radius: 9px; background: var(--gpe-accent); color: #fff; font-size: 10.5px; font-weight: 700; font-variant-numeric: tabular-nums; }
.gpe-st .gst-cnt.bump { animation: gst-bump calc(380ms*var(--k)) var(--st-ease); }
@keyframes gst-bump { 0% { transform: scale(1); } 40% { transform: scale(1.5); } 100% { transform: scale(1); } }
svg.gst-i { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; flex: none; vertical-align: -2px; }
svg.gst-i.f { fill: currentColor; stroke: none; }
.gpe-st .gst-btni { display: inline-flex; align-items: center; gap: 6px; }

/* the icon buttons of the Game Artwork rows (outside the window) */
.gpe-art-ico { display: flex; gap: 4px; margin-right: 8px; flex: none; }
.gpe-art-ico .gpe-btn { height: 26px; width: 26px; padding: 0; display: inline-flex; align-items: center; justify-content: center; }
.gpe-art-ico .gpe-btn.dis { opacity: .38; pointer-events: none; }
.gpe-art-row > .gpe-btn, .gpe-art-row > span:last-child { width: 78px; flex: none; justify-content: center; text-align: center; } /* every row's action button the same width, so the small icons line up */
.gpe-art-chip.custom { }

/* header rows */
.gpe-st .gst-hd { display: flex; align-items: center; gap: 12px; padding: 0 14px; height: 56px; flex: none; }
.gpe-st .gst-brand { display: inline-flex; align-items: center; gap: 8px; font-weight: 700; letter-spacing: .3px; }
.gpe-st .gst-brand svg { color: var(--gpe-accent); width: 16px; height: 16px; }
.gpe-st .gst-back { display: inline-flex; align-items: center; gap: 4px; border: 0; background: none; color: var(--gpe-accent); font-size: 11.5px; padding: 2px; cursor: pointer; }
.gpe-st .gst-back:hover { text-decoration: underline; }
.gpe-st .gst-lib { font-size: 11px; padding: 2px 8px; border-radius: 10px; color: var(--st-mut, #8b929a); border: 1px solid var(--st-line, rgba(255,255,255,.12)); white-space: nowrap; }
.gpe-st .gst-lib.in { color: var(--gpe-accent); border-color: color-mix(in srgb, var(--gpe-accent) 45%, transparent); }
.gpe-st .gst-gap { flex: 1; }
.gpe-st .gst-search { position: relative; width: 250px; }
.gpe-st .gst-fbtn { position: relative; }
.gpe-st .gst-fbtn .gst-dot { position: absolute; top: 5px; right: 5px; width: 6px; height: 6px; border-radius: 50%; background: var(--gpe-accent); }
.gpe-st .gst-x { width: 32px; height: 32px; flex: none; border-radius: 8px; border: 1px solid transparent; background: rgba(255,255,255,.06); display: grid; place-items: center; cursor: pointer; transition: background-color .15s, border-color .15s, transform .12s; }
.gpe-st .gst-x svg { width: 14px; height: 14px; transition: transform .45s cubic-bezier(.34,1.56,.64,1), color .2s; }
.gpe-st .gst-x:hover { background: rgba(255,255,255,.14); border-color: var(--st-line2); }
.gpe-st .gst-x:hover svg { transform: rotate(180deg) scale(1.15); color: var(--gpe-accent); }
.gpe-st .gst-x:active { transform: scale(.94); }
.gpe-st .gst-cmpb.on { border-color: var(--gpe-accent); color: var(--gpe-accent); background: color-mix(in srgb, var(--gpe-accent) 14%, transparent); }
.gpe-st .gst-x:focus-visible, .gpe-st .gst-chip:focus-visible, .gpe-st .gst-tab:focus-visible, .gpe-st .gst-tile:focus-visible { outline: 2px solid var(--gpe-accent); outline-offset: 2px; }
.gpe-st .gst-hd2 { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; height: 43px; padding: 0 14px; flex: none; border-bottom: 1px solid var(--st-line); border-top: 1px solid var(--st-line); }
.gpe-st .gst-hd2 .l { font-size: 11.5px; color: var(--st-mut); }
.gpe-st .gst-hd2 .r { justify-self: end; display: flex; gap: 6px; align-items: center; font-size: 11px; color: var(--st-mut); }
.gpe-st .gst-tabs { display: flex; gap: 2px; }
.gpe-st .gst-tab { position: relative; background: none; border: 0; padding: 9px 13px; color: var(--st-mut); font-size: 12.5px; cursor: pointer; transition: color .15s; }
.gpe-st .gst-tab::after { content: ''; position: absolute; left: 10px; right: 10px; bottom: 0; height: 2px; border-radius: 2px; background: var(--gpe-accent); transform: scaleX(0); transition: transform .22s var(--st-ease); }
.gpe-st .gst-tab:hover { color: inherit; }
.gpe-st .gst-tab.on { color: #fff; }
.gpe-st .gst-tab.on::after { transform: scaleX(1); }
.gpe-st .gst-tab[disabled] { opacity: .38; cursor: not-allowed; }
.gpe-st .gst-tab small { font-size: 8.5px; letter-spacing: .4px; margin-left: 4px; text-transform: uppercase; }
.gpe-st .gst-seg { display: inline-flex; border: 1px solid var(--st-line2); border-radius: 4px; overflow: hidden; }
.gpe-st .gst-seg button { background: none; border: 0; padding: 0 9px; height: 24px; font-size: 11px; color: var(--st-mut); cursor: pointer; transition: background-color .15s, color .15s; }
.gpe-st .gst-seg button.on { background: color-mix(in srgb, var(--gpe-accent) 30%, transparent); color: #fff; }
.gpe-st .gst-seg button + button { border-left: 1px solid var(--st-line2); }
.gpe-st .gst-seg button[disabled] { opacity: .4; cursor: not-allowed; }

/* the pictures grid (browse) */
.gpe-st .gst-gwrap { flex: 1; min-height: 0; overflow: auto; padding: 14px; scrollbar-gutter: stable; }
.gpe-st .gst-grid { display: grid; gap: 12px; align-content: start; grid-auto-rows: max-content; }
.gpe-st .gst-item { position: relative; overflow: hidden; border-radius: 4px; cursor: pointer; background: rgba(0,0,0,.35); outline: 2px solid transparent; outline-offset: 1px; transition: outline-color .12s, transform .15s var(--st-ease); user-select: none; touch-action: none; align-self: start; width: 100%; }
.gpe-st .gst-item:hover { transform: translateY(-2px); outline-color: var(--st-line2); }
.gpe-st .gst-item.sel { outline-color: var(--gpe-accent); box-shadow: 0 0 0 1px var(--gpe-accent); }
.gpe-st .gst-item.sel:hover { outline-color: var(--gpe-accent); }
.gpe-st .gst-item img, .gpe-st .gst-item video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }
.gpe-st .gst-item.checker img { object-fit: contain; }
.gpe-st .gst-item.flip { outline-color: #fff; }
.gpe-st .gst-ckc { position: absolute; left: 6px; top: 6px; z-index: 2; width: 24px; height: 24px; padding: 0; border-radius: 50%; border: 1.5px solid rgba(255,255,255,.85); background: rgba(0,0,0,.45); display: grid; place-items: center; opacity: 0; transform: scale(.85); transition: opacity .15s, transform .2s var(--st-ease), background-color .15s; font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums; color: #fff; cursor: pointer; }
.gpe-st .gst-item:hover .gst-ckc, .gpe-st .gst-item.gst-ms .gst-ckc, .gpe-st .gst-cv:hover .gst-ckc, .gpe-st .gst-cv.gst-ms .gst-ckc, .gpe-st .gst-ckc.on { opacity: 1; transform: none; }
.gpe-st .gst-ckc:hover { background: color-mix(in srgb, var(--gpe-accent) 60%, #000); }
.gpe-st .gst-ckc.on { background: var(--gpe-accent); border-color: transparent; }
.gpe-st .gst-sel-foot { display: flex; align-items: center; gap: 10px; min-width: 0; }
.gpe-st .gst-foot { display: flex; align-items: center; gap: 10px; padding: 0 14px; height: 66px; border-top: 1px solid var(--st-line); background: rgba(0,0,0,.22); flex: none; }
.gpe-st .gst-sel1 { min-width: 190px; font-size: 12px; line-height: 1.3; }
.gpe-st .gst-picks { display: flex; align-items: center; gap: 8px; padding-left: 14px; border-left: 1px solid var(--st-line); min-width: 0; height: 40px; }
.gpe-st .gst-stk { display: flex; }
.gpe-st .gst-stk img { width: 26px; height: 39px; object-fit: cover; border-radius: 3px; border: 1.5px solid #1a1a1a; margin-left: -9px; box-shadow: 0 2px 6px rgba(0,0,0,.5); }
.gpe-st .gst-stk img:first-child { margin-left: 0; }
.gpe-st .gst-openon { display: flex; align-items: center; gap: 6px; color: var(--st-mut); font-size: 11px; }
.gpe-st .gst-status { font-size: 12px; opacity: .9; }
/* a small window (125 % and up in Windows on a 1080p screen): the text on the left gives way, the buttons never do */
@container gstlb (max-width: 1060px) {
	.gpe-st .gst-foot { gap: 7px; }
	.gpe-st .gst-foot > .gst-gap { display: none; }
	.gpe-st .gst-foot > .gst-sel1 { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.gpe-st .gst-foot > .gst-status { flex: 0 1 auto; min-width: 0; max-width: 34%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.gpe-st .gst-foot > .gpe-btn:not(.sm), .gpe-st .gst-hd .gpe-btn:not(.sm), .gpe-st .gst-hd .gst-search { font-size: 13px; }
	.gpe-st .gst-foot > .gpe-btn:not(.sm) { padding: 0 11px; }
}
@container gstlb (max-width: 820px) {
	.gpe-st .gst-hd2 { grid-template-columns: minmax(0, 1fr) auto auto; gap: 8px; padding: 0 10px; }
	.gpe-st .gst-hd2 .l { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.gpe-st .gst-hd2 .gst-tab { padding-left: 8px; padding-right: 8px; }
	.gpe-st .gst-foot > .gst-openon { font-size: 0; }
	.gpe-st .gst-foot > .gst-picks > .gst-stk { display: none; }
}
@container gstlb (max-width: 640px) {
	.gpe-st .gst-foot > .gst-openon, .gpe-st .gst-hd2 > .l { display: none; }
	.gpe-st .gst-hd2 { grid-template-columns: minmax(0, 1fr) auto; }
}
.gpe-st .gst-status.ok { color: #8fe0a8; }
.gpe-st .gst-status.bad { color: #f09a96; }

/* popovers: they open over the pictures, nothing below moves */
.gpe-st .gst-pop { position: absolute; z-index: 20; background: #1a1a1a; border: 1px solid var(--st-line2); border-radius: 8px; box-shadow: 0 14px 40px rgba(0,0,0,.65); opacity: 0; pointer-events: none; transform: translateY(-6px) scale(.985); transition: opacity calc(150ms*var(--k)) ease-out, transform calc(220ms*var(--k)) var(--st-ease); }
.gpe-st .gst-pop.on { opacity: 1; pointer-events: auto; transform: none; }
.gpe-st .gst-popS { top: 52px; width: 390px; padding: 4px; max-height: 430px; overflow: auto; transform-origin: top left; }
.gpe-st .gst-popF { top: 52px; right: 58px; width: 520px; padding: 12px 14px; transform-origin: top right; }
.gpe-st .gst-sr { display: flex; align-items: center; gap: 10px; padding: 6px 8px; border-radius: 5px; cursor: pointer; border: 0; background: none; width: 100%; text-align: left; }
.gpe-st .gst-sr:hover, .gpe-st .gst-sr.hi { background: color-mix(in srgb, var(--gpe-accent) 22%, transparent); }
.gpe-st .gst-sr .th { width: 26px; height: 39px; border-radius: 3px; background: #222; display: grid; place-items: center; font-weight: 700; font-size: 11px; flex: none; overflow: hidden; }
.gpe-st .gst-sr .th img { width: 100%; height: 100%; object-fit: cover; display: block; animation: gpe-emu-in .2s ease both; }
.gpe-st .gst-sr .th.wait { animation: gst-thw 1.1s ease-in-out infinite alternate; }
@keyframes gst-thw { from { opacity: .55; } to { opacity: 1; } }
.gpe-st .gst-sr .nm { flex: 1; min-width: 0; }
.gpe-st .gst-sr .vf { color: #4aa3ff; display: inline-flex; }
.gpe-st .gst-sr .vf svg { width: 12px; height: 12px; }
.gpe-st .gst-sh { padding: 6px 8px 3px; font-size: 10px; letter-spacing: 1px; color: var(--st-mut); text-transform: uppercase; }
.gpe-st .gst-shint { padding: 7px 8px 4px; border-top: 1px solid var(--st-line); margin-top: 3px; font-size: 10.5px; color: var(--st-mut); display: flex; gap: 12px; }
.gpe-st kbd { font: inherit; font-size: 10px; border: 1px solid var(--st-line2); border-radius: 3px; padding: 0 4px; background: rgba(255,255,255,.05); }
.gpe-st .gst-frow { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 7px 0; border-top: 1px solid var(--st-line); }
.gpe-st .gst-frow:first-child { border-top: 0; }
.gpe-st .gst-frow .fl { width: 84px; color: var(--st-mut); font-size: 11px; flex: none; }
.gpe-st .gst-chip { display: inline-flex; align-items: center; gap: 5px; height: 24px; padding: 0 9px; border-radius: 12px; background: rgba(255,255,255,.06); border: 1px solid var(--st-line); font-size: 11.5px; white-space: nowrap; cursor: pointer; transition: background-color .15s, border-color .15s, opacity .15s; }
.gpe-st .gst-chip:hover { border-color: var(--gpe-accent); }
.gpe-st .gst-chip.on { background: color-mix(in srgb, var(--gpe-accent) 30%, transparent); border-color: var(--gpe-accent); color: #fff; }
.gpe-st .gst-chip.rnd.on { background: rgba(255,255,255,.13); border-color: var(--st-line2); }
.gpe-st .gst-chip.static { cursor: default; height: 20px; font-size: 10.5px; padding: 0 7px; }
.gpe-st .gst-chip.static:hover { border-color: var(--st-line); }

/* the preview column */
.gpe-st .gst-phead { height: 57px; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 0 14px; border-bottom: 1px solid var(--st-line); flex: none; white-space: nowrap; position: relative; z-index: 6; }
.gpe-st .gst-phead b { font-size: 14px; letter-spacing: .2px; max-width: 70%; overflow: hidden; text-overflow: ellipsis; }
.gpe-st .gst-phead > span { font-size: 11px; color: var(--st-mut); overflow: hidden; text-overflow: ellipsis; }
.gpe-st .gst-phead > span.gst-cap { position: relative; overflow: visible; outline: none; cursor: default; }
.gpe-st .gst-cap::after { content: ''; position: absolute; left: 0; right: 0; bottom: -3px; border-bottom: 1px dotted var(--st-line2); }
.gpe-st .gst-det { position: absolute; right: -4px; top: calc(100% + 12px); z-index: 30; width: max-content; max-width: 268px; padding: 7px 10px; background: #1c1c1c; color: #d6d7d8; font-size: 12px; border: 1px solid rgba(255,255,255,.12); border-radius: 3px; box-shadow: 0 4px 14px rgba(0,0,0,.5); opacity: 0; transform: translateY(-4px); pointer-events: none; white-space: normal; transition: opacity calc(150ms*var(--k)), transform calc(220ms*var(--k)) var(--st-ease); }
.gpe-st .gst-det::before { content: ''; position: absolute; right: 22px; top: -5px; width: 8px; height: 8px; background: #1c1c1c; border-left: 1px solid rgba(255,255,255,.12); border-top: 1px solid rgba(255,255,255,.12); transform: rotate(45deg); }
.gpe-st .gst-kv { margin: 0; display: grid; gap: 4px; min-width: 190px; }
.gpe-st .gst-kv > div { display: flex; justify-content: space-between; gap: 18px; font-size: 11.5px; line-height: 1.35; }
.gpe-st .gst-kv dt { color: var(--st-mut); text-transform: capitalize; margin: 0; }
.gpe-st .gst-kv dd { margin: 0; text-align: right; color: #fff; font-weight: 600; }
.gpe-st .gst-cap:hover .gst-det, .gpe-st .gst-cap:focus .gst-det { opacity: 1; transform: none; }
.gpe-st .gst-det-h { margin: 0 0 5px; padding-bottom: 5px; border-bottom: 1px solid rgba(255,255,255,.08); color: var(--st-mut); font-size: 11px; }
.gpe-st .gst-det-h b { color: #fff; font-weight: 600; font-variant-numeric: tabular-nums; }
.gpe-st .gst-det-f { margin-top: 6px; padding-top: 6px; border-top: 1px solid rgba(255,255,255,.08); color: var(--st-mut); font-size: 11px; line-height: 1.4; white-space: normal; }
.gpe-st .gst-cap:hover .gst-seed, .gpe-st .gst-cap:focus .gst-seed { color: #fff; background: rgba(255,255,255,.14); }
.gpe-st .gst-seed { cursor: copy; font-style: normal; margin-left: 8px; padding: 1px 8px; border-radius: 9px; background: rgba(255,255,255,.08); color: var(--st-mut); font-size: 10.5px; letter-spacing: .3px; font-variant-numeric: tabular-nums; }
.gpe-st .gst-nin { animation: gst-namein calc(300ms*var(--k)) var(--st-ease); }
@keyframes gst-namein { from { opacity: 0; transform: translateY(5px); } to { opacity: 1; transform: none; } }
.gpe-st .gst-pbody { flex: 1; min-height: 0; padding: 12px; display: flex; flex-direction: column; gap: 12px; overflow: hidden; }
.gpe-st .gst-big { position: relative; width: 100%; flex: none; margin: 0 auto; max-height: 64vh; border-radius: 6px; background: rgba(0,0,0,.4); overflow: hidden; border: 1px solid var(--st-line2); box-shadow: 0 8px 28px rgba(0,0,0,.5); user-select: none; }
.gpe-st .gst-big.checker { background-image: conic-gradient(rgba(255,255,255,.07) 25%, transparent 0 50%, rgba(255,255,255,.07) 0 75%, transparent 0); background-size: 16px 16px; }
.gpe-st .gst-big > img, .gpe-st .gst-big > video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transition: opacity calc(260ms*var(--k)) ease, filter calc(260ms*var(--k)) ease; }
.gpe-st .gst-big.checker > img, .gpe-st .gst-big.checker > video { object-fit: contain; }
.gpe-st .gst-big > .hid { opacity: 0; filter: blur(6px); }
.gpe-st .gst-big .gst-nopic { position: absolute; inset: 0; display: grid; place-items: center; font-size: 12px; color: var(--st-mut); text-align: center; padding: 20px; }
.gpe-st .gst-hold { position: absolute; left: 50%; bottom: 8px; transform: translateX(-50%) translateY(4px); font-size: 10.5px; background: rgba(0,0,0,.72); border: 1px solid var(--st-line2); padding: 2px 9px; border-radius: 10px; opacity: 0; transition: opacity .15s, transform .2s var(--st-ease); white-space: nowrap; pointer-events: none; }
.gpe-st[data-mode="style"] .gst-big.canhold:hover .gst-hold { opacity: 1; transform: translateX(-50%); }
.gpe-st .gst-shim { position: absolute; inset: 0; overflow: hidden; background: rgba(20,26,32,.9); opacity: 0; transition: opacity .2s; pointer-events: none; }
.gpe-st .gst-big.busy .gst-shim { opacity: 1; }
/* Loading shimmers: a highlight that slides over a flat colour with a TRANSFORM (the compositor does it, no repaint per frame; the old background-position
   version kept one core at 10-15 % while the studio sat open) and that only runs where it can be seen. */
.gpe-st .gst-shim::after, .gpe-st .gst-cv.sk::after, .gpe-st .gst-pt .gst-pt-none::after, .gpe-st .gst-sc-wait::after { content: ""; position: absolute; inset: 0; background: linear-gradient(110deg, transparent 30%, rgba(255,255,255,.1) 50%, transparent 70%); transform: translateX(-100%); animation: gst-shx 1.2s linear infinite; will-change: transform; }
.gpe-st .gst-shim::after { animation-play-state: paused; }
.gpe-st .gst-big.busy .gst-shim::after { animation-play-state: running; }
.gpe-st:not([data-mode="style"]) .gst-cv.sk::after, .gpe-st:not([data-mode="style"]) .gst-sc-wait::after { animation: none; }
@keyframes gst-shx { to { transform: translateX(100%); } }
.gpe-st .gst-stamp { position: absolute; left: 8px; bottom: 8px; width: 30px; height: 30px; border-radius: 50%; background: #5ba32b; display: grid; place-items: center; transform: scale(0); transition: transform calc(400ms*var(--k)) cubic-bezier(.34,1.56,.64,1); }
.gpe-st .gst-stamp svg { width: 16px; height: 16px; stroke-width: 2.6; }
.gpe-st .gst-big.done .gst-stamp { transform: scale(1); }
/* the stack of selected pictures */
.gpe-st .gst-stack { position: absolute; inset: 0; pointer-events: none; opacity: 0; transition: opacity calc(240ms*var(--k)); }
.gpe-st .gst-big.multi .gst-stack { opacity: 1; pointer-events: auto; }
.gpe-st .gst-big.multi { background: transparent; border-color: transparent; box-shadow: none; overflow: visible; }
.gpe-st .gst-big.multi > img, .gpe-st .gst-big.multi > video { opacity: 0; }
/* a slot never moves (the mouse is tested against it); the card inside it lifts, straightens, and the neighbours step aside */
/* where you are in a long selection + a mouse wheel that rolls and arrows that drift apart: the wheel scrolls the fan (stops once the pointer is on it) */
.gpe-st .gst-stackpos { position: absolute; left: 50%; bottom: -4px; transform: translateX(-50%); z-index: 60; display: flex; align-items: center; gap: 7px; height: 20px; padding: 0 10px 0 7px; border-radius: 10px; background: rgba(255,255,255,.07); border: 1px solid var(--st-line2); font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; color: rgba(255,255,255,.86); letter-spacing: .2px; opacity: .78; transition: opacity .2s, background-color .2s; pointer-events: none; white-space: nowrap; }
.gpe-st .gst-stackpos::before, .gpe-st .gst-stackpos::after { content: ''; position: absolute; top: 50%; width: 7px; height: 7px; margin-top: -3.5px; border: solid var(--st-mut); border-width: 0 0 2px 2px; opacity: 0; }
.gpe-st .gst-stackpos::before { right: 100%; margin-right: 6px; transform: rotate(45deg); animation: gst-drift-l calc(2600ms*var(--k)) ease-in-out infinite; }
.gpe-st .gst-stackpos::after { left: 100%; margin-left: 6px; transform: rotate(-135deg); animation: gst-drift-r calc(2600ms*var(--k)) ease-in-out infinite; }
.gpe-st .gst-whl { position: relative; width: 9px; height: 13px; border: 1.5px solid var(--st-mut); border-radius: 5px; flex: none; }
.gpe-st .gst-whl i { position: absolute; left: 50%; top: 2px; width: 2px; height: 3px; margin-left: -1px; border-radius: 1px; background: var(--gpe-accent); animation: gst-wheel calc(1500ms*var(--k)) ease-in-out infinite; }
.gpe-st .gst-stack:hover .gst-stackpos { opacity: 1; background: rgba(255,255,255,.1); }
.gpe-st .gst-stack:hover .gst-stackpos::before, .gpe-st .gst-stack:hover .gst-stackpos::after, .gpe-st .gst-stack:hover .gst-whl i { animation: none; opacity: 0; }
@keyframes gst-wheel { 0%, 15% { transform: translateY(0); opacity: 1; } 70% { transform: translateY(4px); opacity: 0; } 100% { transform: translateY(0); opacity: 0; } }
@keyframes gst-drift-l { 0%, 100% { transform: translateX(4px) rotate(45deg); opacity: 0; } 45% { opacity: .75; } 100% { transform: translateX(-6px) rotate(45deg); opacity: 0; } }
@keyframes gst-drift-r { 0%, 100% { transform: translateX(-4px) rotate(-135deg); opacity: 0; } 45% { opacity: .75; } 100% { transform: translateX(6px) rotate(-135deg); opacity: 0; } }
.gpe-st .gst-slot { position: absolute; left: calc(50% - 29%); top: 14%; width: 58%; pointer-events: auto; transform: translate(var(--dx), var(--dy)) rotate(var(--r)); transform-origin: 50% 120%; transition: transform calc(440ms*var(--k)) var(--st-ease), opacity calc(260ms*var(--k)); }
.gpe-st .gst-slot::before { content: ''; display: block; padding-top: var(--ar, 150%); }
.gpe-st .gst-slot.enter, .gpe-st .gst-slot.gone { opacity: 0; transform: translate(var(--dx), calc(var(--dy) + 34px)) rotate(var(--r)) scale(.9); }
.gpe-st .gst-slot.gone, .gpe-st .gst-slot.gone * { pointer-events: none; }
.gpe-st .gst-card { position: absolute; inset: 0; border-radius: 4px; overflow: hidden; background: #000; border: 1px solid var(--st-line2); box-shadow: 0 10px 26px rgba(0,0,0,.6); transform-origin: 50% 100%; transform: translate(var(--push, 0px), 0) rotate(var(--pr, 0deg)); transition: transform calc(480ms*var(--k)) cubic-bezier(.34,1.45,.64,1), box-shadow .28s, border-color .2s; will-change: transform; }
.gpe-st .gst-slot.hot .gst-card { transform: translate(0, -22px) rotate(calc(var(--r) * -1)) scale(1.07); box-shadow: 0 24px 42px rgba(0,0,0,.72), 0 0 0 1px var(--gpe-accent), 0 0 26px color-mix(in srgb, var(--gpe-accent) 38%, transparent); border-color: var(--gpe-accent); }
.gpe-st .gst-card img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.gpe-st .gst-card .gst-cx { position: absolute; right: 4px; top: 4px; width: 20px; height: 20px; border-radius: 50%; background: rgba(0,0,0,.75); display: grid; place-items: center; border: 0; padding: 0; cursor: pointer; opacity: 0; pointer-events: none; transform: scale(.6); transition: opacity .15s, transform .22s var(--st-ease), background-color .15s; }
.gpe-st .gst-slot.hot .gst-cx { opacity: 1; transform: none; pointer-events: auto; }
.gpe-st .gst-card .gst-cx:hover { background: #c33; }
.gpe-st .gst-card .gst-cx svg { width: 10px; height: 10px; }
.gpe-st .gst-stackn { position: absolute; right: 4px; bottom: 6px; min-width: 32px; height: 32px; padding: 0 9px; border-radius: 16px; background: var(--gpe-accent); display: none; place-items: center; font-weight: 700; font-variant-numeric: tabular-nums; z-index: 60; box-shadow: 0 4px 12px rgba(0,0,0,.5); pointer-events: none; }
.gpe-st .gst-stackn.on { display: grid; animation: gst-bump calc(380ms*var(--k)) var(--st-ease); }
.gpe-st .gst-big.empty { border-style: dashed; }
.gpe-st .gst-blab { display: flex; justify-content: flex-end; font-size: 11px; color: var(--st-mut); height: 14px; margin: -6px 0 -2px; white-space: nowrap; overflow: hidden; }
.gpe-st .gst-blab-t { animation: gst-namein calc(260ms*var(--k)) var(--st-ease); overflow: hidden; text-overflow: ellipsis; }
.gpe-st .gst-lows { position: relative; flex: 1; min-height: 0; }
.gpe-st .gst-low { position: absolute; inset: 0; display: flex; flex-direction: column; gap: 10px; opacity: 0; visibility: hidden; pointer-events: none; filter: blur(3px); overflow-x: hidden; overflow-y: auto; transition: opacity calc(170ms*var(--k)), filter calc(170ms*var(--k)), visibility calc(170ms*var(--k)) linear; }
.gpe-st[data-mode="browse"] .gst-low.b, .gpe-st[data-mode="style"] .gst-low.s { opacity: 1; visibility: visible; pointer-events: auto; filter: none; transition-duration: calc(450ms*var(--k)); transition-delay: calc(360ms*var(--k)); }
.gpe-st .gst-meta { font-size: 12px; line-height: 1.45; }
.gpe-st .gst-frames { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-top: auto; }
.gpe-st .gst-frames .gpe-sgdb-fimg { max-height: none; }
.gpe-st .gst-low.s { overflow: hidden; }
.gpe-st .gst-echo { display: flex; flex-wrap: wrap; gap: 4px; }
.gpe-st .gst-acts { container: gstacts / inline-size; display: flex; align-items: center; gap: 4px; min-width: 0; flex: none; padding: 3px; border: 1px solid rgba(255,255,255,.08); border-radius: 5px; background: rgba(255,255,255,.025); }
/* the cover's action bar: look actions on the left, then Compare / Save / Enlarge as same-size icon buttons on the right */
.gpe-st .gst-acts > .gpe-btn:not(.gst-cmpb):not(.gst-inbar) { flex: 0 1 auto; min-width: 0; padding: 0 9px; overflow: hidden; }
.gpe-st .gst-acts > .gpe-btn .gst-btni { min-width: 0; white-space: nowrap; }
/* narrow column: the two look buttons drop their icons before anything is cut */
@container gstacts (max-width: 330px) { .gpe-st .gst-acts > .gpe-btn:not(.gst-cmpb) .gst-btni > svg { display: none; } }
.gpe-st .gst-acts .gst-asep { flex: 1; min-width: 4px; align-self: stretch; margin: 4px 0; background: linear-gradient(rgba(255,255,255,.1),rgba(255,255,255,.1)) right/1px 100% no-repeat; }
.gpe-st .gst-acts .gst-cmpb, .gpe-st .gst-acts .gst-inbar.gst-inbar { width: 28px; flex: none; padding: 0; justify-content: center; }
.gpe-st .gst-acts .gst-inbar.gst-inbar { position: static; opacity: 1; height: 26px; border-radius: 3px; display: inline-grid; place-items: center; box-shadow: none; color: rgb(172,178,184); background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.13); cursor: pointer; transition: background .15s, border-color .15s, color .15s; }
.gpe-st .gst-acts .gst-inbar.gst-inbar:hover { background: rgba(255,255,255,.14); border-color: var(--gpe-accent); color: #fff; box-shadow: none; }
.gpe-st .gst-acts .gst-inbar.gst-inbar svg { width: 13px; height: 13px; }
.gpe-st .gst-acts .gst-sv.gst-inbar.on { color: var(--gpe-accent); border-color: var(--gpe-accent); background: color-mix(in srgb, var(--gpe-accent) 14%, transparent); }
.gpe-st .gst-acts .gst-inbar.dis { opacity: .35; pointer-events: none; }
.gpe-st .gst-lists { display: flex; flex-direction: column; gap: 8px; flex: 1; min-height: 0; overflow: hidden; margin: 0 -4px; padding: 0 4px; }
.gpe-st .gst-sec { container-type: inline-size; flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; border: 1px solid var(--st-line); border-radius: 8px; padding: 7px 8px 8px; background: rgba(0,0,0,.18); transition: border-color .18s, background-color .18s, box-shadow .22s; }
.gpe-st .gst-sec.pool { border-color: color-mix(in srgb, var(--gpe-accent) 42%, transparent); background: color-mix(in srgb, var(--gpe-accent) 7%, rgba(0,0,0,.18)); }
.gpe-st .gst-sec.over { border-color: var(--gpe-accent); box-shadow: 0 0 0 1px var(--gpe-accent), 0 0 24px color-mix(in srgb, var(--gpe-accent) 26%, transparent); }
.gpe-st .gst-xfer { display: flex; justify-content: center; align-items: flex-start; gap: 8px; height: 0; margin: -6px 0; position: relative; z-index: 4; overflow: visible; }
.gpe-st .gst-xfer button { position: relative; top: -10px; width: 34px; height: 20px; border: 1px solid var(--st-line2); border-radius: 11px; background: #161616; color: var(--st-mut); display: grid; place-items: center; padding: 0; cursor: pointer; }
.gpe-st .gst-xfer button:hover:not(:disabled) { color: #fff; border-color: var(--gpe-accent, #1a9fff); }
.gpe-st .gst-xfer button:disabled { opacity: .28; cursor: default; }
.gpe-st .gst-xfer svg { width: 14px; height: 14px; }
.gpe-st .gst-xfer .dn svg { transform: rotate(90deg); }
.gpe-st .gst-xfer .up svg { transform: rotate(-90deg); }
.gst-flight { position: fixed; z-index: 80; border-radius: 4px; transform-origin: 0 0; background-size: cover; background-position: center; pointer-events: none; border: 2px solid transparent; box-sizing: border-box; }
.gpe-st .gst-pt.gone { opacity: 0 !important; }
.gpe-st .gst-sech { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-bottom: 4px; font-size: 10.5px; color: var(--st-mut); white-space: nowrap; }
.gpe-st .gst-sech b { color: #fff; font-weight: 600; font-size: 11.5px; letter-spacing: .2px; }
.gpe-st .gst-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 9px; align-content: start; flex: 1; min-height: 0; }
.gpe-st .gst-pt { position: relative; aspect-ratio: 2 / 3; border-radius: 4px; overflow: hidden; border: 2px solid transparent; background: #000; cursor: grab; padding: 0; user-select: none; touch-action: none; transition: border-color .15s, transform .18s var(--st-ease), opacity .15s, box-shadow .2s; }
.gpe-st .gst-pt:hover { transform: translateY(-2px); }
.gpe-st .gst-pt:active { cursor: grabbing; }
.gpe-st .gst-pt.in { border-color: var(--gpe-accent); box-shadow: 0 0 0 1px var(--gpe-accent); }
.gpe-st .gst-pt.dragging { opacity: .28; }
.gpe-st .gst-pt:focus-visible { outline: 2px solid var(--gpe-accent); outline-offset: 2px; }
.gpe-st .gst-pt.ins-b::before, .gpe-st .gst-pt.ins-a::after { content: ''; position: absolute; top: 0; bottom: 0; width: 4px; background: var(--gpe-accent); z-index: 3; box-shadow: 0 0 10px var(--gpe-accent); }
.gpe-st .gst-pt.ins-b::before { left: 0; }
.gpe-st .gst-pt.ins-a::after { right: 0; }
.gpe-st .gst-pt img { width: 100%; height: 100%; object-fit: cover; display: block; pointer-events: none; }
.gpe-st .gst-pt .gst-pt-none { position: absolute; inset: 0; overflow: hidden; background: #1a2027; }
.gpe-st .gst-pt .lb { position: absolute; left: 0; right: 0; bottom: 0; padding: 12px 4px 3px; font-size: 9px; line-height: 1.1; background: linear-gradient(transparent, rgba(0,0,0,.88)); text-align: left; pointer-events: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gpe-st .gst-pt .no { position: absolute; left: 3px; top: 3px; min-width: 16px; height: 16px; padding: 0 4px; border-radius: 8px; background: var(--gpe-accent); font-size: 10px; font-weight: 700; display: grid; place-items: center; font-variant-numeric: tabular-nums; pointer-events: none; }
.gpe-st .gst-pt .rm { position: absolute; right: 3px; top: 3px; width: 17px; height: 17px; border-radius: 50%; background: rgba(0,0,0,.78); display: none; place-items: center; cursor: pointer; }
.gpe-st .gst-pt .rm:hover { background: #c33; }
.gpe-st .gst-pt:hover .rm { display: grid; }
.gpe-st .gst-pt .rm svg { width: 9px; height: 9px; }
.gpe-st .gst-pt.add { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; cursor: pointer; border: 1px dashed var(--st-line2); background: rgba(255,255,255,.03); color: var(--st-mut); font-size: 9px; text-align: center; line-height: 1.2; padding: 4px; }
.gpe-st .gst-pt.add:hover { border-color: var(--gpe-accent); color: inherit; }
.gpe-st .gst-pt.add svg { width: 16px; height: 16px; }
.gpe-st .gst-tiles.dense { display: flex; gap: 0; align-items: flex-start; padding: 8px 0 2px; }
.gpe-st .gst-tiles.dense .gst-pt { flex: 0 0 var(--tw); width: var(--tw); margin-left: calc((100cqw - var(--tw)) / (var(--n) - 1) - var(--tw)); transition: border-color .15s, transform .22s var(--st-ease), box-shadow .2s, opacity .15s; }
.gpe-st .gst-tiles.dense .gst-pt:first-child { margin-left: 0; }
.gpe-st .gst-tiles.dense .gst-pt:hover { z-index: 6; transform: translateY(-9px) scale(1.12); box-shadow: 0 10px 22px rgba(0,0,0,.6); }
.gpe-st .gst-tiles.dense .gst-pt .lb { display: none; }
.gpe-st .gst-addrow { margin-top: 8px; }
.gpe-st .gst-addrow .gst-pt.add { aspect-ratio: auto; flex-direction: row; width: 100%; height: 28px; gap: 6px; font-size: 11px; }
.gpe-st .gst-empty { grid-column: 1 / -1; padding: 16px 8px; text-align: center; font-size: 11.5px; color: var(--st-mut); border: 1px dashed var(--st-line2); border-radius: 6px; }
.gst-ghost { position: fixed; left: 0; top: 0; z-index: 100000; pointer-events: none; border-radius: 4px; background-size: cover; background-position: center; box-shadow: 0 18px 38px rgba(0,0,0,.7), 0 0 0 2px var(--gpe-accent, #1a9fff); transform-origin: 50% 40%; }

/* the workspace (generated covers) */
.gpe-st .gst-ohead { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; height: 57px; padding: 0 14px; border-bottom: 1px solid var(--st-line); flex: none; }
.gpe-st .gst-ohead .r { justify-self: end; display: flex; gap: 10px; align-items: center; font-size: 11px; color: var(--st-mut); font-variant-numeric: tabular-nums; }
.gpe-st .gst-eng { display: inline-flex; align-items: center; gap: 6px; }
.gpe-st .gst-eng i { width: 7px; height: 7px; border-radius: 50%; background: #c93; }
.gpe-st .gst-eng:empty { display: none; }
.gpe-st .gst-otool { display: flex; align-items: center; gap: 8px; padding: 0 14px; height: 42px; border-bottom: 1px solid var(--st-line); flex: none; }
.gpe-st .gst-otool .grp { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--st-mut); }
.gpe-st .gst-prog { height: 3px; background: rgba(255,255,255,.07); flex: none; }
.gpe-st .gst-prog i { display: block; height: 100%; width: 0; background: var(--gpe-accent); transition: width calc(200ms*var(--k)); }
.gpe-st .gst-stat { transition: color .2s; }
.gpe-st .gst-stat.stale { color: var(--gpe-accent); }
.gpe-st[data-mode="style"] .gst-gen.nudge { animation: gst-nudge 1.8s ease-in-out infinite; }
.gpe-st .gst-gen.busy svg { animation: gst-spin 1.1s linear infinite; }
@keyframes gst-spin { to { transform: rotate(360deg); } }
.gpe-st .gst-cv:active { transform: scale(.985); }
.gpe-st .gst-pic.swap { animation: gst-swap calc(300ms*var(--k)) var(--st-ease); }
@keyframes gst-swap { from { opacity: .55; transform: scale(.985); filter: blur(2px); } to { opacity: 1; transform: none; filter: none; } }
@keyframes gst-nudge { 0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--gpe-accent) 55%, transparent); } 55% { box-shadow: 0 0 0 7px transparent; } }
.gpe-st .gst-ogrid.stale .gst-cv:not(.sel):not(.sk) { opacity: .42; }
.gpe-st .gst-ogrid.stale .gst-cv:not(.sel):hover { opacity: .95; }
.gpe-st .gst-bt { position: absolute; right: 5px; top: 5px; width: 20px; height: 30px; border-radius: 3px; background-size: cover; background-position: center; border: 1.5px solid rgba(255,255,255,.9); box-shadow: 0 2px 8px rgba(0,0,0,.6); pointer-events: none; }
.gpe-st .gst-nopool { position: absolute; left: 0; right: 0; top: 99px; bottom: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; text-align: center; color: var(--st-mut); font-size: 12px; pointer-events: none; }
.gpe-st .gst-nopool b { color: #fff; font-size: 14px; }
.gpe-st .gst-dirty { display: grid; grid-template-rows: 0fr; opacity: 0; flex: none; transition: grid-template-rows calc(300ms*var(--k)) var(--st-ease), opacity calc(200ms*var(--k)); }
.gpe-st .gst-dirty.on { grid-template-rows: 1fr; opacity: 1; }
.gpe-st .gst-dirty > div { overflow: hidden; min-height: 0; }
.gpe-st .gst-dirty .in { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 9px 14px; font-size: 12px; background: color-mix(in srgb, var(--gpe-accent) 14%, transparent); border-bottom: 1px solid color-mix(in srgb, var(--gpe-accent) 40%, transparent); }
.gpe-st .gst-ogrid { flex: 1; min-height: 0; overflow: auto; padding: 14px; display: grid; gap: 12px; align-content: start; grid-auto-rows: max-content; grid-template-columns: repeat(auto-fill, minmax(var(--cw, 144px), 1fr)); }
.gpe-st .gst-cv { position: relative; border-radius: 3px; background: #000; overflow: hidden; cursor: pointer; outline: 2px solid transparent; outline-offset: 1px; align-self: start; width: 100%; transition: outline-color .12s, transform .15s var(--st-ease), opacity calc(180ms*var(--k)), filter calc(180ms*var(--k)); }
.gpe-st .gst-cv::before, .gpe-st .gst-item::before { content: ''; display: block; padding-top: 150%; }
.gpe-st .gst-item::before { padding-top: var(--ar, 150%); }
.gpe-st .gst-cv:hover { transform: translateY(-3px); outline-color: var(--st-line2); }
.gpe-st .gst-cv.sel { outline-color: var(--gpe-accent); box-shadow: 0 0 0 1px var(--gpe-accent), 0 8px 22px rgba(0,0,0,.5); }
.gpe-st .gst-cv > img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.gpe-st .gst-cv.sk { background: #1a2027; cursor: default; }
.gpe-st .gst-cv.sk:hover { transform: none; outline-color: transparent; }
/* Presets: an even two-column grid of same-size, centred chips (not a ragged wrap). */
.gpe-st .gv2 .chips.qgrid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.gpe-st .gv2 .chips.qgrid > .ch { justify-content: center; text-align: center; min-height: 28px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gpe-st .gv2 .chips.qgrid > .qmine { display: flex; gap: 3px; min-width: 0; }
.gpe-st .gv2 .chips.qgrid > .qmine > .ch:first-child { flex: 1; min-width: 0; justify-content: center; min-height: 28px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* Idle slots (nothing generated yet): a still outline, not a loading shimmer. */
.gpe-st .gst-cv.sk.idle { background: transparent; border: 1px dashed rgba(255,255,255,.09); box-shadow: none; }
.gpe-st .gst-cv.sk.idle::after { content: none; }
.gpe-st .gst-cv.bad { cursor: default; background: rgba(120,30,30,.25); display: grid; place-items: center; }
.gpe-st .gst-cv.bad span { position: absolute; inset: 0; display: grid; place-items: center; text-align: center; padding: 8px; font-size: 11px; color: #f09a96; }
.gpe-st .gst-cv.out { opacity: 0; filter: blur(6px); transform: scale(.97); }
.gpe-st .gst-cv.dev { animation: gst-develop calc(560ms*var(--k)) var(--st-ease) both; animation-delay: calc(var(--i)*60ms*var(--k)); }
@keyframes gst-develop { 0% { filter: blur(9px) saturate(0) brightness(1.7); opacity: 0; transform: scale(.96); } 55% { opacity: 1; } 100% { filter: none; opacity: 1; transform: none; } }
.gpe-st .gst-scan { position: absolute; left: 0; right: 0; height: 14%; top: -16%; background: linear-gradient(transparent, rgba(255,255,255,.34), transparent); mix-blend-mode: screen; pointer-events: none; opacity: 0; }
.gpe-st .gst-cv.dev .gst-scan { animation: gst-scan calc(560ms*var(--k)) linear both; animation-delay: calc(var(--i)*60ms*var(--k)); }
@keyframes gst-scan { 0% { top: -16%; opacity: 1; } 100% { top: 106%; opacity: 0; } }
.gpe-st .gst-tg { position: absolute; left: 0; right: 0; bottom: 0; padding: 14px 6px 4px; font-size: 10px; background: linear-gradient(transparent, rgba(0,0,0,.85)); opacity: 0; transition: opacity .15s; text-transform: capitalize; }
.gpe-st .gst-cv:hover .gst-tg, .gpe-st .gst-cv.sel .gst-tg { opacity: 1; }
.gpe-st .gst-rowlab { grid-column: 1 / -1; display: flex; align-items: center; gap: 10px; margin: 4px 0 -2px; font-size: 11.5px; color: var(--st-mut); }
.gpe-st .gst-rowlab img { width: 26px; height: 39px; object-fit: cover; border-radius: 3px; }
.gpe-st .gst-rowlab b { color: inherit; font-weight: 600; }
.gpe-st .gst-rowlab::after { content: ''; flex: 1; height: 1px; background: var(--st-line); }
.gpe-st .gst-install { position: absolute; left: 0; right: 0; top: 48px; bottom: 0; display: flex; align-items: center; justify-content: center; background: rgba(20,20,20,.985); z-index: 3; }
.gpe-st .gst-inst { width: 560px; max-width: 94%; text-align: center; animation: gst-rise calc(500ms*var(--k)) var(--st-ease) both; }
@keyframes gst-rise { from { opacity: 0; transform: translateY(12px); filter: blur(4px); } to { opacity: 1; transform: none; filter: none; } }
.gpe-st .gst-fan { position: relative; height: 284px; margin-bottom: 10px; }
.gpe-st .gst-fan img { position: absolute; left: 50%; top: 6px; margin-left: -84px; width: 168px; height: 252px; object-fit: cover; border-radius: 3px; box-shadow: 0 10px 28px rgba(0,0,0,.6); transform-origin: 50% 120%; }
.gpe-st .gst-pbar { height: 8px; border-radius: 4px; background: rgba(255,255,255,.1); overflow: hidden; margin: 14px 0 6px; }
.gpe-st .gst-pbar i { display: block; height: 100%; width: 0; background: var(--gpe-accent); transition: width .2s; }
.gpe-st .gst-pbar.ind i { width: 35% !important; animation: gst-ind 1.2s ease-in-out infinite; }
@keyframes gst-ind { 0% { margin-left: -35%; } 100% { margin-left: 100%; } }
.gpe-st .gst-facts { display: flex; justify-content: center; gap: 10px; color: var(--st-mut); font-size: 12px; margin: 10px 0 16px; flex-wrap: wrap; }
.gpe-st .gst-facts b { color: inherit; font-weight: 600; }
.gpe-st .gst-note { font-size: 11.5px; color: #c9b5a6; background: color-mix(in srgb, var(--gpe-accent, #1a9fff) 7%, transparent); border: 1px dashed color-mix(in srgb, var(--gpe-accent, #1a9fff) 45%, transparent); border-radius: 6px; padding: 8px 11px; text-align: left; }
.gpe-st .gst-note b { color: color-mix(in srgb, var(--gpe-accent, #1a9fff) 62%, #fff); }

/* pictures inside the big preview */
.gpe-st .gst-pic { position: absolute; inset: 0; transition: opacity calc(260ms*var(--k)) ease, filter calc(260ms*var(--k)) ease; }
.gpe-st .gst-pic.hid { opacity: 0; filter: blur(6px); }
.gpe-st .gst-pic > img, .gpe-st .gst-pic > video { width: 100%; height: 100%; object-fit: cover; display: block; }
.gpe-st .gst-big.checker .gst-pic > img, .gpe-st .gst-big.checker .gst-pic > video { object-fit: contain; }
.gpe-st .gst-big.multi .gst-pic { opacity: 0; }
.gpe-st .gst-sw { width: 30px; height: 17px; border-radius: 9px; background: rgba(255,255,255,.18); position: relative; border: 0; padding: 0; flex: none; cursor: pointer; }
.gpe-st .gst-sw::after { content: ''; position: absolute; left: 2px; top: 2px; width: 13px; height: 13px; border-radius: 50%; background: #fff; transition: transform .2s var(--st-ease); }
.gpe-st .gst-sw.on { background: var(--gpe-accent); }
.gpe-st .gst-sw.on::after { transform: translateX(13px); }
.gpe-emu-page-host:has(.gpe-st) { padding: 14px; }
.gpe-st .gst-search .gpe-input { height: 32px; }

/* the settings column */
.gpe-st .gst-rhead { display: flex; align-items: center; height: 57px; padding: 0 10px 0 4px; border-bottom: 1px solid var(--st-line); flex: none; }
.gpe-st .gst-rhead .gst-tabs { flex: 1; }
.gpe-st .gst-rbody { flex: 1; min-height: 0; overflow: auto; padding: 12px 14px 16px; }
.gpe-st.noeng .gst-rbody { opacity: .35; pointer-events: none; filter: grayscale(.6); }
.gpe-st .gst-rfoot { padding: 12px 14px; border-top: 1px solid var(--st-line); background: rgba(0,0,0,.22); flex: none; display: flex; flex-direction: column; gap: 8px; }
.gpe-st .gst-rfoot .row { display: flex; gap: 8px; }
.gpe-st .gst-rfoot .row .gpe-btn { flex: 1; }
.gpe-st.noeng .gst-rfoot .primary { opacity: .4; pointer-events: none; }
.gpe-st .gst-top { display: flex; gap: 8px; align-items: center; margin-bottom: 10px; flex-wrap: wrap; }
.gpe-st .gst-pin { font-size: 11px; color: var(--st-mut); }
.gpe-st .gst-pin b { color: var(--gpe-accent); }
.gpe-st .gst-acc { border: 1px solid var(--st-line); border-radius: 6px; margin-bottom: 8px; background: rgba(0,0,0,.18); }
.gpe-st .gst-acc > .ah { width: 100%; display: flex; align-items: center; gap: 8px; background: none; border: 0; padding: 9px 11px; font-weight: 600; font-size: 12.5px; text-align: left; cursor: pointer; }
.gpe-st .gst-acc > .ah .n { margin-left: auto; font-weight: 400; font-size: 11px; color: var(--st-mut); }
.gpe-st .gst-acc > .ah .n b { color: var(--gpe-accent); font-weight: 600; }
.gpe-st .gst-acc svg.chev { transition: transform .2s var(--st-ease); }
.gpe-st .gst-acc.open svg.chev { transform: rotate(90deg); }
.gpe-st .gst-acc .gi { display: grid; grid-template-rows: 0fr; transition: grid-template-rows calc(280ms*var(--k)) var(--st-ease); }
.gpe-st .gst-acc.open .gi { grid-template-rows: 1fr; }
.gpe-st .gst-acc .gi > div { overflow: hidden; padding: 0 11px; }
.gpe-st .gst-acc.open .gi > div { padding-bottom: 10px; }
.gpe-st .gst-ctl { padding: 8px 0; border-top: 1px solid var(--st-line); }
.gpe-st .gst-ctl:first-child { border-top: 0; }
.gpe-st .gst-ctl .lab { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; font-size: 12px; }
.gpe-st .gst-ctl .lab .lk { margin-left: auto; display: none; align-items: center; gap: 3px; color: var(--gpe-accent); font-size: 10.5px; background: none; border: 0; padding: 0; cursor: pointer; }
.gpe-st .gst-ctl.pinned .lab .lk { display: inline-flex; }
.gpe-st .gst-ctl.pinned .lab { color: #fff; }
.gpe-st .gst-ctl.na { opacity: .42; }
.gpe-st .gst-ctl.na .lab::after { content: 'unused by the checked types'; font-size: 10px; color: var(--st-mut); margin-left: auto; }
.gpe-st .gst-ctl.na.pinned .lab::after { display: none; }
.gpe-st .gst-opts { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
.gpe-st .gst-hint { font-size: 10.5px; color: var(--st-mut); margin-top: 5px; }
.gpe-st .gst-rng { position: relative; height: 22px; margin: 4px 6px 0; }
.gpe-st .gst-rng .tr { position: absolute; left: 0; right: 0; top: 9px; height: 4px; border-radius: 2px; background: rgba(255,255,255,.16); }
.gpe-st .gst-rng .fl { position: absolute; top: 9px; height: 4px; border-radius: 2px; background: var(--gpe-accent); }
.gpe-st .gst-rng input { position: absolute; left: -6px; width: calc(100% + 12px); top: 2px; margin: 0; background: none; pointer-events: none; -webkit-appearance: none; appearance: none; height: 18px; }
.gpe-st .gst-rng input::-webkit-slider-thumb { pointer-events: auto; -webkit-appearance: none; width: 14px; height: 14px; border-radius: 50%; background: #fff; border: 2px solid var(--gpe-accent); cursor: pointer; }
.gpe-st .gst-rng input::-webkit-slider-runnable-track { background: none; }
.gpe-st .gst-swatch { width: 20px; height: 20px; border-radius: 50%; border: 2px solid transparent; padding: 0; cursor: pointer; }
.gpe-st .gst-swatch.on { border-color: #fff; }
.gpe-st .gst-pcard { display: flex; gap: 11px; align-items: center; padding: 8px 10px; border: 1px solid var(--st-line); border-radius: 6px; margin-bottom: 7px; background: rgba(0,0,0,.18); cursor: pointer; text-align: left; width: 100%; transition: border-color .15s, background-color .15s, transform .12s; }
.gpe-st .gst-pcard:hover { border-color: var(--gpe-accent); }
.gpe-st .gst-pcard:active { transform: scale(.98); }
.gpe-st .gst-pcard.on { border-color: var(--gpe-accent); background: color-mix(in srgb, var(--gpe-accent) 12%, transparent); }
.gpe-st .gst-pcard .fn { position: relative; width: 104px; height: 72px; flex: none; }
.gpe-st .gst-pcard .fn img { position: absolute; bottom: 0; width: 48px; height: 72px; object-fit: cover; border-radius: 2px; box-shadow: 0 2px 8px rgba(0,0,0,.6); transition: transform .25s var(--st-ease); }
.gpe-st .gst-pcard .fn img:nth-child(1) { left: 0; transform: rotate(-7deg); }
.gpe-st .gst-pcard .fn img:nth-child(2) { left: 28px; z-index: 1; }
.gpe-st .gst-pcard .fn img:nth-child(3) { left: 56px; transform: rotate(7deg); }
.gpe-st .gst-pcard:hover .fn img:nth-child(1) { transform: rotate(-12deg) translateX(-3px); }
.gpe-st .gst-pcard:hover .fn img:nth-child(3) { transform: rotate(12deg) translateX(3px); }
.gpe-st .gst-pcard b { display: block; font-size: 12.5px; }
.gpe-st .gst-pcard span.d { font-size: 11px; color: var(--st-mut); }
.gpe-st .gst-found { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-bottom: 10px; }
.gpe-st .gst-found div { font-size: 11.5px; background: rgba(0,0,0,.2); border: 1px solid var(--st-line); border-radius: 5px; padding: 6px 8px; }
.gpe-st .gst-found div span { display: block; color: var(--st-mut); font-size: 10.5px; }
.gpe-st .gst-found .ok { color: #8fe0a8; }
.gpe-st .gst-field { display: flex; align-items: center; gap: 8px; padding: 6px 0; }
.gpe-st .gst-toast { position: absolute; left: 50%; bottom: 22px; transform: translate(-50%, 10px); background: #000; border: 1px solid var(--gpe-accent); border-radius: 6px; padding: 8px 14px; font-size: 12px; opacity: 0; pointer-events: none; transition: opacity calc(200ms*var(--k)), transform calc(260ms*var(--k)) var(--st-ease); z-index: 40; white-space: nowrap; max-width: 90%; overflow: hidden; text-overflow: ellipsis; }
.gpe-st .gst-toast.on { opacity: 1; transform: translate(-50%, 0); }
/* the Saved library: a bookmark on tiles / covers, the header toggle, the grid of what was saved */
.gpe-st .gst-sv { position: absolute; right: 6px; top: 36px; z-index: 4; width: 24px; height: 24px; border-radius: 50%; background: rgba(0,0,0,.6); border: 1px solid rgba(255,255,255,.4); display: grid; place-items: center; color: #fff; cursor: pointer; opacity: 0; transition: opacity .15s, background-color .15s, box-shadow .15s, transform .2s var(--st-ease); }
.gpe-st .gst-sv svg { width: 12px; height: 12px; stroke-width: 2.2; }
.gpe-st .gst-sv:hover { background: var(--gpe-accent); border-color: transparent; box-shadow: 0 0 0 3px color-mix(in srgb, var(--gpe-accent) 35%, transparent); }
.gpe-st .gst-sv:active { transform: scale(.9); }
.gpe-st .gst-sv.on { opacity: 1; background: var(--gpe-accent); border-color: transparent; }
.gpe-st .gst-item:hover .gst-sv, .gpe-st .gst-cv:hover .gst-sv, .gpe-st .gst-big:hover .gst-sv, .gpe-st .gst-pt:hover .gst-sv, .gpe-st .gst-sv:focus-visible { opacity: 1; }
.gpe-st .gst-sv.sm { right: 3px; top: 23px; width: 17px; height: 17px; }
.gpe-st .gst-sv.sm svg { width: 9px; height: 9px; }
.gpe-st .gst-savedbtn { position: relative; overflow: visible; }
.gpe-st .gst-savedbtn .gst-svcnt { position: absolute; top: -8px; right: -8px; margin: 0; box-shadow: 0 0 0 2px #141414; opacity: 0; transform: scale(.4); pointer-events: none; transition: opacity .15s, transform .25s var(--st-ease); }
.gpe-st .gst-savedbtn .gst-svcnt.on { opacity: 1; transform: none; }
.gpe-st .gst-savedwrap { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: auto; padding: 14px; animation: gst-savedin calc(260ms*var(--k)) var(--st-ease) both; }
@keyframes gst-savedin { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
.gpe-st .gst-saved { display: grid; gap: 14px; align-content: start; grid-auto-rows: max-content; }
.gpe-st .gst-sc { position: relative; border-radius: 6px; overflow: hidden; background: #0b0e12; border: 1px solid var(--st-line); cursor: pointer; transition: border-color .15s, transform .2s var(--st-ease), box-shadow .2s; }
.gpe-st .gst-sc::before { content: ''; display: block; padding-top: var(--ar, 150%); }
.gpe-st .gst-sc:hover { border-color: var(--st-line2); transform: translateY(-2px); }
.gpe-st .gst-sc img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.gpe-st .gst-sc.checker img { object-fit: contain; }
.gpe-st .gst-sc-wait { position: absolute; inset: 0; overflow: hidden; background: rgba(255,255,255,.04); }
.gpe-st .gst-sc-k { position: absolute; left: 7px; top: 7px; padding: 2px 8px; border-radius: 9px; background: rgba(0,0,0,.62); font-size: 10px; letter-spacing: .4px; text-transform: uppercase; opacity: 0; pointer-events: none; transition: opacity .15s, left .2s var(--st-ease); }
.gpe-st .gst-sc:hover .gst-sc-k { opacity: 1; }
.gpe-st .gst-sc.sel .gst-sc-k { left: 36px; }
.gpe-st .gst-sc.sel { border-color: var(--gpe-accent); box-shadow: 0 0 0 1px var(--gpe-accent), 0 10px 26px rgba(0,0,0,.5); }
.gpe-st .gst-sc-ck { position: absolute; left: 7px; top: 7px; z-index: 3; width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; border: 1.5px solid rgba(255,255,255,.55); background: rgba(0,0,0,.5); color: transparent; opacity: 0; transform: scale(.8); transition: opacity .15s, transform .22s var(--st-ease), background-color .15s, border-color .15s; }
.gpe-st .gst-sc-ck svg { width: 12px; height: 12px; stroke-width: 3; }
.gpe-st .gst-sc:hover .gst-sc-ck { opacity: 1; transform: none; }
.gpe-st .gst-sc.sel .gst-sc-ck { opacity: 1; transform: none; background: var(--gpe-accent); border-color: transparent; color: #fff; }
.gpe-st .gst-sc .gst-zb.sc { right: 34px; top: 6px; }
.gpe-st .gst-sc:hover .gst-zb { opacity: 1; }
.gpe-st .gst-selbar { position: sticky; top: -14px; z-index: 6; flex: none; display: flex; align-items: center; gap: 8px; height: 46px; margin: -14px -14px 14px; padding: 0 14px; background: rgba(20,20,20,.97); border-bottom: 1px solid var(--st-line); font-size: 12px; }
.gpe-st .gst-selbar .sp { flex: 1; }
.gpe-st .gst-selbar b { color: #fff; font-weight: 600; }
.gpe-st .gst-selbar .mut { color: var(--st-mut); }
.gpe-st .gst-sc-x { position: absolute; right: 6px; top: 6px; width: 22px; height: 22px; border-radius: 50%; border: 0; background: rgba(0,0,0,.6); color: #fff; display: grid; place-items: center; padding: 0; cursor: pointer; opacity: 0; transition: opacity .15s, background-color .15s; }
.gpe-st .gst-sc-x svg { width: 11px; height: 11px; stroke-width: 2.4; }
.gpe-st .gst-sc-x:hover { background: #c0392b; }
.gpe-st .gst-sc:hover .gst-sc-x, .gpe-st .gst-sc-x:focus-visible { opacity: 1; }
.gpe-st .gst-sc-b { position: absolute; left: 0; right: 0; bottom: 0; padding: 22px 8px 8px; display: flex; flex-direction: column; background: linear-gradient(transparent, rgba(0,0,0,.9) 60%); }
.gpe-st .gst-sc-acts { display: grid; grid-template-rows: 0fr; opacity: 0; transition: grid-template-rows .22s var(--st-ease), opacity .18s; }
.gpe-st .gst-sc-acts > div { min-height: 0; overflow: hidden; display: flex; flex-direction: column; gap: 6px; }
.gpe-st .gst-sc-acts > div > :first-child { margin-top: 6px; }
.gpe-st .gst-sc:hover .gst-sc-acts, .gpe-st .gst-sc:focus-within .gst-sc-acts { grid-template-rows: 1fr; opacity: 1; }
.gpe-st .gst-sc-t { font-size: 11px; line-height: 1.3; color: rgba(255,255,255,.88); text-transform: capitalize; }
.gpe-st .gst-saved-empty { margin: auto; max-width: 340px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 10px; color: var(--st-mut); }
.gpe-st .gst-saved-empty svg { width: 34px; height: 34px; opacity: .5; }
.gpe-st .gst-saved-empty b { color: #fff; font-size: 14px; font-weight: 600; }
.gpe-st .gst-zb { position: absolute; right: 6px; top: 6px; z-index: 4; width: 24px; height: 24px; border-radius: 50%; background: rgba(0,0,0,.6); border: 1px solid rgba(255,255,255,.4); display: grid; place-items: center; color: #fff; cursor: pointer; opacity: 0; transition: opacity .15s, background-color .15s, box-shadow .15s; }
.gpe-st .gst-zb svg { width: 12px; height: 12px; stroke-width: 2.2; }
.gpe-st .gst-zb:hover { background: var(--gpe-accent); border-color: transparent; box-shadow: 0 0 0 3px color-mix(in srgb, var(--gpe-accent) 35%, transparent); }
.gpe-st .gst-zb:focus-visible { outline: 2px solid var(--gpe-accent); outline-offset: 2px; opacity: 1; }
.gpe-st .gst-zb.sm { right: 3px; top: auto; bottom: 14px; width: 17px; height: 17px; }
.gpe-st .gst-zb.sm svg { width: 9px; height: 9px; }
.gpe-st .gst-zb.tl { right: auto; left: 4px; top: 4px; }
.gpe-st .gst-item:hover .gst-zb, .gpe-st .gst-cv:hover .gst-zb, .gpe-st .gst-pt:hover .gst-zb, .gpe-st .gst-big:hover .gst-zb, .gpe-st .gst-slot.hot .gst-zb { opacity: 1; }
.gpe-st .gst-bt { right: auto; left: 5px; top: 36px; }
/* the magnetic card (studioMagnet.ts): in the document body, over the window */
.gst-mscrim { position: fixed; z-index: 100001; border-radius: 10px; background: radial-gradient(ellipse at 50% 45%, rgba(10,10,10,.5), rgba(5,5,5,.82)); opacity: 0; pointer-events: none; transition: opacity .32s ease; }
.gst-mscrim.on { opacity: 1; }
.gst-mag { position: fixed; z-index: 100002; filter: drop-shadow(var(--sx, 0px) var(--sy, 26px) 36px rgba(0,0,0,.72)); will-change: transform; }
.gst-mag-card { position: absolute; inset: 0; transform-style: preserve-3d; will-change: transform; cursor: default; user-select: none; }
.gst-mag-face { position: absolute; inset: 0; border-radius: 8px; overflow: hidden; backface-visibility: hidden; -webkit-backface-visibility: hidden; background: #000; border: 1px solid rgba(255,255,255,.22); }
.gst-mag-face img { display: block; width: 100%; height: 100%; object-fit: cover; will-change: transform; pointer-events: none; }
.gst-mag-face.back { transform: rotateY(180deg); background: radial-gradient(circle at 50% 30%, #2e2e2e, #101010 70%); display: grid; place-items: center; text-align: center; padding: 8%; }
.gst-mag-info { display: flex; flex-direction: column; gap: 8px; color: #e4e4e4; font-size: 14px; line-height: 1.4; }
.gst-mag-info b { font-size: 19px; color: #fff; letter-spacing: .3px; }
.gst-mag-info span { opacity: .75; }
.gst-mag-glare { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(circle at var(--gx, 50%) var(--gy, 50%), rgba(255,255,255,.7), rgba(255,255,255,0) 58%); mix-blend-mode: soft-light; opacity: var(--go, 0); }
.gst-rip { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; mix-blend-mode: screen; image-rendering: pixelated; }
.gst-mag-x { position: fixed; z-index: 100003; width: 34px; height: 34px; border-radius: 50%; border: 1px solid rgba(255,255,255,.28); background: rgba(22,22,22,.94); color: #fff; display: grid; place-items: center; padding: 0; cursor: pointer; opacity: 0; pointer-events: none; transform: scale(.7); transition: opacity .2s, transform .3s cubic-bezier(.34,1.5,.64,1), background-color .15s; box-shadow: 0 8px 22px rgba(0,0,0,.6); }
.gst-mag-x.on { opacity: 1; pointer-events: auto; transform: none; }
.gst-mag-x:hover { background: #c33; transform: rotate(90deg) scale(1.06); }
.gst-mag-x svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
.gst-mag-sv:hover { background: var(--gpe-accent, #1a9fff); transform: scale(1.08); }
.gst-mag-sv.sv-on { background: var(--gpe-accent, #1a9fff); border-color: transparent; }
.gst-mag-sv svg { stroke-linejoin: round; }
.gst-mag-sv.sv-on svg { fill: currentColor; }
.gst-fly { position: fixed; z-index: 100000; object-fit: cover; border-radius: 4px; box-shadow: 0 10px 30px rgba(0,0,0,.6); pointer-events: none; transform-origin: 0 0; }
@media (prefers-reduced-motion: reduce) { .gpe-st, .gpe-st * { animation-duration: .01ms !important; transition-duration: .01ms !important; transition-delay: 0s !important; } }
`;

/** Hand-written additions to the generated mock-up stylesheet (studioV2Css.ts): the overlay layer, the widened right column, the stale-settings chip. */
export const STUDIO_V2_EXTRA = `
.gpe-st .gv2-col { height: 100%; display: flex; flex-direction: column; min-height: 0; }
.gpe-st .gv2-ov { position: absolute; inset: 0; z-index: 30; pointer-events: none; }
.gpe-st .gv2-ov > * { pointer-events: auto; }
.gpe-st .gv2 button { font-family: inherit; }
.gpe-st .gv2 .btn.dis { opacity: .4; pointer-events: none; }
.gpe-st .gv2 input::placeholder { color: rgba(255,255,255,.5) !important; opacity: 1 !important; transform: none !important; } /* another rule of Steam's hides placeholders (it fades them out): this one must win */
.gpe-st .gv2 input { font-family: inherit; }
.gpe-st .gv2 .btn.gen.dis { opacity: .45; }
.gpe-st .gv2 .rtabs .x { border: 0; padding: 0; cursor: pointer; }
.gpe-st .gv2 .rtabs span { white-space: nowrap; }
.gpe-st .gv2 .panel { overflow-x: hidden; }
.gpe-st .gst-stalechip { position: absolute; left: 50%; top: 112px; transform: translate(-50%, -14px); z-index: 5; background: #2a1608; border: 1px solid var(--gpe-accent); color: #f6c9a0; border-radius: 14px; padding: 5px 14px; font-size: 11.5px; opacity: 0; pointer-events: none; transition: opacity .3s, transform .4s cubic-bezier(.34,1.45,.64,1); white-space: nowrap; }
.gpe-st .gst-stalechip.on { opacity: 1; transform: translate(-50%, 0); }
/* one neutral surface for the popovers and floating controls (the mock-up's were blue-grey) */
.gpe-st .gv2 .sidepop { background: #1a1a1a; border-color: rgba(255,255,255,.16); }
.gpe-st .gv2 .sidepop .bd { color: #b5b5b5; }
.gpe-st .gv2 .fo-x, .gpe-st .gv2 .cfnav { background: rgba(22,22,22,.94); }
.gpe-st .gv2 .fo-scrim { background: radial-gradient(ellipse at 50% 45%, rgba(10,10,10,.8), rgba(5,5,5,.94)); }
/* Cover types: the group name over its count, every family tile the same size and filling the row */
.gpe-st .gv2 .grp .gn { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; }
.gpe-st .gv2 .grp .gn .gc { color: var(--mut); font-size: 10px; }
.gpe-st .gv2 .fth { display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; }
.gpe-st .gv2 .fth i { display: block; width: auto; height: auto; aspect-ratio: 2 / 3; }
/* "Any of these" / "Any style": a button under the cards, not a card */
.gpe-st .gv2 .fo-any { position: absolute; z-index: 45; transform: translate(-50%, 10px); display: flex; flex-direction: column; align-items: center; gap: 1px; min-width: 190px; padding: 8px 26px 9px; border-radius: 26px; border: 1px solid var(--line2); background: rgba(255,255,255,.07); color: #fff; font: inherit; cursor: pointer; opacity: 0; pointer-events: none; transition: opacity .3s, transform .4s var(--spring), border-color .2s, background-color .2s, box-shadow .2s; }
.gpe-st .gv2 .fo-any.on { opacity: 1; transform: translate(-50%, 0); pointer-events: auto; }
.gpe-st .gv2 .fo-any b { font-size: 13px; }
.gpe-st .gv2 .fo-any span { font-size: 10.5px; color: var(--mut); }
.gpe-st .gv2 .fo-any:hover, .gpe-st .gv2 .fo-any:focus-visible { border-color: var(--acc); background: color-mix(in srgb, var(--gpe-accent, #1a9fff) 20%, transparent); box-shadow: 0 0 22px color-mix(in srgb, var(--gpe-accent, #1a9fff) 30%, transparent); outline: none; }
.gpe-st .gv2 .fo-any.cur { border-color: var(--acc); box-shadow: 0 0 0 1px var(--acc); }
@media (prefers-reduced-motion: reduce) { .gpe-st .gv2 *, .gpe-st .gv2 *::before, .gpe-st .gv2 *::after { animation-duration: .01ms !important; animation-iteration-count: 1 !important; } }
`;
