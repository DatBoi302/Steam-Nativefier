import { getRandomFrom } from './prefs';

/**
 * Small library helpers reached from Steam's Library menu:
 *   Random Game        : opens the page of a random installed game (from one collection when chosen in Settings > Steam, else from every
 *                        installed game and non-Steam game that is not hidden). It only opens the page; starting the game is up to you.
 *   Pause / Resume     : Steam's switch for all downloads at once.
 */

const g = () => globalThis as any;

type App = { appid: number; installed?: boolean; app_type?: number; display_name?: string };

const GAME = 1;
const SHORTCUT = 1073741824;

/** The collections the random pick can be limited to: id and name. */
export function collectionChoices(): Array<{ id: string; name: string }> {
	try {
		return (g().collectionStore?.userCollections ?? []).map((c: any) => ({ id: String(c.id), name: String(c.displayName ?? c.id) }));
	} catch {
		return [];
	}
}

function candidates(): App[] {
	const store = g().appStore;
	const hidden = new Set<number>();
	try {
		for (const a of g().collectionStore?.GetCollection?.('hidden')?.allApps ?? []) hidden.add(a.appid);
	} catch {
		/* no hidden collection */
	}
	const from = getRandomFrom();
	let pool: App[] = [];
	if (from) {
		const col = (g().collectionStore?.userCollections ?? []).find((c: any) => String(c.id) === from);
		pool = col ? Array.from(col.allApps as Iterable<App>) : [];
	} else {
		pool = Array.from((store?.allApps ?? []) as Iterable<App>);
	}
	return pool.filter((a) => (a.app_type === GAME || a.app_type === SHORTCUT) && a.installed && !hidden.has(a.appid));
}

export function pickRandomGame() {
	const pool = candidates();
	if (!pool.length) {
		console.warn('[GamePageEnhancer] random game: nothing to pick from');
		return;
	}
	const app = pool[Math.floor(Math.random() * pool.length)];
	g().SteamUIStore?.Navigate?.(`/library/app/${app.appid}`);
}

export function pauseAllDownloads() {
	try {
		g().SteamClient?.Downloads?.EnableAllDownloads?.(false, 0); // 0 = this PC (without it nothing happens)
	} catch (e) {
		console.warn('[GamePageEnhancer] could not pause downloads: ' + String(e));
	}
}

export function resumeAllDownloads() {
	try {
		g().SteamClient?.Downloads?.EnableAllDownloads?.(true, 0);
	} catch (e) {
		console.warn('[GamePageEnhancer] could not resume downloads: ' + String(e));
	}
}

// debugging aid (CDP): `__gpeLibrary.pool().length`
g().__gpeLibrary = { pool: candidates, pick: pickRandomGame };
