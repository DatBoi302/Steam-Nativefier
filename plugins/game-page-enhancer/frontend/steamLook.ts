/**
 * Steam's own button, main button and text field, exactly as the theme left them, handed on as custom properties. A style sheet of ours says
 * `look: button;`, `look: main;` or `look: field;` (LOOKS in themeColors.ts) and is painted like Steam's: fill, edge, corner, shadow, writing, and the
 * same again under the mouse. Size and spacing stay ours. No theme is known by name.
 *
 * Three things are put right, because a theme never thought of our places: writing that cannot be read on its fill, a button that cannot be seen on
 * its ground, and a main button that looks like every other one.
 */
import { breaks } from './diag/breaks';
import { steamClass, steamHash } from './steamSelectors';

type Rgb = [number, number, number];
/** One of Steam's elements: the words for the style sheet. */
type Dress = { fill: string; edge: [string, string, string]; corner: string; shadow: string; ink: string; weight: string; caps: string; font: string };
type Pair = { rest: Dress; over: Dress };
/** Steam's switch, measured: size, where the knob stands off and on, and what each part is painted with. `on` null: Steam's stock blue, so ours is the accent. */
type Switch = { w: number; h: number; r: string; off: string; on: string | null; line: string; kw: number; kh: number; kr: string; y: number; x: [number, number]; k: [string, string] };
/** Steam's scroll bar. The style sheets of ours leave it alone, so it is the theme's by itself; this only tells whether there is one to see. */
type Bar = { w: number; thumb: string };
/** Steam's context menu: what it is painted with, its corner, its writing. */
type Menu = { fill: string; corner: string; ink: string };
export type Worn = Record<'b' | 'm' | 'f', Pair> & { sw?: Switch | null; bar?: Bar; menu?: Menu | null; win?: number; page?: Page | null };
/** The page that is open in the list of Steam's own Settings window, and the colour of its icon. */
type Page = { on: Dress; icon: string };
export type Tools = { contrast: (a: Rgb, b: Rgb) => number };

/** Where Steam's three stand in the probe. */
const PLACES = { b: '.Secondary', m: '.Primary', f: '.DialogInput' } as const;
const KEYS = ['b', 'm', 'f'] as const;

// ---- colours: whatever the browser can paint, also oklch() and color-mix() ------------------------------------------------------------------

let dot: CanvasRenderingContext2D | null = null;
const seen = new Map<string, [number, number, number, number]>();
/** -> r, g, b (0-255) and a (0-1). */
export function pixel(c: string): [number, number, number, number] {
	let v = seen.get(c);
	if (!v) {
		dot ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!;
		dot.clearRect(0, 0, 1, 1);
		dot.fillStyle = '#000';
		dot.fillStyle = c;
		dot.fillRect(0, 0, 1, 1);
		const [r, g, b, a] = dot.getImageData(0, 0, 1, 1).data;
		if (seen.size > 400) seen.clear();
		seen.set(c, (v = [r, g, b, a / 255]));
	}
	return v;
}
const COLOURS = /(?:rgba?|oklch|oklab|lab|lch|hsla?|color)\((?:[^()]|\([^()]*\))*\)|#[0-9a-f]{3,8}\b/gi;
const over = (under: Rgb, [r, g, b, a]: number[]): Rgb => [r, g, b].map((n, i) => n * a + under[i] * (1 - a)) as Rgb;
/** What a `background` looks like on `under`: its colour, with the middle of its gradients on top. */
export function painted(fill: string, under: Rgb): Rgb {
	const all = (fill.match(COLOURS) ?? []).map(pixel);
	if (!all.length) return under;
	const base = over(under, all[all.length - 1]); // the colour is written last
	const stops = all.slice(0, -1).filter((x) => x[3] > 0.02);
	if (!stops.length) return base;
	const laid = stops.map((s) => over(base, s));
	return [0, 1, 2].map((i) => laid.reduce((n, c) => n + c[i], 0) / laid.length) as Rgb;
}

// ---- reading Steam's three ------------------------------------------------------------------------------------------------------------------

