import { asJson } from './bridge';
import { showCursorMenu } from './cursorMenu';
import { getLibraryDocument } from './dom';
import { capsuleAppId, rowAppId } from './libraryList';
import { getOverride, isShortcutApp } from './matchStore';
import { decorateManageMenu } from './pageButtons';
import { getCurrentAppid } from './pageWatcher';
import { getSaveMenuEnabled, getTidyButtons } from './prefs';
import { resolveSteamId3 } from './steamUser';

/**
 * "Open Save Location" in Steam's own game menu (right-click a game, or the gear on a game page -> Manage), next to
 * "Browse local files". Steam renders those menus inside the library window (`.LibraryContextMenu`), so a short-lived
 * MutationObserver, started only when the user opens a menu, adds one more item. The lookup (PCGamingWiki's save paths,
 * checked against this PC, plus achievement-emulator save folders) runs in the backend when the menu opens, so the
 * answer is ready by the time the item is hovered.
 */

type Location = { path: string; kind: 'folder' | 'file'; source: string };

const BROWSE_FALLBACK = 'Browse local files';
const ITEM_ATTR = 'data-gpe-savemenu';

const results = new Map<number, { at: number; promise: Promise<Location[]> }>();
const RESULT_TTL = 5 * 60 * 1000;

function localized(token: string, fallback: string): string {
	try {
		const t = (window as any).LocalizationManager?.LocalizeString?.(token);
		return typeof t === 'string' && t && !t.startsWith('#') ? t : fallback;
	} catch {
		return fallback;
	}
}

type GameInfo = { dir: string; exe: string };

function gameInfoOf(appid: number): Promise<GameInfo> {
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
				const exe = unq(d.strShortcutExe);
				done({ dir: d.strInstallFolder || start || exe.replace(/[\\/][^\\/]*$/, ''), exe: exe.replace(/^.*[\\/]/, '') });
			});
		} catch {
			done({ dir: '', exe: '' });
		}
	});
}

function appName(appid: number): string {
	try {
		return (globalThis as any).appStore?.GetAppOverviewByAppID?.(appid)?.display_name ?? '';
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
		const [info, id3] = await Promise.all([gameInfoOf(appid), resolveSteamId3()]);
		const folderName = info.dir.replace(/[\\/]+$/, '').replace(/^.*[\\/]/, '');
		const names = [appName(real), appName(appid), folderName].filter((n, i, a) => n && a.indexOf(n) === i);
		const r = asJson<{ ok: boolean; items?: Location[] }>(await backend.find_save_locations(real, shortcut ? appid : 0, id3 ?? '', info.dir, JSON.stringify({ names, exe: info.exe })));
		return r.ok ? r.items ?? [] : [];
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

function closeSteamMenus(doc: Document) {
	const overlay = doc.querySelector('.ContextMenuMouseOverlay');
	if (overlay) {
		for (const type of ['mousedown', 'mouseup', 'click']) overlay.dispatchEvent(new MouseEvent(type, { bubbles: true }));
	} else {
		doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
	}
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
				label: l.path.replace(/^.*[\\/]([^\\/]+[\\/][^\\/]+)$/, '…/$1'),
				tag: l.source.startsWith('Achievements') ? 'Achievements' : l.source.startsWith('Guess') ? 'Guess' : l.source === 'Steam Cloud' ? 'Cloud' : undefined,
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
	const items = Array.from(menu.querySelectorAll('.contextMenuItem'));
	const find = (token: string, fallback: string) => {
		const label = localized(token, fallback);
		return items.find((i) => i.textContent?.trim() === label);
	};
	const after = find('#GameAction_BrowseLocalFiles', BROWSE_FALLBACK) ?? find('#GameAction_CreateDesktopShortcut', 'Add desktop shortcut');
	const before = after ? undefined : find('#GameAction_AddToHidden', 'Hide this game');
	const anchor = after ?? before;
	if (!anchor) return;
	const item = anchor.cloneNode(false) as HTMLElement;
	item.setAttribute(ITEM_ATTR, '1');
	item.textContent = 'Open save location';
	item.addEventListener('click', (ev) => void choose(ev, appid, doc));
	if (after) after.after(item);
	else anchor.before(item);
	void getSaveLocations(appid).then((locs) => {
		if (!locs.length) {
			item.textContent = 'Save location (none known)';
			item.style.opacity = '0.5';
		}
	});
}

let target: { appid: number; at: number; fromGear: boolean } | undefined;
let menuObserver: MutationObserver | undefined;
let stopTimer: ReturnType<typeof setTimeout> | undefined;

function scan(doc: Document) {
	const menus = Array.from(doc.querySelectorAll('.LibraryContextMenu'));
	if (!menus.length) return;
	const fresh = target && Date.now() - target.at < 30_000 ? target : undefined;
	const appid = fresh ? fresh.appid : getCurrentAppid();
	if (appid === null || appid === undefined) return;
	menus.forEach((m) => {
		if (getSaveMenuEnabled()) decorate(m, appid, doc);
		if (fresh?.fromGear) decorateManageMenu(m, doc, () => closeSteamMenus(doc));
	});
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
	clearTimeout(stopTimer);
	// stop once no menu has been on screen for a while
	const tick = () => {
		if (doc.querySelector('.LibraryContextMenu')) idle = 0;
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

function install(doc: Document) {
	installedDoc = doc;
	const note = (e: MouseEvent, fromGear = false) => {
		if (!getSaveMenuEnabled() && !getTidyButtons()) return;
		const el = e.target as Element | null;
		const row = el?.closest?.('.GameListEntryContainer');
		const capsule = row ? null : el?.closest?.('.RecentGame, .LibraryItemBox');
		const id = row ? rowAppId(row) : capsule ? capsuleAppId(capsule) : getCurrentAppid();
		if (id !== null && id !== undefined) {
			target = { appid: id, at: Date.now(), fromGear };
			if (getSaveMenuEnabled()) void getSaveLocations(id); // start the lookup now: the menu item then already knows its answer
		}
		watchMenus(doc);
	};
	// right click on a list row / anything; left click only on the page's own menu buttons (the gear)
	doc.addEventListener('contextmenu', note, true);
	doc.addEventListener(
		'mousedown',
		(e) => {
			const hit = (e.target as Element | null)?.closest?.('.MenuButton, .MenuButtonContainer');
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
