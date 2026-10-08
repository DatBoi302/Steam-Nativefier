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

type AppPageHandler = (appid: number) => void;

const handlers: AppPageHandler[] = [];
let lastPathname = '';
let currentAppid: number | null = null;
let started = false;

export function onAppPage(handler: AppPageHandler) {
	handlers.push(handler);
}

/** The app whose library page is currently showing (null when elsewhere). */
export function getCurrentAppid(): number | null {
	return currentAppid;
}

/** Re-runs every handler for the page that's open right now (call after a setting changes). */
export function refreshCurrentPage() {
	lastPathname = '';
}

function appidFromPath(pathname: string): number | null {
	const m = pathname.match(/^\/library\/app\/(\d+)/);
	return m ? Number(m[1]) : null;
}

export function startPageWatcher() {
	if (started) return;
	started = true;
	// @ts-expect-error -- runtime global, not in Millennium's type defs.
	console.log('[GamePageEnhancer] watcher starting; typeof MainWindowBrowserManager = ' + typeof window.MainWindowBrowserManager);

	setInterval(() => {
		// @ts-expect-error -- runtime global, not in Millennium's type defs for this window.
		const pathname: string | undefined = window.MainWindowBrowserManager?.m_lastLocation?.pathname;
		if (!pathname || pathname === lastPathname) return;
		lastPathname = pathname;

		const appid = appidFromPath(pathname);
		currentAppid = appid;
		console.log('[GamePageEnhancer] pathname changed -> ' + pathname + ' (appid=' + appid + ')');
		if (!appid) return;

		for (const handler of handlers) {
			try {
				handler(appid);
			} catch (e) {
				console.error('[GamePageEnhancer] page handler threw: ' + String(e));
			}
		}
	}, 1000);
}
