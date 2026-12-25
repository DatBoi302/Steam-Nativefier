import { asJson } from './bridge';
import { showCursorMenu } from './cursorMenu';
import { consoleOf } from './consoleLaunch';
import { getLibraryDocument } from './dom';
import { realShortcutExe } from './launchFix';
import { capsuleAppId, getMissingShortcuts, rowAppId } from './libraryList';
import { getOverride, isShortcutApp } from './matchStore';
import { decorateArtMenu, decorateGridMenu, decorateManageMenu } from './pageButtons';
import { getCurrentAppid } from './pageWatcher';
import { gameFolder } from './importer';
import { findPlaces, openSaveCopies } from './saveCopies';
import { isHelperDir } from './storeOrigin';
import { gameKind } from './gameType';
import { steamSel } from './steamSelectors';
import { findByLabel, isLabel, textHasLabel } from './steamText';

const libMenuSel = () => steamSel('ctxOuter', 'LibraryContextMenu');
const menuItemSel = () => steamSel('ctxMenu', 'contextMenuItem');
const menuBoxSel = () => steamSel('ctxMenu', 'contextMenuContents');
const gearSel = () => `${steamSel('playbar', 'MenuButton')}, ${steamSel('playbar', 'MenuButtonContainer')}`;
import { getSaveMenuEnabled, inScope } from './prefs';

/** The "Open save location" menu item is on for this game (switch + Steam / Non-Steam scope). */
export const saveMenuOn = (appid: number) =>getSaveMenuEnabled() && inScope('savemenu', isShortcutApp(appid), appid);
import { resolveSteamId3 } from './steamUser';

/**
 * "Open Save Location" in Steam's own game menu (right-click a game, or the gear on a game page -> Manage), next to
 * "Browse local files". Steam renders those menus inside the library window (`.LibraryContextMenu`), so a short-lived
 * MutationObserver, started only when the user opens a menu, adds one more item. The lookup (PCGamingWiki's save paths,
 * checked against this PC, plus achievement-emulator save folders) runs in the backend when the menu opens, so the
 * answer is ready by the time the item is hovered.
 */

type Location = { path: string; kind: 'folder' | 'file'; source: string; tag?: string };

const ITEM_ATTR = 'data-gpe-savemenu';

const results = new Map<number, { at: number; promise: Promise<Location[]> }>();
const RESULT_TTL = 5 * 60 * 1000;


type GameInfo = { dir: string; exe: string };

export function gameInfoOf(appid: number): Promise<GameInfo> {
	return new Promise<GameInfo>((resolve) => {
		const sc = (globalThis as any).SteamClient;
		let handle: { unregister?: () => void } | undefined;
		const done = (v: GameInfo) => {
			clearTimeout(timer);
			handle?.unregister?.();
			resolve(v);
		};
		const timer = setTimeout(() => done({ dir: '', exe: '' }), 3000);
		try {
			handle = sc.Apps.RegisterForAppDetails(appid, (d: any) => {
				if (!d) return;
				const unq = (s: string) => (s ?? '').replace(/^"|"$/g, '');
				const start = unq(d.strShortcutStartDir);
				const exe = realShortcutExe(appid, d.strShortcutExe); // the game's exe also when the launch fix starts it through gpe_launch.exe
				done({ dir: d.strInstallFolder || start || exe.replace(/[\\/][^\\/]*$/, ''), exe: exe.replace(/^.*[\\/]/, '') });
			});
		} catch {
			done({ dir: '', exe: '' });
		}
	});
}

function appName(appid: number): string {
	try {
		return (globalThis as any).appStore?.GetAppOverviewByAppID?.(appid)?.__gpeOrig ?? (globalThis as any).appStore?.GetAppOverviewByAppID?.(appid)?.display_name ?? '';
	} catch {
		return '';
	}
}

