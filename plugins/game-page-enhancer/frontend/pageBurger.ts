import { breaks } from './diag/breaks';
import { restOf, timed } from './pageCost';
import { getLibraryDocument } from './dom';
import { getCurrentAppid, onAppPage, onNavigate } from './pageWatcher';
import { isPageSettingsOpen, setPageSettingsOpen, subscribePageSettings, togglePageSettings } from './pageSettingsStore';
import { steamSel } from './steamSelectors';
import { themed } from './themeColors';

/**
 * The page-settings button: an animated hamburger at the right end of the tab row (Store Page / Community Hub / ...), on every game's
 * page, native or not. It replaces the gear that used to sit in the Links widget.
 *
 * The three bars are paths of one SVG drawn with stroke-dasharray / -dashoffset (the technique of Tamino Martinius' "Hamburger Menu
 * Animations", Docs/snippets): each bar is a long path of which only a short stretch is visible. Moving the visible stretch makes the
 * bars slide (hover: the bars stagger apart and the middle one widens, a soft disc blooms behind) or makes the top and bottom bars
 * curl round into the two strokes of an X while the middle one retracts (open). Hover and pressed are deliberately different motions.
 * State is the `data-open` attribute, driven by pageSettingsStore, so the Manage menu entry and Esc keep the button honest.
 */

const MARK = 'data-gpe-burger';
const HOST = 'data-gpe-burger-host';
const STYLE_ID = 'gpe-burger-styles';
const STYLE_VERSION = '6';

const EASE = 'cubic-bezier(.645,.045,.355,1)';

const CSS = `
[${HOST}] { position: relative; z-index: 0; } /* a layer of its own, or our button shows through Steam's play bar when the page is scrolled under it */
.gpe-burger { position: absolute; right: 2px; top: 50%; width: 38px; height: 38px; margin-top: -19px; display: flex; align-items: center; justify-content: center; border-radius: 50%;
	cursor: pointer; color: color-mix(in srgb, var(--gpe-row, #fff) 72%, transparent); outline: none; -webkit-tap-highlight-color: transparent; z-index: 3; user-select: none; -webkit-user-select: none; transition: color .25s ease; }
.gpe-burger:hover, .gpe-burger:focus-visible { color: var(--gpe-accent, #fff); }
/* a theme shows neither the tab row nor the play bar's buttons: the button floats at the top right of the page */
.gpe-burger.free { position: absolute; right: 14px; top: 14px; margin: 0; z-index: 30; color: #fff; background: rgba(0,0,0,.55); }
/* last resort, when no tab row ever appears (Steam changed its markup): the button joins the icons at the right of the play bar */
.gpe-burger.inline { position: relative; right: auto; top: auto; order: 100; margin: 0 0 0 4px; width: 32px; height: 32px; flex: none; align-self: center; }
.gpe-burger.inline svg { width: 40px; height: 40px; }
.gpe-burger svg { width: 46px; height: 46px; overflow: visible; flex: none; transition: transform .8s ${EASE}; pointer-events: none; }
.gpe-burger circle { display: none; fill: currentColor; fill-opacity: .13; opacity: 0; transform: scale(.35); transform-origin: 50px 50px; transition: opacity .3s ease, transform .5s cubic-bezier(.3,1.5,.5,1); }
.gpe-burger:hover circle, .gpe-burger:focus-visible circle { opacity: 1; transform: scale(1); }
.gpe-burger:active circle { transform: scale(.82); }
.gpe-burger path { fill: none; stroke: currentColor; stroke-width: 5.2; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: var(--len) var(--total); stroke-dashoffset: var(--off);
	transition: stroke-dasharray .8s ${EASE}, stroke-dashoffset .8s ${EASE}; }
.gpe-burger .b1, .gpe-burger .b3 { --total: 126.64183044433594; --len: 24; --off: -38; }
.gpe-burger .b2 { --total: 70; --len: 24; --off: -38; }
/* hover: the bars stagger apart, the middle bar stretches */
.gpe-burger:hover:not([data-open]) .b1, .gpe-burger:focus-visible:not([data-open]) .b1 { --off: -32; }
.gpe-burger:hover:not([data-open]) .b3, .gpe-burger:focus-visible:not([data-open]) .b3 { --off: -44; }
.gpe-burger:hover:not([data-open]) .b2, .gpe-burger:focus-visible:not([data-open]) .b2 { --len: 38; --off: -31; }
/* open: the outer bars curl into the X, the middle one disappears, the whole mark makes a quarter turn */
.gpe-burger[data-open] svg { transform: rotate(90deg); }
.gpe-burger[data-open] .b1, .gpe-burger[data-open] .b3 { --len: 22.627416998; --off: -94.1149185097; }
.gpe-burger[data-open] .b2 { --len: 0; --off: -50; }
.gpe-burger[data-open]:hover svg { transform: rotate(90deg) scale(1.14); }
@media (prefers-reduced-motion: reduce) { .gpe-burger svg, .gpe-burger path, .gpe-burger circle { transition: none; } }
`;

