/**
 * Styles of the art studio window (SteamGridDB browser + Stylizer). Everything lives under `.gpe-st`; classes are `gst-*`. Ported from the approved
 * mock-up (Docs/mockups/art-studio.html). Durations are multiplied by `--k` (1 normally; the mock-up's slow-motion switch is not in the plugin, but
 * the variable stays so a debug value can slow everything down: `document.documentElement.style.setProperty('--k', 5)`).
 */
export const STUDIO_CSS = `
.gpe-st { --st-line: rgba(255,255,255,.08); --st-line2: rgba(255,255,255,.16); --st-mut: rgba(255,255,255,.55); --st-ease: cubic-bezier(.22,1,.36,1); --k: 1; --morph: calc(960ms * var(--k)); --lw: 300px; --rw: 1154px; --pw: 300px; --bw: 1154px; --ow: 800px; position: relative; display: grid; grid-template-columns: var(--lw) var(--rw); gap: 12px; width: min(1760px, 100%); height: min(960px, 100%); min-height: 0; transition: grid-template-columns var(--morph) var(--st-ease); }
.gpe-st.noanim { transition: none; }
.gpe-st.busy { pointer-events: none; }
.gpe-st .gst-pane { position: relative; overflow: hidden; min-width: 0; min-height: 0; width: auto; height: 100%; }
.gpe-st .gst-layer { position: absolute; top: 0; bottom: 0; display: flex; flex-direction: column; opacity: 0; pointer-events: none; filter: blur(3px); transition: opacity calc(170ms*var(--k)) ease-out, filter calc(170ms*var(--k)) ease-out; }
.gpe-st[data-mode="browse"] .gst-lb, .gpe-st[data-mode="style"] .gst-ls, .gpe-st[data-mode="style"] .gst-lo { opacity: 1; pointer-events: auto; filter: none; transition-duration: calc(480ms*var(--k)); transition-delay: calc(375ms*var(--k)); }
.gpe-st .gst-lb { right: 0; width: var(--bw); }
.gpe-st .gst-ls { right: 0; width: 354px; }
.gpe-st .gst-lo { left: var(--pw); width: var(--ow); }
.gpe-st .gst-pcol { position: absolute; left: 0; top: 0; bottom: 0; width: var(--pw); display: flex; flex-direction: column; }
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
.gpe-art-chip.custom { }

/* header rows */
.gpe-st .gst-hd { display: flex; align-items: center; gap: 12px; padding: 0 14px; height: 56px; flex: none; }
.gpe-st .gst-brand { display: inline-flex; align-items: center; gap: 8px; font-weight: 700; letter-spacing: .3px; }
.gpe-st .gst-brand svg { color: var(--gpe-accent); width: 16px; height: 16px; }
.gpe-st .gst-back { display: inline-flex; align-items: center; gap: 4px; border: 0; background: none; color: var(--gpe-accent); font-size: 11.5px; padding: 2px; cursor: pointer; }
.gpe-st .gst-back:hover { text-decoration: underline; }
.gpe-st .gst-gap { flex: 1; }
.gpe-st .gst-search { position: relative; width: 250px; }
.gpe-st .gst-fbtn { position: relative; }
.gpe-st .gst-fbtn .gst-dot { position: absolute; top: 5px; right: 5px; width: 6px; height: 6px; border-radius: 50%; background: var(--gpe-accent); }
.gpe-st .gst-x { width: 32px; height: 32px; flex: none; border-radius: 8px; border: 1px solid transparent; background: rgba(255,255,255,.06); display: grid; place-items: center; cursor: pointer; transition: background-color .15s, border-color .15s, transform .12s; }
.gpe-st .gst-x svg { width: 14px; height: 14px; transition: transform .2s var(--st-ease); }
.gpe-st .gst-x:hover { background: rgba(255,255,255,.14); border-color: var(--st-line2); }
.gpe-st .gst-x:hover svg { transform: rotate(90deg); }
.gpe-st .gst-x:active { transform: scale(.94); }
.gpe-st .gst-x:focus-visible, .gpe-st .gst-chip:focus-visible, .gpe-st .gst-tab:focus-visible, .gpe-st .gst-tile:focus-visible { outline: 2px solid var(--gpe-accent); outline-offset: 2px; }
.gpe-st .gst-hd2 { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; height: 42px; padding: 0 14px; flex: none; border-bottom: 1px solid var(--st-line); border-top: 1px solid var(--st-line); }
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
.gpe-st .gst-item:hover .gst-ckc, .gpe-st .gst-item.ms .gst-ckc, .gpe-st .gst-ckc.on { opacity: 1; transform: none; }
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
.gpe-st .gst-status.ok { color: #8fe0a8; }
.gpe-st .gst-status.bad { color: #f09a96; }

/* popovers: they open over the pictures, nothing below moves */
.gpe-st .gst-pop { position: absolute; z-index: 20; background: #151b23; border: 1px solid var(--st-line2); border-radius: 8px; box-shadow: 0 14px 40px rgba(0,0,0,.65); opacity: 0; pointer-events: none; transform: translateY(-6px) scale(.985); transition: opacity calc(150ms*var(--k)) ease-out, transform calc(220ms*var(--k)) var(--st-ease); }
.gpe-st .gst-pop.on { opacity: 1; pointer-events: auto; transform: none; }
.gpe-st .gst-popS { top: 52px; width: 390px; padding: 4px; max-height: 430px; overflow: auto; transform-origin: top left; }
.gpe-st .gst-popF { top: 52px; right: 58px; width: 520px; padding: 12px 14px; transform-origin: top right; }
.gpe-st .gst-sr { display: flex; align-items: center; gap: 10px; padding: 6px 8px; border-radius: 5px; cursor: pointer; border: 0; background: none; width: 100%; text-align: left; }
.gpe-st .gst-sr:hover, .gpe-st .gst-sr.hi { background: color-mix(in srgb, var(--gpe-accent) 22%, transparent); }
.gpe-st .gst-sr .th { width: 26px; height: 39px; border-radius: 3px; background: #222; display: grid; place-items: center; font-weight: 700; font-size: 11px; flex: none; overflow: hidden; }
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
.gpe-st .gst-phead { height: 48px; display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 15px 14px 0; border-bottom: 1px solid var(--st-line); flex: none; white-space: nowrap; }
.gpe-st .gst-phead b { font-size: 14px; letter-spacing: .2px; max-width: 70%; overflow: hidden; text-overflow: ellipsis; }
.gpe-st .gst-phead span { font-size: 11px; color: var(--st-mut); overflow: hidden; text-overflow: ellipsis; }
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
.gpe-st .gst-shim { position: absolute; inset: 0; background: linear-gradient(110deg, rgba(20,26,32,.9) 30%, rgba(40,48,58,.9) 50%, rgba(20,26,32,.9) 70%); background-size: 200% 100%; animation: gst-sh 1.2s linear infinite; opacity: 0; transition: opacity .2s; pointer-events: none; display: grid; place-items: center; font-size: 10.5px; letter-spacing: 1.4px; color: #9aa; }
.gpe-st .gst-big.busy .gst-shim { opacity: 1; }
@keyframes gst-sh { to { background-position: -200% 0; } }
.gpe-st .gst-rec { display: inline-flex; align-items: center; gap: 6px; }
.gpe-st .gst-rec i { width: 7px; height: 7px; border-radius: 50%; background: #e33; animation: gst-blink 1s steps(2) infinite; }
@keyframes gst-blink { 50% { opacity: .1; } }
.gpe-st .gst-stamp { position: absolute; right: 8px; top: 8px; width: 30px; height: 30px; border-radius: 50%; background: #5ba32b; display: grid; place-items: center; transform: scale(0); transition: transform calc(400ms*var(--k)) cubic-bezier(.34,1.56,.64,1); }
.gpe-st .gst-stamp svg { width: 16px; height: 16px; stroke-width: 2.6; }
.gpe-st .gst-big.done .gst-stamp { transform: scale(1); }
/* the stack of selected pictures */
.gpe-st .gst-stack { position: absolute; inset: 0; pointer-events: none; opacity: 0; transition: opacity calc(240ms*var(--k)); }
.gpe-st .gst-big.multi .gst-stack { opacity: 1; }
.gpe-st .gst-big.multi { background: transparent; border-color: transparent; box-shadow: none; overflow: visible; }
.gpe-st .gst-big.multi > img, .gpe-st .gst-big.multi > video { opacity: 0; }
.gpe-st .gst-card { position: absolute; left: calc(50% - 61%/2 * 1); top: 14%; width: 61%; border-radius: 4px; overflow: hidden; box-shadow: 0 10px 26px rgba(0,0,0,.6); border: 1px solid var(--st-line2); background: #000; pointer-events: auto; cursor: pointer; transform: translate(var(--dx), var(--dy)) rotate(var(--r)); transform-origin: 50% 120%; transition: transform calc(380ms*var(--k)) var(--st-ease), opacity calc(240ms*var(--k)), box-shadow .2s; }
.gpe-st .gst-card.enter, .gpe-st .gst-card.gone { opacity: 0; transform: translate(var(--dx), calc(var(--dy) + 34px)) rotate(var(--r)) scale(.92); }
.gpe-st .gst-card.hot { transform: translate(var(--dx), calc(var(--dy) - 16px)) rotate(0deg) scale(1.05); box-shadow: 0 16px 34px rgba(0,0,0,.7); z-index: 50 !important; border-color: var(--gpe-accent); }
.gpe-st .gst-card::before { content: ''; display: block; padding-top: var(--ar, 150%); }
.gpe-st .gst-card img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.gpe-st .gst-card .gst-cx { position: absolute; right: 4px; top: 4px; width: 20px; height: 20px; border-radius: 50%; background: rgba(0,0,0,.75); display: none; place-items: center; border: 0; padding: 0; cursor: pointer; }
.gpe-st .gst-card.hot .gst-cx { display: grid; }
.gpe-st .gst-card .gst-cx:hover { background: #c33; }
.gpe-st .gst-card .gst-cx svg { width: 10px; height: 10px; }
.gpe-st .gst-stackn { position: absolute; right: 4px; bottom: 6px; min-width: 32px; height: 32px; padding: 0 9px; border-radius: 16px; background: var(--gpe-accent); display: none; place-items: center; font-weight: 700; font-variant-numeric: tabular-nums; z-index: 60; box-shadow: 0 4px 12px rgba(0,0,0,.5); pointer-events: none; }
.gpe-st .gst-stackn.on { display: grid; }
.gpe-st .gst-big.empty { border-style: dashed; }
.gpe-st .gst-blab { display: flex; justify-content: flex-end; font-size: 11px; color: var(--st-mut); height: 14px; margin: -6px 0 -2px; white-space: nowrap; }
.gpe-st .gst-lows { position: relative; flex: 1; min-height: 0; }
.gpe-st .gst-low { position: absolute; inset: 0; display: flex; flex-direction: column; gap: 10px; opacity: 0; pointer-events: none; filter: blur(3px); overflow: auto; transition: opacity calc(170ms*var(--k)), filter calc(170ms*var(--k)); }
.gpe-st[data-mode="browse"] .gst-low.b, .gpe-st[data-mode="style"] .gst-low.s { opacity: 1; pointer-events: auto; filter: none; transition-duration: calc(450ms*var(--k)); transition-delay: calc(360ms*var(--k)); }
.gpe-st .gst-meta { font-size: 12px; line-height: 1.45; }
.gpe-st .gst-frames { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: auto; }
.gpe-st .gst-frames .gpe-sgdb-fimg { max-height: none; }
.gpe-st .gst-echo { display: flex; flex-wrap: wrap; gap: 4px; }
.gpe-st .gst-trayh { display: flex; align-items: center; justify-content: space-between; margin-top: 2px; font-size: 11px; color: var(--st-mut); letter-spacing: .4px; }
.gpe-st .gst-trayh b { color: inherit; font-weight: 600; }
.gpe-st .gst-tray { display: grid; grid-template-columns: repeat(4, 56px); gap: 9px 12px; }
.gpe-st .gst-tb { position: relative; width: 56px; height: 84px; border-radius: 4px; overflow: hidden; border: 2px solid transparent; background: #000; cursor: pointer; padding: 0; transition: border-color .15s, transform .15s var(--st-ease); }
.gpe-st .gst-tb:hover { transform: translateY(-2px); }
.gpe-st .gst-tb.on { border-color: var(--gpe-accent); box-shadow: 0 0 0 1px var(--gpe-accent); }
.gpe-st .gst-tb img { width: 100%; height: 100%; object-fit: cover; }
.gpe-st .gst-tb .lb { position: absolute; left: 0; right: 0; bottom: 0; padding: 10px 3px 2px; font-size: 8.5px; line-height: 1.1; background: linear-gradient(transparent, rgba(0,0,0,.85)); text-align: left; }
.gpe-st .gst-tb .rm { position: absolute; right: 2px; top: 2px; width: 16px; height: 16px; border-radius: 50%; background: rgba(0,0,0,.75); display: none; place-items: center; }
.gpe-st .gst-tb:hover .rm { display: grid; }
.gpe-st .gst-tb .rm svg { width: 9px; height: 9px; }
.gpe-st .gst-tb.add { display: grid; place-items: center; border: 1px dashed var(--st-line2); background: rgba(255,255,255,.03); color: var(--st-mut); font-size: 9px; text-align: center; line-height: 1.2; }
.gpe-st .gst-tb.add:hover { border-color: var(--gpe-accent); color: inherit; }
.gpe-st .gst-tb.add svg { width: 16px; height: 16px; margin: 0 auto 3px; display: block; }

/* the workspace (generated covers) */
.gpe-st .gst-ohead { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; height: 48px; padding: 0 14px; border-bottom: 1px solid var(--st-line); flex: none; }
.gpe-st .gst-ohead .r { justify-self: end; display: flex; gap: 10px; align-items: center; font-size: 11px; color: var(--st-mut); font-variant-numeric: tabular-nums; }
.gpe-st .gst-eng { display: inline-flex; align-items: center; gap: 6px; }
.gpe-st .gst-eng i { width: 7px; height: 7px; border-radius: 50%; background: #c93; }
.gpe-st .gst-eng:empty { display: none; }
.gpe-st .gst-otool { display: flex; align-items: center; gap: 8px; padding: 0 14px; height: 48px; border-bottom: 1px solid var(--st-line); flex: none; }
.gpe-st .gst-otool .grp { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--st-mut); }
.gpe-st .gst-prog { height: 3px; background: rgba(255,255,255,.07); flex: none; }
.gpe-st .gst-prog i { display: block; height: 100%; width: 0; background: var(--gpe-accent); transition: width calc(200ms*var(--k)); }
.gpe-st .gst-ogrid { flex: 1; min-height: 0; overflow: auto; padding: 14px; display: grid; gap: 12px; align-content: start; grid-auto-rows: max-content; grid-template-columns: repeat(auto-fill, minmax(var(--cw, 144px), 1fr)); }
.gpe-st .gst-cv { position: relative; border-radius: 3px; background: #000; overflow: hidden; cursor: pointer; outline: 2px solid transparent; outline-offset: 1px; align-self: start; width: 100%; transition: outline-color .12s, transform .15s var(--st-ease), opacity calc(180ms*var(--k)), filter calc(180ms*var(--k)); }
.gpe-st .gst-cv::before, .gpe-st .gst-item::before { content: ''; display: block; padding-top: 150%; }
.gpe-st .gst-item::before { padding-top: var(--ar, 150%); }
.gpe-st .gst-cv:hover { transform: translateY(-3px); outline-color: var(--st-line2); }
.gpe-st .gst-cv.sel { outline-color: var(--gpe-accent); box-shadow: 0 0 0 1px var(--gpe-accent), 0 8px 22px rgba(0,0,0,.5); }
.gpe-st .gst-cv > img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.gpe-st .gst-cv.sk { background: linear-gradient(110deg, #151b21 30%, #222a33 50%, #151b21 70%); background-size: 200% 100%; animation: gst-sh 1.2s linear infinite; cursor: default; }
.gpe-st .gst-cv.sk:hover { transform: none; outline-color: transparent; }
.gpe-st .gst-cv.bad { cursor: default; background: rgba(120,30,30,.25); display: grid; place-items: center; }
.gpe-st .gst-cv.bad span { position: absolute; inset: 0; display: grid; place-items: center; text-align: center; padding: 8px; font-size: 11px; color: #f09a96; }
.gpe-st .gst-cv.out { opacity: 0; filter: blur(6px); transform: scale(.97); }
.gpe-st .gst-cv.dev { animation: gst-develop calc(560ms*var(--k)) var(--st-ease) both; animation-delay: calc(var(--i)*60ms*var(--k)); }
@keyframes gst-develop { 0% { filter: blur(9px) saturate(0) brightness(1.7); opacity: 0; transform: scale(.96); } 55% { opacity: 1; } 100% { filter: none; opacity: 1; transform: none; } }
.gpe-st .gst-scan { position: absolute; left: 0; right: 0; height: 14%; top: -16%; background: linear-gradient(transparent, rgba(255,255,255,.34), transparent); mix-blend-mode: screen; pointer-events: none; opacity: 0; }
.gpe-st .gst-cv.dev .gst-scan { animation: gst-scan calc(560ms*var(--k)) linear both; animation-delay: calc(var(--i)*60ms*var(--k)); }
@keyframes gst-scan { 0% { top: -16%; opacity: 1; } 100% { top: 106%; opacity: 0; } }
.gpe-st .gst-ck { position: absolute; right: 6px; top: 6px; width: 20px; height: 20px; border-radius: 50%; background: var(--gpe-accent); display: grid; place-items: center; transform: scale(0); transition: transform .25s cubic-bezier(.34,1.56,.64,1); }
.gpe-st .gst-cv.sel .gst-ck { transform: scale(1); }
.gpe-st .gst-ck svg { width: 12px; height: 12px; stroke-width: 2.4; }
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
.gpe-st .gst-note { font-size: 11.5px; color: #c9b5a6; background: rgba(223,96,12,.07); border: 1px dashed rgba(223,96,12,.45); border-radius: 6px; padding: 8px 11px; text-align: left; }
.gpe-st .gst-note b { color: #f0a060; }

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
.gpe-st .gst-rhead { display: flex; align-items: center; height: 56px; padding: 0 10px 0 4px; border-bottom: 1px solid var(--st-line); flex: none; }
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
.gst-fly { position: fixed; z-index: 100000; object-fit: cover; border-radius: 4px; box-shadow: 0 10px 30px rgba(0,0,0,.6); pointer-events: none; transform-origin: 0 0; }
@media (prefers-reduced-motion: reduce) { .gpe-st, .gpe-st * { animation-duration: .01ms !important; transition-duration: .01ms !important; transition-delay: 0s !important; } }
`;