/** The save locations for a game page / list row (native games use their own AppID, matched non-Steam games their match). */
export function getSaveLocations(appid: number): Promise<Location[]> {
	const hit = results.get(appid);
	if (hit && Date.now() - hit.at < RESULT_TTL) return hit.promise;
	const shortcut = isShortcutApp(appid);
	const real = shortcut ? getOverride(appid) ?? 0 : appid;
	const promise = (async () => {
		const play = shortcut ? await consoleOf(appid) : null;
		// a console game's saves are where its emulator keeps them
		if (play) return (asJson<{ saves?: { path: string; kind: 'folder' | 'file' }[] }>(await backend.console_file(play.exe, play.file)).saves ?? []).map((s): Location => ({ ...s, source: 'Saves' }));
		// the folders of "Earlier Saves" come first, this version's own on top; the wider search only adds what they do not cover
		const [raw, id3, known] = await Promise.all([gameInfoOf(appid), resolveSteamId3(), findPlaces(appid).catch(() => ({ places: [] }))]);
		const helper = isHelperDir(raw.dir); // a store game starts through our helper: its folder says nothing about the game
		const info = { dir: gameFolder(appid) || (helper ? '' : raw.dir), exe: helper ? '' : raw.exe };
		const own = { epic: 'Epic', gog: 'GOG', itch: '', xbox: '', standalone: '' }[shortcut ? gameKind(appid) : 'standalone'];
		const first: Location[] = known.places.map((p) => ({ path: p.folder, kind: 'folder', source: 'Saves', tag: p.source === 'cloud' ? 'Cloud' : !p.store || known.places.length < 2 ? undefined : p.store === own ? 'This version' : p.store }));
		const folderName = info.dir.replace(/[\\/]+$/, '').replace(/^.*[\\/]/, '');
		const names = [appName(real), appName(appid), folderName].filter((n, i, a) => n && a.indexOf(n) === i);
		const r = asJson<{ ok: boolean; items?: Location[] }>(await backend.find_save_locations(real, shortcut ? appid : 0, id3 ?? '', info.dir, JSON.stringify({ names, exe: info.exe })));
		const plain = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() + '/';
		const more = (r.ok ? r.items ?? [] : []).filter((x) => !first.some((f) => plain(x.path).startsWith(plain(f.path)) || plain(f.path).startsWith(plain(x.path))));
		if (!info.dir && !helper) results.delete(appid); // Steam did not say in time where the game is: asked again next time
		return [...first, ...more];
	})().catch((e: unknown) => {
		console.warn('[GamePageEnhancer] save location lookup failed: ' + String(e));
		results.delete(appid);
		return [];
	});
	results.set(appid, { at: Date.now(), promise });
	return promise;
}

