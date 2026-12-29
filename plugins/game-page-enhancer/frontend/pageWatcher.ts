/**
 * One shared route watcher for every feature (native-style link row, Custom
 * Link Buttons, News & Updates).
 *
 * Polling, not an event listener: there's no documented route-change event
 * for this window, and the already-installed `non-steam-playtimes` plugin
 * polls `MainWindowBrowserManager.m_lastLocation.pathname` for the same
 * reason. Previously each feature ran its own 1s interval; they share this
 * one now, which also gives settings changes a single `refreshCurrentPage()`
 * to make already-open pages pick them up without navigating away and back.
 */

import { breaks } from './diag/breaks';
import { guard } from './safety';
import { getLibraryDocument } from './dom';
import { steamSel } from './steamSelectors';

type AppPageHandler = (appid: number) => void;
/** `from` = the path the user came from, `action` = the router's own word for how (POP = back / forward, PUSH / REPLACE otherwise; unknown when only the poll noticed). */
/** `refresh` = not a real navigation: `refreshCurrentPage()` replaying the open page after a setting changed (scroll position and open panels must stay). */
type NavigateHandler = (appid: number | null, info: { from: string; action?: string; refresh?: boolean }) => void;

export type RouterLocation = { pathname?: string; state?: any };
type LocationHandler = (location: RouterLocation, action?: string) => void;

const handlers: AppPageHandler[] = [];
const locationHandlers: LocationHandler[] = [];
const navHandlers: NavigateHandler[] = [];
let lastPathname = '';
let lastLibraryPath = '';
let refreshFor = '';
let currentAppid: number | null = null;
let started = false;
const bigHandlers: ((appid: number | null) => void)[] = [];
let bigAppid: number | null = null;
let wasBig = false;

export function onAppPage(handler: AppPageHandler) {
	handlers.push(guard(handler));
}

/** Runs for EVERY route change (appid = the game page opened, or null), synchronously, before the app-page handlers. */
export function onNavigate(handler: NavigateHandler) {
	navHandlers.push(guard(handler));
}

/** Runs for EVERY router location, also when only the state changed on the same path (Steam's article popover opens that way). Only fires for history events, not the poll. */
export function onLocation(handler: LocationHandler) {
	locationHandlers.push(guard(handler));
}

/** Runs when a game page is opened in Big Picture, and with null when Big Picture is left. Its window has a history of its own and none of our desktop elements. */
export function onBigPage(handler: (appid: number | null) => void): void {
	bigHandlers.push(guard(handler));
}

/** Is Steam in Big Picture? Its desktop window does not exist then. */
export const inBigPicture = (): boolean => (globalThis as any).SteamUIStore?.MainInstanceUIMode === 4;

/** The game page open in Big Picture, else null. */
export const getBigAppid = (): number | null => bigAppid;

/** The path open in Big Picture, or null when Steam is not in it. `ui` = Steam's `SteamUIStore`; Run diagnostics hands in a made-up one. */
export function bigPath(ui: any): string | null {
	if (ui?.MainInstanceUIMode !== 4 || breaks.bigpage) return null;
	return String(ui.WindowStore?.GamepadUIMainWindowInstance?.m_history?.location?.pathname ?? '');
}

/** A plain read every tick: the window comes and goes, and its tabs change the path without changing the game. */
function lookAtBigPicture(): void {
	const at = bigPath((globalThis as any).SteamUIStore);
	const on = at !== null;
	if (!on && !wasBig) return;
	const now = appidFromPath(at ?? '');
	const left = wasBig && !on;
	wasBig = on;
	if (!left && now === bigAppid) return;
	bigAppid = now;
	if (now || left) for (const handler of bigHandlers) handler(now);
}

/** The router path handled last (set before the navigate handlers run). */
export const getCurrentPath = (): string => lastPathname;

/** The app whose library page is currently showing (null when elsewhere). */
export function getCurrentAppid(): number | null {
	return currentAppid;
}

/** Re-runs every handler for the page that's open right now (call after a setting changes). */
export function refreshCurrentPage() {
	refreshFor = lastPathname;
	lastPathname = '';
}

/**
 * Changes the library page without calling Steam's window to the front: `SteamUIStore.Navigate` is this same push plus "bring Steam forward", which
 * takes the keyboard away from whatever the user is typing in. For every page change that is not the answer to a click on a toast.
 */
export function goQuietly(path: string): void {
	const g = globalThis as any;
	const h = g.MainWindowBrowserManager?.m_history;
	if (typeof h?.push === 'function') h.push(path);
	else g.SteamUIStore?.Navigate?.(path);
}