const split = (s: string): string[] => s.split(/,(?![^(]*\))/).map((x) => x.trim());
export function dress(s: CSSStyleDeclaration): Dress {
	// gradients carry colours with brackets of their own: cut only at commas outside all brackets
	const images: string[] = [];
	let depth = 0;
	let part = '';
	for (const c of s.backgroundImage) {
		if (c === '(') depth++;
		if (c === ')') depth--;
		if (c === ',' && !depth) (images.push(part.trim()), (part = ''));
		else part += c;
	}
	images.push(part.trim());
	const at = (list: string, i: number): string => ((l) => l[i % l.length])(split(list));
	const layers = images.filter((x) => x !== 'none').map((x, i) => `${x} ${at(s.backgroundPosition, i)} / ${at(s.backgroundSize, i)} ${at(s.backgroundRepeat, i)}, `);
	return {
		fill: `${layers.join('')}linear-gradient(${s.backgroundColor}, ${s.backgroundColor})`,
		edge: [s.borderWidth, s.borderStyle, s.borderColor],
		corner: s.borderRadius,
		shadow: s.boxShadow,
		ink: s.color,
		weight: s.fontWeight,
		caps: s.textTransform,
		font: s.fontFamily.replace(/[{};]/g, ''),
	};
}

/** The rules of a sheet that speak about the mouse being over a button or a field, for an element that has the class `gpe-hv` instead. */
const ABOUT = /button|input|Primary|Secondary|Focusable|_DialogLayout/i;
function overRules(rules: CSSRuleList, win: Window, out: string[], outside: (href: string) => string): void {
	for (const r of Array.from(rules) as any[]) {
		if (r.styleSheet !== undefined) {
			let inner: CSSRuleList | null = null;
			try {
				inner = r.styleSheet?.cssRules ?? null;
			} catch {
				/* another origin: asked for below */
			}
			if (inner) overRules(inner, win, out, outside);
			else if (r.href) out.push(outside(r.styleSheet?.href ?? r.href));
		} else if (r.selectorText) {
			if (r.selectorText.includes(':hover') && ABOUT.test(r.selectorText) && !/url\(/.test(r.style.cssText)) out.push(`${r.selectorText.replace(/:hover/g, '.gpe-hv')} { ${r.style.cssText} }`);
		} else if (r.cssRules && (!r.media || win.matchMedia(r.conditionText).matches)) overRules(r.cssRules, win, out, outside);
	}
}

const texts = new Map<string, string>(); // sheets of another origin (a theme's own files), by address: their rules about the mouse
const asked = new Set<string>();
const known = new WeakMap<CSSStyleSheet, { n: number; css: string }>();
async function fetchSheet(href: string, win: Window, depth = 0): Promise<string> {
	const out: string[] = [];
	const text = await (await win.fetch(href)).text();
	for (const m of text.matchAll(/@import\s+(?:url\()?\s*["']?([^"')\s;]+)/g)) if (depth < 4) out.push(await fetchSheet(new URL(m[1], href).href, win, depth + 1).catch(() => ''));
	const sheet = new (win as any).CSSStyleSheet() as CSSStyleSheet;
	sheet.replaceSync(text);
	overRules(sheet.cssRules, win, out, () => '');
	return out.join('\n');
}

/** All rules about the mouse, in the order Steam has them. What is not here yet is fetched, and `later` is called once it is. */
function mouseRules(doc: Document, later: () => void): string {
	const win = doc.defaultView!;
	const wanted: string[] = [];
	const outside = (href: string): string => {
		if (!texts.has(href) && !asked.has(href)) (asked.add(href), wanted.push(href));
		return texts.get(href) ?? '';
	};
	const out: string[] = [];
	for (const s of Array.from(doc.styleSheets)) {
		if (/^gpe-/.test((s.ownerNode as HTMLElement | null)?.id ?? '')) continue;
		let rules: CSSRuleList;
		try {
			rules = s.cssRules;
		} catch {
			if (s.href) out.push(outside(s.href));
			continue;
		}
		const had = known.get(s);
		if (had && had.n === rules.length) {
			out.push(had.css);
			continue;
		}
		const mine: string[] = [];
		const before = wanted.length;
		overRules(rules, win, mine, outside);
		// a sheet that waits for one of its imports is read again
		if (wanted.length === before) known.set(s, { n: rules.length, css: mine.join('\n') });
		out.push(mine.join('\n'));
	}
	if (wanted.length)
		void Promise.all(wanted.map((h) => fetchSheet(h, win).then((t) => texts.set(h, t), () => texts.set(h, '')))).then(() => later());
	return out.filter(Boolean).join('\n');
}

const T = (n: string): string => steamClass('toggle', n);
/** Steam's switch, off and on, for the box `readTheme` puts up. */
export const switchProbe = (): string => ['', ` ${T('On')}`].map((on) => `<div data-sw class="${T('Toggle')}${on}"><div class="${T('ToggleRail')}"></div><div class="${T('ToggleSwitch')}"></div></div>`).join('');

/** Null: the theme made something else of it (a tick box, a picture), or Steam's classes were not found: then ours keeps Steam's plain shape. */
function readSwitch(win: Window, box: HTMLElement): Switch | null {
	const [off, on] = [...box.querySelectorAll<HTMLElement>('[data-sw]')].map((e) => {
		const [rail, knob] = [...e.children] as HTMLElement[];
		const [a, r, k] = [e, rail, knob].map((x) => x.getBoundingClientRect());
		return { a, r, k, rail: win.getComputedStyle(rail), fill: win.getComputedStyle(rail, '::before'), knob: win.getComputedStyle(knob) };
	});
	if (!off || !on || breaks.ownswitch) return null;
	const { r, k } = off;
	if (r.width < 24 || r.width > 64 || r.height < 12 || r.height > 30 || k.width < 5 || k.height < 5 || k.width > r.width * 0.75 || k.height > r.height + 8) return null;
	const x: [number, number] = [k.left - r.left, on.k.left - on.r.left];
	const fill = (s: CSSStyleDeclaration): string => solid(dress(s).fill);
	const shows = (f: string): boolean => (f.match(COLOURS) ?? []).some((c) => pixel(c)[3] > 0.5);
	if (x[1] - x[0] < 6 || !shows(fill(off.knob))) return null;
	// what fills the rail when on: a piece that slides in (Steam), else the rail itself
	const lit = [on.fill.content !== 'none' && fill(on.fill), fill(on.rail) !== fill(off.rail) && fill(on.rail)].find((f) => f && shows(f)) || null;
	const edge = parseFloat(off.rail.borderTopWidth) || 0;
	return {
		w: r.width, h: r.height, r: off.rail.borderTopLeftRadius, off: fill(off.rail), on: lit && /^rgb\(26, 159, 255\)$/.test(lit) ? null : lit,
		line: edge ? `inset 0 0 0 ${edge}px ${off.rail.borderTopColor}` : 'none',
		kw: k.width, kh: k.height, kr: off.knob.borderTopLeftRadius, y: k.top - r.top, x, k: [fill(off.knob), fill(on.knob)],
	};
}

const M = (n: string): string => steamClass('ctxMenu', n);
/** Steam's context menu with one entry, for the same box. */
export const menuProbe = (): string => `<div data-mn class="${M('ContextMenuPopup')}" style="position: static"><div class="${M('contextMenu')}" style="position: static"><div class="${M('contextMenuContents')}"><div class="${M('contextMenuItem')} contextMenuItem">Play</div></div></div></div>`;

export function readMenu(win: Window, box: HTMLElement): Menu | null {
	const e = box.querySelector<HTMLElement>('[data-mn]');
	const item = e?.querySelector<HTMLElement>('.contextMenuItem');
	if (!e || !item || breaks.ownmenu) return null;
	// the window of the menu, the menu, what is in it: themes paint one of the three
	const menu = e.firstElementChild!;
	const layer = win.getComputedStyle(menu, '::after'); // Zehn paints a layer of its own in there
	const all = [win.getComputedStyle(e), win.getComputedStyle(menu), ...(layer.content !== 'none' ? [layer] : []), win.getComputedStyle(menu.firstElementChild!)].map(dress);
	const shown = all.filter((d) => (d.fill.match(COLOURS) ?? []).some((c) => pixel(c)[3] > 0.05));
	if (!shown.length) return null;
	const d = shown[shown.length - 1];
	return { fill: d.fill, corner: [d, ...all].find((x) => parseFloat(x.corner))?.corner ?? '0px', ink: win.getComputedStyle(item).color };
}

const L = (n: string): string => steamClass('pages', n);
/** The list of pages of Steam's Settings window with one page open, for the same box. */
export const pagesProbe = (): string => `<div class="${L('PagedSettingsDialog')}"><div data-pg class="${L('PagedSettingsDialog_PageListColumn')}" style="width: 200px"><div class="${L('PagedSettingsDialog_PageList')}"><div class="${L('PagedSettingsDialog_PageListItem')}"></div><div data-pg-on class="${L('PagedSettingsDialog_PageListItem')} ${L('Active')}"><div class="${L('PageListItem_Icon')}"></div><div class="${L('PageListItem_Title')}">x</div></div></div></div></div>`;
function readPage(win: Window, box: HTMLElement): Page | null {
	const e = box.querySelector<HTMLElement>('[data-pg-on]');
	if (!e || !steamHash('pages', 'PagedSettingsDialog_PageListItem')) return null;
	return { on: dress(win.getComputedStyle(e)), icon: win.getComputedStyle(e.firstElementChild!).color };
}
/** How round Steam's windows are: whichever of the layers of a dialog the theme rounds. */
function readWindow(win: Window, box: HTMLElement): number {
	const all = [box, ...['.ModalPosition', '.ModalPosition_Content', '.DialogContent', '.DialogContent_InnerWidth'].map((s) => box.querySelector<HTMLElement>(s)!)];
	return Math.min(20, Math.max(...all.map((e) => (e && parseFloat(win.getComputedStyle(e).borderTopLeftRadius)) || 0)));
}

function readBar(win: Window, box: HTMLElement): Bar {
	const b = win.document.createElement('div');
	b.style.cssText = 'width:80px;height:60px;overflow:hidden scroll';
	b.innerHTML = '<div style="height:400px"></div>';
	box.appendChild(b);
	const bar = { w: b.offsetWidth - b.clientWidth, thumb: dress(win.getComputedStyle(b, '::-webkit-scrollbar-thumb')).fill };
	b.remove();
	return bar;
}
const BARS = ':is(.gpe-sw, .hb-host, .gi, .ovp-host, .gpe-signin)';
/** A theme may hide the bar, or show it only under the mouse. Ours tells that there is more to see, so then it gets a plain one. */
export function plainBar(bar: Bar | undefined, bg: Rgb, { contrast }: Tools): string {
	if (!bar || (bar.w >= 5 && contrast(painted(bar.thumb, bg), bg) >= 1.12)) return '';
	return `${BARS} ::-webkit-scrollbar { display: block !important; width: 12px !important; background: none !important; } ${BARS} ::-webkit-scrollbar-thumb { border: 3px solid transparent !important; border-radius: 6px !important; background: color-mix(in srgb, var(--gpe-tx) 32%, transparent) padding-box !important; }`;
}

/** Reads the three in Steam's dialog that `readTheme` has put up out of sight. */
export function readWorn(doc: Document, box: HTMLElement, later: () => void): Worn {
	const win = doc.defaultView!;
	const els = KEYS.map((k) => box.querySelector<HTMLElement>(PLACES[k])!);
	for (const e of els) e.style.cssText = 'transition:none!important;animation:none!important';
	const rest = els.map((e) => dress(win.getComputedStyle(e)));
	const st = doc.createElement('style');
	st.id = 'gpe-mouse';
	st.textContent = mouseRules(doc, later);
	doc.head.appendChild(st);
	try {
		for (const e of els) e.classList.add('gpe-hv');
		const lit = els.map((e) => dress(win.getComputedStyle(e)));
		return { ...Object.fromEntries(KEYS.map((k, i) => [k, { rest: rest[i], over: lit[i] }])), sw: readSwitch(win, box), bar: readBar(win, box), menu: readMenu(win, box), win: readWindow(win, box), page: readPage(win, box) } as Worn;
	} finally {
		st.remove();
	}
}

// ---- wearing them ---------------------------------------------------------------------------------------------------------------------------

const vivid = (c: Rgb): number => Math.max(...c) - Math.min(...c);
const near = (a: Rgb, b: Rgb, d: number): boolean => a.every((n, i) => Math.abs(n - b[i]) <= d);
const css = (c: Rgb): string => `rgb(${c.map((n) => Math.round(n)).join(', ')})`;
const flat = (c: string): string => `linear-gradient(${c}, ${c})`;

/** Steam's own colours, untouched by any theme, and the grounds they were made for. Should Steam change them, they are copied like a theme's. */
const STOCK = { b: /^linear-gradient\(rgb\(61, 68, 80\)/, m: /rgb\(71, 191, 255\).*rgb\(26, 68, 194\)/, f: /^linear-gradient\(rgba\(59, 63, 72, 0?\.5\)/ };
const GROUNDS: Rgb[] = [[37, 40, 46], [32, 36, 41], [23, 26, 33], [27, 30, 36]];

/** The three as custom properties for a ground of ours. */
export function wornWords(worn: Worn, on: { bg: Rgb; tx: Rgb; accent: Rgb; onAcc: string }, { contrast }: Tools): string {
	const w: Worn = structuredClone(worn);
	const paint = (d: Dress): Rgb => painted(d.fill, on.bg);
	const plain = (d: Dress): Dress => ({ ...d, shadow: 'none', edge: ['0px', 'none', 'transparent'] });
	const quiet = (k: number, d: Dress): Dress => ({ ...plain(d), fill: flat(css(on.bg.map((n, i) => n + (on.tx[i] - n) * k) as Rgb)), ink: css(on.tx) });
	const loud = (d: Dress, more: number): Dress => ({ ...plain(d), fill: flat(css(on.accent.map((n) => n + (255 - n) * more) as Rgb)), ink: on.onAcc });
	// a theme that colours the app and forgets Steam's plain buttons and fields: Steam's blue-grey would stand out on its ground. They get the theme's colours
	if (!breaks.stock && !GROUNDS.some((g) => near(on.bg, g, 10))) {
		if (STOCK.b.test(w.b.rest.fill)) w.b = { rest: quiet(0.1, w.b.rest), over: quiet(0.18, w.b.over) };
		if (STOCK.m.test(w.m.rest.fill)) w.m = { rest: loud(w.m.rest, 0), over: loud(w.m.over, 0.14) };
		if (STOCK.f.test(w.f.rest.fill)) {
			// a field is a well: darker than what it stands on, with a fine line around it
			const well = (line: number, d: Dress): Dress => ({ ...plain(d), fill: flat(css(on.bg.map((n) => n * (contrast(on.bg, [0, 0, 0]) > 8 ? 0.93 : 0.45)) as Rgb)), ink: css(on.tx), shadow: `inset 0 0 0 1px color-mix(in srgb, ${css(on.tx)} ${line}%, transparent)` });
			w.f = { rest: well(14, w.f.rest), over: well(26, w.f.over) };
		}
	}
	// the same for the corner of a field: it goes with the buttons (a pill is too much for it)
	const round = parseFloat(w.b.rest.corner) || 0;
	if (!breaks.stock && w.f.rest.corner === '3px' && w.b.rest.corner !== '2px') w.f.rest.corner = `${round > 30 ? 8 : Math.min(round, 14)}px`;
	const same = near(paint(w.b.rest), paint(w.m.rest), 12) && !breaks.look;
	if (same) {
		// a theme with one kind of button. The main one must stand out: a coloured kind stays the main one, else ours gets the accent
		if (vivid(paint(w.m.rest)) >= 24) {
			w.b = { rest: quiet(0.12, w.b.rest), over: quiet(0.2, w.b.over) };
		} else {
			w.m = { rest: loud(w.m.rest, 0), over: loud(w.m.over, 0.14) };
		}
	}
	const out: string[] = [];
	if (w.menu) {
		const under = painted(w.menu.fill, on.bg);
		const ink = contrast(over(under, pixel(w.menu.ink)), under) < 3 ? css(contrast([255, 255, 255], under) > 4 ? [255, 255, 255] : [16, 18, 21]) : w.menu.ink;
		out.push(`--pg-mn: ${w.menu.fill}`, `--pg-mn-ink: ${ink}`, `--pg-mn-r: ${w.menu.corner}`);
		// our own entries stand out from Steam's, and a menu as dark as what is behind it still has an edge
		const far = contrast([255, 255, 255], under) > contrast([16, 18, 21], under) ? '#fff' : '#101215';
		out.push(`--pg-mn-on: color-mix(in srgb, ${ink} 30%, ${far})`);
		if (contrast(under, on.bg) < 1.25) out.push(`--pg-mn-e: color-mix(in srgb, ${css(on.tx)} 18%, transparent)`);
	}
	if (w.win !== undefined && !breaks.roundwin) out.push(`--gpe-win-r: ${w.win}px`);
	if (w.page && !breaks.roundwin) {
		const { on: d, icon } = w.page;
		out.push(`--gpe-pg-r: ${d.corner}`);
		const under = paint(d);
		const forgot = STOCK.b.test(d.fill) && !GROUNDS.some((g) => near(on.bg, g, 10)); // the theme colours the app and left Steam's list as it was
		const drawn = (/[1-9]/.test(d.edge[0]) && d.edge[1] !== 'none') || d.shadow !== 'none';
		// one that cannot be told from the others is no mark: then ours stays
		if (!forgot && (drawn || contrast(under, on.bg) >= 1.12)) {
			const read = (c: string): string => (contrast(over(under, pixel(c)), under) >= 3 ? c : css(contrast([255, 255, 255], under) > contrast([16, 18, 21], under) ? [255, 255, 255] : [16, 18, 21]));
			out.push(`--gpe-pg: ${solid(d.fill)}; --gpe-pg-ew: ${d.edge[0]}; --gpe-pg-es: ${d.edge[1]}; --gpe-pg-ec: ${d.edge[2]}; --gpe-pg-shadow: ${d.shadow}; --gpe-pg-ink: ${read(d.ink)}; --gpe-pg-ic: ${read(icon)}`);
		}
	}
	for (const k of KEYS) {
		const lit = JSON.stringify(w[k].rest) === JSON.stringify(w[k].over);
		for (const [state, d] of [['', w[k].rest], ['-o', w[k].over]] as const) {
			const under = paint(d);
			const ink = over(under, pixel(d.ink));
			if (!breaks.look && contrast(ink, under) < 4.5) {
				const better = ([[...on.tx], [255, 255, 255], [16, 18, 21]] as Rgb[]).sort((a, b) => contrast(b, under) - contrast(a, under))[0];
				if (contrast(ink, under) < 3 || contrast(better, under) > 7) d.ink = css(better);
			}
			const drawn = (/[1-9]/.test(d.edge[0]) && !/^none$/.test(d.edge[1])) || d.shadow !== 'none';
			if (!drawn && contrast(under, on.bg) < 1.08) d.shadow = 'inset 0 0 0 1px color-mix(in srgb, currentColor 18%, transparent)';
			const p = `--gpe-${k}${state}`;
			out.push(`${p}-fill: ${solid(d.fill)}; ${p}-ew: ${d.edge[0]}; ${p}-es: ${d.edge[1]}; ${p}-ec: ${d.edge[2]}; ${p}-shadow: ${d.shadow}; ${p}-ink: ${d.ink}`);
			if (!state) out.push(`${p}-corner: ${d.corner}; ${p}-weight: ${d.weight}; ${p}-caps: ${d.caps}${breaks.ownfont ? '' : `; ${p}-font: ${d.font}`}`);
		}
		// the theme says nothing about the mouse: a little lighter on dark, a little darker on light
		out.push(`--gpe-${k}-lift: ${lit ? (contrast(paint(w[k].rest), [0, 0, 0]) > 8 ? 'brightness(.93)' : 'brightness(1.18)') : 'none'}`);
	}
	// colours with a meaning, moved towards black or white until they can be read: on the ground, and on a button (`look: button` puts its own in their place)
	for (const [name, c] of [['good', [95, 184, 90]], ['bad', [255, 107, 97]], ['warn', [229, 181, 75]]] as Array<[string, Rgb]>)
		for (const [to, on1] of [['', on.bg], ['b-', paint(w.b.rest)]] as const) {
			let x = c;
			const end: Rgb = contrast([0, 0, 0], on1) > contrast([255, 255, 255], on1) ? [0, 0, 0] : [255, 255, 255];
			for (let i = 0; i < 16 && contrast(x, on1) < 4.5 && !breaks.look; i++) x = x.map((n, k) => n + (end[k] - n) * 0.12) as Rgb;
			out.push(`--gpe-${to}${name}: ${css(x)}`);
		}
	{
		const face = paint(w.b.rest);
		const end: Rgb = contrast([0, 0, 0], face) > contrast([255, 255, 255], face) ? [0, 0, 0] : [255, 255, 255];
		let x = on.accent;
		for (let i = 0; i < 16 && contrast(x, face) < 4.5 && !breaks.look; i++) x = x.map((n, k) => n + (end[k] - n) * 0.12) as Rgb;
		out.push(`--gpe-b-acc: ${css(x)}`);
	}
	const s = w.sw;
	if (s) {
		const n = (x: number): string => `${+x.toFixed(2)}px`;
		const rail = painted(s.off, on.bg);
		out.push(`--gpe-sw-w: ${n(s.w)}; --gpe-sw-h: ${n(s.h)}; --gpe-sw-r: ${s.r}; --gpe-sw-line: ${s.line === 'none' && contrast(rail, on.bg) < 1.12 ? 'inset 0 0 0 1px color-mix(in srgb, currentColor 30%, transparent)' : s.line}; --gpe-kn-w: ${n(s.kw)}; --gpe-kn-h: ${n(s.kh)}; --gpe-kn-r: ${s.kr}; --gpe-kn-y: ${n(s.y)}; --gpe-kn-x: ${n(s.x[0])}; --gpe-kn-x1: ${n(s.x[1])}`);
		// its colours, as long as they show on our ground: Steam's white film is nothing on a light one
		if (contrast(painted(s.k[0], rail), rail) >= 1.3) out.push(`--gpe-sw-off: ${s.off}; --gpe-kn: ${s.k[0]}`);
		const track = s.on ? painted(s.on, on.bg) : on.accent;
		if (s.on && contrast(track, on.bg) >= 1.3) out.push(`--gpe-sw-on: ${s.on}`);
		if (contrast(painted(s.k[1], track), track) >= 1.3) out.push(`--gpe-kn1: ${s.k[1]}`);
	}
	return out.join('; ') + ';';
}

/** A gradient of one colour is that colour. Written as a colour it fades under the mouse; a gradient jumps. */
function solid(fill: string): string {
	const m = /^linear-gradient\(([a-z]+\([^()]*\)), ([a-z]+\([^()]*\))\)$/.exec(fill);
	return m && m[1] === m[2] && !breaks.look ? m[1] : fill;
}

/** The lines `look: button | main | field` stands for. */
export function wornLook(k: 'b' | 'm' | 'f'): string {
	const v = (s: string, d = ''): string => `var(--gpe-${k}${s}${d && `, ${d}`})`;
	const face = (o: string): string => `background: ${v(`${o}-fill`, '#2a2b30')}; border-width: ${v(`${o}-ew`, '0')}; border-style: ${v(`${o}-es`, 'none')}; border-color: ${v(`${o}-ec`, 'transparent')}; box-shadow: ${v(`${o}-shadow`, 'none')}; color: ${v(`${o}-ink`, 'inherit')} !important`; // some themes force one colour on the writing of every button
	return [
		face(''),
		`border-radius: ${v('-corner', '6px')}`,
		`font-weight: ${v('-weight', '500')}`,
		`text-transform: ${v('-caps', 'none')}`,
		`font-family: ${v('-font', 'inherit')}`,
		'transition: background .15s, border-color .15s, box-shadow .15s, color .15s, filter .15s, scale .15s, opacity .15s',
		`&:hover { ${face('-o')}; filter: ${v('-lift', 'none')} }`,
		'&:focus-visible { outline: 2px solid var(--gpe-accent, #1a9fff); outline-offset: 2px }',
		k === 'b' ? '--gpe-good: var(--gpe-b-good); --gpe-bad: var(--gpe-b-bad); --gpe-warn: var(--gpe-b-warn)' : '',
		k === 'f' ? '' : '&:active { scale: .97 }',
		'&:disabled { opacity: .45; pointer-events: none }',
	].filter(Boolean).join('; ');
}
