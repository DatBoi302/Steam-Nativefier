import { getSteamMenuItems, getStoreMenuLinks } from './prefs';

/**
 * Entries this plugin adds to Steam's own menus. Each menu is a popup window of Steam ("Store Supernav", "Steam Root Menu", ...) created when
 * Steam starts (and re-created at times), and every entry is a clone of one of the menu's own items, so it looks and sounds like the rest.
 *
 *   Store drop-down : "Plugins" / "Themes" open Millennium's plugin / theme directory (steambrew.app) in Steam's store view.
 *   Steam menu      : "Restart Steam", "Reload UI", "Restart Steam in Developer Mode" (just above "Exit"), what the Easy Restart / Reload plugin adds.
 *
 * An entry another plugin already added (same text) is not added twice. Steam may rebuild a menu's list, so a watcher puts missing entries back.
 */

const MARK = 'data-gpe-menuitem';
const sc = () => (globalThis as any).SteamClient;

type Entry = { label: string; run: () => void };
type Menu = { title: string; enabled: () => boolean; entries: Entry[]; place: (list: HTMLElement, first: HTMLElement, els: HTMLElement[]) => void };

function openStore(url: string) {
	try {
		(globalThis as any).MainWindowBrowserManager?.ShowURL?.(url, 'store');
	} catch (e) {
		console.warn('[GamePageEnhancer] could not open ' + url + ': ' + String(e));
	}
}

async function restartDev() {
	try {
		const r = (await backend.restart_steam_dev()) as unknown as { ok: boolean; error?: string };
		if (!r?.ok) console.warn('[GamePageEnhancer] could not restart in developer mode: ' + (r?.error ?? 'unknown'));
	} catch (e) {
		console.warn('[GamePageEnhancer] could not restart in developer mode: ' + String(e));
	}
}

const append: Menu['place'] = (list, _first, els) => els.forEach((el) => list.appendChild(el));

/** Above "Exit" (and the spacer in front of it, when there is one). */
const aboveExit: Menu['place'] = (list, _first, els) => {
	const items = Array.from(list.children).filter((c) => c.classList.contains('contextMenuItem') && !c.hasAttribute(MARK));
	const exit = items[items.length - 1] as HTMLElement | undefined;
	let anchor: Element | null = exit ?? null;
	const prev = exit?.previousElementSibling;
	if (prev && !prev.classList.contains('contextMenuItem') && !prev.classList.contains('Separator')) anchor = prev;
	for (const el of els) list.insertBefore(el, anchor);
};

const MENUS: Menu[] = [
	{
		title: 'Store Supernav',
		enabled: getStoreMenuLinks,
		entries: [
			{ label: 'Plugins', run: () => openStore('https://steambrew.app/plugins') },
			{ label: 'Themes', run: () => openStore('https://steambrew.app/themes') },
		],
		place: append,
	},
	{
		title: 'Steam Root Menu',
		enabled: getSteamMenuItems,
		entries: [
			{ label: 'Restart Steam', run: () => sc()?.User?.StartRestart?.(true) },
			{ label: 'Reload UI', run: () => window.location.reload() },
			{ label: 'Restart Steam in Developer Mode', run: () => void restartDev() },
		],
		place: aboveExit,
	},
];

function decorate(doc: Document, menu: Menu) {
	const first = doc.querySelector('div.contextMenuItem:not([' + MARK + '])') as HTMLElement | null;
	const list = first?.parentElement;
	if (!first || !list) return;
	const ours = (label: string) => list.querySelector(`[${MARK}="${label}"]`);
	if (!menu.enabled()) {
		for (const e of menu.entries) ours(e.label)?.remove();
		return;
	}
	const have = Array.from(list.querySelectorAll('.contextMenuItem:not([' + MARK + '])')).map((i) => (i.textContent ?? '').trim());
	const want = menu.entries.filter((e) => !have.includes(e.label));
	for (const e of menu.entries) if (have.includes(e.label)) ours(e.label)?.remove(); // another plugin added it (later): leave it to that one
	if (want.every((e) => ours(e.label))) return;
	for (const e of menu.entries) ours(e.label)?.remove(); // put them back together, in order
	const els = want.map((e) => {
		const el = first.cloneNode(true) as HTMLElement;
		el.setAttribute(MARK, e.label);
		el.textContent = e.label;
		el.addEventListener('click', () => {
			try {
				e.run();
			} catch (er) {
				console.warn('[GamePageEnhancer] menu entry "' + e.label + '" failed: ' + String(er));
			}
		});
		return el;
	});
	menu.place(list, first, els);
}

function popupDoc(p: any): Document | undefined {
	return p?.m_popup?.document ?? p?.window?.document;
}

const WATCHED = '__gpeMenuObs';

/** Decorates every menu popup that exists now; a popup is watched so the entries come back if Steam rebuilds the list. */
export function applyMenuItems() {
	const pm = (globalThis as any).g_PopupManager;
	pm?.m_mapPopups?.forEach((p: any, k: string) => {
		const title = String(p?.m_strTitle ?? k);
		const menu = MENUS.find((m) => title.startsWith(m.title));
		if (!menu) return;
		const d = popupDoc(p);
		if (!d?.body) return;
		decorate(d, menu);
		const old = (d as any)[WATCHED] as MutationObserver | undefined;
		old?.disconnect(); // an observer of an earlier load of this plugin
		const view = d.defaultView as any;
		const obs = new (view?.MutationObserver ?? MutationObserver)(() => decorate(d, menu));
		obs.observe(d.body, { childList: true, subtree: true });
		(d as any)[WATCHED] = obs;
	});
}

/** The menu popups are created by Steam, before or after this plugin loads, so look for them for a while (and when one is created). */
export function startMenuItems() {
	let tries = 0;
	const timer = setInterval(() => {
		applyMenuItems();
		if (++tries > 40) clearInterval(timer);
	}, 3000);
	applyMenuItems();
	try {
		(globalThis as any).g_PopupManager?.AddPopupCreatedCallback?.((p: any) => {
			if (MENUS.some((m) => String(p?.m_strTitle ?? '').startsWith(m.title))) setTimeout(() => applyMenuItems(), 400);
		});
	} catch (e) {
		console.warn('[GamePageEnhancer] could not watch for Steam menus: ' + String(e));
	}
}

// debugging aid (CDP): `__gpeMenuItems()` decorates the menus again
(globalThis as any).__gpeMenuItems = applyMenuItems;
