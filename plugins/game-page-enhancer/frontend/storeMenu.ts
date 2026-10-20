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
	const first = doc.querySelector('div.contextMenuItem');
	const list = first?.parentElement;
	if (!first || !list) return;
	const have = Array.from(list.querySelectorAll('.contextMenuItem')).map((i) => (i.textContent ?? '').trim());
	for (const it of ITEMS) {
		const existing = list.querySelector(`[${MARK}="${it.label}"]`);
		if (!getStoreMenuLinks()) {
			existing?.remove();
			continue;
		}
		if (existing || have.includes(it.label)) continue;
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

export function applyStoreMenu() {
	const pm = (globalThis as any).g_PopupManager;
	pm?.m_mapPopups?.forEach((p: any, k: string) => {
		if (String(p?.m_strTitle ?? k).startsWith('Store Supernav')) {
			const d = popupDoc(p);
			if (d) decorate(d);
		}
	});
}

export function startStoreMenu() {
	const pm = (globalThis as any).g_PopupManager;
	if (!pm) return;
	applyStoreMenu();
	try {
		pm.AddPopupCreatedCallback?.((p: any) => {
			if (String(p?.m_strTitle ?? '').startsWith('Store Supernav')) setTimeout(() => applyStoreMenu(), 400);
		});
	} catch (e) {
		console.warn('[GamePageEnhancer] could not watch for the Store menu: ' + String(e));
	}
}

// debugging aid (CDP): `__gpeStoreMenu()` decorates the Store menu again
(globalThis as any).__gpeStoreMenu = applyStoreMenu;
