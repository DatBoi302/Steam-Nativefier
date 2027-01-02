import { getLibraryDocument } from './dom';
import { breaks } from './diag/breaks';
import { timed } from './pageCost';
import { onNavigate } from './pageWatcher';
import { steamSel } from './steamSelectors';

/**
 * Remembers how far a game page was scrolled when the user left it, and puts the page back there when they return to it:
 * through the back / forward arrows, or from an article / community page / the store via the "Library" tab. A game opened from
 * the library list (or from another game's page) starts at the top, like a new page. Remembered for 45 minutes.
 *
 * The page is rebuilt on every visit, so the position can only be restored once its content is tall enough again; the news
 * list that was opened further (activityFeed.tsx) and the widgets the user folded (widgetCollapse.ts) come back as they were
 * left, which is what makes the remembered offset line up with the same content.
 */

const MEMORY_MS = 45 * 60 * 1000;
const saved = new Map<number, { y: number; at: number }>();

/** The page's scroller and where it stands, told by its own scroll events: asking would make Steam lay out the page once more at every page change. */
let known: { el: HTMLElement; y: number } | null = null;
const heard = new WeakSet<Document>();
function hear(doc: Document): void {
	if (heard.has(doc)) return;
	heard.add(doc);
	doc.addEventListener(
		'scroll',
		(e) => {
			const el = e.target as HTMLElement;
			if (breaks.scrollmem) return;
			if (el === known?.el || (el.nodeType === 1 && el.querySelector(steamSel('columns', 'ColumnContainer')))) known = { el, y: el.scrollTop };
		},
		{ capture: true, passive: true },
	);
}

/** Run diagnostics: the place remembered for a game page (0: none). */
export const placeOf = (appid: number): number => saved.get(appid)?.y ?? 0;

export function scrollerOf(doc: Document): HTMLElement | null {
	const view = doc.defaultView;
	let el: Element | null = doc.querySelector(steamSel('columns', 'ColumnContainer'));
	while (el && el !== doc.body && view) {
		const overflow = view.getComputedStyle(el).overflowY;
		if (/(auto|scroll)/.test(overflow) && el.scrollHeight > el.clientHeight + 5) return el as HTMLElement;
		el = el.parentElement;
	}
	return null;
}

let leaving: number | null = null; // the game page showing right now (null: some other page)
let restoreToken = 0;

/** `sure`: the page was at its top when it was left. Then nothing is measured as long as no scroll is heard: each question makes Steam lay out a page that is still growing. */
function restore(appid: number, y: number, sure = false) {
	const token = ++restoreToken;
	const doc = getLibraryDocument();
	let touched = false;
	const stop = () => {
		touched = true;
	};
	// the user took over: wheel / drag / keys on the page cancel the restore
	const opts = { capture: true, passive: true } as const;
	doc.addEventListener('wheel', stop, opts);
	doc.addEventListener('mousedown', stop, opts);
	doc.addEventListener('keydown', stop, opts);
	const finish = () => {
		doc.removeEventListener('wheel', stop, opts);
		doc.removeEventListener('mousedown', stop, opts);
		doc.removeEventListener('keydown', stop, opts);
	};
	const started = Date.now();
	let settledAt = 0;
	let sc: HTMLElement | null = known?.el ?? null;
	const step = () => timed('scroll place', look);
	const look = () => {
		if (token !== restoreToken || touched || leaving !== appid || Date.now() - started > 4000) return finish();
		if (sure && known && known.y <= 2) {
			if (Date.now() - started > 1000) return finish();
			setTimeout(step, 100);
			return;
		}
		if (sure && known) sc = known.el;
		sure = false;
		if (!sc?.isConnected) sc = scrollerOf(doc); // finding it makes Steam restyle the page: once
		if (sc) known = { el: sc, y: sc.scrollTop };
		if (sc && sc.scrollHeight - sc.clientHeight >= y - 2) {
			if (Math.abs(sc.scrollTop - y) > 2) {
				sc.scrollTop = y;
				settledAt = 0;
			} else if (!settledAt) {
				settledAt = Date.now();
			} else if (Date.now() - settledAt > 700) {
				return finish(); // stayed put for a while: done
			}
		}
		setTimeout(step, 100);
	};
	setTimeout(step, 150);
}

export function startScrollMemory() {
	onNavigate((appid, info) => {
		if (info.refresh) return; // a setting changed: the page stays where it is
		hear(getLibraryDocument());
		// leaving a game page: the last place its scroller told us of
		if (leaving !== null) {
			if (known && known.y > 120) saved.set(leaving, { y: known.y, at: Date.now() });
			else saved.delete(leaving);
		}
		const top = !!known && known.y <= 2;
		if (known && !breaks.scrollmem) known.y = 0; // the next page has not been scrolled; what the last one told does not count for it
		leaving = appid;
		if (appid === null) return;
		const hit = saved.get(appid);
		// back / forward, or arriving from outside the library (an article, the community hub, the store): a return.
		// Coming from the list or from another game's page: a fresh visit that starts at the top.
		const fromLibrary = info.from === '' || info.from.startsWith('/library');
		const returning = info.action === 'POP' || !fromLibrary;
		if (hit && Date.now() - hit.at <= MEMORY_MS && returning) return restore(appid, hit.y);
		// Steam re-uses the page's scroller from one game to the next and can leave it wherever the previous game was scrolled to
		if (!returning) restore(appid, 0, top);
	});
}
