import { noteAction } from './diag/ring';
import { notifyKindsChanged, registerImportRecords } from './gameType';
import { createElement } from 'react';
import { fillAdded } from './autoArt';
import { applyIconFile, clearArtwork, getArtState, SLOTS, type ApplyResult, type ArtSlot } from './artwork';
import { asJson } from './bridge';
import { fillArt, fillIcon, refillArt } from './fillerArt';
import { startWhy, xboxProduct, xboxRefresh, syncXboxLayer } from './xbox';
import { afterFirstRun } from './firstRun';
import { holdWhileFullscreen, OWN_TOAST_KEY } from './fullscreenToasts';
import { setStoreNotInstalled, setStoreRemoving } from './libraryList';
import { startStoreUpdates, workBlocks } from './storeUpdates';
import { cancelDownload, downloadOf, openItchInstall, openItchRemoval, searchFolders, startItchDownloads, whyText, type ItchResult } from './itchInstall';
import { getImportCollections, getStoreLookup, isIconLocked, setKeptFolder } from './prefs';
import { refreshPlaytime } from './playtime';
import { getOverride, refreshOverrideCache, shortcutOfLaunch } from './matchStore';
import { registered } from './steamParts';
import { appidOf } from './launchGlobal';
import { joinStore, readLaunch, splitStore } from './launchOptions';
import { breaks } from './diag/breaks';
import { onAppPage } from './pageWatcher';
import { resolveSteamId3 } from './steamUser';
import { applyOverlays } from './steamOverlay';
import { identifyStore, matchByStoreId } from './storeOrigin';
import { Glyph } from './storeGlyphs';

/**
 * The importer: games from other stores (GOG and Epic installs, the Epic library, and what the signed-in GOG / Epic / itch.io accounts
 * own) that can be added to the Steam library. A game that is not installed is added with Steam's uninstalled look: Install opens Epic's
 * installer or GOG Galaxy's page of the game; for itch.io it downloads the game here (itchInstall.tsx).
 *
 * The backend lists them and says which are already shortcuts (importer.lua: by install folder, exe or the store's launch link, never by
 * name). Adding uses Steam's own shortcut calls, then: the game's store id is matched to its Steam game (so it looks native at once), the
 * game goes into a collection per store ("GOG", "Epic Games") when that setting is on, and a record is kept (imports.json) so an import can
 * be undone and an owned Epic game that is not installed keeps its Install button between Steam sessions.
 *
 * Epic games start through gpe_store.exe (backend): it opens Epic's launch link and waits while the game runs, so Steam tracks it; a game
 * that is not installed opens Epic's Install dialog instead. GOG games installed through GOG Galaxy start through Galaxy the same way
 * (their GOG SDK crashes without the client: Shadow Warrior 2), which also gives Galaxy their achievements and play time.
 */

export type ImportGame = {
	store: 'gog' | 'epic' | 'itch' | 'xbox' | 'folder' | 'console';
	id: string;
	title: string;
	installed: boolean;
	folder?: string;
	exe?: string;
	/** GOG: the arguments and working folder of the game's primary play task */
	args?: string;
	workdir?: string;
	/** Epic: installed by this plugin through its own legendary (so it can be uninstalled from here) */
	own?: boolean;
	app?: string;
	ns?: string;
	item?: string;
	cover?: string;
	/** owned by a signed-in GOG / itch.io account and not found installed */
	owned?: boolean;
	/** that game's store page */
	page?: string;
	/** GOG: the Steam appids Galaxy's own database gives for it */
	steams?: number[];
	/** a GOG game found by the folder scan (no registry entry: copied or extracted without GOG's installer) */
	copy?: boolean;
	/** GOG: installed through GOG Galaxy, so it starts through Galaxy (gpe_store.exe gog ...) */
	galaxy?: boolean;
	/** GOG: the importer's shortcut still starts the exe directly and is moved over to Galaxy */
	relaunch?: boolean;
	/** Xbox: what Windows knows it by */
	family?: string;
	/** the shortcut that already starts it */
	shortcut?: number;
	shortcut_name?: string;
	imported?: boolean;
	/** filled in by `checkSteam`: the Steam game it is, and whether this account owns that */
	steam?: number;
	ownedOnSteam?: boolean;
};
export type ImportScan = { ok: boolean; error?: string; stores?: Record<string, { ok: boolean; installed?: number; owned?: number; reason?: string; galaxy?: boolean; /** Xbox: the Store app has no list of what is owned */ none?: boolean }>; games: ImportGame[] };
export type ImportRecord = { store: string; id: string; made: boolean; /** the user's own shortcut, linked to its store by them: name, play time and achievements only. It is never started, updated, moved or removed as ours */ linked?: boolean; remote?: boolean; page?: string; title?: string; app?: string; ns?: string; item?: string; family?: string; collection?: string; collectionMade?: boolean; at?: number; filled?: boolean; icon?: string; logo?: boolean };

export const STORE_NAMES: Record<string, string> = { gog: 'GOG', epic: 'Epic Games', itch: 'itch.io', xbox: 'Xbox', folder: 'Folder', console: 'Console games' };
/** Games found by the folder scan: their exe is a guess, so they are never added without the user's click. */
const isFolderGame = (x: ImportGame) => x.store === 'folder' || x.store === 'itch';
export const hiddenKey = (x: ImportGame) => x.store + ':' + x.id;
const SHORTCUT = 1073741824;
const g = () => globalThis as any;
const sc = () => g().SteamClient;

let last: ImportScan | null = null;
let records: Record<string, ImportRecord> = {};
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());
export const onImportChange = (f: () => void) => {
	listeners.add(f);
	return (): void => void listeners.delete(f);
};
export const lastImportScan = () => last;
/** The record of a game this plugin put into the library. Everything that starts, installs, updates or removes a game asks this, never `records`. */
const mine = (appid: number): ImportRecord | undefined => {
	const r = records[String(appid >>> 0)];
	return r?.made || (breaks.linkown && r) ? r : undefined;
};

export async function scanImport(): Promise<ImportScan> {
	const sid = await resolveSteamId3();
	if (!sid) return { ok: false, error: 'Could not tell which Steam account is signed in.', games: [] };
	const folders = await searchFolders();
	const r = asJson<ImportScan>(await backend.import_scan(sid, folders.length ? JSON.stringify(folders) : ''));
	r.games = r.games ?? [];
	correctScan(r.games);
	// folder games have no store id to look up: nothing to check on Steam. The others keep what an earlier scan found out.
	const before = new Map((last?.games ?? []).map((x) => [hiddenKey(x), x]));
	for (const x of r.games) {
		if (x.steams?.length) {
			x.steam = x.steams[0];
			x.ownedOnSteam = x.steams.some(ownsOnSteam);
		} else if (isFolderGame(x)) x.steam = 0;
		else {
			const b = before.get(hiddenKey(x));
			if (b && b.steam !== undefined) {
				x.steam = b.steam;
				x.ownedOnSteam = b.ownedOnSteam;
			}
		}
	}
	last = r;
	for (const x of r.games) if ((x.store === 'itch' || x.store === 'xbox') && x.shortcut) nativeQueue = nativeQueue.then(() => fill(x, x.shortcut! >>> 0)).catch(() => null);
	for (const x of r.games) if (x.relaunch && x.shortcut) await toGalaxy(x).catch(() => undefined);
	emit();
	return r;
}

let syncing: Promise<unknown> = Promise.resolve();
/** Reads the signed-in accounts' libraries (a few requests per backend call); true when a list changed. */
export function syncOwned(force = false): Promise<boolean> {
	const run = async () => {
		let changed = false;
		for (let i = 0, more = true; more && i < 600; i++) {
			const r = asJson<{ more: boolean; changed: boolean }>(await backend.owned_sync(i === 0, force && i === 0));
			changed = changed || r.changed;
			more = r.more;
			if (more) await wait(50);
		}
		return changed;
	};
	const next = syncing.then(run, run);
	syncing = next.catch(() => false);
	return next;
}

