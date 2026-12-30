import { redrawApps, releaseSoon } from './appOverviewRefresh';
import { registered } from './steamParts';
import { asJson } from './bridge';
import { Millennium } from 'millennium';
import { getGameListStateClasses, getLibraryDocument } from './dom';
import { getCurrentAppid, onAppPage } from './pageWatcher';
import { getDimMissing, getIconLocks, getKeepIcons } from './prefs';
import { resolveSteamId3 } from './steamUser';
import { steamSel } from './steamSelectors';

/**
 * Greys out non-Steam games in the library's left-hand list when their exe is
 * gone, exactly like Steam does for uninstalled Steam games.
 *
 * Steam shows every shortcut as installed, so the backend checks that each
 * shortcut's exe still exists (`get_shortcut_install_status`). The list rows
 * (`.GameListEntryContainer`, parent `.Container.Installed|Uninstalled`) are
 * restyled by swapping the parent's `Installed` pair for the `Uninstalled` pair
 * (hash + literal name, hashes read from Steam's own CSS module) -- so the
 * colour is whatever the active skin uses for uninstalled games. The list is
 * virtualised and React reuses row nodes, so a MutationObserver re-applies the
 * state to whatever game each row currently shows. Rows are identified by the
 * `appid` prop on the React fiber, never by the (user-editable) displayed name.
 *
 * Beyond the list colour, a missing game is also marked uninstalled in Steam's
 * own data (see `applyOverviews`), so Steam's "Installed" filter leaves it out and
 * its page offers no Play button. Reverted when the exe comes back or the setting
 * is switched off.
 *
 * Refreshed once shortly after the plugin starts and on demand from the settings
 * page (a full scan is slow); opening a game page re-checks just that game.
 */

let missing = new Set<number>();
/**
 * Games the importer added that are owned but not installed (an Epic game not downloaded yet): shown like an uninstalled Steam game
 * whatever the "treat missing games as uninstalled" setting says, and their Install button really installs, through the store.
 * Kept apart from `missing` (exe gone: a dead "Not Installed" button).
 */
let storeOff = new Map<number, () => void>();

/** The importer's owned-but-not-installed games and what their Install button does. */
export type StoreDownload = { pct: number; /** Steam's display_status */ status: 7 | 22 | 23; /** what the button of the game's page does */ act?: () => void };
const downloading = new Map<number, StoreDownload>();

/** Store games being downloaded: Steam's own "Downloading" (7), "Paused" (22) or "Queued" (23) instead of the uninstalled state. */
export function setStoreDownloads(next: Map<number, StoreDownload>) {
	downloading.clear();
	for (const [id, d] of next) downloading.set(id, d);
	scheduleOverviews();
}

/** Games being uninstalled: Steam's own "Uninstalling" (2), and nothing to press until that is over. */
const removing = new Set<number>();
export function setStoreRemoving(now: Set<number>) {
	removing.clear();
	for (const id of now) removing.add(id);
	scheduleOverviews();
}

export function setStoreNotInstalled(next: Map<number, () => void>) {
	storeOff = next;
	scheduleOverviews();
	schedule();
}
const dimmedNow = (id: number, enabled: boolean) => (enabled && missing.has(id)) || storeOff.has(id) || removing.has(id);
let offlineDrives: string[] = [];
let checkedAt = 0;
let observer: MutationObserver | undefined;
let rowsHook: ((rows: Element[]) => void) | undefined;
/** Told of the rows on screen after the list changed (scrolled, filtered, another game in a used row). */
export const onListRows = (f: (rows: Element[]) => void): void => void (rowsHook = f);
let observedRoot: Element | undefined;
let pending: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

export const getMissingShortcuts = (): ReadonlySet<number> => missing;

export function onInstallStatus(cb: () => void): () => void {
	listeners.add(cb);
	return () => listeners.delete(cb);
}

function fiberOf(el: Element): any {
	const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
	return key ? (el as any)[key] : null;
}

/** The app a library-list row shows (null if the row isn't a game row). */
export function rowAppId(row: Element): number | null {
	let f = fiberOf(row);
	for (let i = 0; f && i < 12; i++, f = f.return) {
		const id = f.memoizedProps?.appid;
		if (typeof id === 'number') return id;
	}
	return null;
}

