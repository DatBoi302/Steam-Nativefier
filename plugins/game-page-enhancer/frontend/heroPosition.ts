import { breaks } from './diag/breaks';
import { getLibraryDocument } from './dom';

/**
 * Which part of its header picture a game shows, kept by this plugin (the editor is `heroEditor.tsx`). Steam always fills the header from the middle
 * of the picture; with another header height or a picture of another shape that cuts off the wrong side. Kept as a place in percent (0 = left / top,
 * 100 = right / bottom) and a zoom, so it holds in every window size without a measurement of ours: the style sheet (dom.ts) does the rest.
 */
export type HeroPos = { x: number; y: number; z: number };

const KEY = 'gpe-hero-pos-v1';
export const MAX_ZOOM = 3;
export const PLAIN: HeroPos = { x: 50, y: 50, z: 1 };

const all = (): Record<string, HeroPos> => {
	try {
		const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}');
		return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
	} catch {
		return {};
	}
};
const within = (n: unknown, lo: number, hi: number): boolean => typeof n === 'number' && n >= lo && n <= hi;

export function getHeroPos(appid: number): HeroPos | null {
	const p = all()[String(appid)];
	return p && within(p.x, 0, 100) && within(p.y, 0, 100) && within(p.z, 1, MAX_ZOOM) ? p : null;
}

export function setHeroPos(appid: number, p: HeroPos | null): void {
	const m = all();
	if (p && (p.x !== 50 || p.y !== 50 || p.z !== 1)) m[String(appid)] = p;
	else delete m[String(appid)];
	try {
		localStorage.setItem(KEY, JSON.stringify(m));
	} catch (e) {
		console.warn('[GamePageEnhancer] could not save the header position: ' + String(e));
	}
	applyHeroPos(appid);
	window.dispatchEvent(new Event('gpe-hero-changed'));
}

/** Puts a place on the open page (null: Steam's own). The editor calls it while the picture is dragged. */
export function showHeroPos(p: HeroPos | null): void {
	const root = getLibraryDocument().documentElement;
	if (!p || breaks.heropos) return root.removeAttribute('data-gpe-hero-pos');
	const f = (n: number) => `${Math.round(n * 1000) / 1000}%`;
	const cut = 1 - 1 / p.z; // what the zoom leaves out of the picture, shared between both sides by the place
	root.style.setProperty('--gpe-hero-at', `${f(p.x)} ${f(p.y)}`);
	root.style.setProperty('--gpe-hero-cut', `inset(${f(cut * p.y)} ${f(cut * (100 - p.x))} ${f(cut * (100 - p.y))} ${f(cut * p.x)})`);
	root.setAttribute('data-gpe-hero-pos', '1');
}

/** The place of `appid`, set before Steam draws its page (pageFlags.ts). */
export const applyHeroPos = (appid: number | null): void => showHeroPos(appid ? getHeroPos(appid) : null);

/** The picture as it lies over its box: `w`/`h` the box, `iw`/`ih` how large the whole picture is at zoom 1. */
export type Fit = { w: number; h: number; iw: number; ih: number };
export function fitOf(img: HTMLImageElement): Fit {
	const r = img.getBoundingClientRect();
	const k = Math.max(r.width / img.naturalWidth, r.height / img.naturalHeight);
	return { w: r.width, h: r.height, iw: img.naturalWidth * k, ih: img.naturalHeight * k };
}
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
/** How far the picture can go on each side, px (0 = it fits exactly there). */
export const roomOf = (f: Fit, z: number): { x: number; y: number } => ({ x: Math.max(0, f.iw * z - f.w), y: Math.max(0, f.ih * z - f.h) });

/** The picture moved by a distance in px, like it lies under the hand. */
export function moved(p: HeroPos, f: Fit, dx: number, dy: number): HeroPos {
	const r = roomOf(f, p.z);
	return { x: r.x < 1 ? p.x : clamp(p.x - (dx / r.x) * 100, 0, 100), y: r.y < 1 ? p.y : clamp(p.y - (dy / r.y) * 100, 0, 100), z: p.z };
}

/** Another zoom; the spot at `px`/`py` (px in the box) stays where it is. */
export function zoomed(p: HeroPos, f: Fit, to: number, px = f.w / 2, py = f.h / 2): HeroPos {
	const z = clamp(to, 1, MAX_ZOOM);
	const was = roomOf(f, p.z);
	const r = roomOf(f, z);
	const axis = (at: number, room0: number, room: number, spot: number) => (room < 1 ? at : clamp(((((spot + (at / 100) * room0) / p.z) * z - spot) / room) * 100, 0, 100));
	return { x: axis(p.x, was.x, r.x, px), y: axis(p.y, was.y, r.y, py), z };
}