/** An itch.io page as a launch option, or nothing when it is not one. */
const pageArg = (url?: string) => (url && /^https:\/\/[\w.-]+\.itch\.io\/[\w./-]*$/.test(url) ? ` "${url}"` : '');

/** The shortcut form of a GOG game started through GOG Galaxy: { exe, dir, args }. */
async function galaxyForm(x: ImportGame) {
	const l = asJson<{ ok: boolean; path?: string; error?: string }>(await backend.import_launcher());
	if (!l.ok || !l.path || !x.folder) throw new Error(l.error ?? 'The store launcher helper could not be made.');
	return { exe: l.path, dir: x.folder, args: `gog ${safe(x.id)} launch "${x.folder}"` };
}

/**
 * A store game's icon, from its program, kept as a picture of the plugin (icons\): a shortcut whose icon is the exe in the game folder loses
 * it when the folder is removed. Falls back to the exe itself when the picture cannot be made. A locked icon is left alone.
 */
async function iconOutside(appid: number, exe?: string): Promise<void> {
	if (!exe || isIconLocked(appid)) return;
	try {
		const r = asJson<{ ok: boolean; path?: string }>(await backend.itch_icon(appid, exe, ''));
		if (r.ok && r.path && (await applyIconFile(appid, r.path))) return;
	} catch {
		/* the exe itself then */
	}
	sc().Apps.SetShortcutIcon?.(appid, exe);
}

/** Moves a GOG shortcut the importer made (started the exe directly) over to starting through GOG Galaxy. */
async function toGalaxy(x: ImportGame) {
	const id = x.shortcut! >>> 0;
	const f = await galaxyForm(x);
	sc().Apps.SetShortcutExe?.(id, quote(f.exe));
	sc().Apps.SetShortcutStartDir?.(id, quote(f.dir));
	sc().Apps.SetShortcutLaunchOptions(id, f.args);
	await iconOutside(id, x.exe);
	x.relaunch = undefined;
	await identifyStore(id, true).catch(() => undefined);
	console.log('[GamePageEnhancer] importer: ' + x.title + ' now starts through GOG Galaxy');
}

/** True when this Steam account owns the game on Steam itself. */
export function ownsOnSteam(appid: number): boolean {
	try {
		const ov = g().appStore?.GetAppOverviewByAppID?.(appid);
		return !!ov && ov.app_type !== SHORTCUT && !!ov.BIsOwned?.() && !ov.BIsShortcut?.();
	} catch {
		return false;
	}
}

