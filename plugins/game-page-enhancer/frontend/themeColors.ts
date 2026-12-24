/**
 * Our windows and page parts in the colours of whatever theme Steam wears.
 *
 * Two halves, and neither knows a theme by name:
 *  - `readTheme` looks at Steam's own parts as the theme left them (a dialog, its buttons, its text field, the page) and hands the result on as
 *    custom properties: `--gpe-bg`, `--gpe-tx`, `--gpe-ink`, `--gpe-accent` ... on <html> for our windows, and again on the game page, which can be
 *    dark while the dialogs are light.
 *  - `themed(css)` rewrites a style sheet of ours once: every grey becomes "so much of the way from the theme's background to its text", every
 *    see-through white becomes the theme's ink, corners follow the theme's corners. Style sheets are written in our own dark greys as before; what is
 *    added later follows by itself. Colours that mean something (green, red, a store's colour) stay.
 */
import { breaks } from './diag/breaks';
import { onAppPage } from './pageWatcher';
import { steamSel } from './steamSelectors';

// ---------------------------------------------------------------------------------------------------------------- the style sheets

type Rgb = [number, number, number];
const BG = 0.0715; // our own window background (#121214) and text (#e8eaed), as brightness
const TX = 0.917;
const bright = ([r, g, b]: Rgb): number => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
const grey = ([r, g, b]: Rgb): boolean => Math.max(r, g, b) - Math.min(r, g, b) <= 18;
const pc = (n: number): string => `${+(n * 100).toFixed(1)}%`;

function hex(h: string): [Rgb, number] {
	const s = h.length < 6 ? [...h].map((c) => c + c).join('') : h;
	return [[0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16)) as Rgb, s.length > 6 ? parseInt(s.slice(6, 8), 16) / 255 : 1];
}

/** One colour of ours in the theme's words. `solid`: it lies on a colour or a dark veil of its own, not on the theme's surface. */
function colour(text: string, c: Rgb, a: number, prop: string, solid: boolean, mixed: boolean): string {
	if (!grey(c)) return text;
	const l = bright(c);
	const paint = /^(background|--)/.test(prop);
	const t = (l - BG) / (TX - BG);
	const ramp = t < 0 ? `color-mix(in srgb, var(--gpe-deep, #000) ${pc(Math.min(1, -t * (TX - BG) / BG))}, var(--gpe-bg, #121214))` : `color-mix(in srgb, var(--gpe-tx, #e8eaed) ${pc(Math.min(1, t))}, var(--gpe-bg, #121214))`;
	if (a < 1) {
		// nearly solid: a surface
		if (a >= 0.8 && paint && l > 0.008 && l < 0.9) return `color-mix(in srgb, ${ramp} ${pc(a)}, transparent)`;
		if (l > 0.9) return solid && !paint ? text : `color-mix(in srgb, var(--gpe-ink, #fff) ${pc(a)}, transparent)`;
		// a dark veil: over pictures it stays, a faint one is a well in the surface and is fainter on a light theme
		return l < 0.1 && paint && a < 0.5 && !/shadow/.test(prop) ? `rgb(0 0 0 / calc(${a} * var(--gpe-well, 1)))` : text;
	}
	if (l > 0.985) return mixed ? 'var(--gpe-ink, #fff)' : paint ? text : solid ? 'var(--gpe-on-acc, #fff)' : 'var(--gpe-ink, #fff)';
	if (mixed && l < 0.03) return text;
	if (/^(color|fill|stroke)$/.test(prop) && l < 0.1) return text; // dark writing on something bright
	return ramp;
}

