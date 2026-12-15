import { createElement } from 'react';
import { applyOfficial, clearArtwork, getArtState, SLOTS } from './artwork';
import { asJson } from './bridge';
import { afterFirstRun } from './firstRun';
import { holdWhileFullscreen, OWN_TOAST_KEY } from './fullscreenToasts';
import { setStoreNotInstalled } from './libraryList';
import { getImportAuto, getImportCollections, getImportFolders, getImportHidden, getImportNotify, getImportSeen, getStoreLookup, setImportSeen } from './prefs';
import { getOverride, refreshOverrideCache } from './matchStore';
import { onAppPage } from './pageWatcher';
import { resolveSteamId3 } from './steamUser';
import { identifyStore, matchByStoreId } from './storeOrigin';

/**
 * The importer: games from other stores (GOG installs, Epic installs and the Epic library) that can be added to the Steam library.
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
	store: 'gog' | 'epic' | 'itch' | 'folder';
	id: string;
	title: string;
	installed: boolean;
	folder?: string;
	exe?: string;
	/** GOG: the arguments and working folder of the game's primary play task */
	args?: string;
	workdir?: string;
	app?: string;
	ns?: string;
	item?: string;
	cover?: string;
	/** a GOG game found by the folder scan (no registry entry: copied or extracted without GOG's installer) */
	copy?: boolean;
	/** GOG: installed through GOG Galaxy, so it starts through Galaxy (gpe_store.exe gog ...) */
	galaxy?: boolean;
	/** GOG: the importer's shortcut still starts the exe directly and is moved over to Galaxy */
	relaunch?: boolean;
	/** the shortcut that already starts it */
	shortcut?: number;
	shortcut_name?: string;
	imported?: boolean;
	/** filled in by `checkSteam`: the Steam game it is, and whether this account owns that */
	steam?: number;
	ownedOnSteam?: boolean;
};
export type ImportScan = { ok: boolean; error?: string; stores?: Record<string, { ok: boolean; installed?: number; owned?: number; reason?: string }>; games: ImportGame[] };
export type ImportRecord = { store: string; id: string; made: boolean; title?: string; app?: string; ns?: string; item?: string; collection?: string; collectionMade?: boolean; at?: number };

export const STORE_NAMES: Record<string, string> = { gog: 'GOG', epic: 'Epic Games', itch: 'itch.io', folder: 'Folder' };
/** "from GOG", "from your game folders" */
export const fromWhere = (store: string) => (store === 'folder' ? 'your game folders' : STORE_NAMES[store] ?? store);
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

export async function scanImport(): Promise<ImportScan> {
	const sid = await resolveSteamId3();
	if (!sid) return { ok: false, error: 'Could not tell which Steam account is signed in.', games: [] };
	const folders = getImportFolders();
	const r = asJson<ImportScan>(await backend.import_scan(sid, folders.length ? JSON.stringify(folders) : ''));
	r.games = r.games ?? [];
	// folder games have no store id to look up: nothing to check on Steam. The others keep what an earlier scan found out.
	const before = new Map((last?.games ?? []).map((x) => [hiddenKey(x), x]));
	for (const x of r.games) {
		if (isFolderGame(x)) x.steam = 0;
		else {
			const b = before.get(hiddenKey(x));
			if (b && b.steam !== undefined) {
				x.steam = b.steam;
				x.ownedOnSteam = b.ownedOnSteam;
			}
		}
	}
	last = r;
	for (const x of r.games) if (x.relaunch && x.shortcut) await toGalaxy(x).catch(() => undefined);
	emit();
	return r;
}

/** The shortcut form of a GOG game started through GOG Galaxy: { exe, dir, args }. */
async function galaxyForm(x: ImportGame) {
	const l = asJson<{ ok: boolean; path?: string; error?: string }>(await backend.import_launcher());
	if (!l.ok || !l.path || !x.folder) throw new Error(l.error ?? 'The store launcher helper could not be made.');
	return { exe: l.path, dir: x.folder, args: `gog ${safe(x.id)} launch "${x.folder}"` };
}

