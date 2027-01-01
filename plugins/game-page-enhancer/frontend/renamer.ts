/**
 * Library names: show any game (Steam's own or a non-Steam shortcut) under a name of your choosing, everywhere Steam draws it (list, grid, page
 * header, search, hover cards), without touching the game, its files or Steam's data. Reversible per game.
 *
 * How: a game's name is `display_name` on its app overview in Steam's observable `appStore.m_mapApps`. React repaints only when the map entry
 * is a NEW object, so the overview is cloned (prototype kept, so its `BIs...()` methods still work), the clone carries the new name and the
 * original name (`__gpeOrig`), and is written back. Steam streams overview updates after start-up that replace those objects, so the names are
 * re-applied (coalesced) after every such update. Optionally the game's "sort as" name follows, so the list order matches the new name; the
 * user's own sort name is remembered and restored on reset.
 */

import { breaks } from './diag/breaks';
import { registered } from './steamParts';

const KEY = 'gpe-renames';
const KEY_SORT = 'gpe-rename-sort';
const MARK = '__gpeOrig';

type Rec = { name: string; sort?: string | null };

function readAll(): Record<string, Rec> {
	try {
		const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}');
		return raw && typeof raw === 'object' ? raw : {};
	} catch {
		return {};
	}
}

function writeAll(all: Record<string, Rec>) {
	try {
		localStorage.setItem(KEY, JSON.stringify(all));
	} catch (e) {
		console.warn('[GamePageEnhancer] could not save the library names: ' + String(e));
	}
}

export const getSortFollows = (): boolean => localStorage.getItem(KEY_SORT) !== 'false';
export const setSortFollows = (v: boolean) => {
	localStorage.setItem(KEY_SORT, String(v));
	applyAll();
};

const store = () => (globalThis as any).appStore;
const apps = (): Map<number, any> | null => store()?.m_mapApps ?? null;

/** The name Steam has for the game itself (what it was called before any rename). */
export function originalName(appid: number): string | undefined {
	const ov = store()?.GetAppOverviewByAppID?.(appid);
	return ov?.[MARK] ?? ov?.display_name;
}

/** The proper name of a game that is called something else in the library: its Steam page's, else its store's. '' = nothing to put right. Pure. */
export function properName(shown: string, steam?: string, store?: string): string {
	const tidy = (t?: string): string => (t ?? '').replace(/[™®©]/g, '').replace(/\s+/g, ' ').trim();
	const right = tidy(steam) || tidy(store);
	return breaks.nameoffer || !right || right === tidy(shown) ? '' : right;
}

export const renamedTo = (appid: number): string | undefined => readAll()[String(appid)]?.name;

export function renamedCount(): number {
	return Object.keys(readAll()).length;
}

function sortAsOf(appid: number): string {
	return store()?.GetAppOverviewByAppID?.(appid)?.sort_as ?? '';
}

function setSortAs(appid: number, v: string) {
	const s = store();
	if (typeof s?.SetCustomSortAs !== 'function') return;
	if (sortAsOf(appid) === v) return; // setting it emits an overview change: never loop on our own write
	try {
		s.SetCustomSortAs.call(s, appid, v);
	} catch (e) {
		console.warn('[GamePageEnhancer] could not set the sort name: ' + String(e));
	}
}

/** Puts `name` on the app overview (or the original back when `name` is null). */
function paint(appid: number, name: string | null) {
	const map = apps();
	const ov = map?.get(appid);
	if (!map || !ov) return;
	const original = ov[MARK] ?? ov.display_name;
	const want = name && name !== original ? name : original;
	const wantMark = name && name !== original ? original : undefined;
	if (ov.display_name === want && ov[MARK] === wantMark) return;
	const clone = Object.assign(Object.create(Object.getPrototypeOf(ov)), ov);
	if (wantMark !== undefined) clone[MARK] = wantMark;
	else delete clone[MARK];
	clone.display_name = want;
	map.set(appid, clone);
}

/** Renames one game (null / empty / the original name = back to Steam's name). */
export function setRename(appid: number, name: string | null) {
	const all = readAll();
	const key = String(appid);
	const original = originalName(appid);
	const clean = (name ?? '').trim();
	if (!clean || clean === original) {
		const prev = all[key];
		if (prev && prev.sort !== undefined && getSortFollows()) setSortAs(appid, prev.sort ?? '');
		delete all[key];
		writeAll(all);
		paint(appid, null);
		return;
	}
	const prev = all[key];
	// the user's own sort name, kept for the reset (Steam's automatic one -- the lower-cased name -- is not "theirs": reset puts nothing back then)
	const cur = sortAsOf(appid);
	all[key] = { name: clean, sort: prev?.sort !== undefined ? prev.sort : cur.toLowerCase() === (original ?? '').toLowerCase() ? '' : cur };
	writeAll(all);
	paint(appid, clean);
	if (getSortFollows()) setSortAs(appid, clean);
}

/** Re-applies every saved name (and the sort follow); cheap when nothing differs. */
export function applyAll() {
	const all = readAll();
	for (const [id, rec] of Object.entries(all)) {
		const appid = Number(id);
		paint(appid, rec.name);
		if (getSortFollows()) setSortAs(appid, rec.name);
		else if (rec.sort !== undefined) setSortAs(appid, rec.sort ?? '');
	}
}

export function startRenamer() {
	const w = globalThis as any;
	let pending = false;
	const later = () => {
		if (pending) return;
		pending = true;
		setTimeout(() => {
			pending = false;
			applyAll();
		}, 120);
	};
	// the app list is not there yet right after start-up
	const wait = setInterval(() => {
		if (apps()?.size) {
			clearInterval(wait);
			applyAll();
		}
	}, 600);
	setTimeout(() => clearInterval(wait), 120_000);
	try {
		w.__gpeRenameReg?.unregister?.();
		w.__gpeRenameReg = registered('library names: app overview changes', w.SteamClient?.Apps, 'RegisterForAppOverviewChanges', later);
	} catch (e) {
		console.warn('[GamePageEnhancer] could not watch app changes for the library names: ' + String(e));
	}
}

(globalThis as any).__gpeRename = { setRename, applyAll, originalName };