const COLOUR = /#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b|rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)/g;
/** Values where a colour is not a surface or a text: shadows stay dark, masks are not colours at all. */
const SKIP = /mask|shadow|filter|^content$|^src$/;
const SOLID = /(^|;)\s*background(-color|-image)?\s*:[^;]*(var\(--(gpe-accent|acc|gi-acc)\b|rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*(0?\.[5-9]|1))/;
const PLAIN = /(^|;)\s*background(-color)?\s*:\s*#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})\b/;

function block(body: string): string {
	const own = PLAIN.exec(body);
	const solid = (SOLID.test(body) && !/background[^;]*color-mix\([^;]*(transparent|--bg|--card)/.test(body)) || (!!own && !grey(hex(own[3])[0]));
	return body.replace(/(^|;)(\s*(?:\/\*[^*]*\*\/\s*)?)([\w-]+)(\s*:\s*)([^;]+)/g, (all, start, space, prop: string, colon, value: string) => {
		if (SKIP.test(prop) || /url\(/.test(value)) return all;
		if (/^border-(?:.*-)?radius$/.test(prop))
			// small corners follow the theme's, pills and round things only change where the theme has no round corners at all
			return `${start}${space}${prop}${colon}${value.replace(/(\d*\.?\d+)px/g, (m: string, n: string) => (+n === 0 ? m : `calc(${m} * var(--gpe-${+n < 10 ? 'corner' : 'pill'}, 1))`))}`;
		const mixed = /color-mix/.test(value);
		return `${start}${space}${prop}${colon}${value.replace(COLOUR, (m: string, h: string | undefined, r: string, g: string, b: string, a: string | undefined) => {
			const [c, alpha] = h ? hex(h) : [[+r, +g, +b] as Rgb, a === undefined ? 1 : +a];
			return colour(m, c, alpha, prop, solid, mixed);
		})}`;
	});
}

const done = new Map<string, string>();
/** A style sheet of ours, following the theme. A block that must keep its colours (it lies on a picture) starts with the comment "keep". */
export function themed(css: string): string {
	if (breaks.theme) return css;
	let out = done.get(css);
	if (out === undefined) {
		out = css.replace(/\{([^{}]*)\}/g, (all, body: string) => (/^\s*\/\* ?keep/.test(body) ? all : `{${block(body)}}`));
		if (done.size > 40) done.clear();
		done.set(css, out);
	}
	return out;
}

// ---------------------------------------------------------------------------------------------------------------- the theme

const read = (c: string): [Rgb, number] | null => {
	const m = /rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[, /]+([\d.]+%?))?\)/.exec(c);
	if (!m) {
		const s = /color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)/.exec(c); // what color-mix computes to
		return s ? [[+s[1] * 255, +s[2] * 255, +s[3] * 255], s[4] === undefined ? 1 : +s[4]] : null;
	}
	return [[+m[1], +m[2], +m[3]], m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : +m[4]];
};
const css = (c: Rgb): string => `rgb(${c.map((n) => Math.round(n)).join(', ')})`;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => a.map((n, i) => n * (1 - t) + b[i] * t) as Rgb;
const lin = (n: number): number => (n / 255 <= 0.03928 ? n / 255 / 12.92 : ((n / 255 + 0.055) / 1.055) ** 2.4);
const lumi = (c: Rgb): number => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
export const contrast = (a: Rgb, b: Rgb): number => (Math.max(lumi(a), lumi(b)) + 0.05) / (Math.min(lumi(a), lumi(b)) + 0.05);
const vivid = (c: Rgb): number => Math.max(...c) - Math.min(...c);

/** What an element is painted with: its colour, else the middle of its gradient, over `under`. */
function paint(s: CSSStyleDeclaration, under: Rgb): Rgb | null {
	const own = read(s.backgroundColor);
	const stops = [...s.backgroundImage.matchAll(/rgba?\([^)]*\)|color\(srgb[^)]*\)/g)].map((m) => read(m[0])).filter((x): x is [Rgb, number] => !!x && x[1] > 0.5);
	let c: Rgb | null = own && own[1] > 0.04 ? mix(under, own[0], own[1]) : null;
	if (stops.length) c = stops.map((x) => x[0]).reduce((a, b) => mix(a, b, 0.5));
	return c;
}

export type Seen = { window: Look; page: Look; light: boolean };
export type Look = { bg: Rgb; tx: Rgb; accent: Rgb; corner: number; font: string; from: string };

/** Steam's own dialog, out of sight, with the names themes style it by. */
const PROBE = `<div class="ModalPosition"><div class="ModalPosition_Content"><div class="DialogContent _DialogLayout GenericConfirmDialog _DialogCenterVertically"><div class="DialogContent_InnerWidth"><div class="DialogHeader">x</div><div class="DialogBody"><div class="DialogBodyText">x</div><input class="DialogInput DialogInputPlaceholder DialogTextInputBase" tabindex="-1"><a href="#" tabindex="-1">x</a><button type="button" tabindex="-1" class="DialogButton _DialogLayout Secondary Focusable">x</button><button type="button" tabindex="-1" class="DialogButton _DialogLayout Primary Focusable">x</button></div></div></div></div></div>`;

