/**
 * What a store overlay looks like (where it is shown: overlays.ts). Every look is drawn here from a store's logo and colour, so a new
 * store is one line in STORES and has every look on every kind of picture at once. Nothing here touches a page.
 */
import { breaks } from './diag/breaks';
import { ANY, CONSOLE_MARKS } from './consoleMarks';
import { LOGOS, PICS } from './overlayPics';
import { STORE_PATHS } from './storeGlyphs';

export type Slot = 'cover' | 'wide' | 'hero' | 'icon';
export type Look = 'corner' | 'ribbon' | 'bar' | 'tag';
export type Size = 's' | 'm' | 'l';
export type Side = 'left' | 'right';

export const SLOT_NAMES: Record<Slot, string> = { cover: 'Covers', wide: 'Wide pictures', hero: 'Page headers', icon: 'List icons' };
export const SLOT_KEYS: Slot[] = ['cover', 'wide', 'hero', 'icon'];
export const LOOKS: [Look, string][] = [
	['corner', 'Corner'],
	['ribbon', 'Ribbon'],
	['bar', 'Bar'],
	['tag', 'Tag'],
];

/** `dot`: the colour on an icon, where there is no room for a logo (a dark store colour would not be seen there). */
type Store = { name: string; bg: string; fg: string; dot: string; text?: string };
export const STORES: Record<string, Store> = {
	gog: { name: 'GOG', bg: '#7b2f8f', fg: '#fff', dot: '#b04fd0' },
	epic: { name: 'Epic Games', bg: '#0c0c0d', fg: '#fff', dot: '#f2f2f2' },
	itch: { name: 'itch.io', bg: '#f2504f', fg: '#fff', dot: '#fa5c5c' },
	steam: { name: 'Steam', bg: '#14304a', fg: '#fff', dot: '#4aa8e8' },
	xbox: { name: 'Game Pass', bg: '#107c10', fg: '#fff', dot: '#2fb52f' },
	ea: { name: 'EA Play', bg: '#14104e', fg: '#ff5a55', dot: '#ff4747' },
	ubi: { name: 'Ubisoft', bg: '#3a2f93', fg: '#fff', dot: '#7a6cff' },
	bnet: { name: 'Battle.net', bg: '#0b2447', fg: '#4cb5ff', dot: '#4cb5ff' },
	rock: { name: 'Rockstar', bg: '#fcaf17', fg: '#111', dot: '#fcaf17', text: '#111' },
	amz: { name: 'Amazon', bg: '#5a2fd6', fg: '#fff', dot: '#8f6bff' },
	humble: { name: 'Humble', bg: '#c9342c', fg: '#fff', dot: '#e5493f' },
	...CONSOLE_MARKS,
};
export const CONSOLE_KEYS = Object.keys(CONSOLE_MARKS);
export const STORE_KEYS = Object.keys(STORES).filter((k) => !CONSOLE_MARKS[k]);
/** The name a look is kept under: all consoles share one. */
export const lookKey = (k: string): string => (CONSOLE_MARKS[k] ? ANY : k);
export const logoPath = (k: string): string => (breaks.overlays ? '' : STORE_PATHS[k] ?? LOGOS[k] ?? CONSOLE_MARKS[k]?.logo ?? '');

/** Where a mark sits and what it shows: CSS for an element inside the picture's box. */
export type Mark = { css: string; img: string };

const uri = (vb: string, body: string): string =>
	'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vb}">${body}</svg>`).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29');
const SCALE: Record<Size, number> = { s: 0.8, m: 1, l: 1.3 };
/** Width in % of the picture's width, at medium size. */
const WIDTH: Record<Exclude<Look, 'bar'>, Record<Slot, number>> = {
	corner: { cover: 32, wide: 19, hero: 7, icon: 50 },
	ribbon: { cover: 40, wide: 23, hero: 9, icon: 60 },
	tag: { cover: 28, wide: 17, hero: 6.5, icon: 42 },
};
/** The box a bar is drawn in. */
const BAR: Record<Slot, [number, number]> = { cover: [600, 68], wide: [765, 62], hero: [1920, 44], icon: [100, 20] };

