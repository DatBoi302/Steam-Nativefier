import { breaks } from './diag/breaks';
import { ensureLibraryShown, onLocation } from './pageWatcher';

/**
 * The one place that decides which window of ours lies over which. Every window calls `openLayer(host)` instead of choosing a number:
 *   - the newest is on top, whatever the order they were opened in; opening one that is already there brings it to the front (`raiseLayer`)
 *   - all of them stay under Steam's own dialogs (1500) and menus (1600), so a question of Steam's is never hidden behind us
 *   - a shop (`view`) and Steam's own web pages are native windows that no element can cover: what was open before waits unseen and returns after
 *   - Escape is for the window on top only (`escFor`)
 * Small floating things (tooltips, picture previews, menus) keep their own high numbers: they always belong to the window on top.
 * Run diagnostics tries all this (`ui.layers`), and lists every big layer that did not come through here.
 */
interface Opt {
	/** stays in front of every other window (Run diagnostics), and Steam's web page is hidden while it shows */
	stay?: boolean;
	/** a shop: what lies under it is hidden until it closes */
	view?: boolean;
	/** lives inside a library page, under every window; only takes part in Escape */
	page?: boolean;
}
const BASE = 1000;
const STAY = 1400;
export const LAYER = 'data-gpe-layer';
const POPUPS = '.gpe-cm-host, .gs-menu:not(.leaving), .gpe-select-list';

let layers: Array<Opt & { h: HTMLElement }> = [];
const g = globalThis as any;
const path = (): string => String(g.MainWindowBrowserManager?.m_lastLocation?.pathname ?? '');
const webPage = (): boolean => path().startsWith('/browser');
const live = (h: HTMLElement): boolean => h.isConnected && !h.classList.contains('leaving');

let webHidden = false;
/** Steam's web page lies over everything in the window, so it is switched off for as long as a `stay` window shows. */
function web(hide: boolean): void {
	try {
		if (hide || webHidden) g.MainWindowBrowserManager?.m_browser?.SetVisible?.(!hide);
		webHidden = hide;
	} catch {
		/* a Steam without it: the web page covers the window, as before */
	}
}

function arrange(): void {
	layers = layers.filter((l) => l.h.isConnected);
	const wins = layers.filter((l) => !l.page && live(l.h));
	const view = wins.map((l) => !!l.view).lastIndexOf(true);
	wins.forEach((l, i) => {
		l.h.style.zIndex = String(breaks.layers ? BASE + wins.length - i : l.stay ? STAY : BASE + i);
		l.h.classList.toggle('gpe-under', !l.stay && (i < view || webPage()));
	});
	const stay = wins.some((l) => l.stay);
	if (stay && webPage()) web(true);
	else if (webHidden) {
		if (webPage()) web(false);
		webHidden = false;
	}
}

const watched = new WeakSet<Document>();
let esc: { e: Event; top: HTMLElement | null } | null = null;
function watch(doc: Document): void {
	if (watched.has(doc)) return;
	watched.add(doc);
	const win = doc.defaultView as any;
	new win.MutationObserver(() => layers.some((l) => !l.h.isConnected) && arrange()).observe(doc.body, { childList: true });
	// before any window's own listener (they sit on the document): who is on top is settled once per key press, or the next window would take the same press
	win.addEventListener('keydown', (e: KeyboardEvent) => e.key === 'Escape' && (esc = { e, top: doc.querySelector(POPUPS) ? null : topLayer() }), true);
}

/** The window in front (null: none is open). */
export function topLayer(): HTMLElement | null {
	const seen = layers.filter((l) => live(l.h) && !l.h.classList.contains('gpe-under') && !l.h.classList.contains('gpe-dg-dock'));
	return (seen.filter((l) => !l.page).pop() ?? seen.pop())?.h ?? null;
}

/** Is this Escape meant for `h`? Not when another window lies over it, or a menu is open (that closes first). */
export const escFor = (h: HTMLElement | null, e: Event): boolean => !!h && (esc?.e === e ? esc.top === h : topLayer() === h);

/** Is any window of ours open (not counting the ones inside a page)? */
export const anyWindow = (): boolean => layers.some((l) => !l.page && live(l.h));

/** Puts a window's host on the page, in front. The closer only has to remove it (a `leaving` class counts as closed). */
export function openLayer(h: HTMLElement, opt: Opt = {}): void {
	const doc = h.ownerDocument;
	h.setAttribute(LAYER, opt.stay ? 'stay' : opt.view ? 'view' : opt.page ? 'page' : 'window');
	if (!opt.page) {
		h.style.position = 'fixed';
		if (h.parentElement !== doc.body) doc.body.appendChild(h);
	}
	layers = layers.filter((l) => l.h !== h);
	const at = opt.stay ? -1 : layers.findIndex((l) => l.stay);
	layers.splice(at < 0 ? layers.length : at, 0, { ...opt, h });
	watch(doc);
	arrange();
	if (!opt.page && !opt.stay && path() && !path().startsWith('/library')) void ensureLibraryShown().then(arrange);
}

export function raiseLayer(h: HTMLElement): void {
	const l = layers.find((x) => x.h === h);
	if (l) openLayer(h, l);
}

onLocation(() => {
	if (!layers.length) return;
	arrange();
	// Steam switches its web page on a moment after the route
	if (layers.some((l) => l.stay)) for (const ms of [60, 250, 700, 1500]) setTimeout(arrange, ms);
});
(g as any).__gpeLayers = { list: () => layers.map((l) => ({ is: l.h.getAttributeNames().filter((a) => a.startsWith('data-gpe-') && a !== LAYER).join() || l.h.className, z: l.h.style.zIndex, under: l.h.classList.contains('gpe-under'), live: live(l.h) })), arrange };