function openFolder(path: string, kind: string) {
	const dir = kind === 'file' ? path.replace(/[\\/][^\\/]*$/, '') : path;
	const sc = (globalThis as any).SteamClient;
	try {
		sc.System.OpenLocalDirectoryInSystemExplorer(dir.replace(/\//g, '\\'));
	} catch (e) {
		console.warn('[GamePageEnhancer] could not open ' + dir + ': ' + String(e));
	}
}

/**
 * Dismisses Steam's open context menu. The overlay behind it ignores synthetic mouse events and its class is a hash fused to
 * the name (`<hash>ContextMenuMouseOverlay`), so a full Escape key press (with the legacy key codes the menu reads) goes to the
 * document, the body and the menu itself; checked live, that closes it and its sub-menus.
 */
export function closeSteamMenus(doc: Document) {
	const View = (doc.defaultView as any).KeyboardEvent as typeof KeyboardEvent;
	const init = { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true } as KeyboardEventInit;
	for (const target of [doc, doc.body, doc.querySelector(libMenuSel()), doc.querySelector(menuBoxSel())]) target?.dispatchEvent(new View('keydown', init));
}

const workshops = new Map<number, { at: number; promise: Promise<Location[]>; found?: Location[] }>();

/** The Workshop / mods folders of a game on this PC (its own AppID, or the matched game's for a non-Steam one). */
export function getWorkshopFolders(appid: number): Promise<Location[]> {
	const hit = workshops.get(appid);
	if (hit && Date.now() - hit.at < RESULT_TTL) return hit.promise;
	const real = isShortcutApp(appid) ? getOverride(appid) ?? 0 : appid;
	const entry: { at: number; promise: Promise<Location[]>; found?: Location[] } = {
		at: Date.now(),
		promise: (async () => {
			const info = await gameInfoOf(appid);
			return (entry.found = asJson<{ items?: Location[] }>(await backend.find_workshop(real, info.dir)).items ?? []);
		})().catch(() => []),
	};
	workshops.set(appid, entry);
	return entry.promise;
}

/** Offered when a folder was found, or when the game has a Workshop (store category 30). */
export function workshopMenuOn(appid: number): boolean {
	if (workshops.get(appid)?.found?.length) return true;
	const real = isShortcutApp(appid) ? getOverride(appid) ?? 0 : appid;
	return !!(globalThis as any).appStore?.GetAppOverviewByAppID?.(real)?.BHasStoreCategory?.(30);
}

/** "Open Workshop folder": the folder, or a pick list when there are several. */
export async function openWorkshopFor(appid: number) {
	const doc = installedDoc ?? getLibraryDocument();
	const at = { clientX: target?.x ?? 200, clientY: target?.y ?? 200, currentTarget: doc.body };
	const found = await getWorkshopFolders(appid);
	if (found.length === 1) return openFolder(found[0].path, found[0].kind);
	showCursorMenu(
		at,
		found.length
			? found.map((l) => ({ label: l.path.replace(/^.*[\\/]([^\\/]+[\\/][^\\/]+)$/, '…/$1'), tag: l.source === 'Guess' ? 'Guess' : undefined, onSelect: () => openFolder(l.path, l.kind) }))
			: [{ label: 'Nothing from the Workshop is downloaded for this game', onSelect: () => undefined as void }],
	);
}

async function choose(e: MouseEvent, appid: number, doc: Document) {
	const locations = await getSaveLocations(appid);
	if (locations.length === 1) {
		closeSteamMenus(doc);
		openFolder(locations[0].path, locations[0].kind);
		return;
	}
	closeSteamMenus(doc);
	const entries = locations.length
		? locations.map((l) => ({
				label: l.path.replace(/\\/g, '/').replace(/^.*[\\/]([^\\/]+[\\/][^\\/]+)$/, '…/$1'),
				tag: l.tag ?? (l.source.startsWith('Achievements') ? 'Achievements' : l.source.startsWith('Guess') ? 'Guess' : l.source === 'Steam Cloud' ? 'Cloud' : undefined),
				onSelect: () => openFolder(l.path, l.kind),
			}))
		: [{ label: 'No known save location for this game', onSelect: () => undefined as void }];
	showCursorMenu({ clientX: e.clientX, clientY: e.clientY, currentTarget: doc.body }, entries);
}

/**
 * Adds the item to a Manage menu: after "Browse local files", else after "Add desktop shortcut" (uninstalled non-Steam games),
 * else before "Hide this game" (uninstalled Steam games have neither). Safe to call repeatedly.
 */
function decorate(menu: Element, appid: number, doc: Document) {
	if (menu.querySelector(`[${ITEM_ATTR}]`)) return;
	const items = Array.from(menu.querySelectorAll(menuItemSel()));
	const after = findByLabel(items, 'browseLocalFiles') ?? findByLabel(items, 'desktopShortcut');
	const before = after ? undefined : findByLabel(items, 'hideGame');
	const anchor = after ?? before;
	if (!anchor) return;
	const item = anchor.cloneNode(false) as HTMLElement;
	item.setAttribute(ITEM_ATTR, '1');
	item.textContent = 'Open save location';
	item.addEventListener('click', (ev) => void choose(ev, appid, doc));
	if (after) after.after(item);
	else anchor.before(item);
	const copies = anchor.cloneNode(false) as HTMLElement;
	copies.setAttribute(ITEM_ATTR, '2');
	copies.textContent = 'Earlier saves…';
	copies.addEventListener('click', () => {
		closeSteamMenus(doc);
		openSaveCopies(appid);
	});
	item.after(copies);
	void getSaveLocations(appid).then((locs) => {
		if (!locs.length) {
			item.textContent = 'Save location (none known)';
			item.style.opacity = '0.5';
		}
	});
}

/** A non-Steam game whose exe is gone cannot be installed: Steam still offers "Install" in its menu, shown here as blocked (the way the game page shows it). */
function blockInstall(menu: Element, appid: number) {
	if (!isShortcutApp(appid) || !getMissingShortcuts().has(appid)) return;
	for (const el of Array.from(menu.querySelectorAll(menuItemSel()))) {
		const item = el as HTMLElement;
		if (item.hasAttribute('data-gpe-blocked') || !isLabel(item, 'install')) continue;
		item.setAttribute('data-gpe-blocked', '1');
		item.style.setProperty('color', '#e87d6d', 'important');
		item.style.setProperty('-webkit-text-fill-color', '#e87d6d', 'important');
		item.style.setProperty('opacity', '0.8', 'important');
		item.style.setProperty('cursor', 'not-allowed', 'important');
		item.title = 'This game’s files are missing, so Steam cannot install it';
		item.addEventListener(
			'click',
			(e) => {
				e.stopPropagation();
				e.preventDefault();
			},
			true,
		);
	}
}

let target: { appid: number; at: number; fromGear: boolean; x?: number; y?: number; grid?: 'capsule' | 'wide' } | undefined;
let menuObserver: MutationObserver | undefined;
let stopTimer: ReturnType<typeof setTimeout> | undefined;

function scan(doc: Document) {
	const menus = Array.from(doc.querySelectorAll(libMenuSel()));
	// Steam's right-click menu on the page header (logo / hero) is a plain context menu, not a LibraryContextMenu
	const art = Array.from(doc.querySelectorAll(menuBoxSel())).filter((m) => textHasLabel(m, 'clearBackground', 'clearLogo', 'adjustLogo'));
	if (!menus.length && !art.length) return;
	const fresh = target && Date.now() - target.at < 30_000 ? target : undefined;
	const appid = fresh ? fresh.appid : getCurrentAppid();
	if (appid === null || appid === undefined) return;
	art.forEach((m) => decorateArtMenu(m, doc, { x: fresh?.x, y: fresh?.y }, () => closeSteamMenus(doc)));
	// Steam's own menu code already drew our entries (nativeMenu.tsx): the injected copies stay out
	const native = !!doc.querySelector('[data-gpe-native-menu]');
	menus.forEach((m) => {
		blockInstall(m, appid);
		if (saveMenuOn(appid) && !native) decorate(m, appid, doc);
		if (fresh?.fromGear) decorateManageMenu(m, doc, () => closeSteamMenus(doc));
		else if (fresh?.grid && !native) decorateGridMenu(m, appid, fresh.grid, () => closeSteamMenus(doc));
	});
}

/** Which picture was right-clicked, for the SteamGridDB tab (Steam's native menu does not say). */
export const menuSlot = (appid: number) => (target?.appid === appid ? target.grid : undefined);

/** "Open save location" chosen in Steam's native menu: the same folder / pick list as the injected item, at the spot of the click. */
export function openSaveLocationFor(appid: number) {
	void choose({ clientX: target?.x ?? 200, clientY: target?.y ?? 200 } as MouseEvent, appid, installedDoc ?? getLibraryDocument());
}

/** Watches for menus for a few seconds after the user opened one (menus appear / sub-menus open on hover). */
function watchMenus(doc: Document) {
	menuObserver?.disconnect();
	const ObserverCtor = (doc.defaultView as any).MutationObserver as typeof MutationObserver;
	let idle = 0;
	menuObserver = new ObserverCtor(() => {
		idle = 0;
		scan(doc);
	});
	menuObserver.observe(doc.body, { childList: true, subtree: true });
	scan(doc);
	// other plugins' page buttons (SteamGridDB, Collections+) can mount a moment after the page: look again while the menu is up
	for (const ms of [200, 600, 1400]) setTimeout(() => scan(doc), ms);
	clearTimeout(stopTimer);
	// stop once no menu has been on screen for a while
	const tick = () => {
		if (doc.querySelector(libMenuSel())) idle = 0;
		else if (++idle >= 3) {
			menuObserver?.disconnect();
			menuObserver = undefined;
			return;
		}
		stopTimer = setTimeout(tick, 1500);
	};
	stopTimer = setTimeout(tick, 1500);
}

let installedDoc: Document | undefined;

/** Only the newest game of "Recent Games" is drawn landscape (the wide capsule); every other capsule of that row is a vertical one, so look at the shape. */
function capsuleIsWide(capsule: Element | null | undefined): boolean {
	const boxSel = steamSel('libraryItem', 'LibraryItemBox');
	const box = (capsule?.matches?.(boxSel) ? capsule : capsule?.querySelector?.(boxSel)) ?? capsule;
	const r = box?.getBoundingClientRect();
	return !!r && r.width > r.height * 1.1;
}

function install(doc: Document) {
	installedDoc = doc;
	const note = (e: MouseEvent, fromGear = false) => {
		const el = e.target as Element | null;
		const row = el?.closest?.(steamSel('gameList', 'GameListEntryContainer'));
		const capsule = row ? null : el?.closest?.(`${steamSel('recentGame', 'RecentGame')}, ${steamSel('libraryItem', 'LibraryItemBox')}`);
		const id = row ? rowAppId(row) : capsule ? capsuleAppId(capsule) : getCurrentAppid();
		if (id !== null && id !== undefined) {
			const grid = row || (capsule && !fromGear) ? (capsuleIsWide(capsule) ? 'wide' : 'capsule') : undefined;
			target = { appid: id, at: Date.now(), fromGear, x: e.clientX, y: e.clientY, grid };
			void getWorkshopFolders(id);
			if (saveMenuOn(id)) void getSaveLocations(id); // start the lookup now: the menu item then already knows its answer
		}
		watchMenus(doc);
	};
	// right click on a list row / anything; left click only on the page's own menu buttons (the gear)
	doc.addEventListener('contextmenu', note, true);
	// the gear opened with the keyboard (Enter / Space on the focused button)
	doc.addEventListener(
		'keydown',
		(e) => {
			if (e.key !== 'Enter' && e.key !== ' ') return;
			const hit = (e.target as Element | null)?.closest?.(gearSel());
			if (hit && !hit.hasAttribute('data-gpe-collapse-all') && !hit.hasAttribute('data-gpe-info')) note(e as unknown as MouseEvent, true);
		},
		true,
	);
	doc.addEventListener(
		'mousedown',
		(e) => {
			const hit = (e.target as Element | null)?.closest?.(gearSel());
				if (e.button === 0 && hit && !hit.hasAttribute('data-gpe-collapse-all') && !hit.hasAttribute('data-gpe-info')) note(e, true); // not our own buttons
		},
		true,
	);
}

export function startSaveLocationMenu() {
	const check = () => {
		const doc = getLibraryDocument();
		if (doc !== installedDoc && doc.body) install(doc);
	};
	check();
	setInterval(check, 3000);
}

// debugging aid (CDP): `await __gpeSaves(appid)` lists what the "Open save location" item would offer
(globalThis as any).__gpeSaves = getSaveLocations;
(globalThis as any).__gpeWorkshop = getWorkshopFolders;