/** The app a capsule shows (recent-games box, shelves, grids): React passes it as `app` (a number) or `appid`. */
export function capsuleAppId(el: Element): number | null {
	let f = fiberOf(el);
	for (let i = 0; f && i < 14; i++, f = f.return) {
		const p = f.memoizedProps;
		if (typeof p?.appid === 'number') return p.appid;
		if (typeof p?.app === 'number') return p.app;
		if (typeof p?.app?.appid === 'number') return p.app.appid;
	}
	return null;
}

/** The list icon (the 32px game icon) of an app's row, if that row is currently rendered. */
export function getListIconSrc(appid: number): string | undefined {
	const doc = getLibraryDocument();
	for (const row of Array.from(doc.querySelectorAll(steamSel('gameList', 'GameListEntryContainer')))) {
		if (rowAppId(row) === appid) return row.querySelector('img')?.getAttribute('src') ?? undefined;
	}
	return undefined;
}

type StatePair = { Installed: string; Uninstalled: string };

/** Hash + literal pairs from the live list when the CSS module lookup fails. */
function statePairFromDom(doc: Document): StatePair | null {
	const find = (literal: string) => {
		const el = doc.querySelector(`.Container.${literal}.Focusable`);
		if (!el) return null;
		const list = Array.from(el.classList);
		const i = list.indexOf(literal);
		return i > 0 ? list[i - 1] : null;
	};
	const ins = find('Installed');
	const un = find('Uninstalled');
	return ins && un ? { Installed: ins, Uninstalled: un } : null;
}

function setState(container: Element, pair: StatePair, uninstalled: boolean) {
	const on = uninstalled ? 'Uninstalled' : 'Installed';
	const off = uninstalled ? 'Installed' : 'Uninstalled';
	container.classList.remove(off, pair[off]);
	container.classList.add(pair[on], on);
	if (uninstalled) container.setAttribute('data-gpe-dim', '1');
	else container.removeAttribute('data-gpe-dim');
}

// ---- remembered list icons -------------------------------------------------------------------------------------
// Steam draws a shortcut's list icon from its exe; once the exe is gone every such game shows the same grey
// placeholder. While the exe exists the icon is kept (as a small PNG data URL) and put back on the row afterwards.
const ICON_KEY = 'gpe-icon-cache-v1';
const SHORTCUT_MIN = 0x80000000; // shortcut app ids have the high bit set
let iconCache: Record<string, string> | undefined;
let iconSave: ReturnType<typeof setTimeout> | undefined;

function icons(): Record<string, string> {
	if (iconCache) return iconCache;
	try {
		const raw = JSON.parse(localStorage.getItem(ICON_KEY) ?? '{}');
		iconCache = raw && typeof raw === 'object' ? raw : {};
	} catch {
		iconCache = {};
	}
	return iconCache!;
}

function saveIcons() {
	clearTimeout(iconSave);
	iconSave = setTimeout(() => {
		try {
			localStorage.setItem(ICON_KEY, JSON.stringify(icons()));
		} catch (e) {
			console.warn('[GamePageEnhancer] could not save the icon cache: ' + String(e));
		}
	}, 2000);
}

/** Number of remembered icons (for the settings page). */
export const getCachedIconCount = () => Object.keys(icons()).length;

export const hasSavedIcon = (appid: number) => !!icons()[String(appid)];

// Icons applied from the artwork panel to a game whose exe is gone: Steam never draws a missing game's `icon`, so the list shows the
// applied picture from the remembered copy (whatever the "Remember Game Icons" switch says).
const APPLIED_KEY = 'gpe-icon-applied-v1';
let appliedCache: Record<string, true> | undefined;
function appliedIcons(): Record<string, true> {
	if (appliedCache) return appliedCache;
	try {
		const raw = JSON.parse(localStorage.getItem(APPLIED_KEY) ?? '{}');
		appliedCache = raw && typeof raw === 'object' ? raw : {};
	} catch {
		appliedCache = {};
	}
	return appliedCache!;
}
function setApplied(appid: number, on: boolean) {
	const all = appliedIcons();
	if (on) all[String(appid)] = true;
	else delete all[String(appid)];
	try {
		localStorage.setItem(APPLIED_KEY, JSON.stringify(all));
	} catch {
		/* a convenience */
	}
}

