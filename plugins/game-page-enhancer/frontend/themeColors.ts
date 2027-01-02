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
import { pageLook } from './pageLook';
import { menuProbe, pagesProbe, plainBar, readWorn, switchProbe, wornLook, wornWords, type Worn } from './steamLook';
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
	// a thin scroll bar without a colour is Steam's white one
	if (/scrollbar-width\s*:\s*thin/.test(body) && !/scrollbar-color/.test(body)) body = `${body.replace(/;?\s*$/, '')}; scrollbar-color: rgba(255,255,255,.22) transparent; `;
	return body.replace(/(^|;)(\s*(?:\/\*[^*]*\*\/\s*)?)([\w-]+)(\s*:\s*)([^;]+)/g, (all, start, space, prop: string, colon, value: string) => {
		if (SKIP.test(prop) || /url\(/.test(value)) return all;
		if (/^border-(?:.*-)?radius$/.test(prop))
			// small corners follow the theme's, pills and round things only change where the theme has no round corners at all
			// corners on one side only (a tab) must stay so: a theme may round every button there is, with !important
			return `${start}${space}${prop}${colon}${value.replace(/(\d*\.?\d+)px/g, (m: string, n: string) => (+n === 0 ? m : `calc(${m} * var(--gpe-${+n < 10 ? 'corner' : 'pill'}, 1))`))}${/(^| )0(px)?( |$)/.test(value.trim()) && / /.test(value.trim()) && !/!important/.test(value) && !breaks.stock ? ' !important' : ''}`;
		const mixed = /color-mix/.test(value);
		return `${start}${space}${prop}${colon}${value.replace(COLOUR, (m: string, h: string | undefined, r: string, g: string, b: string, a: string | undefined) => {
			const [c, alpha] = h ? hex(h) : [[+r, +g, +b] as Rgb, a === undefined ? 1 : +a];
			return colour(m, c, alpha, prop, solid, mixed);
		})}`;
	});
}

/**
 * Looks that many elements share, written once. A style sheet says `look: chosen;` and gets these lines, so a change here changes all of them.
 * `--c` is the colour: the theme's accent unless the element sets one with a meaning (green = on, red = off).
 */
const LOOKS: Record<string, string> = {
	chosen: [
		'--k: var(--c, var(--gpe-accent, #1a9fff))',
		'color: var(--gpe-ink, #fff) !important',
		'background-color: oklch(from var(--k) min(l, .6) c h / calc(var(--strong, .62) * var(--gpe-tint, 1)))',
		'background-image: none', // a theme's button can be a picture of a gradient, which would lie over the colour
		'box-shadow: none !important',
		'&:hover { --strong: .85 }', // the same colour, stronger: it fades like every other hover
	].join('; '),
	// painted like Steam's own, whatever the theme made of them (steamLook.ts); size and spacing stay with the class
	button: wornLook('b'),
	main: wornLook('m'),
	field: wornLook('f'),
};
const looks = (css: string): string => css.replace(/\blook\s*:\s*(\w+)/g, (all, name: string) => (breaks.chosen ? LOOKS[name]?.replace('background-image: none; ', '') : LOOKS[name]) ?? all);

/** A shadow that is a line (a ring, a hairline), or none at all; soft shadows are the theme's to take. */
const RING = /((?:^|;)\s*box-shadow\s*:\s*(?:none|(?=[^;]*(?:0 0 0 [\d.]+px|0 -?1px 0 ))[^;!]+?))\s*(?=;|$)/g;