const SVG =
	'<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="38"/>' +
	'<path class="b1" d="M0 40h62c13 0 6 28-4 18L35 35"/><path class="b2" d="M0 50h70"/><path class="b3" d="M0 60h62c13 0 6-28-4-18L35 65"/></svg>';

function ensureStyle(doc: Document) {
	let style = doc.getElementById(STYLE_ID) as HTMLStyleElement | null;
	if (!style) {
		style = doc.createElement('style');
		style.id = STYLE_ID;
		doc.head.appendChild(style);
	}
	if (style.getAttribute('data-v') === STYLE_VERSION) return;
	style.setAttribute('data-v', STYLE_VERSION);
	style.textContent = themed(CSS);
}

function sync(doc: Document) {
	const open = isPageSettingsOpen();
	doc.querySelectorAll(`[${MARK}]`).forEach((b) => {
		if (open) b.setAttribute('data-open', '1');
		else b.removeAttribute('data-open');
		b.setAttribute('aria-expanded', String(open));
		(b as HTMLElement).title = open ? 'Close' : 'Page settings';
	});
}

function make(doc: Document): HTMLElement {
	const b = doc.createElement('div');
	b.setAttribute(MARK, '1');
	b.className = 'gpe-burger';
	b.setAttribute('role', 'button');
	b.setAttribute('aria-label', 'Page settings');
	b.tabIndex = 0;
	b.innerHTML = SVG;
	b.addEventListener('click', (e) => {
		e.stopPropagation();
		togglePageSettings();
	});
	b.addEventListener('keydown', (e) => {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			togglePageSettings();
		}
	});
	return b;
}

/** Is this element shown, and big enough to hold the button? Themes hide the tab row, or fold it into a small menu. */
const shows = (e: Element, w = 1): boolean => {
	const r = e.getBoundingClientRect();
	return r.width >= w && r.height >= 12 && getComputedStyle(e).visibility !== 'hidden';
};
/** The button in the colour of the writing beside it, whatever the theme made of that. */
function tint(b: HTMLElement, beside: Element | null | undefined): void {
	const c = beside && getComputedStyle(beside).color;
	if (!c) return;
	const now = c.replace(/rgba\((.+),[^,]+\)/, 'rgb($1)');
	if (b.parentElement?.hasAttribute(HOST)) ink = now;
	b.style.setProperty('--gpe-row', now);
}

const FOLD_MS = 900; // themes have arranged the page by now

