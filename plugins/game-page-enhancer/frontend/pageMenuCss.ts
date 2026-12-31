/** Styles of the page menu (round 4A). One prefix: gm-. Injected once into the library window by pageMenu.tsx; the old gpe-* controls inside keep their own look. */
export const PAGE_MENU_CSS = `
.gm { position: relative; z-index: 12; margin: 4px 0 20px; border-radius: 8px; overflow: hidden; background: #131315; box-shadow: inset 0 0 0 1px rgba(255,255,255,.09); font-size: 14px; color: #e8eaed; }
.gm-tint { position: absolute; inset: 0 0 auto; height: 190px; background-size: cover; background-position: center 40%; opacity: .2; filter: blur(26px) saturate(1.3); mask: linear-gradient(#000, transparent); -webkit-mask: linear-gradient(#000, transparent); pointer-events: none; }
.gm-head { position: relative; display: flex; align-items: flex-end; gap: 0 14px; padding: 14px 18px 0; }
.gm-name { flex: 1 1 0; min-width: 0; align-self: center; padding-bottom: 12px; }
.gm-name h2 { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gm-cover { flex: none; margin-bottom: 12px; width: 36px; height: 54px; border-radius: 4px; overflow: hidden; background: #25262b; }
.gm-cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
.gm-head h2 { margin: 0; font-size: 18px; font-weight: 700; }
.gm-head p { display: flex; align-items: center; gap: 10px; margin: 3px 0 0; color: #9aa0a8; font-size: 13px; }
.gm-kind { display: inline-flex; flex: none; align-items: center; color: #9aa0a8; } .gm-kind svg { display: block; } .gm-kind .gl:not(.o) { fill: currentColor; }
.gm-btn { flex: none; height: 32px; margin-bottom: 10px; padding: 0 14px; font-size: 13px; cursor: pointer; look: button; }

/* real tabs, the same as in the settings window: the open one is part of the panel below and slides to the next */
.gm-tabs { position: relative; z-index: 1; display: flex; flex: none; gap: 5px; margin-bottom: -1px; }
.gm-tabs button { position: relative; z-index: 1; display: flex; align-items: center; gap: 9px; height: 46px; padding: 0 19px; border: 0; border-radius: 8px 8px 0 0; background: rgba(255,255,255,.055); box-shadow: inset 0 1px 0 rgba(255,255,255,.06); color: #a0a6ae; font: inherit; font-size: 16px; font-weight: 600; white-space: nowrap; cursor: pointer; transform-origin: 50% 100%; transition: color .15s, background-color .2s, scale .15s; }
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
.gm-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; align-items: start; }
.gm-grid.two { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
.gm[data-w=s] .gm-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } .gm[data-w=xs] .gm-grid { grid-template-columns: minmax(0, 1fr); } .gm[data-w=s] .gm-grid > :nth-child(3):last-child { grid-column: 1 / -1; }
.gm-card { min-width: 0; padding: 13px 14px 14px; border-radius: 8px; background: rgba(255,255,255,.028); box-shadow: inset 0 0 0 1px rgba(255,255,255,.07); }
.gm-card > h3 { margin: 0 0 10px; font-size: 14px; font-weight: 700; color: #e8eaed; display: flex; gap: 8px; align-items: center; min-height: 20px; }
.gm-ok { margin-left: auto; font-size: 13px; color: var(--gpe-good, #5ba32b); font-weight: 400; display: inline-flex; gap: 6px; align-items: center; }
.gm-stack { display: grid; gap: 14px; grid-template-rows: 1fr auto; min-width: 0; } .gm-stack > :only-child { grid-row: 1 / 3; } .gm-stack.gm-left { grid-template-rows: auto 1fr; }
/* choosing something takes the whole column: nothing below it moves */
.gm-stack:has(> [data-wide]) > :not([data-wide]) { display: none; } .gm-stack > [data-wide] { grid-row: 1 / 3; }
.gm-busy svg { animation: gm-turn .8s linear infinite; } @keyframes gm-turn { to { rotate: 1turn; } }
.gm-mons { display: grid; grid-template-columns: repeat(auto-fit, minmax(92px, 1fr)); gap: 8px; margin-top: 8px; }
.gm-mon { display: grid; justify-items: center; gap: 6px; padding: 10px 6px 8px; font-size: 12px; cursor: pointer; look: button; border-radius: 8px; }
.gm .gpe-input { width: 100% !important; height: 32px; font-size: 13px; look: field; } .gm .gpe-ph { color: var(--gpe-f-ink, inherit); opacity: .6; }
/* the older buttons that stand in the menu */
.gm .gpe-btn:not([class*="tone-"]) { height: 32px; font-size: 13px; letter-spacing: 0; look: button; } .gm .gpe-btn.primary:not([class*="tone-"]) { look: main; }
.gm-mon { min-width: 0; } .gm-one { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gm-mon.on { box-shadow: inset 0 0 0 2px var(--gpe-accent, #1a9fff) !important; color: #fff; }
.gm-scr { display: grid; place-items: center; width: 84px; height: 48px; border-radius: 4px; background: #0b0b0d; box-shadow: inset 0 0 0 2px #50545b; color: #9aa0a8; font-size: 13px; }
.gm-mon.on .gm-scr { box-shadow: inset 0 0 0 2px var(--gpe-accent, #1a9fff); }
.gm-arow { display: flex; gap: 14px; align-items: flex-start; }
.gm-arow figure { margin: 0; min-width: 0; }
.gm-fr { position: relative; border-radius: 6px; overflow: hidden; background: #0d0d0f; box-shadow: inset 0 0 0 1px rgba(255,255,255,.1); }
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
.gm-arow figure { container: gmart / inline-size; }
@container gmart (max-width: 140px) { .gm-fr .gm-ov { flex-direction: column; align-items: stretch; gap: 3px; padding: 8px 4px 4px; } .gm-ov .gm-b { height: 22px; padding: 0 2px; font-size: 11px; } }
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
.gm-st.new { padding: 1px 8px; border-radius: 8px; background: color-mix(in srgb, var(--gpe-accent, #1a9fff) 28%, transparent); color: #fff !important; }
.gm-sum { margin-left: 6px; color: #9aa0a8; font-size: 12px; }
.gm-st.ok { color: var(--gpe-good, #8fd48f) !important; } .gm-st.bad { color: var(--gpe-bad, #e87d6d) !important; }
.gm-ex { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px 8px; margin-top: 3px; }
.gm-lk { height: 26px; padding: 0 10px; font-size: 12px; white-space: nowrap; cursor: pointer; look: button; }
.gm-act { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 16px; }
.gm-sp { flex: 1; }
.gm-rep button, .gm-sw button { transition: filter .15s, background-color .15s; } .gm-rep:hover button, .gm-sw button:hover { filter: brightness(1.25); }
.gm-rep { display: flex; cursor: pointer; align-items: center; gap: 8px; color: #9aa0a8; font-size: 12px; }
.gm-mut { margin: 0 0 12px; color: #9aa0a8 !important; font-size: 13px; }
.gm-btns { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.gm-btn2 { height: 32px; padding: 0 14px; font-size: 13px; white-space: nowrap; cursor: pointer; look: button; } 
.gm-sw { display: flex; align-items: center; gap: 12px; padding: 9px 0; border-bottom: 1px solid rgba(255,255,255,.06); } .gm-sw:last-child { border: 0; }
.gm-sw > span { flex: 1; } .gm-sw small { color: #8b9098; font-size: 12px; }
.gm .gpe-toggle.on::before { content: "✓"; margin-right: 7px; }
.gm .gm-old .gpe-toggle { height: 30px; }
.gm-grid { align-items: stretch !important; }
.gm-c { display: grid; min-height: 352px; box-sizing: border-box; }
.gm-c > .gm-art { align-self: start; min-width: 0; }
.gm-c .gm-card { display: flex; flex-direction: column; } .gm-c .gm-card > .gm-btns { margin-top: auto; padding-top: 14px; }
.gm-c > .gpe-emu-wrap { display: grid; gap: 14px; }
.gm-grid:has(> :nth-child(2):last-child) { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
.gm-old .gm-btns { margin-top: 14px; }
.gm-lead { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: -6px 0 12px; } .gm-lead p { margin: 0; }
.gm-head p span { color: #8b9098; }
.gm-mt { display: grid; grid-template-columns: minmax(0, 176px) minmax(0, 1fr); grid-template-rows: 1fr auto; gap: 8px 14px; align-items: end; } .gm-mt > b { align-self: start; } .gm-mpic { grid-row: 1 / 3; width: 100%; aspect-ratio: 460/215; overflow: hidden; border-radius: 4px; background: #0d0d0f; } .gm-mpic img { display: block; width: 100%; height: 100%; object-fit: cover; } .gm-mt b { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; }
.gm-edit { display: grid; gap: 10px; } /* as many as the box holds: typing on narrows it down */ .gm-find .gpe-suggest-row:nth-child(n+4) { display: none; } [data-wide] .gm-find .gpe-suggest-row:nth-child(4), [data-wide] .gm-find .gpe-suggest-row:nth-child(5) { display: flex; } .gm-in { width: 100%; box-sizing: border-box; height: 32px; padding: 0 10px; font-size: 13px; look: field; }
.gm-ln { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; min-height: 44px; border-bottom: 1px solid rgba(255,255,255,.06); } .gm-ln:last-child { border: 0; }
.gm-lbl { min-width: 74px; white-space: nowrap; color: #9aa0a8; font-size: 13px; } .gm-ln > b { flex: 1; min-width: 0; font-weight: 600; overflow-wrap: anywhere; } .gm-ln.ed .gm-in { flex: 1; min-width: 120px; } .gm-msg { flex-basis: 100%; margin: 0 0 6px !important; }
.gm-btn2.sm { height: 26px; padding: 0 10px; font-size: 12px; } .gm-btn2.pri { look: main; } 
.gm-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; align-items: center; }
.gm-links { display: grid; grid-template-columns: repeat(auto-fill, minmax(138px, 1fr)); gap: 8px; } .gm-links .gm-chip { height: 32px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; transition: background-color .15s, color .15s, box-shadow .15s; }
.gm-grid.gm-side { grid-template-columns: 310px minmax(0, 1fr) !important; } .gm[data-w=xs] .gm-grid.gm-side { grid-template-columns: minmax(0, 1fr) !important; }
.gm-tris { display: grid; gap: 4px; }
.gm-tri { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 34px; } .gm-tri > span:first-child { min-width: 0; font-size: 13px; color: #e8eaed; }
.gm-tri > [role] { position: relative; display: flex; flex: none; padding: 3px; border-radius: 8px; background: rgba(0,0,0,.32); box-shadow: inset 0 0 0 1px rgba(255,255,255,.07), inset 0 1px 3px rgba(0,0,0,.35); }
.gm-tri i { --c: #9aa1ab; position: absolute; left: 0; top: 3px; box-sizing: border-box; width: 0; height: 26px; border-radius: 6px; transform-origin: 0 0; pointer-events: none; look: chosen; transition: box-shadow .28s, background-color .28s, opacity .2s; }
.gm-tri i[data-k=on] { --c: #3fc46a; } .gm-tri i[data-k=off] { --c: #f0524a; } .gm-tri i.off { opacity: 0; }
.gm-card > h3 { min-height: 26px; } .gm-end { display: inline-flex; align-items: center; gap: 5px; margin-left: auto; } .gm-end.gm-end { height: 26px; padding: 0 10px; font-size: 12px; } .gm-ico.gm-ico { width: 28px; padding: 0; justify-content: center; } .gm-next.gm-next { margin-left: 0; }
.gm-tri button { --c: #aab0b8; position: relative; display: grid; place-items: center; width: 34px; height: 26px; padding: 0; border: 0; border-radius: 6px; background: none; color: color-mix(in srgb, var(--c) 48%, transparent); cursor: pointer; transition: color .2s, background-color .15s; } .gm-tri button svg { transition: scale .3s cubic-bezier(.34,1.45,.64,1); }
.gm-tri button[data-k=on] { --c: #5fd07a; } .gm-tri button[data-k=off] { --c: #ff6b61; }
.gm-tri button:not(.on):hover { color: var(--c); background: rgba(255,255,255,.07); } .gm-tri button:hover svg { scale: 1.12; } .gm-tri button:active svg { scale: .82; } .gm-tri button.on {/* keep */ color: #fff; }
.gm-tri button:focus-visible { outline: 2px solid var(--gpe-accent, #1a9fff); outline-offset: 1px; }
.gm-chip { height: 26px; padding: 0 10px; font-size: 12px; cursor: pointer; look: button; } .gm-chip.on { look: chosen; } .gm-chip.none { opacity: .45; cursor: default; }
h3 .gm-no { margin-left: auto; color: var(--gpe-warn, #d0a64a); font-weight: 400; font-size: 12px; }
.gm-path { margin: 4px 0 2px; font-size: 13px; color: #dcdedf; overflow-wrap: anywhere; }
.gm-locs { margin-top: 10px; display: grid; gap: 4px; } .gm-loc { display: flex; justify-content: space-between; gap: 8px; height: 32px; align-items: center; padding: 0 10px; font-size: 12px; cursor: pointer; look: button; } .gm-loc.on { look: chosen; } .gm-loc i { font-style: normal; color: #8b9098; }
.gm-dot { display: flex; align-items: center; gap: 6px; }
.gm-seg { align-self: flex-start; display: inline-flex; gap: 2px; padding: 2px; border-radius: 6px; background: rgba(0,0,0,.35); margin: 6px 0; } .gm-seg { position: relative; } .gm-pill { position: absolute; left: 0; top: 2px; height: 28px; width: 0; border-radius: 4px; pointer-events: none; transform-origin: 0 0; transition: opacity .2s; look: chosen; } .gm-pill.off { opacity: 0; } .gm-seg button { position: relative; height: 28px; padding: 0 12px; border: 0; border-radius: 4px; background: none; color: #c3c7cd; font: inherit; font-size: 12px; cursor: pointer; } .gm-seg button:hover { color: #fff; } .gm-seg button.on { color: var(--gpe-ink, #fff); }
.gm-head p { color: #8b9098 !important; }
.gm .gpe-collapse-pad { padding: 0; }
`;