/** What the game's list icon looks like right now (a data URL / image URL), for previews: the remembered copy for a missing game, else what Steam drew. */
export function currentIconSrc(appid: number): string | undefined {
	const cached = icons()[String(appid)];
	if (missing.has(appid) && cached) return cached;
	const ov = (window as any).appStore?.GetAppOverviewByAppID?.(appid);
	if (ov?.icon_data) return `data:image/${ov.icon_data_format || 'png'};base64,${ov.icon_data}`;
	return cached ?? getListIconSrc(appid);
}

/** Keeps `dataUrl` as the list icon of a game whose exe is missing (the artwork panel just applied it). */
export async function rememberAppliedIcon(appid: number, dataUrl: string): Promise<boolean> {
	const png = await toPng(getLibraryDocument(), dataUrl);
	if (!png) return false;
	icons()[String(appid)] = png;
	setApplied(appid, true);
	saveIcons();
	listeners.forEach((cb) => cb());
	schedule();
	return true;
}

/**
 * A shortcut just got a new icon from the artwork panel: keep it as the remembered list icon when the game is missing, or whenever
 * "Remember Game Icons" is on (the game may have been uninstalled since the last install scan, and Steam draws only a placeholder
 * once it is marked missing). Otherwise the old copy is dropped and remembered again from what Steam draws.
 */
export async function rememberNewIcon(appid: number, dataUrl: string): Promise<boolean> {
	if (missing.has(appid) || getKeepIcons()) return rememberAppliedIcon(appid, dataUrl);
	forgetIcon(appid);
	return true;
}

/** Throws away the remembered icon of one game (it is remembered again from what Steam draws, unless the game is missing). */
export function forgetIcon(appid: number) {
	delete icons()[String(appid)];
	setApplied(appid, false);
	saveIcons();
	listeners.forEach((cb) => cb());
}

/**
 * Saves the icon Steam currently has for a shortcut as THE remembered icon (used when a game's icon is locked). Resolves false when
 * Steam has not drawn an icon for it yet.
 */
export async function pinCurrentIcon(appid: number): Promise<boolean> {
	const ov = (window as any).appStore?.GetAppOverviewByAppID?.(appid);
	if (!ov?.icon_data) return false;
	const png = await toPng(getLibraryDocument(), `data:image/${ov.icon_data_format || 'png'};base64,${ov.icon_data}`);
	if (!png) return false;
	icons()[String(appid)] = png;
	saveIcons();
	listeners.forEach((cb) => cb());
	return true;
}

/** List icons are drawn at 16-32 px; 64 keeps them sharp at 200 % scale. A full-size icon (256 px, ~190 KB as a data URL) once filled the saved-settings store. */
const ICON_MAX = 64;
const ICON_BIG = 12000; // letters: more than a 64 px picture takes
const isOld = (v: string): boolean => v.length >= ICON_BIG || (v.length > 2500 && v.startsWith('data:image/png'));
/** For Run diagnostics: remembered icons that are still full size. */
export const bigIcons = () => (shrunk ? Object.values(icons()).filter((v) => typeof v === 'string' && v.length > ICON_BIG * 3).length : 0);

/** Re-encodes whatever Steam drew (usually a 32px BMP) as a WebP of at most ICON_MAX px: ~2 KB. As PNG a library of 600 games took 5.7 MB, read at every start. */
function toPng(doc: Document, src: string): Promise<string | undefined> {
	return new Promise((resolve) => {
		const img = new (doc.defaultView as any).Image() as HTMLImageElement;
		img.onload = () => {
			try {
				const c = doc.createElement('canvas');
				const w = img.naturalWidth || 32;
				const h = img.naturalHeight || 32;
				const s = Math.min(1, ICON_MAX / Math.max(w, h));
				c.width = Math.max(1, Math.round(w * s));
				c.height = Math.max(1, Math.round(h * s));
				const g = c.getContext('2d')!;
				g.imageSmoothingQuality = 'high';
				g.drawImage(img, 0, 0, c.width, c.height);
				resolve(c.toDataURL('image/webp', 0.92));
			} catch {
				resolve(undefined);
			}
		};
		img.onerror = () => resolve(undefined);
		img.src = src;
	});
}