/** What is left of an element after every box around it has cut it off; null when nothing can be seen. */
type Part = { left: number; top: number; right: number; bottom: number; away?: boolean };
function shownPart(e: Element): Part | null {
	const r = e.getBoundingClientRect();
	const b: Part = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
	let pane: { top: number; bottom: number } | null = null; // what can be seen of the box it scrolls in
	let faint = 1;
	if (getComputedStyle(e).visibility === 'hidden') return null;
	let pos = 'static'; // an element that is placed freely is only cut off by the boxes it is placed in
	for (let x: Element | null = e; x; x = x.parentElement) {
		const c = getComputedStyle(x);
		faint *= Number(c.opacity);
		const holds = c.position !== 'static' || c.transform !== 'none';
		const passes = x !== e && (pos === 'fixed' ? c.transform === 'none' : pos === 'absolute' && !holds);
		if (x === e || !passes) pos = c.position;
		if (c.display === 'none' || faint < 0.15) return null;
		if (x === e || passes || (c.overflowX === 'visible' && c.overflowY === 'visible')) continue;
		const q = x.getBoundingClientRect();
		b.left = Math.max(b.left, q.left);
		b.right = Math.min(b.right, q.right);
		// what lies above or below in a page that scrolls is not cut off
		if (pane) {
			// what lies around the scrolling box cuts that box, not the element: that one can be scrolled to
			pane.top = Math.max(pane.top, q.top);
			pane.bottom = Math.min(pane.bottom, q.bottom);
			if (!breaks.edge) continue;
		}
		if (x.scrollHeight > x.clientHeight + 4 && /auto|scroll/.test(c.overflowY)) {
			pane = { top: q.top, bottom: q.bottom };
			continue;
		}
		b.top = Math.max(b.top, q.top);
		b.bottom = Math.min(b.bottom, q.bottom);
	}
	const mid = (b.top + b.bottom) / 2;
	if (pane && (mid < pane.top || mid > pane.bottom)) b.away = true;
	return b.right - b.left > Math.max(20, r.width - 3) && b.bottom - b.top > 16 ? b : null;
}

/** Placed is not the same as there: can the button be seen whole, and pressed? `idle`: Steam's second, sticky play bar takes no clicks until one scrolls. */
export function standing(b: Element): 'ok' | 'idle' | 'hidden' | 'covered' {
	if (getComputedStyle(b).pointerEvents === 'none') return 'idle';
	const r = shownPart(b);
	if (!r) return 'hidden';
	if (r.away) return 'ok'; // below the edge of the window (a small one, or a tall banner): nothing lies over it, it only has to be scrolled to
	const top = b.ownerDocument.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
	return !top || b.contains(top) || top.contains(b) ? 'ok' : 'covered';
}

const linksOf = (row: Element): Element[] => Array.from(row.querySelectorAll('a, [role="link"], [role="button"]:not(.gpe-burger)')).filter((e) => e.getBoundingClientRect().width > 4 && getComputedStyle(e).visibility !== 'hidden');

/**
 * A window lies over the page (the achievements of the game, a dialog, our own settings): what can be seen now says nothing about the page.
 * Until 0.5.2 that counted as "the theme hides the row", and a second and third button stood on top of the window.
 */
export function underWindow(doc: Document): boolean {
	if (breaks.overwin) return false;
	if (/^\/library\/app\/\d+\/./.test(String((globalThis as any).MainWindowBrowserManager?.m_lastLocation?.pathname ?? ''))) return true;
	const w = doc.documentElement.clientWidth;
	const h = doc.documentElement.clientHeight;
	const page = doc.querySelector(steamSel('appMain', 'AppDetailsMain'));
	for (let e = doc.elementFromPoint(w / 2, h / 2); e && !(page && e.contains(page)); e = e.parentElement) {
		const r = e.getBoundingClientRect();
		if (getComputedStyle(e).position === 'fixed' && r.width > w * 0.9 && r.height > h * 0.8) return true;
	}
	return false;
}

/** A row that is only as wide as its links has no free end: it gets one. */
function makeRoom(row: HTMLElement, b: Element): void {
	const at = b.getBoundingClientRect();
	const last = Math.max(0, ...linksOf(row).filter((e) => Math.abs(e.getBoundingClientRect().top - at.top) < 40).map((e) => e.getBoundingClientRect().right));
	if (last > at.left + 6) row.style.setProperty('padding-right', '46px', 'important');
}