const done = new Map<string, string>();
/** A style sheet of ours, following the theme. A block that must keep its colours (it lies on a picture) starts with the comment "keep". */
export function themed(css: string): string {
	if (breaks.theme) return looks(css);
	let out = breaks.rings ? undefined : done.get(css);
	if (out === undefined) {
		out = css.replace(/\{([^{}]*)\}/g, (all, body: string) => (/^\s*\/\* ?keep/.test(body) ? all : `{${block(body)}}`));
		// a theme may size every heading and paragraph there is, with !important (SpaceTheme, Zehn). Its font and weight are welcome, our size and spacing stay
		if (!breaks.stock) out = out.replace(/((?:\bh[1-4]|(?<![\w.#-])p)\s*)\{([^{}]*)\}/g, (_, h: string, body: string) => `${h}{${body.replace(/((?:^|;)\s*(?:font-size|margin[\w-]*|line-height)\s*:[^;!]+)(?=;|$)/g, '$1 !important')}}`);
		// a theme may take every shadow away (Zehn). The thin lines round our buttons and fields are drawn as shadows: they stay. Not inside @keyframes, where !important kills the line
		if (!breaks.rings) out = out.replace(/([^{}]*)\{([^{}]*)\}/g, (all, sel: string, body: string) => (/^\s*(?:\d|from\b|to\b)/.test(sel) ? all : `${sel}{${body.replace(RING, '$1 !important')}}`));
			out = looks(out);
		if (done.size > 40) done.clear();
		if (!breaks.rings) done.set(css, out);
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

export type Seen = { window: Look; page: Look; light: boolean; worn: Worn };
export type Look = { bg: Rgb; tx: Rgb; accent: Rgb; corner: number; font: string; /** of the titles of Steam's windows */ title: string; from: string };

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
	const root = w.getComputedStyle(doc.documentElement);
	// one probe per name, all put in at once: a probe that is recoloured and asked again and again makes Steam restyle everything every time (40 ms each)
	const asked: Array<[string, HTMLElement]> = [];
	const all1 = doc.createDocumentFragment();
	for (const [k] of (doc.documentElement as any).computedStyleMap() as Iterable<[string, unknown]>) {
		if (!/^--.*(accent|primary)/i.test(k) || /^--(gpe-|SystemAccent|color-accent-\d|virtualmenu)|(^--|-)on-|text|ink|rgb|bg|background|surface|border|shadow/i.test(k)) continue;
		// some write the three numbers only, to add their own opacity: `194, 20, 20`
		const bare = /^\s*\d+\s*,\s*\d+\s*,\s*\d+\s*$/.test(root.getPropertyValue(k));
		const one = probe.cloneNode(false) as HTMLElement;
		one.style.color = '';
		one.style.color = bare ? `rgb(var(${k}))` : `var(${k})`;
		if (!one.style.color) continue;
		all1.appendChild(one);
		asked.push([k, one]);
	}
	probe.parentElement!.appendChild(all1);
	for (const [k, one] of asked) {
		const s = w.getComputedStyle(one).color;
		votes.set(s, (votes.get(s) ?? 0) + (/(accent|primary)(-?colou?r)?(-?1)?$/i.test(k) ? 3 : 1));
	}
	for (const [, one] of asked) one.remove();
	probe.style.color = 'rgb(1, 2, 3)'; // what a name without a colour falls back to is the writing around it: no vote
	const plain = w.getComputedStyle(probe.parentElement!).color;
	const all = [...votes].filter(([s]) => s !== plain).map(([s, n]) => ({ n, c: read(s) })).filter((x) => x.c && x.c[1] > 0.9 && vivid(x.c[0]) >= 20 && contrast(x.c[0], bg) > 1.35).sort((a, b) => b.n - a.n);
	const best = all[0];
	if (!best || best.n < 2) return null;
	// two names with the same say (a theme's own default, and the colour the user picked): the one that is on the screen
	const even = all.filter((x) => x.n === best.n).map((x) => x.c![0]);
	return even.length > 1 && !breaks.stock ? onScreen(doc, even) : best.c![0];
}

const settled = new Map<string, Rgb>(); // by the colours that stood for election: a page that shows none of them does not change the answer
function onScreen(doc: Document, even: Rgb[]): Rgb {
	const w = doc.defaultView!;
	const seen = even.map(() => 0);
	const els = doc.body.querySelectorAll('*');
	for (let i = 0; i < els.length && i < 3000; i++) {
		if (/\b(gpe|gm|gs|gw|hb)-/.test(els[i].getAttribute('class') ?? '')) continue;
		const s = w.getComputedStyle(els[i]);
		for (const v of new Set([s.color, s.backgroundColor, s.borderBottomColor])) {
			const c = read(v);
			if (c && c[1] > 0.05) even.forEach((e, k) => near(e, c[0], 4) && seen[k]++);
		}
	}
	const key = even.map((e) => e.join()).sort().join('|');
	const top = Math.max(...seen);
	if (top) settled.set(key, even[seen.indexOf(top)]);
	return settled.get(key) ?? even[0];
}

/** The strong colour that Steam's own texts have most often, without Steam's own blues and greens. A page that shows none of it does not change the
 *  answer; before any page has, the clearest strong colour the theme gives a name to (OldSteam: `--Maize`). */
function strongest(doc: Document, probe: HTMLElement, bg: Rgb): Rgb | null {
	const w = doc.defaultView!;
	const n = new Map<string, number>();
	const els = doc.body.querySelectorAll('*');
	for (let i = 0; i < els.length && i < 3000; i++) {
		if (/\b(gpe|gm|gs|gw|hb)-/.test(els[i].getAttribute('class') ?? '')) continue;
		const c = w.getComputedStyle(els[i]).color;
		n.set(c, (n.get(c) ?? 0) + 1);
	}
	const own: Rgb[] = [[26, 159, 255], [102, 192, 244], [89, 191, 64], [87, 203, 222], [144, 186, 60], [163, 207, 6]];
	const top = [...n].map(([c, k]) => ({ k, c: read(c) })).filter((x) => x.k >= 4 && x.c && x.c[1] > 0.8 && vivid(x.c[0]) >= 60 && !own.some((o) => near(o, x.c![0], 12))).sort((a, b) => b.k - a.k)[0];
	const key = 'text ' + bg.join();
	if (top) settled.set(key, top.c![0]);
	const kept = settled.get(key);
	if (kept) return kept;
	let best: Rgb | null = null;
	let say = 0;
	for (const [k] of (doc.documentElement as any).computedStyleMap() as Iterable<[string, unknown]>) {
		if (!/^--/.test(k) || /^--(gpe-|SystemAccent|color-|virtualmenu|gp|st-)/i.test(k)) continue;
		probe.style.color = 'rgb(1, 2, 3)';
		probe.style.color = `var(${k}, rgb(1, 2, 3))`;
		const c = read(w.getComputedStyle(probe).color);
		if (!c || c[1] < 0.9 || vivid(c[0]) < 60 || own.some((o) => near(o, c[0], 12))) continue;
		const n = vivid(c[0]) * contrast(c[0], bg);
		if (n > say) [best, say] = [c[0], n];
	}
	return best;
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
	box.innerHTML = PROBE + switchProbe() + menuProbe() + pagesProbe();
	doc.body.appendChild(box);
	try {
		const of = (sel: string): CSSStyleDeclaration => w.getComputedStyle(box.querySelector(sel)!);
		const sheet = surface(doc) ?? [23, 26, 33];
		const seen = ['.DialogContent', '.DialogContent_InnerWidth', '.ModalPosition_Content', '.ModalPosition'].map((s) => paint(of(s), sheet)).find(Boolean) ?? sheet;
		// a theme that colours the page and leaves Steam's dialogs as they were: the page says how it looks. The windows follow only when the whole app has that colour
		const own = breaks.ground ? null : pageGround(doc);
		const ground = own?.bg ?? null;
		const plain = near(seen, STEAM_DIALOG, 4);
		// a theme (OldSteam) that colours the page and its buttons alike and forgot the dialogs: its buttons stood green on a blue-grey window of ours
		const press = paint(of('.Secondary'), sheet);
		const dressed = !breaks.dialog && !!ground && !!press && !near(press, [61, 68, 80], 12) && vivid(ground) > 8 && near(press, ground, 24);
		const dialog = ground && plain && (near(ground, sheet, 40) || dressed) ? ground : seen;
		const worn = readWorn(doc, box, () => applyTheme(doc));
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
		let hit = tries.find(([, c]) => c && vivid(c) >= 20 && contrast(c, dialog) > 1.35) ?? ['Steam', [26, 159, 255] as Rgb];
		// a main button that is hardly coloured says little: the strongest colour the theme writes with on the screen is what it marks things with
		if (!breaks.stock && (hit[0] === 'main button' || hit[0] === 'link') && vivid(hit[1]!) < 40) {
			const loudest = strongest(doc, probe, dialog);
			if (loudest) hit = ['the writing on the screen', loudest];
		}
		const r = parseFloat(of('.Secondary').borderTopLeftRadius) || 0;
		const base = { accent: hit[1] as Rgb, corner: r, font: of('.DialogBodyText').fontFamily, title: of('.DialogHeader').fontFamily, from: hit[0] as string };
		const window = { ...base, bg: dialog, tx: text(dialog) };
		// the page looks like the windows, unless one is light and the other dark
		const light = pageIsLight(doc) ?? theme?.light ?? lumi(sheet) > 0.3;
		// the page menu stands between Steam's boxes: it is one of them
		if (ground && light === lumi(ground) > 0.3) return { window, page: { ...base, bg: ground, tx: text(ground), corner: Math.max(r, own!.corner) }, light, worn };
		if (light === lumi(dialog) > 0.3) return { window, page: window, light, worn };
		const bg: Rgb = lumi(sheet) > 0.3 === light ? sheet : light ? [240, 241, 243] : [27, 30, 36];
		return { window, page: { ...base, bg, tx: text(bg) }, light, worn };
	} finally {
		box.remove();
	}
}

/** How round our boxes are: as round as the theme's buttons (Steam's own: 2px, like its boxes), up to twenty. We draw them with 8px, smaller things with less. Pills say nothing about boxes. */
export const cornerScale = (px: number): number => +(px > 30 ? 1.5 : Math.min(px, 20) / 8).toFixed(3);

function words(l: Look, worn: Worn): string {
	const light = lumi(l.bg) > 0.3;
	const ink: Rgb = light ? [0, 0, 0] : [255, 255, 255];
	// the accent is also written with: where it hardly shows on the background it moves towards the text
	let acc = l.accent;
	for (let i = 0; i < 6 && contrast(acc, l.bg) < 2.2; i++) acc = mix(acc, light ? [0, 0, 0] : [255, 255, 255], 0.16);
	const on = contrast([255, 255, 255], acc) >= 2.3 ? '#fff' : '#101215';
	const deep = light ? mix(l.bg, l.tx, 0.14) : mix(l.bg, [0, 0, 0], 0.8);
	return `--gpe-bg: ${css(l.bg)}; --gpe-tx: ${css(l.tx)}; --gpe-ink: ${css(ink)}; --gpe-deep: ${css(deep)}; --gpe-well: ${light ? 0.22 : 1}; --gpe-tint: ${light ? 0.55 : 1}; --gpe-accent: ${css(acc)}; --gpe-on-acc: ${on}; --gpe-corner: ${cornerScale(l.corner)}; --gpe-pill: ${l.corner < 1 ? 0 : 1};${breaks.ownfont ? '' : [['font', l.font], ['title', l.title]].map(([n, f]) => (f ? ` --gpe-${n}: ${f.replace(/[{};]/g, '')};` : '')).join('')} --gpe-scheme: ${light ? 'light' : 'dark'}; ${wornWords(worn, { bg: l.bg, tx: l.tx, accent: acc, onAcc: on }, { contrast })}`;
}

const ID = 'gpe-theme';
/** The titles of our windows are written like those of Steam's. Not in the drawn game page of the settings. Steam gives every <b> its own font: ours go with what they stand in. */
const TITLES = ':is(.gpe-sw, .hb-host, .ovp-host, .gi, .ga, .gm, .gpe-host, .gpe-emu-page-host) :is(b, strong) { font-family: inherit; } :is(.gpe-sw, .hb-host, .gi, .ga, .gpe-setup, .gpe-dg) :is(h1, h2, h3):not(.gwv-page *), .gpe-signin-title b { font-family: var(--gpe-title, inherit); } :is(.hb-host, .gi, .gpe-sw) :is(h1, h2, h3) small { font-family: var(--gpe-font, inherit); }';
export let theme: Seen | null = null;

/** Reads the theme and writes the custom properties; cheap to call again (nothing is written when nothing changed). */
export function applyTheme(doc: Document, visit = false): void {
	if (!doc.body || !doc.defaultView) return;
	if (!visit) known.clear();
	try {
		// reading costs a restyle of the whole window: a page that looks like one we read already gets that answer
		const look = looksLike(doc);
		const kept = known.get(look);
		theme = kept ?? readTheme(doc);
		if (!kept) known.size > 20 && known.clear(), known.set(look, theme);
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
	const own = words(theme.window, theme.worn);
	const text = `html[data-gpe-faint='button'] .gpe-host ${steamSel('links', 'Text')} { color: inherit !important; }\nhtml[data-gpe-faint=''] .gpe-host ${steamSel('links', 'Text')} { color: color-mix(in srgb, var(--gpe-tx) 78%, transparent) !important; }\nhtml { ${own} }\n${TITLES}\n.gwv-page { ${words(theme.page, theme.worn)} --pg-ground: ${css(theme.page.bg)}; --pg-tx: ${css(theme.page.tx)}; ${pageLook(doc, own)} }\n${steamSel('appMain', 'AppDetailsMain')} { ${words(theme.page, theme.worn)} }\n${plainBar(theme.worn?.bar, theme.window.bg, { contrast })}`;
	if (st.textContent !== text) {
		st.textContent = text;
		doc.documentElement.removeAttribute('data-gpe-faint'); // another theme: look again
	}
	checkFaint(doc);
}

const known = new Map<string, Seen>(); // until a style sheet changes (every call that is not a visit)
/** All a theme's look can hang on besides its style sheets (those are watched): the page's root and what the open page is painted with. Only reads, so it is cheap. */
function looksLike(doc: Document): string {
	const own = (e: HTMLElement) => `${e.className}|${(e.getAttribute('style') ?? '').replace(/--gpe-[^;]*;?\s*/g, '')}`;
	return JSON.stringify([own(doc.documentElement), own(doc.body), surface(doc), pageGround(doc), pageIsLight(doc)]);
}

/** Can the links of our Links box be read? Asked when the box is drawn and when the theme changes. */
export function checkFaint(doc: Document): void {
	const doc1 = doc.documentElement;
	if (!theme || breaks.faint) return;
	// Steam writes its links in see-through white, and themes dim them further. Where that can hardly be read (light themes that forgot them,
	// SpaceTheme's grey on black) our own links are written stronger
	if (doc1.hasAttribute('data-gpe-faint')) return;
	const link = doc.querySelector<HTMLElement>(`.gpe-host ${steamSel('links', 'Text')}`);
	const c = link && read(getComputedStyle(link).color);
	if (!c) return;
	const page = theme.page.bg;
	const ground = groundOf(link, page);
	if (contrast(mix(ground, c[0], c[1]), ground) >= (theme.light ? 2 : 3.2)) return;
	// a theme that makes buttons of the links (LCARS) gives the button its writing colour: that one, not the page's
	const ink = read(getComputedStyle(link.parentElement!).color);
	const button = contrast(ground, page) > 1.5 && ink && contrast(mix(ground, ink[0], ink[1]), ground) >= 3.2;
	doc1.setAttribute('data-gpe-faint', button ? 'button' : '');
}
/** What a part of ours stands on: the page, and every see-through or solid box between the two. */
function groundOf(el: HTMLElement, page: Rgb): Rgb {
	const layers: Array<[Rgb, number]> = [];
	for (let e: HTMLElement | null = el; e && !e.classList.contains('gpe-host'); e = e.parentElement) {
		const b = read(getComputedStyle(e).backgroundColor);
		if (b && b[1] > 0) layers.push(b);
		if (b && b[1] > 0.97) break;
	}
	return breaks.linkground ? page : layers.reduceRight((under, [c, a]) => mix(under, c, a), page);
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
			// a sheet written anew in place (the sliders and colours of a theme)
			if (m.target !== doc.head) {
				const at = (m.target.nodeType === 1 ? m.target : m.target.parentElement) as HTMLElement | null;
				if (at?.nodeName === 'STYLE' && !at.id.startsWith('gpe-')) return again();
			} else for (const n of [...Array.from(m.addedNodes), ...Array.from(m.removedNodes)]) {
				const e = n as HTMLElement;
				if (!/^(LINK|STYLE)$/.test(e.nodeName) || String(e.id).startsWith('gpe-')) continue;
				e.addEventListener?.('load', again, { once: true });
				return again();
			}
	}) as MutationObserver;
	// some themes colour themselves after the open game, and only an open page tells whether it is light
	onAppPage(() => setTimeout(() => applyTheme(doc, true), 900));
	watchers.set(doc, watcher);
	watcher.observe(doc.head, { childList: true, subtree: true, characterData: true });
}
(globalThis as any).__gpeTheme = { read: () => theme, apply: applyTheme, themed, readTheme, looksLike };
