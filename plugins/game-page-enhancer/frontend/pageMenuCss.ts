/** Styles of the page menu (round 4A). One prefix: gm-. Injected once into the library window by pageMenu.tsx; the old gpe-* controls inside keep their own look. */
export const PAGE_MENU_CSS = `
.gm { position: relative; z-index: 12; margin: 4px 0 20px; border-radius: 8px; overflow: hidden; background: #131315; box-shadow: inset 0 0 0 1px rgba(255,255,255,.09); font-size: 14px; color: #e8eaed; }
.gm-tint { position: absolute; inset: 0 0 auto; height: 190px; background-size: cover; background-position: center 40%; opacity: .2; filter: blur(26px) saturate(1.3); mask: linear-gradient(#000, transparent); -webkit-mask: linear-gradient(#000, transparent); pointer-events: none; }
.gm-head { position: relative; display: flex; align-items: flex-end; gap: 0 14px; padding: 14px 18px 0; }
.gm-name { flex: 1 1 0; min-width: 0; align-self: center; padding-bottom: 12px; }
.gm-name h2 { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gm-cover { flex: none; margin-bottom: 12px; width: 36px; height: 54px; border-radius: 3px; overflow: hidden; background: #25262b; }
.gm-cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
.gm-head h2 { margin: 0; font-size: 18px; font-weight: 700; }
.gm-head p { display: flex; align-items: center; gap: 10px; margin: 3px 0 0; color: #9aa0a8; font-size: 13px; }
.gm-kind { display: inline-flex; align-items: center; gap: 6px; padding: 0; background: none; color: #9aa0a8; font-size: 13px; font-weight: 400; }
.gm-kind::before { content: ""; width: 14px; height: 10px; border-radius: 3px; background: currentColor; opacity: .7; }
.gm-kind.gog { color: #b07cf0; } .gm-kind.itch { color: #fa5c5c; } .gm-kind.epic { color: #d8dade; } .gm-kind.steam { color: #66c0f4; }
.gm-btn { flex: none; height: 36px; margin-bottom: 10px; padding: 0 14px; border: 0; border-radius: 6px; background: rgba(255,255,255,.08); box-shadow: inset 0 0 0 1px rgba(255,255,255,.08); color: #e8eaed; font: inherit; font-size: 13px; cursor: pointer; }
.gm-btn:hover { color: #fff; background: rgba(255,255,255,.15); }
/* real tabs, the same as in the settings window: the open one is part of the panel below and slides to the next */
.gm-tabs { position: relative; z-index: 1; display: flex; flex: none; gap: 5px; margin-bottom: -1px; }
.gm-tabs button { position: relative; z-index: 1; display: flex; align-items: center; gap: 9px; height: 46px; padding: 0 19px; border: 0; border-radius: 8px 8px 0 0; background: rgba(255,255,255,.055); box-shadow: inset 0 1px 0 rgba(255,255,255,.06); color: #a0a6ae; font: inherit; font-size: 15px; font-weight: 600; white-space: nowrap; cursor: pointer; transform-origin: 50% 100%; transition: color .15s, background-color .2s, scale .15s; }
.gm-tabs button:hover { color: #fff; background: rgba(255,255,255,.11); }
.gm-tabs button.on { color: #fff; background: none; box-shadow: none; }
.gm-tabs button.on .gm-i { color: var(--gpe-accent, #1a9fff); }
.gm-tabs button:focus-visible { outline: 2px solid var(--gpe-accent, #1a9fff); outline-offset: -3px; }
.gm-tb { position: absolute; left: 0; top: 0; bottom: 0; width: 0; box-sizing: border-box; border: 1px solid rgba(255,255,255,.13); border-bottom: 0; border-radius: 8px 8px 0 0; background: linear-gradient(color-mix(in srgb, var(--gpe-accent, #1a9fff) 15%, #17171a), #17171a 85%); box-shadow: inset 0 2px 0 var(--gpe-accent, #1a9fff); pointer-events: none; transform-origin: 0 0; }
.gm:is([data-w=m], [data-w=s], [data-w=xs]) .gm-tabs button { padding: 0 13px; gap: 7px; font-size: 14px; } .gm:is([data-w=m], [data-w=s], [data-w=xs]) .gm-head p span { display: none; }
.gm:is([data-w=s], [data-w=xs]) .gm-head { flex-wrap: wrap; } .gm:is([data-w=s], [data-w=xs]) .gm-tabs { order: 3; flex: 1 1 100%; }
.gm-body { position: relative; background: #17171a; border-top: 1px solid rgba(255,255,255,.13); }
.gm-i { width: 18px; height: 18px; transition: color .2s; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.gm-c { position: relative; padding: 16px 20px 20px; animation: gm-in .22s cubic-bezier(.16,1,.3,1); }
@keyframes gm-in { from { opacity: 0; translate: var(--dir, 0px) 0; } }
@keyframes gm-show { from { opacity: 0; } }
/* what takes the place of something else on a card */
.gm-edit, .gm-mt, .gm-ln.ed, .gm-locs { animation: gm-show .22s ease; }
@media (prefers-reduced-motion: reduce) { .gm *, .gm *::before, .gm *::after { animation-duration: 1ms !important; transition-duration: 1ms !important; } }
/* every button answers to the pointer; a rule of its own further down wins */
.gm :where(button) { transition: color .15s, background-color .15s, box-shadow .15s, opacity .15s, scale .15s; }
.gm button:active { scale: .97; }
.gm-grid { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr) minmax(0, 1fr); gap: 14px; align-items: start; }
.gm-grid.two { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
.gm[data-w=s] .gm-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } .gm[data-w=xs] .gm-grid { grid-template-columns: minmax(0, 1fr); }
.gm-card { min-width: 0; padding: 13px 14px 14px; border-radius: 7px; background: rgba(255,255,255,.028); box-shadow: inset 0 0 0 1px rgba(255,255,255,.07); }
.gm-card > h3 { margin: 0 0 10px; font-size: 14px; font-weight: 700; color: #e8eaed; display: flex; gap: 8px; align-items: center; min-height: 20px; }
.gm-ok { margin-left: auto; font-size: 13px; color: #5ba32b; font-weight: 400; display: inline-flex; gap: 6px; align-items: center; }
.gm-stack { display: grid; gap: 14px; }
.gm-mons { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 8px; margin-top: 8px; }
.gm-mon { display: grid; justify-items: center; gap: 6px; padding: 10px 6px 8px; border: 0; border-radius: 6px; background: rgba(255,255,255,.04); box-shadow: inset 0 0 0 1px rgba(255,255,255,.08); color: #9aa0a8; font: inherit; font-size: 12px; cursor: pointer; }
.gm-mon:hover { background: rgba(255,255,255,.08); color: #fff; }
.gm .gpe-input { width: 100% !important; }
.gm-mon.on { box-shadow: inset 0 0 0 2px var(--gpe-accent, #1a9fff) !important; color: #fff; }
.gm-scr { display: grid; place-items: center; width: 84px; height: 48px; border-radius: 3px; background: #0b0b0d; box-shadow: inset 0 0 0 2px #50545b; color: #9aa0a8; font-size: 13px; }
.gm-mon.on .gm-scr { box-shadow: inset 0 0 0 2px var(--gpe-accent, #1a9fff); }
.gm-arow { display: flex; gap: 14px; align-items: flex-start; }
.gm-arow figure { margin: 0; min-width: 0; }
.gm-fr { position: relative; border-radius: 5px; overflow: hidden; background: #0d0d0f; box-shadow: inset 0 0 0 1px rgba(255,255,255,.1); }
.gm-fr img { width: 100%; height: 100%; object-fit: cover; display: block; }
.gm-fr::after { content: ""; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset 0 0 0 1px rgba(255,255,255,.1); pointer-events: none; transition: box-shadow .15s; }
.gm-fr.go { cursor: pointer; }
.gm-fr:hover::after, .gm-fr:focus-within::after { box-shadow: inset 0 0 0 1px rgba(255,255,255,.32); }
.gm-fr:focus-visible { outline: 2px solid var(--gpe-accent, #1a9fff); outline-offset: 2px; }
.gm-fr.lo img { object-fit: contain; padding: 10%; box-sizing: border-box; }
.gm-fr.ic img { object-fit: contain; padding: 14%; box-sizing: border-box; }
.gm-none { position: absolute; inset: 0; display: grid; place-items: center; color: #6c7078; font-size: 12px; }
.gm-ov { position: absolute; inset: auto 0 0; display: flex; gap: 6px; justify-content: center; padding: 22px 6px 8px; background: linear-gradient(transparent, rgba(0,0,0,.8)); opacity: 0; transition: opacity .15s; }
.gm-fr:hover .gm-ov, .gm-fr:focus-within .gm-ov, .gm-fr:focus-visible .gm-ov { opacity: 1; }
.gm-b { height: 26px; padding: 0 10px; border: 0; border-radius: 4px; background: rgba(52,54,60,.92); box-shadow: inset 0 0 0 1px rgba(255,255,255,.14); color: #fff; font: inherit; font-size: 12px; white-space: nowrap; cursor: pointer; }
.gm-fr.nar .gm-ov { flex-direction: column; align-items: stretch; padding-inline: 10px; }
.gm-b:hover { background: rgba(88,91,99,.96); }
.gm-fr img { transition: scale .35s cubic-bezier(.16,1,.3,1), filter .2s; }
.gm-fr:hover img, .gm-fr:focus-within img { filter: brightness(1.06); }
.gm-fr.go:active img { scale: .985; }
.gm-ov .gm-b { translate: 0 6px; transition: translate .22s cubic-bezier(.16,1,.3,1), background-color .15s, scale .15s; }
.gm-fr:hover .gm-ov .gm-b, .gm-fr:focus-within .gm-ov .gm-b { translate: none; }
.gm-b:disabled { opacity: .5; cursor: default; }
.gm-arow figcaption { margin-top: 9px; text-align: center; overflow: hidden; font-size: 13px; font-weight: 600; color: #e8eaed; white-space: nowrap; text-overflow: ellipsis; }
.gm-st { font-size: 12px; color: #9aa0a8 !important; }
.gm-st.my { color: #d5d8dc !important; }
.gm-st.my::before { content: ""; display: inline-block; width: 6px; height: 6px; margin: 0 6px 1px 0; border-radius: 50%; background: var(--gpe-accent, #1a9fff); }
.gm-sum { margin-left: 6px; color: #9aa0a8; font-size: 12px; }
.gm-st.ok { color: #8fd48f !important; } .gm-st.bad { color: #e87d6d !important; }
.gm-ex { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px 8px; margin-top: 3px; }
.gm-lk { padding: 2px 8px; border: 0; border-radius: 4px; background: rgba(255,255,255,.08); box-shadow: inset 0 0 0 1px rgba(255,255,255,.07); color: #d5d8dc; font: inherit; font-size: 12px; cursor: pointer; }
.gm-lk:hover { color: #fff; background: rgba(255,255,255,.16); }
.gm-act { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 16px; }
.gm-sp { flex: 1; }
.gm-rep button, .gm-sw button { transition: filter .15s, background-color .15s; } .gm-rep:hover button, .gm-sw button:hover { filter: brightness(1.25); }
.gm-rep { display: flex; cursor: pointer; align-items: center; gap: 8px; color: #9aa0a8; font-size: 12px; }
.gm-mut { margin: 0 0 12px; color: #9aa0a8 !important; font-size: 13px; }
.gm-big { display: flex; align-items: baseline; gap: 8px; } .gm-big b { font-size: 26px; } .gm-big span { color: #9aa0a8; }
.gm-bar { height: 7px; margin: 10px 0 16px; border-radius: 4px; background: rgba(255,255,255,.1); overflow: hidden; } .gm-bar i { display: block; height: 100%; background: var(--gpe-accent, #1a9fff); border-radius: 4px; transform-origin: 0 0; animation: gm-fill .6s cubic-bezier(.16,1,.3,1); } @keyframes gm-fill { from { transform: scaleX(0); } }
.gm-btns { display: flex; gap: 8px; }
.gm-btn2 { height: 30px; padding: 0 13px; border: 0; border-radius: 5px; background: rgba(255,255,255,.1); color: #fff; font: inherit; font-size: 13px; cursor: pointer; } .gm-btn2:hover { background: rgba(255,255,255,.18); }
.gm-sw { display: flex; align-items: center; gap: 12px; padding: 9px 0; border-bottom: 1px solid rgba(255,255,255,.06); } .gm-sw:last-child { border: 0; }
.gm-sw > span { flex: 1; } .gm-sw small { color: #8b9098; font-size: 12px; }
.gm-rst { padding: 2px 8px; border: 0; border-radius: 4px; background: rgba(255,255,255,.08); box-shadow: inset 0 0 0 1px rgba(255,255,255,.07); color: #d5d8dc; font: inherit; font-size: 12px; cursor: pointer; } .gm-rst:hover { color: #fff; background: rgba(255,255,255,.16); }
.gm .gpe-toggle.on::before { content: "✓"; margin-right: 7px; }
.gm .gm-old .gpe-toggle { height: 30px; }
.gm-grid { align-items: stretch !important; }
.gm-c { display: grid; min-height: 292px; box-sizing: border-box; }
.gm-c > .gm-art { align-self: start; min-width: 0; }
.gm-c .gm-card { display: flex; flex-direction: column; } .gm-c .gm-card > .gm-btns { margin-top: auto; padding-top: 14px; }
.gm-btns { flex-wrap: wrap; align-items: center; } .gm-c > .gpe-emu-wrap { display: grid; gap: 14px; }
.gm-grid:has(> :nth-child(2):last-child) { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
.gm-old .gm-btns { margin-top: 14px; }
.gm-lead { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: -6px 0 12px; } .gm-lead p { margin: 0; }
.gm-achs { display: flex; gap: 6px; height: 44px; overflow: hidden; flex-wrap: wrap; } .gm-achs > span { border-radius: 4px; overflow: hidden; } .gm-achs img { width: 44px; height: 44px; object-fit: cover; display: block; }
.gm-head p span { color: #8b9098; }
.gm-mt { display: flex; gap: 16px; align-items: flex-start; } .gm-mt img { width: 232px; aspect-ratio: 460/215; object-fit: cover; border-radius: 4px; flex: none; background: #0d0d0f; } .gm-mt b { font-size: 14px; } .gm-mt .gm-mut { margin: 3px 0 10px; }
.gm-edit { display: grid; gap: 10px; } .gm-in { width: 100%; box-sizing: border-box; height: 32px; padding: 0 10px; border: 0; border-radius: 4px; background: rgba(0,0,0,.35); box-shadow: inset 0 0 0 1px rgba(255,255,255,.1); color: #e8eaed; font: inherit; font-size: 13px; } .gm-in { transition: box-shadow .15s; } .gm-in:hover { box-shadow: inset 0 0 0 1px rgba(255,255,255,.22); } .gm-in:focus { outline: none; box-shadow: inset 0 0 0 1px var(--gpe-accent, #1a9fff); }
.gm-ln { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; min-height: 44px; border-bottom: 1px solid rgba(255,255,255,.06); } .gm-ln:last-child { border: 0; }
.gm-lbl { min-width: 74px; white-space: nowrap; color: #9aa0a8; font-size: 13px; } .gm-ln > b { flex: 1; min-width: 0; font-weight: 600; overflow-wrap: anywhere; } .gm-ln.ed .gm-in { flex: 1; min-width: 120px; } .gm-msg { flex-basis: 100%; margin: 0 0 6px !important; }
.gm-btn2.sm { height: 26px; padding: 0 10px; font-size: 12px; } .gm-btn2.pri { background: var(--gpe-accent, #1a9fff); } .gm-btn2.pri:hover { background: color-mix(in srgb, var(--gpe-accent, #1a9fff) 85%, #fff); }
.gm-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; align-items: center; }
.gm-chip { height: 26px; padding: 0 10px; border: 0; border-radius: 4px; background: rgba(255,255,255,.07); color: #c3c7cd; font: inherit; font-size: 12px; cursor: pointer; } .gm-chip:hover { background: rgba(255,255,255,.13); color: #fff; } .gm-chip.on { background: color-mix(in srgb, var(--gpe-accent, #1a9fff) 25%, transparent); color: #fff; box-shadow: inset 0 0 0 1px var(--gpe-accent, #1a9fff); }
h3 .gm-no { margin-left: auto; color: #d0a64a; font-weight: 400; font-size: 12px; }
.gm-path { margin: 4px 0 2px; font-size: 13px; color: #dcdedf; overflow-wrap: anywhere; }
.gm-locs { margin-top: 10px; display: grid; gap: 4px; } .gm-loc { display: flex; justify-content: space-between; gap: 8px; height: 30px; align-items: center; padding: 0 10px; border: 0; border-radius: 4px; background: rgba(255,255,255,.05); color: inherit; font: inherit; font-size: 12px; cursor: pointer; } .gm-loc:hover { background: rgba(255,255,255,.1); } .gm-loc.on { box-shadow: inset 0 0 0 1px var(--gpe-accent, #1a9fff); } .gm-loc i { font-style: normal; color: #8b9098; }
.gm-mut .gpe-info { margin-left: 6px; }
.gm-seg { align-self: flex-start; display: inline-flex; gap: 2px; padding: 2px; border-radius: 5px; background: rgba(0,0,0,.35); margin: 6px 0; } .gm-seg { position: relative; } .gm-pill { position: absolute; left: 0; top: 2px; height: 28px; width: 0; border-radius: 4px; background: rgba(255,255,255,.14); pointer-events: none; transform-origin: 0 0; transition: opacity .2s; } .gm-pill.off { opacity: 0; } .gm-seg button { position: relative; height: 28px; padding: 0 12px; border: 0; border-radius: 4px; background: none; color: #c3c7cd; font: inherit; font-size: 12px; cursor: pointer; } .gm-seg button:hover, .gm-seg button.on { color: #fff; }
.gm-head p { color: #8b9098 !important; }
.gm .gpe-collapse-pad { padding: 0; }
`;