/** Fills in `steam` / `ownedOnSteam` for games not in Steam yet (GOG's games database, cached by the backend; only when lookups are on). */
export async function checkSteam(games: ImportGame[], onEach?: () => void) {
	const online = getStoreLookup();
	for (const x of games) {
		// a GOG game with no picture yet: GOG's games database has its cover
		const needsCover = x.store === 'gog' && !x.cover && !x.steam;
		if (!needsCover && (x.shortcut || x.steam !== undefined || isFolderGame(x))) continue;
		try {
			const d = asJson<{ ok: boolean; steam?: number[]; cover?: string }>(await backend.store_details(x.store, x.id, online));
			if (needsCover && d.cover) x.cover = d.cover;
			if (x.shortcut || x.steam !== undefined) {
				onEach?.();
				continue;
			}
			const ids = d.ok ? d.steam ?? [] : [];
			x.steam = ids[0] ?? 0;
			x.ownedOnSteam = ids.some(ownsOnSteam);
		} catch {
			x.steam = 0;
		}
		onEach?.();
	}
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const quote = (p: string) => (p ? `"${p.replace(/"/g, '')}"` : '');
const safe = (v?: string) => (v && /^[\w.-]+$/.test(v) ? v : '-');

// ---- collections ---------------------------------------------------------------------------------------------------------------------

/** The user collection named `name`, made when missing (`made` = by us, just now). */
async function collectionFor(name: string): Promise<{ c: any; made: boolean } | null> {
	const cs = g().collectionStore;
	if (!cs) return null;
	const find = () => (cs.userCollections ?? []).find((c: any) => c.displayName === name && !c.bIsDynamic);
	const have = find();
	if (have) return { c: have, made: false };
	const fresh = cs.NewUnsavedCollection?.(name, undefined, []);
	if (!fresh) return null;
	await fresh.Save();
	await wait(300);
	const c = find();
	return c ? { c, made: true } : null;
}

export async function addToCollection(appid: number, name: string): Promise<{ id: string; made: boolean } | undefined> {
	try {
		const r = await collectionFor(name);
		// Steam lists a just-added shortcut a moment later; a new collection's own wait used to hide that
		let ov = g().appStore?.GetAppOverviewByAppID?.(appid);
		for (let i = 0; !ov && i < 20; i++) {
			await wait(150);
			ov = g().appStore?.GetAppOverviewByAppID?.(appid);
		}
		if (!r || !ov) return undefined;
		r.c.AsDragDropCollection().AddApps([ov]);
		await r.c.Save();
		return { id: String(r.c.id), made: r.made };
	} catch (e) {
		console.warn('[GamePageEnhancer] import: collection: ' + String(e));
		return undefined;
	}
}

/** Into the collection of its store, when that is switched on. */
async function intoCollection(appid: number, rec: ImportRecord): Promise<void> {
	if (!getImportCollections() || rec.store === 'folder') return;
	const col = await addToCollection(appid, STORE_NAMES[rec.store] ?? rec.store);
	if (!col) return;
	rec.collection = col.id;
	// "made" passes on: a collection the importer made stays its own while its games are the importer's
	rec.collectionMade = col.made || Object.values(records).some((r) => r !== rec && r.collection === col.id && r.collectionMade);
}

/** Takes the game out of the collection; a collection the importer made that is now empty goes too. */
async function removeFromCollection(appid: number, rec: ImportRecord) {
	if (!rec.collection) return;
	try {
		const c = g().collectionStore?.GetCollection?.(rec.collection);
		const ov = g().appStore?.GetAppOverviewByAppID?.(appid);
		if (!c || !c.bAllowsDragAndDrop) return;
		if (ov) {
			c.AsDragDropCollection().RemoveApps([ov]);
			await c.Save();
		}
		const others = Object.values(records).some((r) => r !== rec && r.collection === rec.collection);
		if (rec.collectionMade && !others && (c.allApps?.length ?? 1) === 0) await c.AsDeletableCollection?.().Delete?.();
	} catch {
		/* the collection is gone */
	}
}

// ---- add / undo ----------------------------------------------------------------------------------------------------------------------

let nativeQueue: Promise<unknown> = Promise.resolve();

/** itch.io games with no Steam match get stand-in art, once (again at a later scan when something could not be fetched). */
async function fill(x: ImportGame, appid: number) {
	const rec = records[String(appid)];
	if ((x.store !== 'itch' && x.store !== 'xbox') || !rec?.made || getOverride(appid)) return;
	await (x.store === 'xbox' ? xboxIcon(appid) : itchIcon(appid)).catch(() => null);
	if (rec.filled) return;
	const p = x.store === 'xbox' ? await xboxProduct(x.id).catch(() => null) : null;
	if (!(await fillArt(appid, x.title, x.cover || p?.cover, undefined, p ? { hero: p.hero, wide: p.wide } : {})) || !records[String(appid)]) return;
	rec.filled = rec.logo = true;
	await backend.import_remember(appid, JSON.stringify(rec));
	window.dispatchEvent(new CustomEvent('gpe-art-changed', { detail: { appid } }));
}

/** An Xbox game's list icon: its own logo (its program cannot be read). */
async function xboxIcon(appid: number): Promise<void> {
	const rec = records[String(appid)];
	const icon = rec && !rec.icon && !getOverride(appid) ? (await xboxProduct(rec.id))?.icon : undefined;
	if (!icon || !(await fillIcon(appid, '', icon)) || !records[String(appid)]) return;
	rec.icon = 'cover';
	await backend.import_remember(appid, JSON.stringify(rec));
}

/** An itch.io game's list icon (a game matched to Steam has that game's). Once from its cover, once more from its program when that is there. */
async function itchIcon(appid: number, exe = ''): Promise<void> {
	const rec = records[String(appid)];
	if (!rec?.made || rec.store !== 'itch' || !rec.page || getOverride(appid) || rec.icon === 'exe' || (rec.icon && !exe)) return;
	const p = rec.icon ? undefined : asJson<{ ok: boolean; cover?: string }>(await backend.itch_page(rec.page));
	const from = await fillIcon(appid, exe, p?.cover);
	if (!from || !records[String(appid)]) return;
	rec.icon = from;
	await backend.import_remember(appid, JSON.stringify(rec));
}

/** Whether the art panel can offer the store's pictures: an itch.io game this plugin added (asked only for a game with no Steam match). */
export const hasStoreArt = (appid: number): boolean => {
	const rec = records[String(appid >>> 0)];
	return !!rec?.made && rec.store === 'itch' && !!rec.page;
};

/** The store cover and title Replace starts from (itch.io, no Steam match). The cover may be missing when the page could not be read. */
export async function storeReplaceSource(appid: number): Promise<{ cover: string | null; title: string }> {
	const rec = records[String(appid >>> 0)];
	const title = rec?.title ?? '';
	if (!rec?.page) return { cover: null, title };
	const p = asJson<{ ok: boolean; cover?: string }>(await backend.itch_page(rec.page));
	return { cover: p?.cover || null, title };
}

/** Puts one picture of such a game back to the one it got when it was added. */
export async function applyStoreArt(appid: number, slot: ArtSlot): Promise<ApplyResult> {
	const rec = records[String(appid >>> 0)];
	if (!rec?.page) return 'missing';
	if (slot === 'icon' && isIconLocked(appid)) return 'locked';
	const p = asJson<{ ok: boolean; cover?: string }>(await backend.itch_page(rec.page));
	if (slot !== 'icon') return refillArt(appid, rec.title ?? '', slot, p.cover);
	const exe = rec.remote ? undefined : (await shortcutPaths(appid))?.exe;
	return (await fillIcon(appid, exe, p.cover)) ? 'applied' : 'failed';
}

async function matchByName(appid: number, title: string): Promise<{ appid: number } | null> {
	const sid = await resolveSteamId3();
	const r = asJson<{ ok: boolean; applied?: boolean }>(await backend.guess_appid_for_shortcut(appid, title, sid ?? '', false));
	if (!r.ok || !r.applied) return null;
	await refreshOverrideCache();
	const real = getOverride(appid);
	return real ? { appid: real } : null;
}

// ---- one shortcut per game --------------------------------------------------------------------------------------------------------------
// The scan reads Steam's own file of shortcuts, which Steam writes a while after a change. Until then a game just added looks as if it were
// not in Steam: with 200 games somebody added everything twice (December 2026). So our own records, checked against the running library, decide.

type Which = { store: string; id: string; app?: string };
const gone = new Set<number>(); // removed in this session: the file may still name them
const low = (s: unknown): string => String(s ?? '').toLowerCase();
const isSame = (a: Which, b: Which): boolean => a.store === b.store && (low(a.id) === low(b.id) || (!!a.app && low(a.app) === low(b.app)));
const isLive = (id: number, rec: ImportRecord): boolean => !gone.has(id) && (!!g().appStore?.GetAppOverviewByAppID?.(id) || Date.now() / 1000 - (rec.at ?? 0) < 120);

/** Every shortcut the importer made for this game that is in the library now; the oldest first. */
export const copiesOf = (x: Which, all: Record<string, ImportRecord> = records, live = isLive): number[] =>
	Object.entries(all)
		.filter(([k, r]) => r.made && isSame(r, x) && live(Number(k) >>> 0, r))
		.sort((a, b) => (a[1].at ?? 0) - (b[1].at ?? 0))
		.map(([k]) => Number(k) >>> 0);

/** What the file does not know yet: games added a moment ago are in Steam, removed ones are not. */
export function correctScan(games: ImportGame[], find = copiesOf, left: Set<number> = gone): void {
	if (breaks.twice) return;
	for (const x of games) {
		if (x.shortcut && left.has(x.shortcut >>> 0)) x.shortcut = x.shortcut_name = x.imported = undefined;
		const id = x.shortcut ? undefined : find(x)[0];
		if (id) (x.shortcut = id), (x.shortcut_name = x.title), (x.imported = true);
	}
}

/** Games of a store that stand in the library more than once, by our own doing. */
export function doubles(): Array<{ title: string; ids: number[] }> {
	const out = new Map<string, { title: string; ids: number[] }>();
	for (const r of Object.values(records)) {
		const key = `${r.store}:${low(r.app ?? r.id)}`;
		if (!r.made || out.has(key)) continue;
		const ids = copiesOf(r);
		if (ids.length > 1) out.set(key, { title: r.title ?? r.id, ids });
	}
	return [...out.values()];
}

const adding = new Map<string, Promise<number>>();
/** Adds one game; resolves its shortcut's appid. One that is in the library already, or is being added right now, is not added again. */
export function addGame(x: ImportGame, dress?: (appid: number) => Promise<unknown>): Promise<number> {
	const key = `${x.store}:${low(x.app ?? x.id)}`;
	const have = adding.get(key);
	if (have) return have;
	correctScan([x]);
	const there = breaks.twice ? undefined : copiesOf(x)[0];
	if (there) return Promise.resolve(there);
	const now = addNew(x, dress).finally(() => adding.delete(key));
	adding.set(key, now);
	return now;
}

/** `dress`: what is done to it in its turn instead of matching it to Steam. */
async function addNew(x: ImportGame, dress?: (appid: number) => Promise<unknown>): Promise<number> {
	let exe = '';
	let dir = '';
	let args = '';
	// not installed: the store launcher stands in until the game is there
	const remote = !x.installed && (x.store === 'gog' || x.store === 'itch');
	if (x.store === 'xbox') {
		// the same shortcut before and after installing: Windows is asked for the game by its package family
		const l = asJson<{ ok: boolean; path?: string; error?: string }>(await backend.import_launcher());
		if (!l.ok || !l.path) throw new Error(l.error ?? 'The store launcher helper could not be made.');
		exe = l.path;
		args = `xbox ${safe(x.id)} launch ${safe(x.family)}`;
	} else if (remote) {
		const l = asJson<{ ok: boolean; path?: string; error?: string }>(await backend.import_launcher());
		if (!l.ok || !l.path) throw new Error(l.error ?? 'The store launcher helper could not be made.');
		exe = l.path;
		args = `${x.store} ${safe(x.id)} launch${x.store === 'itch' ? pageArg(x.page) : ''}`;
	} else if (x.store === 'gog' && x.galaxy && x.folder) {
		({ exe, dir, args } = await galaxyForm(x));
	} else if (x.store !== 'epic') {
		if (!x.exe) throw new Error('No game exe found for ' + x.title);
		exe = x.exe;
		dir = x.workdir ?? x.folder ?? '';
		args = x.args ?? '';
	} else {
		const l = asJson<{ ok: boolean; path?: string; error?: string }>(await backend.import_launcher());
		if (!l.ok || !l.path) throw new Error(l.error ?? 'The Epic launcher helper could not be made.');
		exe = l.path;
		dir = x.folder ?? '';
		args = `epic ${safe(x.app ?? x.id)} launch ${safe(x.ns)} ${safe(x.item)}`;
	}
	const appid = Number(await sc().Apps.AddShortcut(x.title, quote(exe), quote(dir), args)) >>> 0;
	if (!appid) throw new Error('Steam did not add ' + x.title);
	gone.delete(appid);
	// AddShortcut takes its name from the exe and may drop the options: set every field explicitly
	sc().Apps.SetShortcutName(appid, x.title);
	if (dir) sc().Apps.SetShortcutStartDir?.(appid, quote(dir));
	if (args) sc().Apps.SetShortcutLaunchOptions(appid, args);
	if (x.store === 'epic' || x.galaxy) await iconOutside(appid, x.exe);
	const rec: ImportRecord = { store: x.store, id: x.id, made: true, title: x.title, app: x.app, ns: x.ns, item: x.item, family: x.family, at: Math.floor(Date.now() / 1000), remote: remote || undefined, page: x.page };
	await intoCollection(appid, rec);
	records[String(appid)] = rec;
	await backend.import_remember(appid, JSON.stringify(rec));
	void applyOverlays(appid);
	x.shortcut = appid;
	x.shortcut_name = x.title;
	x.imported = true;
	// match it to its Steam game now and give it that game's artwork, so it looks native at once (a shortcut the importer just made has no
	// artwork of the user's to keep; a slot that somehow has a file is left alone)
	// One game at a time ("Add all" on 100+ games must not start 100 matches and 500 downloads at once); a game removed meanwhile is skipped.
	await wait(800);
	nativeQueue = nativeQueue
		.then(async () => {
			if (!records[String(appid)]) return;
			if (dress) return void (await dress(appid));
			await identifyStore(appid, true);
			// a store id first; a game with none (a folder game) by its name, only when the match is sure (the same rule as a page visit)
			const m = (await matchByStoreId(appid, x.title)) ?? (isFolderGame(x) || x.store === 'xbox' ? await matchByName(appid, x.title) : null);
			if (!records[String(appid)]) return;
			if (!m) return fill(x, appid);
			await fillAdded(appid, m.appid, () => !!records[String(appid)]);
		})
		.catch(() => null);
	applyInstallStates();
	emit();
	return appid;
}

/** Which of these the plugin added to Steam itself. */
export const removable = (ids: number[]): number[] => ids.filter((id) => breaks.removeown || records[String(id >>> 0)]?.made);

/** Removes shortcuts the importer made (never the user's own: those have no record with `made`). */
export async function undoImport(appids: number[]) {
	// a game that was added twice leaves completely: the other copy would show up as "still in Steam"
	const all = new Set<number>();
	for (const id of appids) {
		const rec = records[String(id >>> 0)];
		all.add(id >>> 0);
		if (rec?.made && !breaks.twice) copiesOf(rec).forEach((c) => all.add(c));
	}
	for (const id of all) {
		const rec = records[String(id >>> 0)];
		if (!rec?.made) continue;
		if (downloadOf(id)) await cancelDownload(id).catch(() => undefined);
		await removeFromCollection(id, rec);
		// the artwork it was given (Steam's grid folder keeps files of removed shortcuts otherwise)
		for (const s of SLOTS) {
			if (s.slot === 'icon') continue;
			await clearArtwork(s, id >>> 0).catch(() => false);
		}
		try {
			sc().Apps.RemoveShortcut(id);
		} catch {
			/* already gone */
		}
		delete records[String(id >>> 0)];
		gone.add(id >>> 0);
		try {
			await backend.import_remember(id >>> 0, '');
			await backend.set_override(id >>> 0, null as any, null as any);
			await backend.store_forget(String(id >>> 0));
			await backend.import_forget_traces(id >>> 0);
		} catch {
			/* nothing kept */
		}
		const x = last?.games.find((y) => y.shortcut === id);
		if (x) {
			x.shortcut = undefined;
			x.shortcut_name = undefined;
			x.imported = undefined;
		}
	}
	applyInstallStates();
	emit();
}

// ---- not installed: Steam's uninstalled look with a working Install button -------------------------------------------------------------

const listed = (store: string, id: string) => (last?.games ?? []).filter((y) => y.store === store && (y.app ?? y.id).toLowerCase() === id.toLowerCase());

const fresh = new Set<number>(); // downloaded just now: Steam writes the shortcut's new program to disk a little later

/** True when this imported game should look uninstalled: the last scan did not find it installed. A GOG or itch.io game that was added
 * from disk is only marked when the scan says so outright (its folder may just have left the list of game folders). */
function missing(rec: ImportRecord): boolean {
	if (!rec.made) return false; // the user's own shortcut says itself what it starts
	if (rec.store !== 'epic' && rec.store !== 'gog' && rec.store !== 'itch' && rec.store !== 'xbox') return false;
	if (rec.store === 'xbox') return !!last?.stores?.xbox?.ok && !listed('xbox', rec.id).some((y) => y.installed); // never read yet: nothing is said
	const hits = listed(rec.store, rec.store === 'epic' ? (rec.app ?? rec.id) : rec.id);
	if (hits.some((y) => y.installed)) return false;
	return rec.store === 'epic' || !!rec.remote || hits.length > 0;
}

function install(rec: ImportRecord, appid: number) {
	const title = rec.title ?? 'Install';
	if (rec.store === 'itch') {
		openItchInstall({ appid, game: rec.id, title, page: rec.page });
		return;
	}
	const launcher = () => openLauncher(rec, title, appid);
	if (rec.store === 'xbox') return openItchInstall({ appid, game: rec.id, title, store: 'xbox', family: rec.family, launcher: { name: 'Microsoft Store', run: launcher } });
	if (rec.store === 'gog') return openItchInstall({ appid, game: rec.id, title, store: 'gog', launcher: { name: last?.stores?.gog?.galaxy ? 'GOG Galaxy' : 'GOG’s website', run: launcher } });
	if (rec.store === 'epic') return openItchInstall({ appid, game: rec.app ?? rec.id, title, store: 'epic', launcher: { name: 'Epic Games', run: launcher } });
	launcher();
}

function openLauncher(rec: ImportRecord, title: string, appid: number) {
	// a store's launcher can take half a minute to start when it is closed: say something is happening
	if (rec.store === 'xbox') toast('Opening the Microsoft Store', title, 'Get it there; Play appears here when it is installed', appid, null);
	else if (rec.store === 'gog') toast(last?.stores?.gog?.galaxy ? 'Opening GOG Galaxy' : 'Opening GOG', title, 'Install it there; Play appears here when it is done', appid, null);
	else toast('Opening Epic Games', title, 'Epic’s installer opens in a moment', appid, null);
	void backend.import_install(rec.store, rec.store === 'epic' ? (rec.app ?? rec.id) : rec.id, rec.ns ?? '', rec.item ?? '');
}

/** Marks every imported game that is not installed as uninstalled in Steam (list, filter, page), its Install opening its store. */
export function applyInstallStates() {
	const off = new Map<number, () => void>();
	if (last) {
		for (const [k, rec] of Object.entries(records)) {
			const id = Number(k) >>> 0;
			if (!fresh.has(id) && missing(rec)) off.set(id, () => install(rec, id));
		}
	}
	setStoreNotInstalled(off);
}

/**
 * An Epic game this plugin installed starts signed in (gpe_store.exe). The sign-in it uses must still be valid, and only the backend renews
 * it: it is asked to the moment the game starts, which gpe_store.exe waits for. A start without a sign-in is said, since online play fails.
 */
function watchEpicStarts() {
	const G = globalThis as any;
	G.__gpeEpicStarts?.unregister?.();
	G.__gpeEpicStarts = registered('Epic games: signed-in start', sc().GameSessions, 'RegisterForAppLifetimeNotifications', (e: { unAppID: number; bRunning: boolean }) => {
		const rec = e.bRunning ? mine(shortcutOfLaunch(e.unAppID) || e.unAppID) : undefined;
		if (!rec || !epicFolder(rec)) return;
		const at = Date.now() / 1000;
		void (async () => {
			await backend.epic_ready();
			await wait(15_000);
			const r = asJson<{ app?: string; signin?: string; at?: number }>(await backend.epic_last_start());
			if (!r.signin || r.signin === 'ok' || (r.at ?? 0) < at - 30) return;
			const why = r.signin === 'offline' ? 'Epic Games could not be reached.' : 'Sign in to Epic Games again in Settings > Stores > Accounts.';
			toast('Started without your Epic sign-in', rec.title ?? 'Epic game', why, undefined, null);
		})().catch((x) => console.warn('[GamePageEnhancer] epic start: ' + String(x)));
	});
}

/** What Windows has installed is read anew, and shown when that changed something. */
export async function rereadXbox(): Promise<void> {
	if (!(await xboxRefresh(getStoreLookup()).catch(() => false))) return;
	await scanImport();
	applyInstallStates();
	emit();
}

/** Windows can refuse an Xbox game (Game Pass over, another account): Steam only sees it end at once, so the reason is said. */
function watchXboxStarts() {
	syncXboxLayer();
	const G = globalThis as any;
	G.__gpeXboxStarts?.unregister?.();
	G.__gpeXboxStarts = registered('Xbox games: why one did not start', sc().GameSessions, 'RegisterForAppLifetimeNotifications', (e: { unAppID: number; bRunning: boolean }) => {
		const rec = e.bRunning ? undefined : mine(shortcutOfLaunch(e.unAppID) || e.unAppID);
		if (rec?.store !== 'xbox') return;
		syncXboxLayer(); // Steam's shortcut may have been changed meanwhile
		void backend
			.xbox_last_start()
			.then((a) => {
				const r = asJson<{ game?: string; result?: string; at?: number }>(a);
				const why = r.game === rec.id && Date.now() / 1000 - (r.at ?? 0) < 30 ? startWhy(r.result) : undefined;
				if (why) toast('Not started', rec.title ?? 'Xbox game', why, shortcutOfLaunch(e.unAppID) || e.unAppID, null);
			})
			.catch(() => null);
	});
}

/** A download ended: the shortcut starts the game from now on. */
async function itchDownloaded(appid: number, r: ItchResult) {
	const rec = mine(appid);
	if (!rec) return;
	const title = rec.title ?? 'itch.io game';
	const open = () => (globalThis as any).SteamUIStore?.Navigate?.(`/library/app/${appid}`);
	if (r.state === 'cancelled') return toast('Download cancelled', title, 'Nothing was kept', appid, null);
	if (r.state !== 'done' || !r.folder) return toast(r.store === 'gog' || r.store === 'epic' || r.store === 'xbox' ? 'Not Installed' : 'Download failed', title, r.error ? (r.store === 'xbox' && !breaks.xbox ? whyText('xbox', r.error) : r.error) : 'Try Install again', appid, open);
	if (r.store === 'gog' || r.store === 'epic' || r.store === 'xbox') {
		// its installer registered it (Epic: legendary's list of installed games): the shortcut finds the game that way
		await scanImport();
		applyInstallStates();
		emit();
		return toast('Ready to play', title, r.note || r.store, appid, open);
	}
	if (!r.exe) {
		toast('Downloaded', title, 'No program to start was found: the folder is open', undefined, null);
		sc().System.OpenLocalDirectoryInSystemExplorer?.(r.folder);
		return;
	}
	sc().Apps.SetShortcutExe(appid, quote(r.exe));
	sc().Apps.SetShortcutStartDir?.(appid, quote(r.folder));
	sc().Apps.SetShortcutLaunchOptions(appid, splitStore(await launchText(appid)).user);
	if (!rec.icon) sc().Apps.SetShortcutIcon?.(appid, r.exe);
	void itchIcon(appid, r.exe).catch(() => null);
	rec.remote = undefined;
	fresh.add(appid);
	await backend.import_remember(appid, JSON.stringify(rec));
	applyInstallStates();
	emit();
	toast('Ready to play', title, 'itch', appid, open);
}

/** An update ended: when the new version calls its program something else, the shortcut starts that one. */
async function itchUpdated(appid: number, folder: string, programs: string) {
	const rec = mine(appid);
	const now = rec && folder ? await shortcutPaths(appid) : null;
	if (!rec || !now?.exe) return;
	const r = asJson<{ exe?: string; error?: string }>(await backend.care_program(now.exe, folder, programs, rec.title ?? ''));
	if (r.error) throw new Error(r.error);
	if (!r.exe) return;
	const up = (p: string) => p.replace(/[\\/][^\\/]+$/, '');
	sc().Apps.SetShortcutExe(appid, quote(r.exe));
	// the folder it starts in: the program's own one follows it (its name may carry the version too), any other stays as it is
	if (now.dir && now.dir.toLowerCase() === up(now.exe).toLowerCase()) sc().Apps.SetShortcutStartDir?.(appid, quote(up(r.exe)));
	if (!rec.icon) sc().Apps.SetShortcutIcon?.(appid, r.exe);
}

// ---- uninstalling (itch.io, GOG), and itch.io games whose files were removed by hand --------------------------------------------------------------------

/** A game this plugin downloaded from itch.io (a folder game has its path as id, and nothing to download it from again). */
const downloaded = (rec?: ImportRecord): boolean => !!rec && rec.store === 'itch' && rec.made && !rec.remote && !!rec.page && /^\d+$/.test(rec.id);
/** Where the last scan found this game installed. */
const folderOf = (rec?: ImportRecord) => (rec ? listed(rec.store, rec.store === 'epic' ? (rec.app ?? rec.id) : rec.id).find((y) => y.installed && y.folder)?.folder : undefined);
export const gameFolder = (appid: number) => folderOf(records[String(appid >>> 0)]);
/** The store whose own launcher starts this game: it takes no launch options from outside. '' = the options reach the game. */
const xboxFolder = (rec?: ImportRecord) => (rec?.store === 'xbox' && rec.made ? folderOf(rec) : undefined);
export function passesNoOptions(appid: number): '' | 'epic' | 'gog' {
	const rec = mine(appid);
	if (rec?.store !== 'epic' && rec?.store !== 'gog') return '';
	const x = listed(rec.store, rec.store === 'epic' ? (rec.app ?? rec.id) : rec.id).find((y) => y.installed && y.folder);
	return x && (rec.store === 'epic' ? !x.own : x.galaxy) ? rec.store : '';
}
const gogFolder = (rec?: ImportRecord) => (rec?.store === 'gog' && rec.made ? folderOf(rec) : undefined);
/** An Epic game this plugin installed through its own legendary: only those can be uninstalled from here, never one the Epic launcher or the user's own legendary installed. */
const epicFolder = (rec?: ImportRecord) => (rec?.store === 'epic' ? listed('epic', rec.app ?? rec.id).find((y) => y.installed && y.own && y.folder)?.folder : undefined);
/** The store game behind a shortcut, when its files came from a download of this plugin (GOG: care.lua knows which ones did). */
export function careIdOf(appid: number): { store: 'epic' | 'gog' | 'itch' | 'xbox'; game: string } | undefined {
	const made = (globalThis as any).__gpeCareId?.[appid >>> 0]; // set by hand in tests only: a store game without a shortcut
	if (made) return made;
	const rec = mine(appid);
	if (!rec) return undefined;
	if (epicFolder(rec)) return { store: 'epic', game: rec.app ?? rec.id };
	if (gogFolder(rec)) return { store: 'gog', game: rec.id };
	if (xboxFolder(rec)) return { store: 'xbox', game: rec.id };
	return downloaded(rec) ? { store: 'itch', game: rec.id } : undefined;
}
export const appidFor = (store: string, game: string): number | undefined => {
	const k = Object.keys(records).find((x) => careIdOf(Number(x))?.store === store && careIdOf(Number(x))?.game === game);
	return k ? Number(k) >>> 0 : undefined;
};
/** Added by the user as an Epic or GOG game (never a repack that only looks like one): the only games whose saves may be synced. */
export const cloudStoreOf = (appid: number): 'epic' | 'gog' | undefined => {
	const r = records[String(appid >>> 0)];
	return r?.made && (r.store === 'epic' || r.store === 'gog') ? r.store : undefined;
};
export const cloudGames = (): Array<{ id: number; title: string; store: 'epic' | 'gog'; here: boolean }> =>
	Object.keys(records).flatMap((k) => {
		const store = cloudStoreOf(Number(k));
		return store ? [{ id: Number(k) >>> 0, title: records[k].title ?? 'Game', store, here: !!(epicFolder(records[k]) || gogFolder(records[k])) }] : [];
	});
/** An added store game that is on this PC, and whether the store's own launcher put it there. undefined = not installed, or not a store game. */
export function copyOf(appid: number): { store: 'epic' | 'gog' | 'itch' | 'xbox'; launcher: boolean; folder?: string; page?: string; /** Epic's own name for it */ app?: string } | undefined {
	const rec = mine(appid);
	if (!rec || (rec.store !== 'epic' && rec.store !== 'gog' && rec.store !== 'itch' && rec.store !== 'xbox')) return undefined;
	const x = listed(rec.store, rec.store === 'epic' ? (rec.app ?? rec.id) : rec.id).find((y) => y.installed && y.folder);
	if (!x && (rec.store !== 'itch' || rec.remote)) return undefined;
	return { store: rec.store, launcher: rec.store === 'epic' ? !x?.own : rec.store === 'gog' && !!x?.galaxy, folder: x?.folder, page: rec.page, app: rec.app ?? rec.id };
}
/** Every added store game that is on this PC. */
export const copies = (): Array<{ id: number; title: string }> => Object.keys(records).flatMap((k) => (copyOf(Number(k)) ? [{ id: Number(k) >>> 0, title: records[k].title ?? 'Game' }] : []));
export const careTitle = (appid: number) => records[String(appid >>> 0)]?.title;
/** Its files are being worked on, or were left half old and half new: this copy and every other shortcut of the same game. */
function halfDone(appid: number): boolean {
	const c = careIdOf(appid);
	return workBlocks(downloadOf(appid)) || (!!c && Object.keys(records).some((x) => workBlocks(downloadOf(Number(x))) && careIdOf(Number(x))?.game === c.game && careIdOf(Number(x))?.store === c.store));
}

export const canUninstall = (appid: number) => {
	const rec = mine(appid);
	return (downloaded(rec) || !!gogFolder(rec) || !!epicFolder(rec) || !!xboxFolder(rec)) && !downloadOf(appid) && !removing.has(appid >>> 0);
};

function shortcutPaths(appid: number): Promise<{ exe: string; dir: string } | null> {
	return new Promise((resolve) => {
		const bare = (s?: string) => (s ?? '').trim().replace(/^"|"$/g, '');
		let h: { unregister?: () => void } | undefined;
		let done = false;
		const end = (v: { exe: string; dir: string } | null) => {
			if (done) return;
			done = true;
			clearTimeout(t);
			setTimeout(() => h?.unregister?.(), 0);
			resolve(v);
		};
		const t = setTimeout(() => end(null), 4000);
		h = sc().Apps.RegisterForAppDetails(appid, (d: { strShortcutExe?: string; strShortcutStartDir?: string }) => d && end({ exe: bare(d.strShortcutExe), dir: bare(d.strShortcutStartDir).replace(/[\\/]+$/, '') }));
	});
}

/** The launch options as Steam has them: what the user typed stays when the shortcut changes between the download and the game. */
const launchText = async (appid: number) => (await readLaunch(appid)).options;

/** The shortcut gets the stand-in of a game that is not downloaded: its page shows Install again. */
async function standIn(appid: number, rec: ImportRecord) {
	const l = asJson<{ ok: boolean; path?: string; error?: string }>(await backend.import_launcher());
	if (!l.ok || !l.path) throw new Error(l.error ?? 'The store launcher helper could not be made.');
	sc().Apps.SetShortcutExe(appid, quote(l.path));
	sc().Apps.SetShortcutStartDir?.(appid, quote(l.path.replace(/[\\/][^\\/]+$/, '')));
	sc().Apps.SetShortcutLaunchOptions(appid, joinStore(`itch ${safe(rec.id)} launch${pageArg(rec.page)}`, splitStore(await launchText(appid)).user));
	rec.remote = true;
	fresh.delete(appid);
	for (const y of listed('itch', rec.id)) y.installed = false;
	await backend.import_remember(appid, JSON.stringify(rec));
	applyInstallStates();
	emit();
}

/** Whether an itch.io game from here has its files. One whose program is gone (deleted by hand) becomes "not installed". */
export async function itchInstalled(appid: number): Promise<boolean> {
	const rec = mine(appid);
	if (!rec) return true;
	if (!downloaded(rec)) return !rec.remote;
	const p = await shortcutPaths(appid);
	if (!p?.exe) return true;
	const r = asJson<{ state: string }>(await backend.itch_file_state(p.exe));
	if (r.state !== 'gone' || !downloaded(mine(appid)) || downloadOf(appid)) return true;
	await standIn(appid, rec);
	return false;
}

/** Why this game's folder must not be removed now, or undefined. */
async function inUse(appid: number, folder: string): Promise<string | undefined> {
	if ((g().SteamUIStore?.RunningApps ?? []).some((a: any) => a.appid >>> 0 === appid >>> 0)) return 'the game is running';
	// never a folder that holds another game of the library
	const inside = folder.toLowerCase() + '\\';
	const sid = await resolveSteamId3();
	const all = sid ? asJson<{ ok: boolean; games?: { appid: number; dir: string }[] }>(await backend.emu_game_dirs(sid)) : undefined;
	if (!all?.ok) return 'your other shortcuts could not be checked';
	if ((all.games ?? []).some((y) => y.appid >>> 0 !== appid >>> 0 && (y.dir ?? '').replace(/\//g, '\\').toLowerCase().concat('\\').startsWith(inside))) return 'another game in your library uses this folder';
	return undefined;
}

/** Before a game's folder goes: an icon that lives inside it (or none, so Steam takes the exe's) moves to a file of the plugin. */
async function keepIconBeforeRemoval(appid: number, folder: string, exe?: string): Promise<void> {
	try {
		const sid = await resolveSteamId3();
		const all = sid ? asJson<{ ok: boolean; games?: { appid: number; icon?: string }[] }>(await backend.emu_game_dirs(sid)) : undefined;
		const mine = all?.games?.find((y) => y.appid >>> 0 === appid >>> 0);
		if (!mine) return;
		const icon = (mine.icon ?? '').replace(/\//g, '\\');
		const inside = folder.replace(/\//g, '\\').toLowerCase() + '\\';
		if (icon && !icon.toLowerCase().startsWith(inside)) return; // the user's own picture, or one already outside
		await iconOutside(appid, icon || exe);
	} catch {
		/* the icon is a nicety: the removal goes on */
	}
}

export const CUT_OFF = 'it was interrupted. Try again';

/** Waits for the removal the helper was asked for (at `since`; `answer`: what it said then, none after a reload); its reason when it failed. */
export async function removal(answer: string | undefined, minutes: number, since = Date.now(), ask: () => Promise<string> = () => backend.itch_uninstall_state()): Promise<string | undefined> {
	const r = answer === undefined ? { ok: true } : asJson<{ ok: boolean; error?: string }>(answer);
	if (!r.ok) return r.error ?? 'the helper did not start';
	for (const end = Date.now() + minutes * 60_000; Date.now() < end; ) {
		await wait(300);
		const s = asJson<{ done: boolean; ok?: boolean; error?: string; running?: boolean }>(await ask());
		if (s.done) return s.ok ? undefined : (s.error ?? 'Windows refused');
		if (s.running === false && Date.now() - since > 20_000) return CUT_OFF; // (its program needs a moment to start)
	}
	return 'Windows did not answer';
}

/**
 * One uninstall. It is written down until it is finished: the removal runs outside Steam, so it goes on when Steam's window reloads or closes, and
 * what is left to do afterwards (Install instead of Play, where the saved games are) is done at the next start.
 */
export type Removal = { kind: 'itch' | 'gog' | 'epic' | 'xbox'; folder: string; exe?: string; /** when its program was started */ started?: number };
const REMOVALS = 'gpe-removals-v1';
export function removalsKept(): Record<string, Removal> {
	try {
		const v = JSON.parse(localStorage.getItem(REMOVALS) ?? '{}');
		return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
	} catch {
		return {};
	}
}
export function keepRemoval(appid: number, r?: Removal): void {
	const all = removalsKept();
	if (r && !breaks.uninstgone) all[String(appid >>> 0)] = r;
	else delete all[String(appid >>> 0)];
	localStorage.setItem(REMOVALS, JSON.stringify(all));
}

/** Does the uninstall, or goes on waiting for one that was started before a reload. The reason when it was not done. */
async function remove(appid: number, r: Removal): Promise<string | undefined> {
	const key = String(appid >>> 0);
	const rec = mine(appid);
	if (!rec) return undefined;
	const minutes = r.kind === 'itch' ? 5 : 20;
	const app = rec.app ?? rec.id;
	let bad: string | undefined;
	const ask = r.kind === 'xbox' ? () => backend.xbox_uninstall_state() : undefined;
	if (r.started) bad = await removal(undefined, minutes, r.started, ask);
	else {
		bad = await inUse(appid, r.folder);
		if (bad) return bad;
		await keepIconBeforeRemoval(appid, r.folder, r.exe);
		keepRemoval(appid, { ...r, started: Date.now() });
		bad = await removal(await (r.kind === 'xbox' ? backend.xbox_uninstall(rec.id) : r.kind === 'gog' ? backend.gog_uninstall(rec.id) : r.kind === 'epic' ? backend.epic_uninstall(app) : backend.itch_uninstall(r.folder, r.exe ?? '')), minutes, undefined, ask);
	}
	if (bad === CUT_OFF) {
		// no answer was left (the PC went down, or the answer was read just before a reload): the files say how it went
		await scanImport().catch(() => null);
		const gone = r.kind === 'itch' ? asJson<{ state: string }>(await backend.itch_file_state(r.exe ?? '')).state === 'gone' : !(r.kind === 'gog' ? gogFolder(rec) : epicFolder(rec));
		if (gone) bad = undefined;
	}
	if (bad) return bad;
	if (!records[key]) return undefined; // taken out of the library meanwhile
	if (r.kind === 'xbox') {
		await xboxRefresh(getStoreLookup());
		await scanImport();
		applyInstallStates();
		emit();
	} else if (r.kind === 'itch') await standIn(appid, rec);
	else {
		setKeptFolder(r.kind + ':' + (r.kind === 'gog' ? rec.id : app), asJson<{ kept?: boolean }>(await backend.store_tidy(r.folder)).kept === false ? '' : r.folder); // saved games stay there: Install goes back into it
		if (r.kind === 'gog') rec.remote = true; // in the library without its files: Install from now on
		await backend.import_remember(appid, JSON.stringify(rec));
		await scanImport();
		applyInstallStates();
		emit();
	}
	toast('Uninstalled', rec.title ?? 'Game', r.kind === 'itch' ? 'Its folder is in the Recycle Bin' : 'Install gets it again', undefined, null);
	return undefined;
}

function begin(appid: number, r: Removal): Promise<void> {
	keepRemoval(appid, r);
	return removeInBackground(appid, records[String(appid >>> 0)]?.title ?? 'Game', () => remove(appid, r));
}

/** After a start: the uninstalls that were not finished, the one that had been started first. */
function resumeRemovals(): void {
	for (const [k, r] of Object.entries(removalsKept()).sort(([, a], [, b]) => (a.started ?? Infinity) - (b.started ?? Infinity) || 0)) {
		if (!records[k] || !r?.folder) keepRemoval(Number(k));
		else void begin(Number(k), r);
	}
}

/** A game that is being uninstalled does not start, wherever it is started from (its Play button is off anyway). True: stopped. */
export function stopStart(action: number, game: string | number, what: string, cancel: (action: number) => void): boolean {
	const id = appidOf(game) >>> 0;
	if (what !== 'LaunchApp' || !((removing.has(id) && !breaks.uninstgone) || halfDone(id))) return false;
	cancel(action);
	return true;
}
function watchStarts(): void {
	const G = globalThis as any;
	G.__gpeStarts?.unregister?.();
	G.__gpeStarts = registered('no start while a game is being uninstalled', sc().Apps, 'RegisterForGameActionStart', (action: number, game: string | number, what: string) => {
		if (stopStart(action, game, what, (a) => sc().Apps.CancelGameAction(a))) toast('Not started', records[String(appidOf(game) >>> 0)]?.title ?? 'Game', removing.has(appidOf(game) >>> 0) ? 'It is being uninstalled' : 'Its update is not finished yet', appidOf(game) >>> 0, null);
	});
}

const removing = new Set<number>();
let removals: Promise<unknown> = Promise.resolve();

/**
 * Uninstalls in the background, one after another (the helper has one answer file, and two uninstallers at once get in each other's way).
 * The game shows Steam's own "Uninstalling" meanwhile; a reason it was not done comes as a message.
 */
export function removeInBackground(appid: number, title: string, run: () => Promise<string | undefined>): Promise<void> {
	const id = appid >>> 0;
	if (removing.has(id)) return Promise.resolve();
	removing.add(id);
	setStoreRemoving(removing);
	const job = removals.then(async () => {
		const bad = await run().catch((e) => String(e));
		removing.delete(id);
		keepRemoval(id);
		setStoreRemoving(removing);
		if (bad) toast('Could not uninstall', title, `${bad[0].toUpperCase()}${bad.slice(1)}`, appid, null);
	});
	removals = job;
	return job;
}

const exeOf = (store: string, id: string) => listed(store, id).find((y) => y.installed && y.exe)?.exe;

export async function uninstallGame(appid: number) {
	const rec = mine(appid);
	const gog = gogFolder(rec);
	if (gog) return openItchRemoval({ appid, title: rec.title ?? 'GOG game', folder: gog, gog: true, run: () => begin(appid, { kind: 'gog', folder: gog, exe: exeOf('gog', rec.id) }) });
	const xbox = xboxFolder(rec);
	if (xbox) return openItchRemoval({ appid, title: rec.title ?? 'Xbox game', folder: xbox, xbox: true, run: () => begin(appid, { kind: 'xbox', folder: xbox }) });
	const epic = epicFolder(rec);
	if (epic) return openItchRemoval({ appid, title: rec.title ?? 'Epic game', folder: epic, epic: true, run: () => begin(appid, { kind: 'epic', folder: epic, exe: exeOf('epic', rec.app ?? rec.id) }) });
	if (!downloaded(rec)) return;
	const title = rec.title ?? 'itch.io game';
	if (!(await itchInstalled(appid))) return toast('Already uninstalled', title, 'Its files were gone; Install downloads it again', appid, null);
	const p = await shortcutPaths(appid);
	if (!p?.exe || !p.dir || !p.exe.toLowerCase().startsWith(p.dir.toLowerCase() + '\\')) return toast('Cannot uninstall', title, 'Its shortcut no longer points into its download folder', appid, null);
	openItchRemoval({ appid, title, folder: p.dir, run: () => begin(appid, { kind: 'itch', folder: p.dir, exe: p.exe }) });
}

export async function loadImportRecords() {
	try {
		records = asJson<{ ok: boolean; records: Record<string, ImportRecord> }>(await backend.import_records()).records ?? {};
	} catch {
		records = {};
	}
	notifyKindsChanged();
}

export const importRecords = () => records;

// ---- the user's own shortcut, linked to its store by them ------------------------------------------------------------------------------

const LINKABLE = ['gog', 'epic', 'itch', 'xbox'];
/** "Mother 1+2 (USA)" and "MOTHER 1 + 2" are one name. */
export const nameKey = (t: string): string => t.toLowerCase().replace(/[([][^)\]]*[)\]]/g, '').replace(/[^\p{L}\p{N}+]/gu, '');

/**
 * Which store game a shortcut of the user's could be: the one the scan says it starts, else one of exactly its name. Only ever offered: a repack
 * carries a store's files and a bought copy has the same name, so the user says which it is.
 */
export function linkOffer(appid: number, name: string, games: ImportGame[] = last?.games ?? [], recs: Record<string, ImportRecord> = records): ImportGame | undefined {
	const id = appid >>> 0;
	if (recs[String(id)]) return undefined;
	const taken = new Set(Object.values(recs).map((r) => r.store + ':' + r.id));
	const free = games.filter((x) => LINKABLE.includes(x.store) && !taken.has(hiddenKey(x)));
	const key = nameKey(name);
	return free.find((x) => (x.shortcut ?? 0) >>> 0 === id) ?? (key ? free.find((x) => !x.shortcut && nameKey(x.title) === key) : undefined);
}

async function relinked(appid: number): Promise<void> {
	notifyKindsChanged();
	await identifyStore(appid, true).catch(() => null);
	applyInstallStates();
	emit();
}

/** The user says: this shortcut is that store's game. It joins the store's collection; nothing about the shortcut itself changes. */
export async function linkStore(appid: number, x: ImportGame): Promise<void> {
	const id = appid >>> 0;
	if (records[String(id)] || !LINKABLE.includes(x.store)) return;
	const rec: ImportRecord = { store: x.store, id: x.id, made: false, linked: true, title: x.title, app: x.app, ns: x.ns, item: x.item, family: x.family, page: x.page, at: Math.floor(Date.now() / 1000) };
	records[String(id)] = rec;
	try {
		await backend.import_remember(id, JSON.stringify(rec));
	} catch (e) {
		delete records[String(id)]; // not saved: it would be gone at the next start
		throw e;
	}
	x.shortcut = id;
	if (!breaks.linkcol) {
		await intoCollection(id, rec);
		if (rec.collection && records[String(id)] === rec) await Promise.resolve(backend.import_remember(id, JSON.stringify(rec))).catch(() => null);
	}
	await relinked(id);
	void Promise.resolve(backend.pt_inherit()).catch(() => null); // its play time in the store counts from now on
}

export async function unlinkStore(appid: number): Promise<void> {
	const id = appid >>> 0;
	const rec = records[String(id)];
	if (!rec?.linked) return;
	await removeFromCollection(id, rec);
	delete records[String(id)];
	await backend.import_remember(id, '');
	await relinked(id);
}

/** What a library list holds besides games, told by the name (the stores mark none of it). '' = a game. Pure. */
export function extraKind(title: string): '' | 'demo' | 'test' | 'tool' {
	if (/\b(demo|prologue demo|trial( version)?)\s*$/i.test(title) || /\(demo\)/i.test(title)) return 'demo';
	if (/\b(play\s?test|(open|closed) (beta|alpha)|test server|public test|ptr|technical test)\b/i.test(title)) return 'test';
	return /\b(soundtrack|ost|art\s?book|wallpapers?|dedicated server|sdk|mod(ding)? ?kit|mod(ding)? tools?|toolkit|level editor|benchmark)\b/i.test(title) ? 'tool' : '';
}
registerImportRecords(() => records);

// ---- the watcher: new installs from other stores ----------------------------------------------------------------------------------------

const WATCH_MS = 15 * 60_000;
let watching = false;

/** The cover the library shows for a game, else its icon. */
const gamePic = (appid: number): string | undefined => {
	const store = g().appStore;
	const o = store?.GetAppOverviewByAppID?.(appid);
	return o && (store.GetCustomVerticalCapsuleURLs?.(o)?.[0] ?? store.GetIconURLForApp?.(o));
};
type Toaster = { toast: (data: Record<string, unknown>) => unknown };
/** The store's mark and name as the third line of a toast. */
const STORE_LINE: Record<string, string> = { gog: 'GOG', epic: 'Epic Games', itch: 'itch.io', xbox: 'Microsoft Store' };
const storeLine = (k: string) => createElement('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 5 } }, createElement(Glyph, { k, size: 12 }), STORE_LINE[k]);

/** `cover`: a picture's address, or the appid of the game whose picture it shows. `subtext`: a text, or a store's id for its mark and name. */
export function toast(title: string, body: string, subtext: string, cover?: string | number, onClick: (() => void) | null = () => (globalThis as any).__gpeSettings?.open?.('stores.games')) {
	if (/fail|not installed|could not|error|cancel/i.test(title)) noteAction('toast', `${title} | ${body} | ${subtext}`); // kept for Run diagnostics
	const pic = breaks.toastbare ? undefined : typeof cover === 'number' ? gamePic(cover) : cover;
	const show = () =>
		((globalThis as any).__TOASTER_INSTANCE as Toaster | undefined)?.toast({
			title,
			body,
			subtext: STORE_LINE[subtext] ? storeLine(subtext) : subtext,
			...(pic ? { logo: createElement('img', { src: pic, alt: '', style: { width: '100%', height: '100%', borderRadius: 3, objectFit: 'cover', objectPosition: '50% 20%', display: 'block' } }) } : {}),
			duration: 10000,
			showNewIndicator: false,
			...(onClick ? { onClick } : {}),
			[OWN_TOAST_KEY]: true,
		});
	void holdWhileFullscreen({ name: title, later: show }).then((held) => !held && show());
}

/** Reads what the other stores have installed, so installed and uninstalled games look right. Never adds a game and never tells about one: adding is the user's own click. */
export async function readInstalls(): Promise<void> {
	await scanImport();
	applyInstallStates();
}

export async function startImporter() {
	await loadImportRecords();
	// drop records of shortcuts removed in Steam since
	const live = new Set<number>((g().appStore?.allApps ?? []).map((a: any) => a.appid >>> 0));
	for (const k of Object.keys(records)) {
		if (live.size && !live.has(Number(k) >>> 0)) {
			delete records[k];
			void backend.import_remember(Number(k), '');
		}
	}
	// imported games that are not installed: their uninstalled look should not wait for the watcher
	if (Object.values(records).some((x) => x.store === 'epic' || x.store === 'gog' || x.store === 'xbox' || x.remote)) {
		// the shortcuts start a helper outside the plugin: an updated plugin brings its helper up to date now, not at the next added game
		await backend.import_launcher().catch(() => null);
		await scanImport().catch(() => null);
		applyInstallStates();
		if (Object.values(records).some((x) => x.store === 'xbox')) void rereadXbox();
	}
	if (watching) return;
	watching = true;
	startItchDownloads(itchDownloaded, itchUpdated);
	startStoreUpdates();
	watchEpicStarts();
	watchXboxStarts();
	void applyOverlays(); // after a reset, a restored backup or an interrupted change
	watchStarts();
	resumeRemovals();
	// games added before their icons and logos were looked after
	void (async () => {
		for (const [k, rec] of Object.entries(records)) {
			const id = Number(k) >>> 0;
			if (rec.store === 'itch' && rec.made && rec.filled && !rec.logo && !getOverride(id)) {
				const state = await getArtState(id);
				const r = !state ? 'failed' : state.logo ? 'applied' : await refillArt(id, rec.title ?? '', 'logo').catch(() => 'failed');
				if (r === 'applied' && records[k]) {
					rec.logo = true;
					await backend.import_remember(id, JSON.stringify(rec));
				}
			}
			if (rec.store !== 'itch' || !rec.made || !rec.page || rec.icon) continue;
			const p = rec.remote ? null : await shortcutPaths(Number(k) >>> 0);
			await itchIcon(Number(k) >>> 0, p?.exe).catch(() => null);
		}
	})();
	// an imported game installed meanwhile: its page asks again (at most every 20 s), so Install turns into Play at once
	let asked = 0;
	onAppPage((appid) => {
		const rec = records[String(appid >>> 0)];
		if (downloaded(rec)) void itchInstalled(appid).catch(() => null);
		if (!rec || !missing(rec) || Date.now() - asked < 20_000) return;
		asked = Date.now();
		void scanImport()
			.then(applyInstallStates)
			.catch(() => null);
	});
	await new Promise<void>((done) => afterFirstRun(done));
	await wait(60_000); // after Steam's own start-up work and the plugin's other start-up passes
	// play time starts from what GOG Galaxy / Epic counted, when that is more than here (once per start)
	void backend
		.pt_inherit()
		.then((r) => (asJson<{ raised?: number }>(r).raised ? refreshPlaytime() : undefined))
		.catch(() => null);
	const run = (): void => void readInstalls().catch((e): void => console.warn('[GamePageEnhancer] import watcher: ' + String(e)));
	run();
	setInterval(run, WATCH_MS);
}

(globalThis as any).__gpeImport = {
	scan: scanImport,
	last: () => last,
	records: () => records,
	add: addGame,
	undo: undoImport,
	checkSteam,
	apply: applyInstallStates,
	uninstall: uninstallGame,
	removeInBackground,
	installed: itchInstalled,
	check: readInstalls,
};