const converting = new Set<number>();

/**
 * Visible rows: puts the remembered icon back on missing shortcuts (Steam shows its grey placeholder there) and remembers the
 * icon of installed ones. Steam fills `overview.icon_data` only for rows it has drawn (`RequestIconDataForApp` for apps that
 * were never on screen does nothing), so the cache grows as games scroll past; "Capture Now" scrolls the list once to do all.
 */
let shrunk = false;
/** Once per start: icons remembered at full size, or as PNG, are made small (same picture, a fraction of the space). */
async function shrinkBigIcons(doc: Document): Promise<void> {
	if (shrunk) return;
	shrunk = true;
	const cache = icons();
	let changed = 0;
	for (const [k, v] of Object.entries(cache)) {
		if (typeof v !== 'string' || !isOld(v)) continue;
		const png = await toPng(doc, v);
		if (png && png.length < v.length && cache[k] === v) {
			cache[k] = png;
			changed++;
		}
	}
	if (changed) {
		saveIcons();
		console.log(`[GamePageEnhancer] made ${changed} remembered list icon(s) smaller`);
	}
}

function syncIcons(doc: Document, rows: Element[], keep = true) {
	const cache = icons();
	const locks = getIconLocks();
	const applied = appliedIcons();
	const store = (window as any).appStore;
	for (const row of rows) {
		const id = rowAppId(row);
		if (id === null || id < SHORTCUT_MIN) continue;
		const key = String(id);
		if (locks[key]) {
			// locked: the saved icon is what the list shows, whatever Steam draws now (a re-linked exe, another plugin ...)
			const img = row.querySelector('img');
			if (cache[key] && img && img.getAttribute('src') !== cache[key]) img.setAttribute('src', cache[key]);
			if (!cache[key] && !converting.has(id)) void pinCurrentIcon(id);
			continue;
		}
		if (!keep && !(missing.has(id) && applied[key])) continue; // only locked (and just-applied, missing) icons are handled while "Remember Game Icons" is off
		if (missing.has(id)) {
			const img = row.querySelector('img');
			if (cache[key] && img && img.getAttribute('src') !== cache[key]) img.setAttribute('src', cache[key]);
			continue;
		}
		if (!checkedAt || cache[key] || converting.has(id)) continue; // wait for the install scan: until then a missing game's placeholder could be mistaken for an icon
		const ov = store?.GetAppOverviewByAppID?.(id);
		if (!ov?.icon_data) continue;
		converting.add(id);
		void toPng(doc, `data:image/${ov.icon_data_format || 'png'};base64,${ov.icon_data}`).then((png) => {
			converting.delete(id);
			if (!png || missing.has(id)) return;
			cache[key] = png;
			saveIcons();
			listeners.forEach((cb) => cb());
		});
	}
}

/**
 * The icon swap of `syncIcons` for rows that show a remembered icon (missing or locked games), run INSIDE the list observer's
 * callback: that runs before the browser paints, so a row scrolling in never shows Steam's placeholder for a frame (the debounced
 * `sync` would swap it ~150 ms later, a visible blink).
 */
