import { createRoot, type Root } from 'react-dom/client';
import { hidePeek } from './artPeek';
import { ensureStyles, getLibraryDocument } from './dom';
import { getDisplayName, getOverride, isShortcutApp } from './matchStore';
import { getCurrentPath, onAppPage, onNavigate } from './pageWatcher';
import { Studio } from './studio';
import type { SgdbOpen } from './studioState';
import type { GameCtx } from './stylizer';

/**
 * The art studio's door: SteamGridDB (community artwork for a game, one slot at a time) and the Stylizer (worn VHS tape box covers) in ONE window of
 * two panes that trade places (studio.tsx). This file only puts it over the game page and takes it away again. The window keeps following the library: when
 * another game is picked in the game list, it switches to that game (`gpe-studio-follow`). Esc or the X closes; nothing is applied without a click.
 */

const MARKER = 'data-gpe-sgdb';
let host: HTMLElement | null = null;
let root: Root | null = null;
let currentApp = 0;

export type { SgdbOpen };

export function closeSgdbBrowser() {
	hidePeek();
	const h = host;
	const r = root;
	host = null;
	root = null;
	currentApp = 0;
	if (h) {
		h.classList.add('leaving');
		setTimeout(() => {
			try {
				r?.unmount();
			} catch {
				/* already gone */
			}
			h.remove();
		}, 200);
	}
}

(globalThis as any).__gpeSgdb = { ...((globalThis as any).__gpeSgdb ?? {}), open: (o: SgdbOpen) => openSgdbBrowser(o), close: () => closeSgdbBrowser(), stylizer: (o: SgdbOpen) => openStylizer(o) };

export function openSgdbBrowser(o: SgdbOpen) {
	const doc = getLibraryDocument();
	ensureStyles(doc);
	if (host) closeSgdbBrowser();
	const parent = doc.querySelector('.AppDetailsMain') ?? doc.body;
	const h = doc.createElement('div');
	h.setAttribute(MARKER, String(o.appid));
	h.className = 'gpe-emu-page-host';
	parent.appendChild(h);
	host = h;
	currentApp = o.appid;
	root = createRoot(h);
	root.render(<Studio open={o} onClose={closeSgdbBrowser} />);
}

/** Opens the window straight on Stylize (menus, the Game Artwork rows). */
export const openStylizer = (o: Omit<SgdbOpen, 'mode' | 'slot'>) => openSgdbBrowser({ ...o, slot: 'capsule', mode: 'style' });

// Leaving the game pages (library home, a collection, settings) closes the window: it lives in the game page and would stay behind,
// mounted on a page that no longer exists, holding the old game. The store view is the exception: the window's own "Open on SteamGridDB"
// links can open there, and the window is still waiting under it when the user comes back.
onNavigate((appid) => {
	if (host && appid === null && !getCurrentPath().startsWith('/browser')) closeSgdbBrowser();
});

// the library list as a game picker: the page behind navigates, the window follows it
onAppPage((appid) => {
	if (!host || appid === currentApp) return;
	currentApp = appid;
	const shortcut = isShortcutApp(appid);
	const real = shortcut ? getOverride(appid) ?? 0 : appid;
	const ctx: GameCtx = { appid, real, name: getDisplayName(appid) ?? (real ? `AppID ${real}` : `Game ${appid}`), native: !shortcut };
	window.dispatchEvent(new CustomEvent('gpe-studio-follow', { detail: ctx }));
	// a new page may have a new container: take the window along
	setTimeout(() => {
		const doc = getLibraryDocument();
		const parent = doc.querySelector('.AppDetailsMain');
		if (host && parent && host.parentElement !== parent) parent.appendChild(host);
	}, 400);
});