/** The largest painted thing that covers nearly the whole window. */
function surface(doc: Document): Rgb | null {
	const w = doc.defaultView!;
	const need = w.innerWidth * w.innerHeight * 0.7;
	let best: Rgb | null = null;
	let tint: Rgb | null = null;
	let area = 0;
	let level: Element[] = [doc.documentElement, doc.body];
	for (let depth = 0; depth < 14 && level.length; depth++) {
		const next: Element[] = [];
		for (const e of level) {
			const r = e.getBoundingClientRect();
			const a = r.width * r.height;
			if (e !== doc.documentElement && e !== doc.body && a < need) continue;
			if (e !== doc.documentElement) next.push(...Array.from(e.children).filter((x) => !/(^|\s)(gpe-|gw|gs-|hb-|gi-)/.test(String((x as HTMLElement).className))));
			const c = read(w.getComputedStyle(e).backgroundColor);
			if (!c || c[1] < 0.04) continue;
			if (c[1] < 1) tint ??= c[0];
			else if (a >= area) [best, area] = [c[0], a];
		}
		level = next;
	}
	return best ?? tint;
}

/**
 * Is the game page light or dark? Its background is a picture as often as a colour, so its own headings tell: dark writing means a light page.
 * null: no page is open (or it says nothing clear).
 */
function pageIsLight(doc: Document): boolean | null {
	const seen = [...doc.querySelectorAll<HTMLElement>(steamSel('header', 'LabelText'))].slice(0, 6).map((e) => read(getComputedStyle(e).color)?.[0]).filter((c): c is Rgb => !!c);
	if (!seen.length) return null;
	const l = seen.map(lumi).sort((a, b) => a - b)[seen.length >> 1];
	return l < 0.12 ? true : l > 0.25 ? false : null;
}

/**
 * The accent a theme gives a name to: most write `--accent`, `--se-accent`, `--md-sys-color-primary` ... on the page's root, each their own way. Of
 * all such names the colour that is meant most often counts; a name that says just "accent" or "primary" counts more. Steam's and Windows' own
 * names say nothing about the theme.
 */
function namedAccent(doc: Document, probe: HTMLElement, bg: Rgb): Rgb | null {
	const w = doc.defaultView!;
	const votes = new Map<string, number>();
	for (const [k] of (doc.documentElement as any).computedStyleMap() as Iterable<[string, unknown]>) {
		if (!/^--.*(accent|primary)/i.test(k) || /^--(gpe-|SystemAccent|color-accent-\d|virtualmenu)|(^--|-)on-|text|ink|rgb|bg|background|surface|border|shadow/i.test(k)) continue;
		// some write the three numbers only, to add their own opacity: `194, 20, 20`
		const bare = /^\s*\d+\s*,\s*\d+\s*,\s*\d+\s*$/.test(w.getComputedStyle(doc.documentElement).getPropertyValue(k));
		probe.style.color = '';
		probe.style.color = bare ? `rgb(var(${k}))` : `var(${k})`;
		if (!probe.style.color) continue;
		const s = w.getComputedStyle(probe).color;
		votes.set(s, (votes.get(s) ?? 0) + (/(accent|primary)(-?colou?r)?(-?1)?$/i.test(k) ? 3 : 1));
	}
	probe.style.color = 'rgb(1, 2, 3)'; // what a name without a colour falls back to is the writing around it: no vote
	const plain = w.getComputedStyle(probe.parentElement!).color;
	const best = [...votes].filter(([s]) => s !== plain).map(([s, n]) => ({ n, c: read(s) })).filter((x) => x.c && x.c[1] > 0.9 && vivid(x.c[0]) >= 20 && contrast(x.c[0], bg) > 1.35).sort((a, b) => b.n - a.n)[0];
	return best && best.n >= 2 ? best.c![0] : null;
}

const STEAM_DIALOG: Rgb = [37, 40, 46];
const STEAM_PAGE: Rgb = [32, 36, 41];
const near = (a: Rgb, b: Rgb, d: number): boolean => a.every((n, i) => Math.abs(n - b[i]) <= d);