function quickIcons(muts: MutationRecord[]) {
	const locks = getIconLocks();
	if (missing.size === 0 && Object.keys(locks).length === 0) return;
	// only the rows these mutations touched (a reused row gets a new img src; a new row is added), not the whole list
	const rowSel = steamSel('gameList', 'GameListEntryContainer');
	const rows = new Set<Element>();
	for (const m of muts) {
		const t = m.target as Element;
		const row = t.nodeType === 1 ? t.closest(rowSel) : null;
		if (row) rows.add(row);
		else
			m.addedNodes.forEach((n) => {
				if (n.nodeType !== 1) return;
				const el = n as Element;
				if (el.matches(rowSel)) rows.add(el);
				else el.querySelectorAll(rowSel).forEach((r) => rows.add(r));
			});
	}
	if (rows.size === 0) return;
	const cache = icons();
	const keep = getKeepIcons();
	const applied = appliedIcons();
	rows.forEach((row) => {
		const img = row.querySelector('img');
		if (!img) return;
		const id = rowAppId(row);
		if (id === null || id < SHORTCUT_MIN) return;
		const key = String(id);
		const src = cache[key];
		if (!src || !(locks[key] || (missing.has(id) && (keep || applied[key])))) return;
		if (img.getAttribute('src') !== src) img.setAttribute('src', src);
	});
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
let scrolling: Promise<number> | undefined;

/** Scrolls the library list from top to bottom once (and back), so Steam draws every row and its icon gets remembered. Returns how many icons are remembered. */
export function captureIconsNow(): Promise<number> {
	if (scrolling) return scrolling;
	scrolling = (async () => {
		const doc = getLibraryDocument();
		const root = findListRoot(doc) as HTMLElement | null;
		if (!root) return getCachedIconCount();
		const start = root.scrollTop;
		const step = Math.max(200, root.clientHeight * 0.8);
		try {
			for (let y = 0; y < root.scrollHeight + step; y += step) {
				root.scrollTop = y;
				await sleep(350);
				syncIcons(doc, Array.from(doc.querySelectorAll(steamSel('gameList', 'GameListEntryContainer'))));
			}
			await sleep(600);
		} finally {
			root.scrollTop = start;
		}
		return getCachedIconCount();
	})()
		.catch((e: unknown) => {
			console.warn('[GamePageEnhancer] icon capture failed: ' + String(e));
			return getCachedIconCount();
		})
		.finally(() => {
			scrolling = undefined;
			listeners.forEach((cb) => cb());
		});
	return scrolling;
}

/** Makes every visible row match the current missing-set (and the user's preference). */
function sync() {
	pending = undefined;
	const doc = getLibraryDocument();
	const rows = doc.querySelectorAll(steamSel('gameList', 'GameListEntryContainer'));
	if (rows.length === 0) return;
	rowsHook?.(Array.from(rows));
	void shrinkBigIcons(doc); // whatever the switches say: icons kept by an older version filled the saved settings of someone who had them off
	const keep = getKeepIcons();
	if (keep || Object.keys(getIconLocks()).length || Object.keys(appliedIcons()).length) syncIcons(doc, Array.from(rows), keep);
	// nothing to dim and nothing we dimmed before: skip the per-row fibre walks entirely
	if (missing.size === 0 && storeOff.size === 0 && !doc.querySelector('[data-gpe-dim]')) return;
	const enabled = getDimMissing();
	const pair = getGameListStateClasses() ?? statePairFromDom(doc);
	for (const row of Array.from(rows)) {
		const container = row.parentElement;
		if (!container) continue;
		const dimmed = container.hasAttribute('data-gpe-dim');
		const want = dimmedNow(rowAppId(row) ?? -1, enabled);
		if (want === dimmed) continue;
		if (want && !pair) continue; // can't tell which classes make it look uninstalled -- leave the row alone
		if (pair) setState(container, pair, want);
		else container.removeAttribute('data-gpe-dim');
	}
}

function schedule() {
	if (pending === undefined) pending = setTimeout(sync, 150);
}

/** The scrollable element holding the game rows (the observer only needs to watch that, not all of Steam's UI). */
function findListRoot(doc: Document): Element | null {
	const first = doc.querySelector(steamSel('gameList', 'GameListEntryContainer'));
	const view = doc.defaultView;
	for (let el = first?.parentElement ?? null; el && view; el = el.parentElement) {
		if (/(auto|scroll)/.test(view.getComputedStyle(el).overflowY)) return el;
	}
	return null;
}

function ensureObserver() {
	if (observedRoot?.isConnected && observer) return;
	observer?.disconnect();
	observer = undefined;
	observedRoot = undefined;
	const doc = getLibraryDocument();
	const root = findListRoot(doc);
	if (!root) return; // library list not on screen right now; try again on the next tick
	observedRoot = root;
	observer = new (doc.defaultView as any).MutationObserver((muts: MutationRecord[]) => {
		quickIcons(muts);
		schedule();
	}) as MutationObserver;
	// `class`: React rewrites a row's whole className whenever it gains / loses `Selected`, which would undo our swap
	observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'src'] });
	schedule();
}

