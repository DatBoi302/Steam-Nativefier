import { showCursorMenu, type MenuEntry } from './cursorMenu';
import { findClassModule } from 'millennium';
import { getLibraryDocument } from './dom';
import { ensureLibraryShown } from './pageWatcher';
import { getBrowserHistory, getBrowserHistoryClick, getBrowserHistoryKeep, getBrowserHistoryList, setBrowserHistoryList, type HistoryItem } from './prefs';
import { breaks } from './diag/breaks';
import { steamSel } from './steamSelectors';

/**
 * History of the pages opened in Steam's own browser (the store, community, anything opened with "Open in Steam") and in the store window
 * (Epic, GOG, itch.io), in one list. Steam's browser does not remember them. The address text at the top of a store / community page: a left click copies the page's link, a right click shows the last 20
 * pages to go back to (the two can be swapped in Settings). With "Remember After Steam Restarts" on they are kept in a pref, otherwise only
 * until Steam closes.
 */

const MAX = 20;
let memory: HistoryItem[] = [];
const GEN = '__gpeBrowserHistoryGen';

function list(): HistoryItem[] {
	return getBrowserHistoryKeep() ? getBrowserHistoryList() : memory;
}

function save(items: HistoryItem[]) {
	memory = items;
	if (getBrowserHistoryKeep()) setBrowserHistoryList(items);
}