/** The game page's own look: the colour and corner of Steam's boxes on it, with everything behind them. Null: Steam's own, or a picture. Kept while no game page is open. */
type Ground = { bg: Rgb; corner: number };
let lastPage: Ground | null = null;
function pageGround(doc: Document): Ground | null {
	const w = doc.defaultView!;
	const main = doc.querySelector<HTMLElement>(steamSel('appMain', 'AppDetailsMain'));
	if (!main) return lastPage;
	lastPage = null;
	const box = Array.from(main.querySelectorAll<HTMLElement>(`${steamSel('columns', 'ColumnContainer')} ${steamSel('section', 'AppDetailsSectionContainer')}`)).find((e) => e.getBoundingClientRect().height > 20);
	const layers: [Rgb, number][] = [];
	for (let e: Element | null = box ?? doc.querySelector('.gpe-host') ?? main; e; e = e.parentElement) {
		const s = w.getComputedStyle(e);
		const own = read(s.backgroundColor);
		const drawn = s.backgroundImage === 'none' ? null : paint(s, [0, 0, 0]);
		if (drawn) layers.push([drawn, 1]);
		else if (own && own[1] > 0.02) layers.push(own);
		// a picture: what it looks like is not known
		if (/url\(/.test(s.backgroundImage) && !drawn && !(own && own[1] > 0.9)) return null;
		if (layers.length && layers[layers.length - 1][1] > 0.9) break;
	}
	if (!layers.length) return null;
	const c = layers.reverse().reduce<Rgb>((under, [x, k]) => mix(under, x, k), [0, 0, 0]);
	if (vivid(c) < 14 && near(c, STEAM_PAGE, 12)) return null;
	// a middle tone leaves no room for quieter writing: one step darker (or lighter) until it does
	let g = c;
	const light = lumi(c) > 0.3;
	const ink: Rgb = light ? [24, 26, 30] : [232, 234, 237];
	for (let i = 0; i < 12 && contrast(ink, g) < 8; i++) g = mix(g, light ? [255, 255, 255] : [0, 0, 0], 0.08);
	return (lastPage = { bg: g, corner: box ? parseFloat(w.getComputedStyle(box).borderTopLeftRadius) || 0 : 0 });
}

export function readTheme(doc: Document): Seen {
	const w = doc.defaultView!;
	const root = w.getComputedStyle(doc.documentElement);
	const box = doc.createElement('div');
	box.className = 'ModalDialogPopup';
	box.setAttribute('data-gpe-probe', '');
	box.setAttribute('aria-hidden', 'true');
	box.style.cssText = 'position:fixed!important;left:-4000px!important;top:0!important;width:900px;height:600px;visibility:hidden!important;pointer-events:none!important;transition:none!important;animation:none!important';
	box.innerHTML = PROBE;
	doc.body.appendChild(box);
	try {
		const of = (sel: string): CSSStyleDeclaration => w.getComputedStyle(box.querySelector(sel)!);
		const sheet = surface(doc) ?? [23, 26, 33];
		const seen = ['.DialogContent', '.DialogContent_InnerWidth', '.ModalPosition_Content', '.ModalPosition'].map((s) => paint(of(s), sheet)).find(Boolean) ?? sheet;
		// a theme that colours the page and leaves Steam's dialogs as they were: the page says how it looks. The windows follow only when the whole app has that colour
		const own = breaks.ground ? null : pageGround(doc);
		const ground = own?.bg ?? null;
		const plain = near(seen, STEAM_DIALOG, 4);
		const dialog = ground && plain && near(ground, sheet, 40) ? ground : seen;
		const texts = ['.DialogBodyText', '.DialogHeader', '.Secondary', '.DialogInput', '.DialogBody'].map((s) => read(of(s).color)).filter((x): x is [Rgb, number] => !!x && x[1] > 0.5).map((x) => x[0]);
		const text = (bg: Rgb): Rgb => {
			const found = [...texts].sort((a, b) => contrast(b, bg) - contrast(a, bg))[0];
			const end: Rgb = lumi(bg) > 0.3 ? [24, 26, 30] : [232, 234, 237];
			return found && contrast(found, bg) >= 7 ? found : end;
		};
		// the colour of what one presses: said by the theme itself, else seen on Steam's own main button, link or field
		const probe = doc.createElement('i');
		box.appendChild(probe);
		const named = (v: string): Rgb | null => {
			if (!root.getPropertyValue(v).trim()) return null;
			probe.style.color = '';
			probe.style.color = `var(${v})`;
			return read(w.getComputedStyle(probe).color)?.[0] ?? null;
		};
		const button = of('.Primary');
		const tries: [string, Rgb | null][] = [
			['--minimal_dark_color', named('--minimal_dark_color')],
			['its accent', namedAccent(doc, probe, dialog)],
			['main button', paint(button, dialog)],
			['link', read(of('a').color)?.[0] ?? null],
		];
		const hit = tries.find(([, c]) => c && vivid(c) >= 20 && contrast(c, dialog) > 1.35) ?? ['Steam', [26, 159, 255] as Rgb];
		const r = parseFloat(of('.Secondary').borderTopLeftRadius) || 0;
		const base = { accent: hit[1] as Rgb, corner: r, font: of('.DialogBodyText').fontFamily, from: hit[0] as string };
		const window = { ...base, bg: dialog, tx: text(dialog) };
		// the page looks like the windows, unless one is light and the other dark
		const light = pageIsLight(doc) ?? theme?.light ?? lumi(sheet) > 0.3;
		// the page menu stands between Steam's boxes: it is one of them
		if (ground && light === lumi(ground) > 0.3) return { window, page: { ...base, bg: ground, tx: text(ground), corner: Math.max(r, own!.corner) }, light };
		if (light === lumi(dialog) > 0.3) return { window, page: window, light };
		const bg: Rgb = lumi(sheet) > 0.3 === light ? sheet : light ? [240, 241, 243] : [27, 30, 36];
		return { window, page: { ...base, bg, tx: text(bg) }, light };
	} finally {
		box.remove();
	}
}

function words(l: Look): string {
	const light = lumi(l.bg) > 0.3;
	const ink: Rgb = light ? [0, 0, 0] : [255, 255, 255];
	// the accent is also written with: where it hardly shows on the background it moves towards the text
	let acc = l.accent;
	for (let i = 0; i < 6 && contrast(acc, l.bg) < 2.2; i++) acc = mix(acc, light ? [0, 0, 0] : [255, 255, 255], 0.16);
	const on = contrast([255, 255, 255], acc) >= 2.3 ? '#fff' : '#101215';
	const deep = light ? mix(l.bg, l.tx, 0.14) : mix(l.bg, [0, 0, 0], 0.8);
	return `--gpe-bg: ${css(l.bg)}; --gpe-tx: ${css(l.tx)}; --gpe-ink: ${css(ink)}; --gpe-deep: ${css(deep)}; --gpe-well: ${light ? 0.22 : 1}; --gpe-accent: ${css(acc)}; --gpe-on-acc: ${on}; --gpe-corner: ${l.corner < 1 ? 0 : l.corner < 3 ? 0.6 : l.corner < 11 ? 1 : 1.5}; --gpe-pill: ${l.corner < 1 ? 0 : 1};${l.font ? ` --gpe-font: ${l.font.replace(/[{};]/g, '')};` : ''} --gpe-scheme: ${light ? 'light' : 'dark'};`;
}

const ID = 'gpe-theme';
export let theme: Seen | null = null;

/** Reads the theme and writes the custom properties; cheap to call again (nothing is written when nothing changed). */
export function applyTheme(doc: Document): void {
	if (!doc.body || !doc.defaultView) return;
	try {
		theme = readTheme(doc);
	} catch (e) {
		console.log('[Steam Nativefier] the theme could not be read: ' + e);
		return;
	}
	let st = doc.getElementById(ID) as HTMLStyleElement | null;
	if (!st) {
		st = doc.createElement('style');
		st.id = ID;
		doc.head.appendChild(st);
	}
	const text = `html[data-gpe-faint] .gpe-host ${steamSel('links', 'Text')} { color: color-mix(in srgb, var(--gpe-tx) 78%, transparent) !important; }\nhtml { ${words(theme.window)} }\n${steamSel('appMain', 'AppDetailsMain')} { ${words(theme.page)} }`;
	if (st.textContent !== text) st.textContent = text;
	// Steam writes its links in see-through white. A theme that makes the page light without thinking of them leaves ours unreadable
	const link = doc.querySelector<HTMLElement>(`.gpe-host ${steamSel('links', 'Text')}`);
	const c = link && read(getComputedStyle(link).color);
	const faint = !!c && theme.light && contrast(mix(theme.page.bg, c[0], c[1]), theme.page.bg) < 2;
	if (faint) doc.documentElement.setAttribute('data-gpe-faint', '');
	else if (!doc.documentElement.hasAttribute('data-gpe-faint') || !theme.light) doc.documentElement.removeAttribute('data-gpe-faint');
}

const watchers = new WeakMap<Document, MutationObserver>();
/** From now on the colours follow: Millennium swaps the theme's style sheets in <head> when a theme or one of its options changes. */
export function followTheme(doc: Document): void {
	if (watchers.has(doc)) return;
	applyTheme(doc);
	let t = 0;
	const again = (): void => {
		clearTimeout(t);
		t = window.setTimeout(() => applyTheme(doc), 250);
	};
	const watcher = new (doc.defaultView as any).MutationObserver((l: MutationRecord[]) => {
		for (const m of l)
			for (const n of [...Array.from(m.addedNodes), ...Array.from(m.removedNodes)]) {
				const e = n as HTMLElement;
				if (!/^(LINK|STYLE)$/.test(e.nodeName) || String(e.id).startsWith('gpe-')) continue;
				e.addEventListener?.('load', again, { once: true });
				return again();
			}
	}) as MutationObserver;
	// some themes colour themselves after the open game, and only an open page tells whether it is light
	onAppPage(() => setTimeout(() => applyTheme(doc), 900));
	watchers.set(doc, watcher);
	watcher.observe(doc.head, { childList: true });
}
(globalThis as any).__gpeTheme = { read: () => theme, apply: applyTheme, themed, readTheme };
