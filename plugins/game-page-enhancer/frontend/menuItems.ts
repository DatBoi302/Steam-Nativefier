import { openHomebrew } from './homebrewWindow';
import { breaks } from './diag/breaks';
import { getDevRestartMenu, getDownloadMenu, getNativefierMenu, getRandomMenu, getSteamMenuItems, getStorefrontMenu, getStoreMenuLinks } from './prefs';
import { openStorefront } from './storefront';
import { pauseAllDownloads, pickRandomGame, resumeAllDownloads } from './libraryTools';
import { closeSteamMenus } from './saveLocation';
import { hasSteamClass, steamSel } from './steamSelectors';
import { SYMBOLS } from './symbols';

const itemSel = () => steamSel('ctxMenu', 'contextMenuItem');
const isItem = (el: Element | null | undefined) => hasSteamClass(el, 'ctxMenu', 'contextMenuItem');

/**
 * Entries this plugin adds to Steam's own menus. Each menu is a popup window of Steam ("Store Supernav", "Steam Root Menu", ...) created when
 * Steam starts (and re-created at times), and every entry is a clone of one of the menu's own items, so it looks and sounds like the rest.
 *
 *   Store drop-down : "Epic Games" / "GOG" / "itch.io" (storefront.ts) open the other shops in Steam's store view;
 *                     "Plugins & Themes" opens our "Plugins & themes" window (homebrewWindow.tsx); "Free Games" opens the
 *                     store's list of games that are free to keep right now.
 *   Steam menu      : "Steam Nativefier" (opens this plugin's settings; right under Millennium's "Millennium Library Manager", switch in Settings);
 *                     "Restart Steam", "Reload UI", "Restart in Dev Mode" (just above "Exit"), what the Easy Restart / Reload plugin adds.
 *   Library menu    : "Random Game" (opens a random installed game's page), "Pause Downloads" / "Resume Downloads" (off unless switched on).
 *   Games menu      : "Add Games from Other Stores..." (Settings > Add games), right under "Add a Non-Steam Game to My Library...".
 *   Community menu  : "Browse SteamGridDB" (the art studio with no game: search any game, apply when it is in the library).
 *
 * An entry another plugin already added (same text) is not added twice. Steam may rebuild a menu's list, so a watcher puts missing entries back.
 */

const MARK = 'data-gpe-menuitem';
const sc = () => (globalThis as any).SteamClient;

/** `after`: placed right under the menu's own item with this text (or, in another language, the first item naming Millennium); without such an
 *  item it goes where the menu's `place` puts the rest. `run` gets the menu's document (to close the menu). */
type Entry = { label: string; run: (doc: Document) => void; enabled?: () => boolean; after?: string };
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

/** Run diagnostics: entries of ours without a picture show an empty square. */
export const entriesWithoutIcon = (): string[] => MENUS.flatMap((m) => m.entries.map((e) => e.label)).filter((l) => !ICONS[l] || (breaks.xbox && l === 'Xbox'));

const append: Menu['place'] = (list, _first, els) => els.forEach((el) => list.appendChild(el));

/** Above "Exit" (and the spacer in front of it, when there is one). */
const aboveExit: Menu['place'] = (list, _first, els) => {
	const items = Array.from(list.children).filter((c) => isItem(c) && !c.hasAttribute(MARK));
	const exit = items[items.length - 1] as HTMLElement | undefined;
	let anchor: Element | null = exit ?? null;
	const prev = exit?.previousElementSibling;
	if (prev && !isItem(prev) && !prev.classList.contains('Separator')) anchor = prev;
	for (const el of els) list.insertBefore(el, anchor);
};

