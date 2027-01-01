import { breaks } from './diag/breaks';
import { importRecords } from './importer';
import { getOverlayFor, OVERLAY_STORES, type OverlayStore } from './prefs';

/**
 * Steam's overlay in store games: a default per store (Settings > Game Options). It is put into Steam's own switch of each shortcut (Properties >
 * "Enable the Steam Overlay while in-game"), which is also where one game gets a choice of its own. Steam can only flip that switch, so it is
 * read first, and the flips go one after the other.
 * A game that GOG Galaxy or the Epic launcher starts never gets the overlay: two of them in one game crash it (importer.lua Detached).
 */

/** Steam's switch of this game; undefined when Steam does not answer. */
export function readOverlay(appid: number): Promise<boolean | undefined> {
	return new Promise((done) => {
		let h: { unregister?: () => void } | undefined;
		let over = false;
		const end = (v?: boolean): void => {
			if (over) return;
			over = true;
			clearTimeout(t);
			setTimeout(() => h?.unregister?.(), 0); // (Steam may answer before it hands the handle back)
			done(v);
		};
		const t = setTimeout(() => end(), 4000);
		try {
			h = (globalThis as any).SteamClient.Apps.RegisterForAppDetails(appid >>> 0, (d: { bOverlayEnabled?: boolean } | null) => d && end(typeof d.bOverlayEnabled === 'boolean' ? d.bOverlayEnabled : undefined));
		} catch {
			end();
		}
	});
}

/** What was put into Steam last, and the games whose switch the user set (`theirs`: as they left it). Only the difference is done. */
const DONE = 'gpe-steamovl-done';
type Done = { all: Partial<Record<OverlayStore, boolean>>; theirs: Record<string, boolean> };
function doneNow(): Done {
	try {
		const v = JSON.parse(localStorage.getItem(DONE) ?? '');
		return { all: v.all ?? {}, theirs: v.theirs ?? {} };
	} catch {
		return { all: {}, theirs: {} };
	}
}

/** What to do with one game when its store's default goes from `before` to `want`. `theirs`: how the user left its switch, if they did. */
export function overlayStep(now: boolean, before: boolean, want: boolean, theirs?: boolean): 'flip' | 'theirs' | 'leave' {
	if (breaks.ovlflag) return 'leave';
	if (now !== before || now === theirs) return 'theirs';
	return now !== want ? 'flip' : 'leave';
}

let queue: Promise<unknown> = Promise.resolve();
/** Brings Steam's switches in line with the settings; `only`: a game that was just added. */
export function applyOverlays(only?: number): Promise<void> {
	const p = queue.then(async () => {
		const was = doneNow();
		const moved = OVERLAY_STORES.filter((s) => getOverlayFor(s) !== (was.all[s] ?? true));
		if (!moved.length && only === undefined) return;
		const theirs = { ...was.theirs };
		for (const [k, rec] of Object.entries(importRecords())) {
			const store = rec.store as OverlayStore;
			if (only === undefined ? !moved.includes(store) : Number(k) !== only >>> 0 || !OVERLAY_STORES.includes(store)) continue;
			const now = await readOverlay(Number(k));
			if (now === undefined) continue;
			const step = overlayStep(now, only === undefined ? (was.all[store] ?? true) : true, getOverlayFor(store), only === undefined ? theirs[k] : undefined);
			delete theirs[k];
			if (step === 'theirs') theirs[k] = now;
			else if (step === 'flip') (globalThis as any).SteamClient.Apps.ToggleEnableSteamOverlayForApp(Number(k));
		}
		if (only !== undefined) return;
		localStorage.setItem(DONE, JSON.stringify({ all: Object.fromEntries(OVERLAY_STORES.map((s) => [s, getOverlayFor(s)])), theirs }));
	});
	queue = p.catch(() => undefined);
	return p;
}

(globalThis as any).__gpeSteamOverlay = { read: readOverlay, apply: applyOverlays };
