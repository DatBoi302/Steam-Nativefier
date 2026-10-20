import { getStoreMenuLinks } from './prefs';

/**
 * "Plugins" and "Themes" in Steam's Store menu (the drop-down of the Store tab at the top): they open Millennium's plugin / theme directory
 * (steambrew.app) inside Steam's own store view. The same two entries the "Millennium Pages Integration" plugin adds, made here so that plugin can
 * stay off. The menu is a popup window of Steam ("Store Supernav") that is created when Steam starts; every item is a clone of one of its own,
 * so it looks and sounds like the rest. An entry another plugin already added (same text) is not added twice.
 */

const MARK = 'data-gpe-storemenu';
const ITEMS: Array<{ label: string; url: string }> = [
	{ label: 'Plugins', url: 'https://steambrew.app/plugins' },
	{ label: 'Themes', url: 'https://steambrew.app/themes' },
];

function decorate(doc: Document) {
	const first = doc.querySelector('div.contextMenuItem:not([' + MARK + '])') as HTMLElement | null;
	const list = first?.parentElement;
	if (!first || !list) return;
	const ours = (label: string) => list.querySelector(`[${MARK}="${label}"]`);
	if (!getStoreMenuLinks()) {
		for (const it of ITEMS) ours(it.label)?.remove();
		return;
	}
	const have = Array.from(list.querySelectorAll('.contextMenuItem:not([' + MARK + '])')).map((i) => (i.textContent ?? '').trim());
	const want = ITEMS.filter((it) => !have.includes(it.label));
	if (want.every((it) => ours(it.label))) return;
	for (const it of ITEMS) ours(it.label)?.remove(); // put them back together, in order
	for (const it of want) {
		const el = first.cloneNode(true) as HTMLElement;
		el.setAttribute(MARK, it.label);
		el.textContent = it.label;
		el.addEventListener('click', () => {
			try {
				(globalThis as any).MainWindowBrowserManager?.ShowURL?.(it.url, 'store');
			} catch (e) {
				console.warn('[GamePageEnhancer] could not open ' + it.url + ': ' + String(e));
			}
		});
		list.appendChild(el);
	}
}

function popupDoc(p: any): Document | undefined {
	return p?.m_popup?.document ?? p?.window?.document;
}

const WATCHED = '__gpeStoreMenuObs';

/** Decorates every Store menu popup that exists now; a popup is watched so the entries come back if Steam rebuilds the list. */
export function applyStoreMenu() {
	const pm = (globalThis as any).g_PopupManager;
	pm?.m_mapPopups?.forEach((p: any, k: string) => {
		if (!String(p?.m_strTitle ?? k).startsWith('Store Supernav')) return;
		const d = popupDoc(p);
		if (!d?.body) return;
		decorate(d);
		const old = (d as any)[WATCHED] as MutationObserver | undefined;
		old?.disconnect(); // an observer of an earlier load of this plugin
		const view = d.defaultView as any;
		const obs = new (view?.MutationObserver ?? MutationObserver)(() => decorate(d));
		obs.observe(d.body, { childList: true, subtree: true });
		(d as any)[WATCHED] = obs;
	});
}

/** The menu popups are created by Steam, before or after this plugin loads, so look for them for a while (and when one is created). */
export function startStoreMenu() {
	let tries = 0;
	const timer = setInterval(() => {
		applyStoreMenu();
		if (++tries > 40) clearInterval(timer);
	}, 3000);
	applyStoreMenu();
	try {
		(globalThis as any).g_PopupManager?.AddPopupCreatedCallback?.((p: any) => {
			if (String(p?.m_strTitle ?? '').startsWith('Store Supernav')) setTimeout(() => applyStoreMenu(), 400);
		});
	} catch (e) {
		console.warn('[GamePageEnhancer] could not watch for the Store menu: ' + String(e));
	}
}

// debugging aid (CDP): `__gpeStoreMenu()` decorates the Store menu again
(globalThis as any).__gpeStoreMenu = applyStoreMenu;