const MENUS: Menu[] = [
	{
		title: 'Store Supernav',
		enabled: () => true,
		entries: [
			{ label: 'Epic Games', run: () => void openStorefront('epic'), enabled: getStorefrontMenu },
			{ label: 'GOG', run: () => void openStorefront('gog'), enabled: getStorefrontMenu },
			{ label: 'itch.io', run: () => void openStorefront('itch'), enabled: getStorefrontMenu },
			{ label: 'Xbox', run: () => void openStorefront('xbox'), enabled: getStorefrontMenu },
			{ label: 'Plugins & Themes', enabled: getStoreMenuLinks, run: () => openHomebrew() },
			{ label: 'Free Games', enabled: getStoreMenuLinks, run: () => openStore('https://store.steampowered.com/search/?maxprice=free&specials=1') },
		],
		place: append,
	},
	{
		title: 'Steam Root Menu',
		enabled: () => true,
		entries: [
			{
				label: 'Steam Nativefier',
				after: 'Millennium Library Manager',
				enabled: getNativefierMenu,
				run: (doc) => {
					closeSteamMenus(doc);
					// through the global, not an import: settingsWindow -> settingsSchema -> menuItems would be a cycle
					(globalThis as any).__gpeSettings?.open?.();
				},
			},
			{ label: 'Restart Steam', run: () => sc()?.User?.StartRestart?.(true), enabled: getSteamMenuItems },
			{ label: 'Reload UI', run: () => window.location.reload(), enabled: getSteamMenuItems },
			{ label: 'Restart in Dev Mode', run: () => void restartDev(), enabled: () => getSteamMenuItems() && getDevRestartMenu() },
		],
		place: aboveExit,
	},
	{
		// Steam's Games menu: right under its own "Add a Non-Steam Game to My Library..."
		title: 'Games Root Menu',
		enabled: () => true,
		entries: [
			{
				label: 'Add Games from Other Stores...',
				after: 'Add a Non-Steam Game to My Library...',
				run: (doc) => {
					closeSteamMenus(doc);
					(globalThis as any).__gpeSettings?.open?.('stores.games');
				},
			},
		],
		place: append,
	},
	{
		// "Browse SteamGridDB": the art studio with no game, for any game on SteamGridDB (one in the library can be applied)
		title: 'Community Supernav',
		enabled: () => true,
		entries: [
			{
				label: 'Browse SteamGridDB',
				run: (doc) => {
					closeSteamMenus(doc);
					(globalThis as any).__gpeSgdb?.browse?.();
				},
			},
		],
		place: append,
	},
	{
		title: 'Library Supernav',
		enabled: () => true,
		entries: [
			{ label: 'Random Game', run: pickRandomGame, enabled: getRandomMenu },
			{ label: 'Pause Downloads', run: pauseAllDownloads, enabled: getDownloadMenu },
			{ label: 'Resume Downloads', run: resumeAllDownloads, enabled: getDownloadMenu },
		],
		place: append,
	},
];

/**
 * Icons. A skin may draw an icon in front of every item of a menu (Minimal Dark does, by the item's POSITION in the list, so an added item gets none
 * and its text sits further left than the rest). When the menu's own first item has such an icon, ours get one of the same size, colour and hover
 * colour, as a mask over a flat colour (a line drawing, 16 px). Without a skin icon nothing is added and the menu looks as it always did.
 */
const svg = (inner: string) =>
	'url("data:image/svg+xml;utf8,' +
	encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`) +
	'")';

const ICONS: Record<string, string> = {
	'Epic Games': svg('<path d="M5 3h14v14l-7 4-7-4z"/><path d="M14 8h-4v6h4M10 11h3"/>'),
	GOG: svg('<circle cx="12" cy="12" r="9"/><path d="M15 9.500A4 4 0 1 0 16 13h-3"/>'),
	'itch.io': svg('<path d="M4 4h16l1 4a2.500 2.500 0 0 1-4.500 1 2.500 2.500 0 0 1-4.500 0 2.500 2.500 0 0 1-4.500 0A2.500 2.500 0 0 1 3 8z"/><path d="M5 11v9h14v-9M10 20v-5h4v5"/>'),
	Xbox: svg('<circle cx="12" cy="12" r="9"/><path d="M6.500 5.500c4 1.500 8.500 7.500 11 12.500M17.500 5.500c-4 1.500-8.500 7.500-11 12.500"/>'),
	'Plugins & Themes': svg('<path d="' + SYMBOLS.plug + '"/>'),
	'Free Games': svg('<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M19 12v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5"/>'),
	'Steam Nativefier': svg('<path d="' + SYMBOLS.cog + '"/>'),
	'Restart Steam': svg('<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>'),
	'Reload UI': svg('<path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5"/>'),
	'Restart in Dev Mode': svg('<path d="M4 17l6-6-6-6M12 19h8"/>'),
	'Random Game': svg('<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1"/><circle cx="16" cy="8" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="8" cy="16" r="1"/><circle cx="16" cy="16" r="1"/>'),
	'Pause Downloads': svg('<path d="M8 5v14M16 5v14"/>'),
	'Resume Downloads': svg('<path d="M7 4l13 8-13 8z"/>'),
	'Browse SteamGridDB': svg('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><circle cx="17.5" cy="17.5" r="3"/><path d="m21 21-1.4-1.4"/>'),
	'Add Games from Other Stores...': svg('<path d="M12 3 3 7.5l9 4.5 9-4.5z"/><path d="m3 12 9 4.5 9-4.5M3 16.5 12 21l9-4.5"/>'),
};

const STYLE_ID = 'gpe-menu-icons';

function iconStyle(doc: Document) {
	// the menu windows outlive a plugin reload: an older build's style is brought up to date
	const st = (doc.getElementById(STYLE_ID) as HTMLStyleElement | null) ?? doc.createElement('style');
	st.id = STYLE_ID;
	const it = itemSel();
	const per = Object.entries(ICONS)
		.map(([label, url]) => `${it}${it}${it}[${MARK}="${label.replace(/"/g, '')}"][data-gpe-icon]::before{-webkit-mask-image:${url} !important;mask-image:${url} !important;}`)
		.join('\n');
	const css = `${it}[data-gpe-icon]::before{content:"" !important;display:inline-flex !important;width:16px !important;height:16px !important;margin-right:8px !important;vertical-align:middle;background-color:var(--gpe-ic,#dcdedf) !important;-webkit-mask-size:16px 16px !important;mask-size:16px 16px !important;-webkit-mask-repeat:no-repeat !important;mask-repeat:no-repeat !important;-webkit-mask-position:center !important;mask-position:center !important;transition:.2s ease !important;}
${it}[data-gpe-icon]:hover::before{background-color:var(--minimal_dark_color,var(--gpe-ic,#dcdedf)) !important;}
${per}`;
	if (st.textContent !== css) st.textContent = css;
	if (!st.isConnected) (doc.head ?? doc.documentElement).appendChild(st);
}