const CACHE_KEY = 'gpe-missing-cache';
const SLICE = 8; // exes checked per backend call
let scanning: Promise<void> | undefined;
const newer = new Map<number, boolean>(); // looked at one by one while a whole scan ran: they count more than its answer

function saveCache() {
	try {
		localStorage.setItem(CACHE_KEY, JSON.stringify({ at: checkedAt, missing: Array.from(missing), offline: offlineDrives }));
	} catch {
		/* a pure convenience cache */
	}
}

function loadCache() {
	try {
		const c = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null');
		if (c && Array.isArray(c.missing)) {
			missing = new Set<number>(c.missing);
			offlineDrives = Array.isArray(c.offline) ? c.offline : [];
			checkedAt = Number(c.at) || 0;
		}
	} catch {
		/* ignore */
	}
}

/**
 * Re-checks EVERY shortcut's exe and updates the list. This stats hundreds of
 * files (about a minute with ~600 shortcuts on spinning disks), so it only runs
 * at start-up and when asked from the settings page -- never on a timer -- and
 * overlapping calls share one scan.
 */
export function refreshInstallStatus(): Promise<void> {
	if (scanning) return scanning;
	scanning = (async () => {
		const id3 = await resolveSteamId3();
		if (!id3) return;
		// Slices of a few exes each, with a pause between: one long backend call would freeze Steam's UI (cold disks make a stat slow).
		const found = new Set<number>();
		const offline = new Set<string>();
		let offset = 0;
		let total = 0;
		while (true) {
			const r = asJson<{ ok: boolean; total?: number; next?: number; missing?: number[]; offline?: string[] }>(await backend.get_shortcut_install_status(id3, offset, SLICE));
			if (!r.ok) return;
			(r.missing ?? []).forEach((id) => found.add(id));
			(r.offline ?? []).forEach((d) => offline.add(d));
			total = r.total ?? total;
			if (r.next === undefined || r.next === null) break;
			offset = r.next;
			listeners.forEach((cb) => cb());
			await new Promise((res) => setTimeout(res, 40));
		}
		newer.forEach((gone, id) => void (gone ? found.add(id) : found.delete(id)));
		missing = found;
		offlineDrives = Array.from(offline).sort();
		checkedAt = Date.now();
		saveCache();
		listeners.forEach((cb) => cb());
		schedule();
		scheduleOverviews();
	})()
		.catch((e: unknown) => console.warn('[GamePageEnhancer] install status check failed: ' + String(e)))
		.finally(() => {
			scanning = undefined;
			newer.clear();
			listeners.forEach((cb) => cb());
		});
	return scanning;
}

/** Cheap single-game re-check when its page is opened (one stat instead of hundreds). */
function checkOne(appid: number) {
	resolveSteamId3()
		.then((id3) => (id3 ? backend.check_shortcut_install(id3, appid) : null))
		.then((raw) => {
			if (!raw) return;
			const r = asJson<{ ok: boolean; found?: boolean; missing?: boolean }>(raw);
			if (!r.ok || !r.found) return;
			if (scanning) newer.set(appid, !!r.missing);
			if (r.missing === missing.has(appid)) return;
			if (r.missing) missing.add(appid);
			else missing.delete(appid);
			saveCache();
			listeners.forEach((cb) => cb());
			schedule();
			scheduleOverviews();
		})
		.catch(() => undefined);
}

/** Re-applies the list styling (and Steam-side state) after the preference changed. */
export function applyInstallDimming() {
	schedule();
	scheduleOverviews();
}

// ---------------------------------------------------------------------------
// Steam-side "uninstalled" state
// ---------------------------------------------------------------------------

/**
 * Steam decides Installed / Uninstalled (list colour, the "Installed" filter, a
 * game page's Play vs Install button) from `overview.per_client_data[0]`
 * (`installed`, `display_status`; 11 = ready to launch, 9 = ready to install).
 * Those objects aren't observable, so changing them restyles nothing live -- the
 * DOM swap above does that -- but every filter pass and every page render reads
 * them. Originals are remembered and put back.
 */
const flipped = new Map<number, { installed: boolean; status: number }>();
let overviewTimer: ReturnType<typeof setTimeout> | undefined;
const appStoreOf = () => (globalThis as any).appStore;

let creptAt = 0;