/**
 * Our overlays (settings window, editors) live in the library page. A store or community page is a separate browser view that Steam draws OVER
 * the library, so an overlay opened there sits hidden behind it. This brings the library back first (on the page it showed last) and resolves
 * once it is up, at most ~3 s later. Resolves at once when the library is already showing.
 */
export async function ensureLibraryShown(): Promise<void> {
	const g = globalThis as any;
	const path = () => String(g.MainWindowBrowserManager?.m_lastLocation?.pathname ?? '');
	if (!path() || path().startsWith('/library')) return;
	try {
		goQuietly(lastLibraryPath || '/library/home');
	} catch (e) {
		console.warn('[GamePageEnhancer] could not show the library: ' + String(e));
		return;
	}
	for (let i = 0; i < 30 && !path().startsWith('/library'); i++) await new Promise((r) => setTimeout(r, 100));
	await new Promise((r) => setTimeout(r, 150)); // let the browser view hide before the overlay animates in
}

export function appidFromPath(pathname: string): number | null {
	const m = pathname.match(/^\/library\/app\/(\d+)/);
	return m ? Number(m[1]) : null;
}

function handlePath(pathname: string | undefined, action?: string) {
	if (!pathname || pathname === lastPathname) return;
	const from = lastPathname;
	const refresh = refreshFor !== '' && refreshFor === pathname;
	refreshFor = '';
	lastPathname = pathname;
	if (pathname.startsWith('/library')) lastLibraryPath = pathname;

	const appid = appidFromPath(pathname);
	currentAppid = appid;
	console.log('[GamePageEnhancer] pathname changed -> ' + pathname + ' (appid=' + appid + ')');
	for (const handler of navHandlers) {
		try {
			handler(appid, { from, action, refresh });
		} catch (e) {
			console.error('[GamePageEnhancer] navigate handler threw: ' + String(e));
		}
	}
	if (!appid) return;
	scheduleAppHandlers(appid);
}

function runAppHandlers(appid: number) {
	for (const handler of handlers) {
		try {
			handler(appid);
		} catch (e) {
			console.error('[GamePageEnhancer] page handler threw: ' + String(e));
		}
	}
}

/**
 * The router reports a navigation BEFORE React has swapped the page. The app-page handlers inject into the
 * page's columns, so they must run on the NEW page: anything mounted into the old columns is thrown away
 * together with them. Wait until the column container is a different node (the page was re-created) or 450 ms
 * passed (React reused it); then, as a net for slow renders, look once more after 1.6 s and re-run if none
 * of our sections survived.
 */
function scheduleAppHandlers(appid: number) {
	const doc = getLibraryDocument();
	const colSel = steamSel('columns', 'ColumnContainer');
	const before = doc.querySelector(colSel);
	const started = Date.now();
	const wait = () => {
		if (currentAppid !== appid) return; // moved on already
		const now = doc.querySelector(colSel);
		if ((now && now !== before) || Date.now() - started > 450) {
			runAppHandlers(appid);
			setTimeout(() => {
				if (currentAppid === appid && !doc.querySelector(`.gpe-host[data-appid="${appid}"]`)) runAppHandlers(appid);
			}, 1600);
		} else {
			setTimeout(wait, 40);
		}
	};
	setTimeout(wait, 40);
}

export function startPageWatcher() {
	if (started) return;
	started = true;
	// @ts-expect-error -- runtime global, not in Millennium's type defs.
	console.log('[GamePageEnhancer] watcher starting; typeof MainWindowBrowserManager = ' + typeof window.MainWindowBrowserManager);

	// The router's own history reports a navigation the moment it happens, before the page renders (so flags /
	// CSS can be in place for the first painted frame). A cheap 250 ms poll of the same location stays as a
	// fallback (and re-attaches the listener if Steam ever replaces the history object).
	let listened: unknown;
	const tick = () => {
		// @ts-expect-error -- runtime global, not in Millennium's type defs for this window.
		const manager = window.MainWindowBrowserManager;
		const history = manager?.m_history;
		if (history && history !== listened && typeof history.listen === 'function') {
			listened = history;
			try {
				history.listen((location: RouterLocation, action?: string) => {
					for (const handler of locationHandlers) {
						try {
							handler(location, action);
						} catch (e) {
							console.error('[GamePageEnhancer] location handler threw: ' + String(e));
						}
					}
					handlePath(location?.pathname, action);
				});
			} catch (e) {
				console.warn('[GamePageEnhancer] could not listen to the router history, polling only: ' + String(e));
			}
		}
		handlePath(manager?.m_lastLocation?.pathname);
		lookAtBigPicture();
	};
	tick();
	setInterval(tick, 250);
}