/** Does the menu's own first item carry a skin icon? Returns its colour when it does. */
function skinIconColor(doc: Document, first: HTMLElement): string | null {
	const view = doc.defaultView;
	if (!view) return null;
	const b = view.getComputedStyle(first, '::before');
	const mask = (b as any).webkitMaskImage || b.maskImage || 'none';
	if (!mask || mask === 'none') return null;
	return b.backgroundColor || null;
}

/** The room a list needs: itself and the frame a theme puts around it (SpaceTheme: 8 px on each side; without it the last entry was cut off). */
export function roomFor(list: HTMLElement): { w: number; h: number } {
	let w = list.offsetWidth;
	let h = list.offsetHeight;
	if (breaks.menuframe) return { w, h };
	const view = list.ownerDocument.defaultView;
	const n = (v: string) => parseFloat(v) || 0;
	for (let e: HTMLElement | null = list; view && e && e !== e.ownerDocument.body; e = e.parentElement) {
		const c = view.getComputedStyle(e);
		w += n(c.marginLeft) + n(c.marginRight);
		h += n(c.marginTop) + n(c.marginBottom);
		if (e === list) continue;
		w += n(c.paddingLeft) + n(c.paddingRight) + n(c.borderLeftWidth) + n(c.borderRightWidth);
		h += n(c.paddingTop) + n(c.paddingBottom) + n(c.borderTopWidth) + n(c.borderBottomWidth);
	}
	return { w: Math.ceil(w), h: Math.ceil(h) };
}

/** Makes the popup window as tall / wide as its list (Steam sized it for the list as it was). */
function fit(doc: Document) {
	try {
		const w = doc.defaultView as any;
		const c = doc.querySelector(steamSel('ctxMenu', 'contextMenuContents')) as HTMLElement | null;
		if (!w || !c || w.outerHeight < 20) return; // a hidden popup reports 0
		const room = roomFor(c);
		const dh = room.h - w.innerHeight;
		const dw = room.w - w.innerWidth;
		// `window.resizeTo` is ignored on these popups; Steam's own call (the one its context menus use) works
		if (dh > 0 || dw > 0) w.SteamClient?.Window?.ResizeTo?.(Math.max(room.w, w.innerWidth), Math.max(room.h, w.innerHeight), true);
	} catch (e) {
		console.warn('[GamePageEnhancer] could not resize a menu: ' + String(e));
	}
}