/** Empty, and not reaching the end of the page: the button would float somewhere in the middle. */
const strayRow = (row: Element, page: Element | null): boolean => {
	if (!page || linksOf(row).length) return false;
	return page.getBoundingClientRect().right - row.getBoundingClientRect().right > 160;
};

/** Puts the button at the end of the tab row (`.LinksSectionBody`), where Steam's own row or ours has just rendered. False: no row to use. */
const measured = new WeakMap<Element, string>();
const rowsOf = (doc: Document): HTMLElement[] => {
	const col = steamSel('columns', 'ColumnContainer');
	return Array.from(doc.querySelectorAll<HTMLElement>(steamSel('links', 'LinksSectionBody'))).filter((r) => !r.closest(col)); // the tab row only (the columns have link widgets of their own)
};
let ink = ''; // the colour it had on the last page: right from the first picture on
const settledNow = (): boolean => Date.now() - pageStart > (rowHides ? 120 : FOLD_MS); // a theme that hid the row on the last page hides it on this one: no detour over the row first
const keyOf = (row: Element, appid: number): string => `${appid} ${settledNow()} ${row.childElementCount} ${row.querySelectorAll('a, [role="link"], [role="button"]').length}`;
const same = (row: Element, appid: number): boolean => {
	const b = row.querySelector(`[${MARK}]`);
	return !!b && measured.get(b) === keyOf(row, appid);
};
function place(doc: Document, row: HTMLElement): HTMLElement {
	const b = make(doc);
	if (ink) b.style.setProperty('--gpe-row', ink);
	row.setAttribute(HOST, '1');
	row.appendChild(b);
	return b;
}
/**
 * Asking for a size while a page is being built makes Steam lay out everything at once, up to 390 ms on this PC, and it does it again right after. So
 * the button is put up without a question, and looked at once the picture is drawn: the same answers are free then.
 */
const looks = new Set<() => void>();
function afterPicture(doc: Document, run: () => void): void {
	if (breaks.burgernow) return run();
	looks.add(run);
	if (looks.size > 1) return;
	const go = (): void => {
		const all = [...looks];
		looks.clear();
		all.forEach((f) => f());
	};
	const view = doc.defaultView ?? window;
	view.requestAnimationFrame(() => view.setTimeout(go, 0));
	setTimeout(go, 400); // Steam is covered: no pictures are drawn
}
/** `quick`: something changed somewhere on the page. Measuring makes Steam lay the page out at once, so a row with the same links is left alone. */
function ensure(doc: Document, appid: number, quick = false): boolean {
	if (getCurrentAppid() !== appid) return false;
	// already standing in for a row the theme hides: nothing to measure again
	if (doc.querySelector('.gpe-burger[data-fold]')) return true;
	const settled = settledNow();
	const page = doc.querySelector(steamSel('appMain', 'AppDetailsMain'));
	let rows = 0;
	let hidden = 0;
	rowsOf(doc).forEach((row) => {
		const b = row.querySelector<HTMLElement>(`[${MARK}]`) ?? place(doc, row);
		const key = keyOf(row, appid);
		if (quick && measured.get(b) === key) return void rows++;
		measured.set(b, key);
		// links that come or go later change where the button belongs
		const count = String(linksOf(row).length);
		if (b.getAttribute('data-seen') !== count) {
			tint(b, linksOf(row)[0] ?? row);
			if (settled && !breaks.burger) {
				if (underWindow(doc)) {
					measured.delete(b); // looked at again once the window is gone
					return void rows++;
				}
				const s = standing(b);
				const gone = !shows(row, 260) || s === 'hidden' || s === 'covered';
				if (gone || strayRow(row, page)) {
					if (gone) rowHides = true;
					hidden++;
					b.remove();
					row.removeAttribute(HOST);
					return;
				}
				rowHides = false;
				makeRoom(row, b);
				b.setAttribute('data-seen', count);
			}
		}
		rows++;
	});
	// the tab row arrived after the play-bar copy was placed: one button is enough
	if (rows) doc.querySelectorAll(`.gpe-burger.inline[${MARK}]`).forEach((b) => b.remove());
	if (!rows && hidden) {
		ensureInline(doc, appid, true);
		return true;
	}
	sync(doc);
	return rows > 0;
}