/** Moves a GOG shortcut the importer made (started the exe directly) over to starting through GOG Galaxy. */
async function toGalaxy(x: ImportGame) {
	const id = x.shortcut! >>> 0;
	const f = await galaxyForm(x);
	sc().Apps.SetShortcutExe?.(id, quote(f.exe));
	sc().Apps.SetShortcutStartDir?.(id, quote(f.dir));
	sc().Apps.SetShortcutLaunchOptions(id, f.args);
	if (x.exe) sc().Apps.SetShortcutIcon?.(id, x.exe);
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
		if (x.shortcut || x.steam !== undefined || isFolderGame(x)) continue;
		try {
			const d = asJson<{ ok: boolean; steam?: number[] }>(await backend.store_details(x.store, x.id, online));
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

async function addToCollection(appid: number, name: string): Promise<{ id: string; made: boolean } | undefined> {
	try {
		const r = await collectionFor(name);
		const ov = g().appStore?.GetAppOverviewByAppID?.(appid);
		if (!r || !ov) return undefined;
		r.c.AsDragDropCollection().AddApps([ov]);
		await r.c.Save();
		return { id: String(r.c.id), made: r.made };
	} catch (e) {
		console.warn('[GamePageEnhancer] import: collection: ' + String(e));
		return undefined;
	}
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

async function matchByName(appid: number, title: string): Promise<{ appid: number } | null> {
	const sid = await resolveSteamId3();
	const r = asJson<{ ok: boolean; applied?: boolean }>(await backend.guess_appid_for_shortcut(appid, title, sid ?? '', false));
	if (!r.ok || !r.applied) return null;
	await refreshOverrideCache();
	const real = getOverride(appid);
	return real ? { appid: real } : null;
}

/** Adds one game; resolves the new shortcut's appid. */
export async function addGame(x: ImportGame): Promise<number> {
	let exe = '';
	let dir = '';
	let args = '';
	if (x.store === 'gog' && x.galaxy && x.folder) {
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
	// AddShortcut takes its name from the exe and may drop the options: set every field explicitly
	sc().Apps.SetShortcutName(appid, x.title);
	if (dir) sc().Apps.SetShortcutStartDir?.(appid, quote(dir));
	if (args) sc().Apps.SetShortcutLaunchOptions(appid, args);
	if ((x.store === 'epic' || x.galaxy) && x.exe) sc().Apps.SetShortcutIcon?.(appid, x.exe);
	const rec: ImportRecord = { store: x.store, id: x.id, made: true, title: x.title, app: x.app, ns: x.ns, item: x.item, at: Math.floor(Date.now() / 1000) };
	if (getImportCollections() && x.store !== 'folder') {
		const col = await addToCollection(appid, STORE_NAMES[x.store] ?? x.store);
		if (col) {
			rec.collection = col.id;
			// "made" passes on: a collection the importer made stays its own while its games are the importer's
			rec.collectionMade = col.made || Object.values(records).some((r) => r.collection === col.id && r.collectionMade);
		}
	}
	records[String(appid)] = rec;
	await backend.import_remember(appid, JSON.stringify(rec));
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
			await identifyStore(appid, true);
			// a store id first; a game with none (a folder game) by its name, only when the match is sure (the same rule as a page visit)
			const m = (await matchByStoreId(appid, x.title)) ?? (isFolderGame(x) ? await matchByName(appid, x.title) : null);
			if (!m || !records[String(appid)]) return;
			const state = await getArtState(appid);
			if (!state) return;
			for (const s of SLOTS) {
				if (!records[String(appid)]) return;
				if (s.slot === 'icon' || !state[s.slot]) await applyOfficial(s, appid, m.appid, false);
			}
			window.dispatchEvent(new CustomEvent('gpe-art-changed', { detail: { appid } }));
		})
		.catch(() => null);
	applyInstallStates();
	emit();
	return appid;
}

/** Removes shortcuts the importer made (never the user's own: those have no record with `made`). */
export async function undoImport(appids: number[]) {
	for (const id of appids) {
		const rec = records[String(id >>> 0)];
		if (!rec?.made) continue;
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
		await backend.import_remember(id >>> 0, '');
		try {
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

function epicInstalled(app?: string): boolean {
	return !!app && !!last?.games.some((y) => y.store === 'epic' && y.installed && (y.app ?? y.id).toLowerCase() === app.toLowerCase());
}

/** Marks every imported Epic game that is not installed as uninstalled in Steam (list, filter, page), its Install opening Epic. */
export function applyInstallStates() {
	const off = new Map<number, () => void>();
	if (last) {
		for (const [k, rec] of Object.entries(records)) {
			if (rec.store !== 'epic' || epicInstalled(rec.app ?? rec.id)) continue;
			off.set(Number(k) >>> 0, () => {
				// Epic's launcher can take half a minute to start when it is closed: say something is happening
				toast('Opening Epic Games', rec.title ?? 'Install', 'Epic’s installer opens in a moment', undefined, null);
				void backend.import_install('epic', rec.app ?? rec.id, rec.ns ?? '', rec.item ?? '');
			});
		}
	}
	setStoreNotInstalled(off);
}

export async function loadImportRecords() {
	try {
		records = asJson<{ ok: boolean; records: Record<string, ImportRecord> }>(await backend.import_records()).records ?? {};
	} catch {
		records = {};
	}
}

export const importRecords = () => records;

// ---- the watcher: new installs from other stores ----------------------------------------------------------------------------------------

const WATCH_MS = 15 * 60_000;
let watching = false;

type Toaster = { toast: (data: Record<string, unknown>) => unknown };
function toast(title: string, body: string, subtext: string, cover?: string, onClick: (() => void) | null = () => (globalThis as any).__gpeSettings?.open?.('import')) {
	const show = () =>
		((globalThis as any).__TOASTER_INSTANCE as Toaster | undefined)?.toast({
			title,
			body,
			subtext,
			...(cover ? { logo: createElement('img', { src: cover, alt: '', style: { width: '100%', height: '100%', borderRadius: 3, objectFit: 'cover', display: 'block' } }) } : {}),
			duration: 10000,
			showNewIndicator: false,
			...(onClick ? { onClick } : {}),
			[OWN_TOAST_KEY]: true,
		});
	void holdWhileFullscreen({ name: title, later: show }).then((held) => !held && show());
}

/**
 * Looks for games installed from another store that Steam does not have yet. Each is told about (or added, when "add by itself" is on) once;
 * games also owned on Steam are left out. The first run tells about what is already there in one summary.
 */
export async function checkNewInstalls(): Promise<number> {
	const r = await scanImport();
	applyInstallStates();
	if (!r.ok) return 0;
	const notify = getImportNotify();
	const auto = getImportAuto();
	const seen = getImportSeen();
	const first = !seen._init;
	if (first) seen._init = Math.floor(Date.now() / 1000);
	const hidden = new Set(getImportHidden());
	const fresh = r.games.filter((x) => x.installed && !x.shortcut && !seen[x.store + ':' + x.id] && !hidden.has(hiddenKey(x)));
	if (first) setImportSeen(seen);
	if (!fresh.length) return 0;
	await checkSteam(fresh);
	const wanted = fresh.filter((x) => !x.ownedOnSteam);
	for (const x of fresh) seen[x.store + ':' + x.id] = Math.floor(Date.now() / 1000);
	setImportSeen(seen);
	if (!wanted.length) return 0;
	if (auto && !first) {
		const added: ImportGame[] = [];
		for (const x of wanted.filter((y) => !isFolderGame(y)).slice(0, 10)) {
			try {
				await addGame(x);
				added.push(x);
			} catch (e) {
				console.warn('[GamePageEnhancer] import: could not add ' + x.title + ': ' + String(e));
			}
		}
		if (added.length && notify) toast('Added to your library', added.length === 1 ? added[0].title : `${added.length} games`, `From ${[...new Set(added.map((x) => fromWhere(x.store)))].join(' and ')}`, added[0].cover);
		return added.length;
	}
	if (!notify) return 0;
	if (wanted.length === 1) toast(`New game from ${fromWhere(wanted[0].store)}`, wanted[0].title, 'Not in your Steam library yet · click to add it', wanted[0].cover);
	else toast('Games from other stores', `${wanted.length} games can be added`, 'Not in your Steam library yet · click to see them');
	return 0;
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
	// imported Epic games that are not installed: their uninstalled look should not wait for the watcher
	if (Object.values(records).some((x) => x.store === 'epic')) {
		await scanImport().catch(() => null);
		applyInstallStates();
	}
	if (watching) return;
	watching = true;
	// an imported Epic game installed meanwhile: its page asks again (at most every 20 s), so Install turns into Play at once
	let asked = 0;
	onAppPage((appid) => {
		const rec = records[String(appid >>> 0)];
		if (rec?.store !== 'epic' || epicInstalled(rec.app ?? rec.id) || Date.now() - asked < 20_000) return;
		asked = Date.now();
		void scanImport()
			.then(applyInstallStates)
			.catch(() => null);
	});
	await new Promise<void>((done) => afterFirstRun(done));
	await wait(60_000); // after Steam's own start-up work and the plugin's other start-up passes
	const run = (): void => void checkNewInstalls().catch((e): void => console.warn('[GamePageEnhancer] import watcher: ' + String(e)));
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
	check: checkNewInstalls,
};