function applyOverviews() {
	overviewTimer = undefined;
	releaseSoon(); // also what Steam's own changes left behind
	const store = appStoreOf();
	if (!store?.GetAppOverviewByAppID) return;
	const enabled = getDimMissing();
	const ids = new Set<number>([...storeOff.keys(), ...removing]);
	if (enabled) for (const id of missing) ids.add(id);
	const shown = getCurrentAppid();
	const changed = new Set<number>(); // rows whose state moved: Steam does not watch these values, so each is redrawn (the list wheel / % followed only after a page visit)
	const crept = new Set<number>();
	let stale = false; // the open page was drawn from the state before this pass (Steam resets it several times while a game is being added)
	for (const id of ids) {
		const c0 = store.GetAppOverviewByAppID(id)?.per_client_data?.[0];
		if (!c0) continue;
		if (!flipped.has(id)) {
			// already flipped by an earlier load of this plugin (hot reload)? then the normal values are installed / ready to launch
			// A shortcut is "installed / ready to launch" by nature. If it already reads uninstalled, we (an earlier load of this
			// plugin) or another plugin (Steam Librarian's "check shortcuts exist") flipped it -- remember the natural values.
			flipped.set(id, c0.installed ? { installed: true, status: c0.display_status } : { installed: true, status: 11 });
		}
		if (id === shown && c0.installed !== false) stale = true;
		if (c0.installed !== false) (c0.installed = false), changed.add(id);
		const pct = downloading.get(id)?.pct;
		const status = removing.has(id) ? 2 : (downloading.get(id)?.status ?? 9);
		if (c0.display_status !== status) (c0.display_status = status), changed.add(id);
		if (pct !== undefined && c0.status_percentage !== pct) (c0.status_percentage = pct), crept.add(id);
	}
	// only the number of a download moved: every few seconds is enough
	if (crept.size && Date.now() - creptAt > 5000) (creptAt = Date.now()), crept.forEach((id) => changed.add(id));
	for (const [id, orig] of Array.from(flipped)) {
		if (dimmedNow(id, enabled)) continue;
		const c0 = store.GetAppOverviewByAppID(id)?.per_client_data?.[0];
		if (c0) {
			if (id === shown) stale = true;
			changed.add(id);
			c0.installed = orig.installed;
			c0.display_status = orig.status;
			if (c0.status_percentage) c0.status_percentage = 0; // left by a download
		}
		flipped.delete(id);
	}
	if (stale && shown) changed.add(shown);
	if (changed.size) redrawApps(changed);
	syncPlayButton();
}

function scheduleOverviews() {
	if (overviewTimer === undefined) overviewTimer = setTimeout(applyOverviews, 250);
}

/** "Not Installed": a ring with a slash through it (drawn in currentColor so the red tint comes from CSS). */
const MISSING_ICON = '<circle cx="128" cy="128" r="78" fill="none" stroke="currentColor" stroke-width="24"/><path d="M73 183L183 73" fill="none" stroke="currentColor" stroke-width="24" stroke-linecap="round"/>';

/**
 * Steam's "Install" button carries a download icon, which is misleading for a shortcut whose exe is gone:
 * show a muted red "not installed" glyph instead and put the original icon back afterwards.
 * Only the svg's attributes/children change -- the node itself stays, so React can still replace it.
 */
function swapPlayIcon(container: Element, isMissing: boolean) {
	const svg = container.querySelector(`svg${steamSel('svgIcon', 'SVGIcon_Button')}`);
	if (!svg) return;
	if (isMissing && !svg.classList.contains('gpe-play-missing')) {
		svg.setAttribute('data-gpe-orig', JSON.stringify({ c: svg.getAttribute('class'), v: svg.getAttribute('viewBox'), h: svg.innerHTML }));
		svg.setAttribute('class', 'SVGIcon_Button SVGIcon_NotInstalled gpe-play-missing');
		svg.setAttribute('viewBox', '0 0 256 256');
		svg.innerHTML = MISSING_ICON;
	} else if (!isMissing && svg.hasAttribute('data-gpe-orig')) {
		try {
			const o = JSON.parse(svg.getAttribute('data-gpe-orig') ?? '{}');
			svg.setAttribute('class', o.c);
			svg.setAttribute('viewBox', o.v);
			svg.innerHTML = o.h;
		} catch {
			/* leave it */
		}
		svg.removeAttribute('data-gpe-orig');
	}
}