/**
 * Every page gets a tab row (Steam's, or ours from libraryLinks, empty for an unmatched game). Another place is only for a row that never
 * comes or that the theme hides. Tried in turn, each looked at before it counts: among the play bar's buttons, beside the one button of it a
 * theme still shows, at the top right of the page.
 */
function ensureInline(doc: Document, appid: number, fold = false) {
	if (getCurrentAppid() !== appid || doc.querySelector(`[${HOST}] [${MARK}]`) || underWindow(doc)) return;
	const put = (how: string, at: (b: HTMLElement) => void, beside?: Element | null): boolean => {
		const b = make(doc);
		b.classList.add(how);
		if (fold) b.setAttribute('data-fold', '');
		at(b);
		if (beside) tint(b, beside);
		const s = standing(b);
		if (s === 'hidden' || s === 'covered') b.remove();
		return s === 'ok';
	};
	const boxes = Array.from(doc.querySelectorAll(steamSel('playbar', 'AppButtonsContainer')));
	const has = Array.from(doc.querySelectorAll(`.gpe-burger.inline, .gpe-burger.free`));
	if (has.some((b) => standing(b) === 'ok')) return sync(doc);
	has.forEach((b) => b.remove());
	let shown = false;
	for (const box of boxes) if (put('inline', (b) => box.insertBefore(b, box.firstChild), box.querySelector('svg')?.parentElement)) shown = true;
	if (!shown) {
		const left = Array.from(doc.querySelectorAll(`${steamSel('playbar', 'MenuButton')}:not([data-gpe-info], [data-gpe-collapse-all], [data-gpe-fromstore])`)).filter((e) => standing(e) === 'ok');
		const last = left[left.length - 1];
		// in a row with the others; or, when the theme has put this one somewhere by itself, right beside it
		const beside = (b: HTMLElement): void => {
			last.after(b);
			const g = last.getBoundingClientRect();
			b.style.cssText = 'position: absolute; margin: 0; left: 0; top: 0;';
			const o = b.getBoundingClientRect();
			b.style.left = `${g.right + 8 - o.left}px`;
			b.style.top = `${g.top + (g.height - o.height) / 2 - o.top}px`;
		};
		if (last) shown = put('inline', beside, last);
	}
	const page = doc.querySelector<HTMLElement>(steamSel('appMain', 'AppDetailsMain'));
	if (!shown && page)
		put('free', (b) => {
			page.appendChild(b);
			// a collection's name can stand in that corner: below it then. A theme can have a whole column of links there: beside it, further left
			const words = Array.from(page.querySelectorAll('span, div, a')).filter((e) => !b.contains(e) && !e.children.length && e.textContent?.trim()).map((e) => e.getBoundingClientRect()).filter((q) => q.width > 4);
			const r = b.getBoundingClientRect();
			const under = (dx: number, dy: number, room = 0): DOMRect[] => words.filter((q) => q.right > r.left - dx - room && q.left < r.right - dx + room && q.bottom > r.top + dy && q.top < r.bottom + dy);
			const first = under(0, 0);
			if (!first.length) return;
			const down = Math.max(...first.map((q) => q.bottom)) - r.top + 8;
			let left = 0;
			if (under(0, down).length) for (left = 20; left < page.clientWidth * 0.6 && under(left, 0, 28).length; ) left += 20;
			if (left && left < page.clientWidth * 0.6) b.style.right = `${14 + left}px`;
			else b.style.top = `${14 + down}px`;
		});
	sync(doc);
}

