/**
 * The install window's colours, surfaces, font and button shape come from the running Steam skin: they are read from Steam's own elements
 * when the window opens (the page background, the text colour, a native DialogButton, the focus colour) and handed to the window as custom
 * properties. Nothing of ours is fixed except where the skin gives nothing at all.
 */
import { getSectionClasses } from './dom';

const clear = (c: string) => !c || c === 'transparent' || /rgba\(\s*0,\s*0,\s*0,\s*0\s*\)/.test(c);

/** How solid a colour is, 0 to 1. */
export const solid = (c: string): number => (/^rgba/.test(c) ? Number(c.match(/[\d.]+/g)?.[3] ?? 1) : 1);

/**
 * The skin's window surface: the largest element that covers (nearly) the whole window with a colour of its own. A see-through one is only a
 * tint over the page (some pages have one): a solid one goes first, and a tint is used without its transparency.
 */
function surface(doc: Document): string {
	const win = doc.defaultView;
	const need = (win?.innerWidth ?? 0) * (win?.innerHeight ?? 0) * 0.7;
	let best = '';
	let area = 0;
	let tint = '';
	for (const e of Array.from(doc.querySelectorAll('body *')).slice(0, 4000)) {
		const r = e.getBoundingClientRect();
		const a = r.width * r.height;
		if (a < need || a < area) continue;
		const c = getComputedStyle(e).backgroundColor;
		if (clear(c)) continue;
		if (solid(c) < 1) {
			tint ||= c;
			continue;
		}
		best = c;
		area = a;
	}
	return best || (tint && `rgb(${rgb(tint).join(', ')})`);
}

const rgb = (c: string): number[] => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
const lum = (c: string): number => {
	const [r, g, b] = rgb(c);
	return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
};

/** The text colour the skin gives its readable text: of the candidates, the one that stands out most from the surface. */
function readable(doc: Document, bg: string): string {
	const found = [getComputedStyle(doc.body).color, ...Array.from(doc.querySelectorAll('button, .DialogButton, h1, h2')).slice(0, 12).map((e) => getComputedStyle(e).color)].filter((c) => c && !clear(c));
	return found.sort((x, y) => Math.abs(lum(y) - lum(bg)) - Math.abs(lum(x) - lum(bg)))[0] ?? '';
}

export function themeVars(doc: Document): Record<string, string> {
	const v: Record<string, string> = {};
	const body = getComputedStyle(doc.body);
	const bg = surface(doc);
	if (bg) v['--gi-bg'] = bg;
	const fg = readable(doc, bg || 'rgb(18,18,18)');
	if (fg) v['--gi-fg'] = fg;
	if (body.fontFamily) v['--gi-font'] = body.fontFamily;
	try {
		const b = doc.createElement('button');
		b.className = getSectionClasses().Button;
		b.style.cssText = 'position:fixed;left:-999px;top:0;visibility:hidden';
		doc.body.appendChild(b);
		const cs = getComputedStyle(b);
		if (!clear(cs.backgroundColor)) v['--gi-btn'] = cs.backgroundColor;
		if (cs.color) v['--gi-btn-fg'] = cs.color;
		if (cs.borderRadius) v['--gi-radius'] = cs.borderRadius;
		if (cs.fontFamily) v['--gi-font'] = cs.fontFamily;
		b.style.background = 'var(--gpe-accent, #1a9fff)';
		v['--gi-acc-fg'] = lum(getComputedStyle(b).backgroundColor) > 150 ? '#14161a' : '#fff'; // text on the accent colour stays readable with a light accent too
		b.remove();
	} catch {
		/* the skin gives nothing: the fallbacks in the style sheet apply */
	}
	return v;
}