/**
 * A missing game's page: Steam now shows "Install" (it thinks the game is
 * uninstalled), which means nothing for a non-Steam shortcut -- relabel it "Not
 * Installed" and swallow the click. The text is changed IN PLACE (never replacing
 * the node) so React's later updates still land on it.
 */
function syncPlayButton(attempt = 0) {
	const appid = getCurrentAppid();
	if (!appid) return;
	const doc = getLibraryDocument();
	Millennium.findElement(doc, steamSel('playBtn', 'PlayButtonContainer'), 2500)
		.then((nodes) => {
			if (getCurrentAppid() !== appid) return;
			const install = flipped.has(appid) ? storeOff.get(appid) : undefined;
			const isMissing = !install && getDimMissing() && missing.has(appid) && flipped.has(appid);
			let relabelled = false;
			const btnTextSel = steamSel('playBtn', 'ButtonText');
			nodes.forEach((container) => {
				const text = container.querySelector(btnTextSel);
				const node = text?.firstChild;
				if (!container.hasAttribute('data-gpe-play')) {
					container.setAttribute('data-gpe-play', '1');
					container.addEventListener(
						'click',
						(e) => {
							if (container.getAttribute('data-gpe-missing') === '1') {
								e.stopPropagation();
								e.preventDefault();
							} else if (container.getAttribute('data-gpe-install') === '1') {
								e.stopPropagation();
								e.preventDefault();
								const id = getCurrentAppid() ?? -1;
								(downloading.get(id)?.act ?? storeOff.get(id))?.();
							}
						},
						true,
					);
				}
				container.setAttribute('data-gpe-missing', isMissing || removing.has(appid) ? '1' : '0');
				container.setAttribute('data-gpe-install', install ? '1' : '0');
				if (isMissing) container.setAttribute('data-gpe-tip', 'Not Installed');
				else container.removeAttribute('data-gpe-tip');
				swapPlayIcon(container, isMissing);
				if (!node || node.nodeType !== 3) return;
				if (isMissing && /^(Install|Download)$/.test(node.nodeValue ?? '')) {
					text?.setAttribute('data-gpe-orig', node.nodeValue ?? '');
					node.nodeValue = 'Not Installed';
					relabelled = true;
				} else if (isMissing && node.nodeValue === 'Not Installed') {
					relabelled = true;
				} else if (!isMissing && node.nodeValue === 'Not Installed') {
					node.nodeValue = text?.getAttribute('data-gpe-orig') ?? 'Play';
				}
			});
			// the page may still be rendering its button: look again a few times
			if (isMissing && !relabelled && attempt < 5) setTimeout(() => syncPlayButton(attempt + 1), 400);
		})
		.catch(() => undefined);
}

/** Steam reports overview changes (e.g. after a launch) and may reset our flag: re-apply. */
function watchOverviewChanges() {
	try {
		const g = globalThis as any;
		g.__gpeOverviewReg?.unregister?.();
		g.__gpeOverviewReg = registered('library list: app overview changes', g.SteamClient?.Apps, 'RegisterForAppOverviewChanges', () => scheduleOverviews());
	} catch (e) {
		console.warn('[GamePageEnhancer] could not watch app overview changes: ' + String(e));
	}
}

export function isScanning() {
	return !!scanning;
}

export function startLibraryListFeature() {
	loadCache(); // dim immediately from the last result; the real scan follows once Steam has settled
	onAppPage((appid) => {
		checkOne(appid);
		scheduleOverviews(); // also re-labels this page's Play button
	});
	watchOverviewChanges();
	scheduleOverviews();
	setInterval(ensureObserver, 2000);
	ensureObserver();
	setTimeout(refreshInstallStatus, 45_000);
}

// debugging aid (CDP): `__gpeScan()` runs the full install check
(globalThis as any).__gpeScan = refreshInstallStatus;

// debugging aid (CDP): `__gpeCaptureIcons()` scrolls the list once and remembers every installed shortcut icon
(globalThis as any).__gpeCaptureIcons = () => captureIconsNow();