/** Themes that work with a script move things after the page has opened: is the button still there? If not, it is placed anew. */
function again(doc: Document, appid: number): void {
	if (getCurrentAppid() !== appid || breaks.burger || underWindow(doc)) return;
	const all = Array.from(doc.querySelectorAll<HTMLElement>(`[${MARK}]`));
	const row = all.find((b) => b.hasAttribute('data-seen'));
	// it left an empty row, and the links have come since
	const late = !row && Array.from(doc.querySelectorAll(steamSel('links', 'LinksSectionBody'))).some((r) => !r.closest(steamSel('columns', 'ColumnContainer')) && shows(r, 260) && linksOf(r).length > 0);
	if (late && !rowHides) {
		all.forEach((b) => b.remove());
		ensure(doc, appid);
		return;
	}
	if (row) makeRoom(row.parentElement!, row);
	if (!all.length || all.some((b) => standing(b) === 'ok')) return;
	all.forEach((b) => (b.parentElement?.removeAttribute(HOST), b.remove()));
	ensure(doc, appid);
}

let timers: Array<ReturnType<typeof setTimeout>> = [];
let watcher: MutationObserver | null = null;
let queued = 0;

/**
 * The tab row and the play bar are re-rendered by React (a store lookup finishing, another plugin's row, a theme) and can drop the
 * button: an observer puts it back in the same frame instead of waiting for the next page visit. A page still without a tab row after
 * NO_ROW_MS gets the play-bar copy.
 */
const NO_ROW_MS = 5500; // mounting our row gives up on the page's columns after 5 s
let pageStart = 0;
let rowHides = false; // what the theme did with the row on the last page
let fresh = true; // a new page, not the same one looked at again
function watch(doc: Document, appid: number) {
	watcher?.disconnect();
	const started = pageStart;
	let full = false;
	let rows: HTMLElement[] = [];
	const check = (quick = true): void => {
		queued = 0;
		if (getCurrentAppid() !== appid) {
			watcher?.disconnect();
			return;
		}
		// the rows of a moment ago are all still there, each with its button and as many links: nothing to look for in the whole page
		if (quick && rows.length && !breaks.burgernow && rows.every((r) => r.isConnected && same(r, appid))) return;
		rows = rowsOf(doc);
		if (!doc.querySelector('.gpe-burger[data-fold]')) for (const row of rows) if (!row.querySelector(`[${MARK}]`)) place(doc, row);
		// the first look of a page counts more than the quick ones that come while it waits
		full ||= !quick;
		afterPicture(doc, () => {
			const q = !full;
			full = false;
			if (getCurrentAppid() !== appid) return;
			if (!timed('page menu button', () => ensure(doc, appid, q)) && Date.now() - started >= NO_ROW_MS) ensureInline(doc, appid);
		});
	};
	const view = doc.defaultView ?? window;
	watcher = new MutationObserver(() => {
		if (queued) return;
		const rest = restOf('page menu button');
		if (!rest) queued = view.requestAnimationFrame(() => check());
		else (queued = 1), setTimeout(() => check(), rest);
	});
	watcher.observe(doc.body, { childList: true, subtree: true });
	check(false);
}

export function startPageBurger() {
	subscribePageSettings(() => sync(getLibraryDocument()));
	// every page starts with the panel closed
	onNavigate((_appid, info) => {
		if (info.refresh) return;
		fresh = true;
		setPageSettingsOpen(false);
	});
	onAppPage((appid) => {
		const doc = getLibraryDocument();
		ensureStyle(doc);
		timers.forEach(clearTimeout);
		// the observer may have been attached before the page node existed: re-attach a few times (each is a no-op once the button is in place)
		if (fresh) {
			pageStart = Date.now();
			// Steam keeps parts of the page for the next game: a button that stood in for a row there is not the answer here
			doc.querySelectorAll('.gpe-burger[data-fold], .gpe-burger.free').forEach((b) => b.remove());
			doc.querySelectorAll('.gpe-burger[data-seen]').forEach((b) => b.removeAttribute('data-seen'));
		}
		fresh = false;
		timers = [0, 300, 650, 1200, 2500, NO_ROW_MS].map((ms) => setTimeout(() => watch(doc, appid), ms));
		timers.push(...[1500, 3000, 6000].map((ms) => setTimeout(() => afterPicture(doc, () => timed('page menu button', () => again(doc, appid))), ms)));
	});
}