function decorate(doc: Document, menu: Menu) {
	const first = doc.querySelector('div' + itemSel() + ':not([' + MARK + '])') as HTMLElement | null;
	const list = first?.parentElement;
	if (!first || !list) return;
	const ours = (label: string) => list.querySelector(`[${MARK}="${label}"]`);
	const have = Array.from(list.querySelectorAll(itemSel() + ':not([' + MARK + '])')).map((i) => (i.textContent ?? '').trim());
	// what should be there: the entries that are switched on and that another plugin has not added already
	const want = menu.enabled() ? menu.entries.filter((e) => (e.enabled?.() ?? true) && !have.includes(e.label)) : [];
	let drop = false;
	for (const e of menu.entries) {
		const el = ours(e.label);
		if (el && !want.includes(e)) {
			el.remove(); // switched off, or another plugin added it (later): leave it to that one
		} else if (!el && want.includes(e)) {
			drop = true;
		} else if (el && e.after) {
			// Millennium may add its item after ours went in: move ours under it once it is there (only when it exists, or every
			// observer tick would rebuild and fire the observer again)
			const anchor = nativeItem(list, e.after);
			if (anchor && el.previousElementSibling !== anchor) drop = true;
		}
	}
	if (!drop) {
		decorateIcons(doc, list, first);
		return;
	}
	for (const e of menu.entries) ours(e.label)?.remove(); // put them back together, in order
	const skin = snapshotSkinIcons(doc, list);
	const els = want.map((e) => {
		const el = first.cloneNode(true) as HTMLElement;
		el.setAttribute(MARK, e.label);
		el.textContent = e.label;
		el.addEventListener('click', () => {
			try {
				e.run(doc);
			} catch (er) {
				console.warn('[GamePageEnhancer] menu entry "' + e.label + '" failed: ' + String(er));
			}
		});
		return el;
	});
	const loose: HTMLElement[] = [];
	want.forEach((e, i) => {
		const anchor = e.after ? nativeItem(list, e.after) : null;
		if (anchor) list.insertBefore(els[i], anchor.nextSibling);
		else loose.push(els[i]);
	});
	if (loose.length) menu.place(list, first, loose);
	pinSkinIcons(doc, skin);
	decorateIcons(doc, list, first);
	fitSoon(doc);
}

/**
 * A skin that draws its icons by POSITION (`:nth-child`) would hand the icon of every item below an added one to the item above it: the menu's
 * own "Add a Non-Steam Game..." lost its icon to ours. So each item's icon is noted before ours go in and pinned to that item afterwards.
 */
const SKIN = 'data-gpe-skin';
const SKIN_STYLE = 'gpe-menu-skin';

function maskOf(doc: Document, el: HTMLElement): string {
	const b = doc.defaultView?.getComputedStyle(el, '::before');
	return (b && ((b as any).webkitMaskImage || b.maskImage)) || 'none';
}

function snapshotSkinIcons(doc: Document, list: HTMLElement): Map<HTMLElement, string> {
	const items = Array.from(list.querySelectorAll<HTMLElement>(itemSel() + ':not([' + MARK + '])'));
	items.forEach((el) => el.removeAttribute(SKIN));
	doc.getElementById(SKIN_STYLE)?.remove();
	return new Map(items.map((el) => [el, maskOf(doc, el)]));
}

function pinSkinIcons(doc: Document, before: Map<HTMLElement, string>) {
	const rules: string[] = [];
	let n = 0;
	before.forEach((mask, el) => {
		if (mask === 'none' || maskOf(doc, el) === mask) return;
		el.setAttribute(SKIN, String(++n));
		const it = itemSel();
		rules.push(`${it}${it}${it}[${SKIN}="${n}"]::before{-webkit-mask-image:${mask} !important;mask-image:${mask} !important;}`);
	});
	if (!rules.length) return;
	const st = doc.createElement('style');
	st.id = SKIN_STYLE;
	st.textContent = rules.join('\n');
	(doc.head ?? doc.documentElement).appendChild(st);
}

/** The menu's own item with this text; failing that (Steam / Millennium in another language), the first one naming Millennium. */
function nativeItem(list: HTMLElement, text: string): HTMLElement | null {
	const items = Array.from(list.querySelectorAll<HTMLElement>(itemSel() + ':not([' + MARK + '])'));
	const t = (i: HTMLElement) => (i.textContent ?? '').trim();
	return items.find((i) => t(i) === text) ?? items.find((i) => /millennium/i.test(t(i))) ?? null;
}

function decorateIcons(doc: Document, list: HTMLElement, first: HTMLElement) {
	hookFit(doc);
	const color = skinIconColor(doc, first);
	list.querySelectorAll<HTMLElement>(`[${MARK}]`).forEach((el) => {
		const label = el.getAttribute(MARK) ?? '';
		if (color && ICONS[label]) {
			iconStyle(doc);
			el.style.setProperty('--gpe-ic', color);
			el.setAttribute('data-gpe-icon', '1');
		} else {
			el.removeAttribute('data-gpe-icon');
		}
	});
}

/** The popup is sized by Steam when it opens, which can be after the entries were added: look again a few times. */
function fitSoon(doc: Document) {
	for (const ms of [0, 150, 500, 1500]) setTimeout(() => fit(doc), ms);
}

function hookFit(doc: Document) {
	const w = doc.defaultView as any;
	if (!w || w.__gpeFitHook) return;
	w.__gpeFitHook = true;
	w.addEventListener('focus', () => fitSoon(doc));
	w.addEventListener('resize', () => fit(doc));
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