export const INSTALL_CSS = `
.gi { --gi-line: color-mix(in srgb, var(--gi-fg, #dcdedf) 14%, transparent); --gi-soft: color-mix(in srgb, var(--gi-fg, #dcdedf) 6%, transparent); --gi-mut: color-mix(in srgb, var(--gi-fg, #dcdedf) 62%, transparent);
	--gi-acc: var(--gpe-accent, #1a9fff);
	width: min(520px, 100%); max-height: calc(100vh - 48px); display: flex; flex-direction: column; box-sizing: border-box; border-radius: calc(var(--gi-radius, 3px) * 3); background: var(--gi-bg, #1b1c1f); color: var(--gi-fg, #dcdedf); font-family: var(--gi-font, inherit); font-size: 14px; text-align: left;
	box-shadow: 0 0 0 1px var(--gi-line), 0 30px 80px rgba(0,0,0,.55); overflow: hidden; }
.gi * { box-sizing: border-box; }
.gi-top { position: relative; margin: 0 24px; padding: 18px 40px 12px; border-bottom: 1px solid var(--gi-line); text-align: center; }
.gi-top h1 { margin: 0; font-size: 22px; line-height: 30px; font-weight: 700; color: var(--gi-acc); }
.gi-x { display: grid; place-items: center; width: 30px; height: 30px; padding: 0; border: 0; border-radius: var(--gi-radius, 3px); background: none; color: var(--gi-mut); font-size: 16px; cursor: pointer; transition: background .15s, color .15s; }
.gi-x:hover { background: var(--gi-soft); color: var(--gi-fg); }
.gi-top .gi-x { position: absolute; right: -8px; top: 18px; } .gi-top .gi-x svg { width: 22px; height: 22px; }
.gi-body { display: flex; flex-direction: column; gap: 14px; padding: 0 24px 4px; overflow-y: auto; min-height: 0; scrollbar-width: thin; scrollbar-color: var(--gi-line) transparent; }
.gi-g { display: flex; align-items: center; gap: 16px; padding: 12px 0; border-bottom: 1px solid var(--gi-line); }
.gi-art { position: relative; display: grid; place-items: center; width: 130px; height: 61px; flex: none; overflow: hidden; border-radius: var(--gi-radius, 3px); background: var(--gi-soft); }
.gi-art img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; outline: 1px solid rgba(255,255,255,.1); outline-offset: -1px; }
.gi-art em { font-style: normal; font-size: 22px; font-weight: 700; color: var(--gi-mut); }
.gi-g > div { flex: 1; min-width: 0; font-size: 17px; font-weight: 600; line-height: 1.25; overflow-wrap: anywhere; }
.gi-g small { display: block; margin-top: 2px; color: var(--gi-mut); font-weight: 400; font-size: 13px; }
.gi-g > b { color: var(--gi-mut); font-size: 13px; font-weight: 700; white-space: nowrap; font-variant-numeric: tabular-nums; }
.gi-g + * { margin-top: 2px; }
.gi-ln { padding: 0; border: 0; background: none; color: inherit; font: inherit; text-decoration: underline; text-underline-offset: 2px; cursor: pointer; } .gi-ln:hover { color: var(--gi-fg); }
.gi-h { position: relative; margin: 2px 0 -6px; min-height: 30px; font-size: 14px; font-weight: 700; display: flex; align-items: center; justify-content: center; }
.gi-h .gi-x { position: absolute; right: 0; top: 0; background: var(--gi-soft); } .gi-h .gi-x:hover { background: color-mix(in srgb, var(--gi-fg, #dcdedf) 14%, transparent); }
.gi-two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.gi-cks { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px 26px; padding: 2px 0; }
.gi-ck { display: inline-flex; align-items: center; gap: 10px; cursor: pointer; }
.gi-op { display: flex; align-items: flex-start; gap: 11px; padding: 11px 12px; border-radius: var(--gi-radius, 3px); background: var(--gi-soft); cursor: pointer; transition: background .15s; }
.gi-op:hover { background: color-mix(in srgb, var(--gi-fg, #dcdedf) 10%, transparent); }
.gi-op > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.gi-op small { color: var(--gi-mut); font-size: 13px; white-space: nowrap; }
.gi-op b { display: block; font-weight: 600; }
.gi-op em { display: block; font-style: normal; color: var(--gi-mut); font-size: 12.5px; line-height: 1.4; margin-top: 3px; }
.gi-op.mid { flex-direction: column; align-items: center; gap: 6px; padding: 14px 14px 15px; text-align: center; }
.gi-op.mid b { display: flex; align-items: center; justify-content: center; gap: 9px; font-size: 14px; }
.gi-op.mid em { margin: 0; text-wrap: balance; }
.gi-op:has(input:checked) { background: color-mix(in srgb, var(--gi-acc) 14%, transparent); box-shadow: inset 0 0 0 1px var(--gi-acc); }
/* a skin may style every checkbox and radio of Steam, also with !important: ours are pinned */
.gi input.gi-m { appearance: none !important; position: static !important; flex: none; display: grid !important; place-items: center; width: 20px !important; height: 20px !important; margin: 0 !important; border: 1px solid color-mix(in srgb, var(--gi-fg, #dcdedf) 34%, transparent) !important; border-radius: min(var(--gi-radius, 3px), 5px) !important; background: rgba(0,0,0,.28) !important; opacity: 1 !important; cursor: pointer; transition: background .15s, border-color .15s; }
.gi input.gi-m.radio { width: 18px !important; height: 18px !important; border-radius: 50% !important; }
.gi input.gi-m:hover { border-color: var(--gi-acc) !important; }
.gi input.gi-m:checked { background: var(--gi-acc) !important; border-color: var(--gi-acc) !important; }
.gi input.gi-m::before { content: none !important; }
.gi input.gi-m::after { content: "" !important; position: static !important; box-sizing: border-box; display: block !important; margin: 0 !important; opacity: 1 !important; scale: 0; transition: scale .16s cubic-bezier(.2,.9,.3,1.3); }
.gi input.gi-m.checkbox::after { width: 11px !important; height: 7px !important; border: solid var(--gi-acc-fg, #fff) !important; border-width: 0 0 2px 2px !important; border-radius: 0 !important; background: none !important; rotate: -45deg !important; translate: 0 -1px !important; transform: none !important; }
.gi input.gi-m.radio::after { width: 7px !important; height: 7px !important; border: 0 !important; border-radius: 50% !important; background: var(--gi-acc-fg, #fff) !important; }
.gi input.gi-m:checked::after { scale: 1; }
.gi label { color: var(--gi-fg, #dcdedf) !important; font-size: 14px; letter-spacing: 0; text-transform: none; }
.gi-dv + .gi-dv { margin-top: -9px; }
.gi-dv { position: relative; display: block; width: 100%; min-height: 48px; padding: 10px 14px; overflow: hidden; border: 0; border-radius: var(--gi-radius, 3px); background: var(--gi-soft); color: inherit; font: inherit; text-align: left; cursor: pointer; transition: background .16s; }
.gi-dv:disabled { opacity: .5; cursor: default; }
.gi-dv:hover:not(:disabled):not(.on) { background: color-mix(in srgb, var(--gi-fg, #dcdedf) 11%, transparent); }
.gi-dv.on { background: var(--gi-acc); color: var(--gi-acc-fg, #fff); }
.gi-dv > small { display: block; margin: 3px 0 0 26px; font-size: 12.5px; line-height: 1.35; color: var(--gi-mut); overflow-wrap: anywhere; } .gi-dv.on > small { color: inherit; opacity: .88; }
.gi-dv.oth { display: flex; align-items: center; justify-content: center; gap: 9px; color: var(--gi-mut); } .gi-dv.oth:hover { color: var(--gi-fg); }
.gi-dv > b { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
.gi-dv > b span, .gi-dv > b i { display: inline-flex; align-items: center; gap: 10px; } .gi-dv > b i { gap: 7px; }
.gi-dv > b i { font-style: normal; font-size: 13px; color: var(--gi-mut); white-space: nowrap; font-variant-numeric: tabular-nums; }
.gi-dv.on > b i { color: inherit; }
.gi-dv svg { flex: none; } .gi-dv svg.w { color: #ffc82c; }
.gi-bar { position: relative; display: block; height: 4px; margin: 8px 0 2px; border-radius: 2px; background: var(--gi-line); overflow: hidden; }
.gi-bar > i { position: absolute; inset: 0 auto 0 0; background: var(--gi-mut); }
.gi-bar > i + i, .gi-bar > i.me { background: var(--gi-acc); }
.gi-job { padding: 6px 0 2px; text-align: center; font-variant-numeric: tabular-nums; } .gi-job b { font-size: 15px; font-weight: 600; } .gi-job .gi-bar { height: 6px; margin: 12px 0 8px; border-radius: 3px; } .gi-job .gi-bar > i { transition: width .9s linear; } .gi-job small { color: var(--gi-mut); font-size: 13px; }
.gi-dv.on .gi-bar { background: color-mix(in srgb, currentColor 25%, transparent); } .gi-dv.on .gi-bar > i { background: color-mix(in srgb, currentColor 55%, transparent); } .gi-dv.on .gi-bar > i + i { background: currentColor; }
.gi-bar.bad > i + i { background: #ffc82c !important; }
.gi-warn { padding: 9px 14px; text-align: center; text-wrap: pretty; border-radius: var(--gi-radius, 3px); background: color-mix(in srgb, #e0a21f 18%, transparent); color: inherit; font-size: 13px; }
.gi-path { margin: -2px 0 0; color: var(--gi-mut); font-size: 12.5px; text-align: center; overflow-wrap: anywhere; }
.gi-dl { display: grid; grid-template-columns: max-content 1fr; gap: 10px 18px; margin: 2px 0 0; font-size: 14px; line-height: 1.45; } .gi-dl dt { color: var(--gi-mut); } .gi-dl dd { margin: 0; text-wrap: pretty; overflow-wrap: anywhere; } .gi-dl .path { font-size: 13px; line-height: 1.56; }
.gi-note { margin: 0; color: var(--gi-mut); font-size: 13px; line-height: 1.45; text-align: center; text-wrap: pretty; }
.gi-ft { display: flex; gap: 10px; justify-content: center; padding: 16px 24px 22px; } .gi-ft.in { padding: 6px 0 18px; }
.gi-ft .gi-b { flex: 0 1 calc(50% - 5px); }
.gi-b { height: 38px; padding: 0 18px; border: 0; border-radius: var(--gi-radius, 3px); background: var(--gi-btn, var(--gi-soft)); color: var(--gi-fg, inherit); font: inherit; font-size: 14px; cursor: pointer; transition: filter .15s, scale .1s; }
.gi-b:active:not(:disabled) { scale: .98; }
.gi-b:hover:not(:disabled) { filter: brightness(1.15); }
.gi-b:disabled { opacity: .45; cursor: default; }
.gi-b.pri { background: var(--gi-acc); color: var(--gi-acc-fg, #fff); font-weight: 600; }
.gi-b.sm { height: 28px; padding: 0 14px; font-size: 13px; }
.gi-spin { width: 30px; height: 30px; margin: 12px auto; border-radius: 50%; border: 3px solid var(--gi-line); border-top-color: var(--gi-acc); animation: gi-sp .9s linear infinite; }
@keyframes gi-sp { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .gi-spin { animation: none; } .gi * { transition: none !important; } }
@media (max-width: 520px) { .gi-two { grid-template-columns: 1fr; } }
.gi button:focus-visible, .gi input:focus-visible { outline: 2px solid var(--gi-acc); outline-offset: 2px; }
`;