export function draw(k: string, look: Look, slot: Slot, size: Size, side: Side): Mark {
	const s = STORES[k];
	// a page header's right corner is taken: Steam writes "Non-Steam" there
	if (slot === 'hero') side = 'left';
	const right = side === 'right';
	const icon = slot === 'icon';
	const logo = (x: number, y: number, w: number, turn = ''): string => `<g transform="translate(${x} ${y}) ${turn} scale(${w / 24})"><path d="${logoPath(k)}" fill="${s.fg}"/></g>`;
	const place = (w: number, a: number, b: number): string => `top:0;${side}:0;width:${+w.toFixed(2)}%;aspect-ratio:${a}/${b}`;
	if (look === 'bar') {
		const [W, H0] = BAR[slot];
		const H = Math.round(H0 * (icon ? SCALE[size] : 1 + (SCALE[size] - 1) * 0.6));
		if (icon) return { img: uri(`${W} ${H}`, `<path d="M0 0H${W}V${H}H0Z" fill="${s.dot}"/>`), css: `bottom:0;left:0;width:100%;aspect-ratio:${W}/${H}` };
		const text = s.name.length * H * 0.27;
		const x = (W - text - H * 0.8) / 2;
		return {
			img: uri(`${W} ${H}`, `<path d="M0 0H${W}V${H}H0Z" fill="${s.bg}"/>${logo(x, H * 0.19, H * 0.62)}<text x="${x + H * 0.82}" y="${H * 0.69}" font-family="Segoe UI,sans-serif" font-weight="700" font-size="${H * 0.52}" fill="${s.text ?? '#fff'}">${s.name}</text>`),
			css: `top:0;left:0;width:100%;aspect-ratio:${W}/${H}`,
		};
	}
	const w = WIDTH[look][slot] * SCALE[size];
	if (icon) {
		const body = look === 'tag' ? `<circle cx="${right ? 56 : 44}" cy="44" r="36" fill="${s.dot}" stroke="#000" stroke-opacity=".55" stroke-width="10"/>` : `<path d="${right ? 'M0 0H100V100Z' : 'M0 0H100L0 100Z'}" fill="${s.dot}"/>`;
		return { img: uri('100 100', body), css: place(w, 1, 1) };
	}
	// a thin light edge: a black mark on a black picture would not be seen
	const edge = (d: string): string => `<path d="${d}" stroke="#fff" stroke-opacity=".3" stroke-width="2" fill="none"/>`;
	let body: string;
	if (look === 'corner') body = `<path d="${right ? 'M0 0H100V100Z' : 'M0 0H100L0 100Z'}" fill="${s.bg}"/>${edge(right ? 'M0 0L100 100' : 'M100 0L0 100')}${logo(right ? 57 : 8, 8, 35)}`;
	else if (look === 'ribbon')
		body = `<path d="${right ? 'M0 0H46L100 54V100Z' : 'M54 0H100L0 100V54Z'}" fill="${s.bg}"/>${edge(right ? 'M0 0L100 100M46 0L100 54' : 'M100 0L0 100M54 0L0 54')}${right ? logo(61.5, 38.5, 28, 'rotate(45) translate(-14 -14)') : logo(38.5, 38.5, 28, 'rotate(-45) translate(-14 -14)')}`;
	else body = `<rect x="14" y="14" width="72" height="72" rx="16" fill="${s.bg}"/><rect x="15" y="15" width="70" height="70" rx="15" fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="2"/>${logo(29, 29, 42)}`;
	return { img: uri('100 100', body), css: place(w, 1, 1) };
}

export const picsFor = (k: string, slot: Slot) => PICS.filter((p) => p.k === k && p.slot === slot);

/** A picture somebody made. Steam cuts the sides off wide pictures (16:9 instead of 920:430), so there the same mark is a larger share. */
export function drawPic(id: string, slot: Slot): Mark | null {
	const p = PICS.find((x) => x.id === id && x.slot === slot);
	if (!p) return null;
	if (p.h > 95) return { img: p.img, css: `top:0;left:0;height:100%;aspect-ratio:${p.ar}` };
	return { img: p.img, css: `top:0;left:0;width:${p.w > 95 ? 100 : +(p.w * (slot === 'wide' ? 1.2 : 1)).toFixed(2)}%;aspect-ratio:${p.ar}` };
}

/** The user's own transparent picture: cut to what is drawn on it, and kept at the edge it was drawn at. */
export function placeOwn(box: { x: number; y: number; w: number; h: number }, W: number, H: number, img: string): Mark {
	const pc = (v: number, of: number): number => +((100 * v) / of).toFixed(2);
	const x = box.x > W - box.x - box.w ? `right:${pc(W - box.x - box.w, W)}%` : `left:${pc(box.x, W)}%`;
	const y = box.y > H - box.y - box.h ? `bottom:${pc(H - box.y - box.h, H)}%` : `top:${pc(box.y, H)}%`;
	return { img, css: `${x};${y};width:${pc(box.w, W)}%;aspect-ratio:${box.w}/${box.h}` };
}
/** Which kind of picture an own PNG was made for, by its shape. */
export const slotOfShape = (w: number, h: number): Slot => (w / h < 0.85 ? 'cover' : w / h < 1.3 ? 'icon' : w / h < 2.6 ? 'wide' : 'hero');
