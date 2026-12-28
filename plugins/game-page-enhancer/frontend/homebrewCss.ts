/** Styles of the "Plugins & themes" window (homebrewWindow.tsx). Movement: 340 ms, one curve, the same for the cards, the list and the details. */
export const HOMEBREW_CSS = `
.hb-host { --acc: var(--gpe-accent, #df600c); --bg: #121214; --side: #0e0e10; --card: #1a1a1e; --line: rgba(255,255,255,.07); --line2: rgba(255,255,255,.13); --tx: #e8eaed; --mut: #a0a6ae; --dim: #868c95; --ok: #7fc45a; --move: 340ms cubic-bezier(.2,0,0,1);
	position: fixed; inset: 0; display: grid; place-items: center; font: 13px/1.4 "Motiva Sans", "Segoe UI", Arial, sans-serif; color: var(--tx); -webkit-font-smoothing: antialiased; background: rgba(6,6,8,.62); backdrop-filter: blur(5px); animation: hb-fade 200ms ease backwards; }
.hb-host *, .hb-host *::before, .hb-host *::after { box-sizing: border-box; }
.hb-host.leaving { opacity: 0; transition: opacity 180ms ease; pointer-events: none; }
.hb-host.leaving .hb-w { scale: .985; transition: scale 180ms ease-in; }
@keyframes hb-fade { from { opacity: 0; } }
@keyframes hb-up { from { opacity: 0; translate: 0 10px; } }
.hb-host button, .hb-host input { font: inherit; color: inherit; margin: 0; }
.hb-host button { cursor: pointer; }
.hb-host button:disabled { cursor: default; }
.hb-host :focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
.hb-host i, .hb-host em { font-style: normal; }
.hb-w { width: min(1760px, 93vw); height: min(1120px, 91vh); display: flex; flex-direction: column; background: var(--bg); border-radius: var(--gpe-win-r, 8px); overflow: hidden; box-shadow: 0 0 0 1px var(--line2), 0 30px 90px rgba(0,0,0,.7); animation: hb-up 260ms cubic-bezier(.2,0,0,1) backwards; }
.hb-ic { width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }

.hb-w > header { display: flex; align-items: center; gap: 14px; padding: 18px 20px 0; background: none; }
.hb-w h1 { flex: 1; min-width: 0; margin: 0; font-size: 18px; font-weight: 600; color: var(--tx); text-transform: none; letter-spacing: 0; }
.hb-w h1 small { display: block; margin-top: 1px; font-size: 13px; font-weight: 400; color: var(--mut); }
.hb-find { display: flex; align-items: center; gap: 8px; width: 250px; height: 34px; padding: 0 11px; border-radius: 8px; background: rgba(255,255,255,.05); box-shadow: 0 0 0 1px var(--line); color: var(--mut); transition: box-shadow 150ms ease-out, opacity 200ms ease-out; }
.hb-find:focus-within { box-shadow: 0 0 0 1px var(--acc); }
.hb-find.off { opacity: 0; pointer-events: none; }
.hb-find input { flex: 1; min-width: 0; height: 100%; padding: 0; border: 0; outline: 0 !important; background: none; color: var(--tx); }
.hb-host .hb-find input::placeholder { color: var(--dim) !important; opacity: 1 !important; }
.hb-x { flex: none; width: 34px; height: 34px; display: grid; place-items: center; border: 0; border-radius: 8px; background: none; transition: background-color 120ms ease-out; }
.hb-x:hover { background: rgba(255,255,255,.08); }

.hb-tabs { position: relative; display: flex; gap: 4px; padding: 14px 20px 0; border-bottom: 1px solid var(--line2); }
.hb-tabs button { position: relative; height: 38px; padding: 0 18px; border: 0; border-radius: 8px 8px 0 0; background: rgba(255,255,255,.03); color: var(--mut); font-weight: 500; transition: background-color 200ms ease-out, color 200ms ease-out; }
.hb-tabs button:hover { color: var(--tx); background: rgba(255,255,255,.06); }
.hb-tabs button { z-index: 1; } .hb-tabs button.on { color: var(--tx); background: none; }
.hb-tabs button > i { display: inline-block; min-width: 16px; margin-left: 6px; font-weight: 400; color: var(--dim); font-variant-numeric: tabular-nums; }
.hb-mark { position: absolute; left: 0; top: 14px; bottom: -1px; width: 0; box-sizing: border-box; border: 1px solid var(--line2); border-bottom: 0; border-radius: 8px 8px 0 0; background: linear-gradient(color-mix(in srgb, var(--acc) 15%, var(--bg)), var(--bg) 85%); box-shadow: inset 0 2px 0 var(--acc); pointer-events: none; transform-origin: 0 0; } .hb-mark.off { opacity: 0; }
.hb-dot { position: absolute; right: 8px; top: 9px; width: 8px; height: 8px; border-radius: 50%; background: var(--acc); box-shadow: 0 0 8px color-mix(in srgb, var(--acc) 70%, transparent); scale: 0; opacity: 0; transition: scale 300ms cubic-bezier(.3,1.5,.5,1), opacity 160ms ease-out; }
.hb-dot.in { scale: 1; opacity: 1; }

.hb-bar { display: flex; align-items: center; gap: 6px; height: 56px; flex: none; padding: 0 20px; overflow: hidden; }
.hb-host .hb-chip { flex: none; height: 30px; border: 0; border-radius: 8px; padding: 0 11px; background: rgba(255,255,255,.05); color: var(--mut); white-space: nowrap; transition: background-color 150ms ease-out, color 150ms ease-out, scale 120ms ease-out; }
.hb-host .hb-chip:hover { color: var(--tx); background: rgba(255,255,255,.1); }
.hb-host .hb-chip:active { scale: .96; }
.hb-host .hb-chip.on { color: #fff; background: color-mix(in srgb, var(--acc) 38%, transparent); }
.hb-host .hb-chip.danger { color: #fff; background: #a32a2a; }
.hb-gap { width: 1px; height: 18px; margin: 0 6px; background: var(--line2); }
.hb-host .hb-chip i { font-style: normal; font-weight: 400; opacity: .6; margin-left: 3px; font-variant-numeric: tabular-nums; }
/* too narrow for all of them: whole ones drop out, none is cut in half */
.hb-tags { display: flex; flex-wrap: wrap; gap: 6px; height: 30px; overflow: hidden; flex: 0 1 auto; min-width: 0; }
.hb-gap { flex: none; }
.hb-sp { flex: 1; }
.hb-dim { color: var(--dim); font-variant-numeric: tabular-nums; }

.hb-w main { position: relative; flex: 1; min-height: 0; overflow: hidden; }
.hb-list { position: absolute; inset: 0 auto 0 0; overflow: hidden auto; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.2) transparent; transition: width var(--move); }
.hb-c { position: absolute; left: 0; top: 0; display: flex; gap: 12px; padding: 13px; border-radius: 8px; background: var(--card); box-shadow: 0 0 0 1px var(--line); overflow: hidden; cursor: pointer; contain: layout paint style; transition: background-color 150ms ease-out, box-shadow 200ms ease-out; }
.hb-c:hover { background: #202025; box-shadow: 0 0 0 1px var(--line2); }
.hb-c.sel { z-index: 2; background: #202025; box-shadow: inset 0 0 0 2px var(--acc); }
.hb-c.sel::after { content: ""; position: absolute; inset: 0; border-radius: 8px; box-shadow: inset 0 0 0 2px var(--acc); pointer-events: none; }
.hb-c.pic { flex-direction: column; gap: 0; padding: 0; }
.hb-pic { position: relative; flex: none; width: 44px; height: 44px; display: grid; place-items: center; border-radius: 8px; overflow: hidden; background: #26262b; color: #55555e; }
.hb-c.pic .hb-pic { width: 100%; border-radius: 0; transition: height var(--move); }
.hb-pic img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: 0; transition: opacity 260ms ease-out, scale 400ms cubic-bezier(.2,0,0,1); }
.hb-pic img.in, .hb-big img.in { opacity: 1; }
.hb-c.pic:hover .hb-pic img { scale: 1.03; }
.hb-bd { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.hb-c.pic .hb-bd { padding: 10px 12px 12px; }
.hb-host .hb-n { display: block; width: 100%; padding: 0; border: 0; background: none; text-align: left; font-size: 14px; font-weight: 600; line-height: 19px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hb-by { font-size: 12px; line-height: 17px; color: var(--dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hb-ds { height: 36px; margin-top: 4px; line-height: 18px; color: var(--mut); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; transition: height var(--move), margin var(--move), opacity 200ms ease-out; }
.hb-c.side .hb-ds { height: 0; margin: 0; opacity: 0; }
.hb-ft { display: flex; align-items: center; gap: 8px; margin-top: auto; height: 30px; }
.hb-ft > span:first-child { flex: 1; min-width: 0; font-size: 12px; color: var(--dim); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hb-host .hb-b { position: relative; flex: none; display: inline-grid; place-items: center; min-width: 82px; height: 30px; padding: 0 13px; border: 0; border-radius: 8px; background: rgba(255,255,255,.09); font-weight: 500; white-space: nowrap; overflow: hidden; transition: background-color 150ms ease-out, scale 120ms ease-out; }
.hb-host .hb-b:hover { background: rgba(255,255,255,.16); }
.hb-host .hb-b:active { scale: .96; }
.hb-host .hb-b.pri { background: var(--acc); color: var(--gpe-accent-ink, #fff); }
.hb-host .hb-b.pri:hover { background: color-mix(in srgb, var(--acc) 86%, #fff); }
.hb-host .hb-b:disabled:not(.run, .ok) { opacity: .45; }
.hb-host .hb-b.ok { background: none; color: var(--ok); scale: 1; }
.hb-host .hb-b.can > span { grid-area: 1 / 1; transition: opacity .15s; }
.hb-host .hb-b.can > span:last-child { opacity: 0; color: var(--tx); }
.hb-host .hb-b.can:is(:hover, :focus-visible) { background: rgba(255,255,255,.1); }
.hb-host .hb-b.can:is(:hover, :focus-visible) > span:first-child { opacity: 0; }
.hb-host .hb-b.can:is(:hover, :focus-visible) > span:last-child { opacity: 1; }
.hb-host .hb-b.big { min-width: 108px; height: 36px; }
.hb-host .hb-b.run { background: rgba(255,255,255,.09); scale: 1; cursor: default; font-variant-numeric: tabular-nums; }
.hb-b.run::before { content: ""; position: absolute; inset: 0; background: color-mix(in srgb, var(--acc) 60%, transparent); transform: translateX(calc(var(--p) - 100%)); transition: transform 300ms ease-out; }
.hb-b.run.wait::before { transform: none; animation: hb-wait 1.1s ease-in-out infinite alternate; }
@keyframes hb-wait { from { opacity: .25; } to { opacity: .8; } }
.hb-b.run > span { position: relative; }

.hb-w aside { position: absolute; inset: 0 0 0 ${318}px; display: flex; background: var(--side); border-left: 1px solid var(--line); opacity: 0; transform: translateX(100%); visibility: hidden; transition: transform var(--move), opacity 260ms ease-out, visibility 0s 340ms; }
.hb-w aside.in { opacity: 1; transform: none; visibility: visible; transition: transform var(--move), opacity 200ms ease-out, visibility 0s; }
.hb-dt { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.hb-dh { display: flex; align-items: center; gap: 12px; height: 66px; flex: none; padding: 0 18px; border-bottom: 1px solid var(--line); }
.hb-dh > div { flex: 1; min-width: 0; }
.hb-dh b { display: block; font-size: 18px; font-weight: 600; line-height: 22px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hb-dh > div > span { display: block; font-size: 12px; color: var(--dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hb-dh em { color: var(--gpe-bad, #ff9a8a); }
.hb-dh > div, .hb-db > * { animation: hb-up 300ms cubic-bezier(.2,0,0,1) backwards; }
.hb-db > *:nth-child(2) { animation-delay: 40ms; }
.hb-db > *:nth-child(3) { animation-delay: 80ms; }
.hb-db > *:nth-child(n+4) { animation-delay: 120ms; }
.hb-db { flex: 1; min-height: 0; overflow: hidden auto; padding: 16px 18px 24px; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.2) transparent; }
.hb-big { height: clamp(220px, 40vh, 460px); margin-bottom: 14px; border-radius: 8px; overflow: hidden; background: #1c1c20; }
.hb-db > * { max-width: 1000px; margin-inline: auto; }
.hb-big img { width: 100%; height: 100%; object-fit: cover; display: block; border-radius: 8px; outline: 1px solid rgba(255,255,255,.1); outline-offset: -1px; opacity: 0; transition: opacity 300ms ease-out; }
.hb-facts { display: grid; grid-template-columns: repeat(4, 1fr); gap: 1px; margin-bottom: 14px; border-radius: 8px; overflow: hidden; background: var(--line); }
.hb-facts div { min-width: 0; padding: 9px 12px; background: var(--card); }
.hb-facts span { display: block; font-size: 12px; color: var(--dim); }
.hb-facts b { display: block; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hb-lk { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 14px; }
.hb-md { color: #c9cdd3; line-height: 1.55; overflow-wrap: anywhere; user-select: text; }
.hb-md h2, .hb-md h3 { margin: 18px 0 6px; font-size: 16px; font-weight: 600; color: var(--tx); text-transform: none; letter-spacing: 0; }
.hb-md h3 { font-size: 14px; }
.hb-md > :first-child { margin-top: 0; }
.hb-md p { margin: 8px 0; }
.hb-md ul, .hb-md ol { margin: 6px 0; padding-left: 20px; }
.hb-md li { margin: 3px 0; }
.hb-md img { max-width: 100%; max-height: 420px; border-radius: 8px; vertical-align: middle; }
.hb-md code { padding: 1px 5px; border-radius: 4px; background: rgba(255,255,255,.08); font-size: 12px; }
.hb-md pre { margin: 8px 0; padding: 10px 12px; border-radius: 8px; background: rgba(255,255,255,.05); font: 12px/1.5 Consolas, monospace; white-space: pre-wrap; }
.hb-md a { color: color-mix(in srgb, var(--acc) 55%, #fff); cursor: pointer; text-decoration: none; }
.hb-md a:hover { text-decoration: underline; }
.hb-md table { width: 100%; margin: 8px 0; border-collapse: collapse; }
.hb-md th, .hb-md td { padding: 6px 9px; text-align: left; border-bottom: 1px solid var(--line); vertical-align: top; }
.hb-md th { color: var(--tx); font-weight: 600; }
.hb-sk i { display: block; height: 11px; margin: 12px 0; border-radius: 99px; background: rgba(255,255,255,.07); animation: hb-wait 900ms ease-in-out infinite alternate; }
.hb-sk i:nth-child(1) { width: 38%; height: 15px; } .hb-sk i:nth-child(3) { width: 88%; } .hb-sk i:nth-child(4) { width: 64%; }

.hb-none { display: grid; justify-items: center; gap: 14px; padding: 90px 0; color: var(--dim); }
.hb-gh { width: min(620px, 100% - 40px); margin: 40px auto 0; text-align: center; animation: hb-up 260ms cubic-bezier(.2,0,0,1) backwards; }
.hb-gh h2 { margin: 0; font-size: 18px; font-weight: 600; color: var(--tx); text-transform: none; letter-spacing: 0; }
.hb-gh p { margin: 6px 0; color: var(--mut); }
.hb-gh .hb-find { width: 100%; height: 44px; margin: 20px 0 0; padding-right: 7px; }
.hb-gh .hb-why { height: 38px; color: var(--gpe-bad, #ff9a8a); }
.hb-warn { display: flex; align-items: center; gap: 10px; padding: 11px 14px; border-radius: 8px; background: rgba(240,180,60,.09); color: var(--gpe-warn, #e9cf9a); text-align: left; }
@media (prefers-reduced-motion: reduce) { .hb-host *, .hb-host { animation: none !important; transition: none !important; } }
`;