/** `own`: seen in the store window (storeBrowser.tsx), and goes back there. */
export function record(url: string, own = false) {
	if (breaks.history && own) return;
	if (!getBrowserHistory() || !/^https?:\/\//i.test(url)) return;
	const items = list();
	if (items[0]?.url === url) return;
	save([{ url, at: Date.now(), ...(own && { own }) }, ...items.filter((i) => i.url !== url)].slice(0, MAX));
}

export function clearBrowserHistory() {
	save([]);
}

/** The address as a short line: no scheme, no `www.`, cut after 70 characters. */
export const shortUrl = (url: string) => {
	const s = url.replace(/^https?:\/\/(www\.)?/i, '');
	return s.length > 70 ? s.slice(0, 69) + '…' : s;
};

let openOwn: ((url: string) => void) | undefined;
/** The store window says how it opens a page. */
export const historyOpener = (f: (url: string) => void): void => void (openOwn = f);
function open(url: string, own?: boolean) {
	try {
		if (own && openOwn) return openOwn(url);
		(globalThis as any).MainWindowBrowserManager?.ShowURL?.(url);
	} catch (e) {
		console.warn('[GamePageEnhancer] could not open ' + url + ': ' + String(e));
	}
}

/** Copies without a field to select from: Steam's menu closes as soon as something else has the focus. */
function copyText(doc: Document, text: string): boolean {
	let done = false;
	const put = (e: ClipboardEvent) => {
		e.clipboardData?.setData('text/plain', text);
		e.preventDefault();
		e.stopImmediatePropagation();
		done = true;
	};
	doc.addEventListener('copy', put, true);
	try {
		doc.execCommand('copy');
	} finally {
		doc.removeEventListener('copy', put, true);
	}
	return done;
}

/** A small "Link copied" label over the address text for a moment. */
function copyLink(target: Element) {
	const g = globalThis as any;
	const url: string = g.MainWindowBrowserManager?.m_URL ?? '';
	if (!/^https?:\/\//i.test(url)) return;
	const doc = target.ownerDocument;
	try {
		copyText(doc, url);
	} catch (e) {
		console.warn('[GamePageEnhancer] could not copy the link: ' + String(e));
		return;
	}
	const r = target.getBoundingClientRect();
	const tip = doc.createElement('div');
	tip.textContent = 'Link copied';
	tip.style.cssText = `position:fixed;left:${r.left}px;top:${r.bottom + 4}px;z-index:99999;padding:3px 10px;border-radius:3px;background:#1b2838;color:#dcdedf;font-size:12px;pointer-events:none;box-shadow:0 2px 8px rgba(0,0,0,.5);transition:opacity .3s`;
	doc.body.appendChild(tip);
	setTimeout(() => (tip.style.opacity = '0'), 1100);
	setTimeout(() => tip.remove(), 1500);
}

/** Steam sizes the menu's popup window before the list is laid out and it comes out a little short (the last entries are cut off): grow it to its content. */
function fitHistoryPopup() {
	try {
		const g = globalThis as any;
		const first = list()[0];
		const mark = first ? shortUrl(first.url) : 'No pages yet';
		for (const p of g.g_PopupManager?.GetPopups?.() ?? []) {
			const w = p?.window ?? p?.m_popup;
			const d: Document | undefined = w?.document;
			if (!d || p?.m_strTitle !== 'Menu' || !Array.from(d.querySelectorAll(steamSel('ctxMenu', 'contextMenuItem'))).some((i) => (i.textContent ?? '').trim() === mark)) continue;
			const c = d.querySelector(steamSel('ctxMenu', 'contextMenuContents')) as HTMLElement | null;
			if (!c) continue;
			const maxH = (w.screen?.availHeight ?? 1000) - 40;
			const h = Math.min(c.scrollHeight + 4, maxH);
			if (h > w.innerHeight) w.SteamClient?.Window?.ResizeTo?.(Math.max(c.offsetWidth, w.innerWidth), h, true);
		}
	} catch (e) {
		console.warn('[GamePageEnhancer] could not resize the history menu: ' + String(e));
	}
}

function onClick(ev: MouseEvent) {
	if (!getBrowserHistory()) return;
	const hash = (findClassModule((m: any) => !!m?.FocusBar && !!m?.URLBarText) as any)?.URLBarText as string | undefined;
	const target = ev.target as Element | null;
	if (!hash || !target?.closest?.('.' + hash)) return;
	const copyOnLeft = getBrowserHistoryClick() === 'copy';
	const wantsMenu = ev.type === 'contextmenu' ? copyOnLeft : !copyOnLeft;
	ev.preventDefault();
	if (!wantsMenu) {
		copyLink(target);
		return;
	}
	showHistoryMenu(target, ev.clientX, ev.clientY);
}

const armed = new WeakSet<HTMLElement>();
/** Listeners of the element itself: Steam's item takes any button as a choice and closes the menu, before React hears of it. */
function copyOnRight(el: HTMLElement, url: string) {
	if (armed.has(el)) return;
	armed.add(el);
	for (const n of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'auxclick']) el.addEventListener(n, (e) => (e as MouseEvent).button === 2 && e.stopPropagation());
	el.addEventListener('contextmenu', (e) => {
		e.preventDefault();
		e.stopPropagation();
		el.textContent = copyText(el.ownerDocument, url) ? 'Address copied' : 'Could not copy it';
		setTimeout(() => (el.textContent = shortUrl(url)), 1200);
	});
}

/** The history list in Steam's own popup menu (or the in-window one), anchored at `target`. */
export function showHistoryMenu(target: Element, clientX = 0, clientY = 0) {
	const items = list();
	// Steam's own popup menu (a window of its own): the store page is a native view that covers anything drawn in the library window
	const api = (globalThis as any).MILLENNIUM_API;
	const react = (globalThis as any).SP_REACT;
	if (api?.showContextMenu && api.Menu && api.MenuItem && react?.createElement) {
		try {
			const h = react.createElement;
			// a right click copies the page's address; the list stays open and says so in the same place
			const line = (url: string) =>
				h('span', { ref: (el: HTMLElement | null) => el && copyOnRight(el, url), style: { display: 'block' }, title: 'Click: go there. Right-click: copy the address' }, shortUrl(url));
			const kids = items.length
				? [...items.slice(0, MAX).map((i) => h(api.MenuItem, { key: i.url, onClick: () => open(i.url, i.own) }, line(i.url))), h(api.MenuItem, { key: '__clear', onClick: clearBrowserHistory }, 'Clear History')]
				: [h(api.MenuItem, { key: '__none', disabled: true }, 'No pages yet')];
			api.showContextMenu(h(api.Menu, { label: 'History' }, ...kids), target, { bForcePopup: true, bOverlapHorizontal: true });
			for (let ms = 100; ms <= 3000; ms += 150) setTimeout(fitHistoryPopup, ms);
			return;
		} catch (e) {
			console.warn('[GamePageEnhancer] history popup menu failed, using the in-window one: ' + String(e));
		}
	}
	const entries: MenuEntry[] = items.slice(0, MAX).map((i) => ({ label: shortUrl(i.url), onSelect: () => open(i.url, i.own) }));
	if (!entries.length) entries.push({ label: 'No pages yet', onSelect: () => undefined });
	else entries.push({ label: 'Clear History', onSelect: clearBrowserHistory });
	// the in-window list is drawn in the library window, which the store view covers: switch to the library first (picking a page opens it
	// in the store view again). Only reached when Millennium's popup menu is missing or failed.
	const path = String((globalThis as any).MainWindowBrowserManager?.m_lastLocation?.pathname ?? '');
	if (path.startsWith('/browser')) {
		void ensureLibraryShown().then(() => showCursorMenu({ clientX, clientY, currentTarget: getLibraryDocument().body }, entries));
		return;
	}
	showCursorMenu({ clientX, clientY, currentTarget: target }, entries);
}

export function startBrowserHistory() {
	const g = globalThis as any;
	const gen = ((g[GEN] as number) ?? 0) + 1;
	g[GEN] = gen; // handlers of an earlier load of this plugin see the number change and do nothing
	let tries = 0;
	const hook = () => {
		const browser = g.MainWindowBrowserManager?.m_browser;
		if (!browser?.on) {
			if (++tries < 60) setTimeout(hook, 2000);
			return;
		}
		browser.on('start-request', (url: unknown) => {
			if (g[GEN] === gen && typeof url === 'string') record(url);
		});
		try {
			const doc = getLibraryDocument();
			const key = '__gpeBrowserHistoryClick';
			(doc as any)[key]?.();
			const handler = (e: MouseEvent) => {
				if (g[GEN] === gen) onClick(e);
			};
			// Ctrl+Shift+H on a store / community page: for themes that hide the address text there is nothing to right-click
			const keys = (e: KeyboardEvent) => {
				if (g[GEN] !== gen || !getBrowserHistory() || !(e.ctrlKey && e.shiftKey && e.code === 'KeyH')) return;
				if (!String(g.MainWindowBrowserManager?.m_lastLocation?.pathname ?? '').startsWith('/browser')) return;
				e.preventDefault();
				const anchor = doc.querySelector(steamSel('browser', 'BrowserWrapper')) ?? doc.body;
				const r = anchor.getBoundingClientRect();
				showHistoryMenu(anchor, r.left + 40, r.top + 40);
			};
			doc.addEventListener('click', handler, true);
			doc.addEventListener('contextmenu', handler, true);
			doc.addEventListener('keydown', keys, true);
			(doc as any)[key] = () => {
				doc.removeEventListener('click', handler, true);
				doc.removeEventListener('contextmenu', handler, true);
				doc.removeEventListener('keydown', keys, true);
			};
		} catch (e) {
			console.warn('[GamePageEnhancer] browser history click: ' + String(e));
		}
	};
	hook();
}

// debugging aid (CDP): `__gpeBrowserHistory.list()`
(globalThis as any).__gpeBrowserHistory = { list, clear: clearBrowserHistory, record };
