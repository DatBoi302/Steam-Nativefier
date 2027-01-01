import { MenuGroup, MenuItem, MenuSeparator } from 'millennium';
import { cloneElement, isValidElement } from 'react';
import { getLibraryDocument } from './dom';
import { heroImage, openHeroEditor } from './heroEditor';
import { openLogoEditor } from './logoEditor';
import { getCurrentAppid } from './pageWatcher';
import { getOwnLogo } from './prefs';
import { steamSel } from './steamSelectors';
import { labelText } from './steamText';
import { breaks } from './diag/breaks';
import { keeper, openGameFiles } from './storeUpdates';
import { canUninstall, gameFolder, uninstallGame } from './importer';
import { gameLabel, getOverride, isShortcutApp } from './matchStore';
import { menuSlot, openSaveLocationFor, openWorkshopFor, saveMenuOn, workshopMenuOn } from './saveLocation';
import { openSaveCopies } from './saveCopies';
import { openSgdbBrowser, openStylizer } from './sgdbBrowser';

/**
 * Our entries in Steam's game context menu, built by STEAM'S OWN menu code: a served-code patch (backend/main.lua) calls
 * `window.__gpeManageMenu(menu, apps)` around "Manage" and `window.__gpeLibraryMenuItems(apps)` after it on every render of the menu, so they never arrive late or get lost in a re-render.
 * Each entry carries `data-gpe-native-menu`; while those are on screen the DOM injection (saveLocation.ts) leaves its copies out, and
 * when the patch stops matching a future Steam the injection takes over by itself. Idea from SteamGridDB-Millennium; the code is our own.
 */

let renders = 0;
let lastError = '';
let menuApp = 0; // the game whose menu was drawn last
let managed = 0; // the game whose Manage sub-menu took our lines in (0: an older patch, they stay outside)

type Entry = { key: string; label: string; run: (e?: unknown) => void };
/** What we offer for a game, by place: two sub-menus of ours beside Manage, and our lines in Manage. */
export type MenuPlan = { folders: Entry[]; art: Entry[]; manage: Entry[]; uninstall: Entry[] };

/** "Adjust logo" works on the page that is open. */
const logoHere = (appid: number) => getOwnLogo() && getCurrentAppid() === appid && !!getLibraryDocument().querySelector(steamSel('topCap', 'BoxSizerValidRegion'));

/** `browse`: what Steam's own "Browse local files" does; the line itself is left out then. */
export function menuPlan(appid: number, browse?: (e?: unknown) => void): MenuPlan {
	const shortcut = isShortcutApp(appid);
	const real = (shortcut ? getOverride(appid) : appid) ?? 0;
	const game = { appid, real, name: gameLabel(appid, real), native: !shortcut };
	const on = <T,>(yes: unknown, e: T): T[] => (yes ? [e] : []);
	return {
		folders: [
			...on(browse, { key: 'game', label: 'Game', run: (e?: unknown) => browse?.(e) }),
			...on(saveMenuOn(appid), { key: 'save', label: 'Saves', run: () => openSaveLocationFor(appid) }),
			...on(workshopMenuOn(appid), { key: 'workshop', label: 'Workshop', run: () => void openWorkshopFor(appid) }),
		],
		art: [
			{ key: 'sgdb', label: 'Browse SteamGridDB', run: () => openSgdbBrowser({ ...game, slot: menuSlot(appid) }) },
			{ key: 'stylize', label: 'Stylize capsule', run: () => openStylizer(game) },
			...on(logoHere(appid), { key: 'logo', label: 'Adjust logo', run: () => void openLogoEditor(appid) }),
			...on(getCurrentAppid() === appid && heroImage(), { key: 'hero', label: 'Adjust header', run: () => void openHeroEditor(appid) }),
		],
		manage: [
			...on(keeper(appid), { key: 'files', label: 'Updates', run: () => openGameFiles(appid) }),
			...on(saveMenuOn(appid), { key: 'saves', label: 'Saves', run: () => openSaveCopies(appid) }),
		],
		uninstall: on(canUninstall(appid), { key: 'uninstall', label: 'Uninstall', run: () => void uninstallGame(appid) }),
	};
}

const draw = (e: Entry) => (
	<MenuItem key={'gpe-' + e.key} onSelected={(x: unknown) => void (e.key === 'game' ? e.run(x) : setTimeout(e.run, 60))}>
		<span data-gpe-native-menu={e.key}>{e.label}</span>
	</MenuItem>
);
/** Steam's own sub-menu. The mark is on its name, since the entries are only there while it is open. */
const group = (key: string, label: string, list: Entry[]) => (
	<MenuGroup key={'gpe-' + key} label={(<span data-gpe-native-menu={key}>{label}</span>) as unknown as string}>
		{list.map(draw)}
	</MenuGroup>
);
/** The folders of a game; one alone needs no sub-menu, and says what it is. */
const folderGroup = (list: Entry[]) => (list.length > 1 ? group('folders', 'Open folder', list) : list.map((e) => draw({ ...e, label: { game: 'Open game folder', save: 'Open save folder' }[e.key] ?? 'Open Workshop folder' })));

const only = (apps: Array<{ appid: number }>) => (apps?.length === 1 ? apps[0]?.appid || 0 : 0);
let browseOf: ((e?: unknown) => void) | undefined; // Steam's own way to the game's folder, from the menu that is being drawn

/** After "Manage": Open folder and Artwork. */
function items(apps: Array<{ appid: number }>) {
	try {
		const appid = only(apps);
		if (!appid) return null;
		renders++;
		menuApp = appid;
		const mine = managed === appid;
		const p = menuPlan(appid, mine ? browseOf : undefined);
		if (breaks.menuflat) return [...p.folders, ...p.art, ...p.manage, ...p.uninstall].map(draw);
		return [folderGroup(p.folders), group('art', 'Artwork', p.art), ...(mine ? [] : [...p.manage, ...p.uninstall].map(draw))];
	} catch (e) {
		lastError = String(e); // never throw into Steam's render
		return null;
	}
}

/** Steam's "Mark as Private", which it only shows greyed out for a non-Steam game ("Not available for non-Steam games"). */
const isPrivate = (k: any) => typeof k?.type === 'function' && !!k.props?.rgApps && /MarkAsPrivate/.test(String(k.type));

/** Steam's Manage sub-menu: "Browse local files" moves to our "Open folder", our lines follow the desktop shortcut, "Uninstall" is last, where Steam has it for its own games. */
function manage(menu: any, apps: Array<{ appid: number }>) {
	managed = 0;
	browseOf = undefined;
	try {
		const appid = only(apps);
		if (!appid || !isValidElement(menu)) return menu;
		const { manage: mine, uninstall } = menuPlan(appid);
		let kids: any[] = [(menu.props as any).children].flat();
		const named = (k: any, n: Parameters<typeof labelText>[0]) => k?.props?.children === labelText(n);
		const browse = kids.find((k) => named(k, 'browseLocalFiles'));
		if (typeof browse?.props?.onSelected === 'function') {
			browseOf = browse.props.onSelected;
			kids = kids.filter((k) => k !== browse);
		}
		if (isShortcutApp(appid)) kids = kids.filter((k) => !isPrivate(k)).map((k) => (k?.key === 'RemoveShortcut' && k.props?.children === REMOVE ? cloneElement(k, undefined, 'Remove from library') : k));
		const after = kids.findIndex((k) => named(k, 'desktopShortcut'));
		const before = kids.findIndex((k) => named(k, 'hideGame'));
		if (mine.length) kids.splice(after >= 0 ? after + 1 : before >= 0 ? before : kids.length, 0, ...mine.map(draw));
		if (uninstall.length) kids.push(<MenuSeparator key="gpe-line" />, ...uninstall.map(draw));
		managed = appid;
		return cloneElement(menu, undefined, ...kids);
	} catch (e) {
		lastError = String(e);
		browseOf = undefined;
		return menu;
	}
}
/** Only the long English line is shortened; other languages keep Steam's. */
const REMOVE = 'Remove non-Steam game from your library';

/** Run diagnostics: what a game's menu gets from us. `top` = lines beside Manage, `names` = every entry wherever it is, `manage` = what stands in Manage, in order. */
export function probeMenu(appid: number): { top: number; names: string[]; manage: string[]; browsed: boolean } {
	const text = (e: any): string => (typeof e === 'string' ? e : isValidElement(e) ? text((e.props as any).children) : '');
	const names: string[] = [];
	const walk = (list: any): any[] => [list].flat(3).filter(isValidElement);
	let browsed = false;
	const steam = (
		<MenuGroup label="Manage">
			{[
				<MenuItem key="d">{labelText('desktopShortcut')}</MenuItem>,
				<MenuItem key="b" onSelected={() => void (browsed = true)}>{labelText('browseLocalFiles')}</MenuItem>,
				<MenuItem key="h">{labelText('hideGame')}</MenuItem>,
				<MenuItem key="RemoveShortcut">{REMOVE}</MenuItem>,
			]}
		</MenuGroup>
	);
	const inside = walk((manage(steam, [{ appid }]) as any).props.children).map((e) => text(e) || '-');
	const top = walk(items([{ appid }]));
	for (const e of top) {
		const own = walk((e.props as any).children).filter((c) => (c.props as any).onSelected);
		names.push(...(own.length ? own.map((c) => `${text((e.props as any).label)} > ${text(c)}`) : [text(e)]));
		for (const c of own.length ? own : [e]) if (/game$/i.test(text(c)) || text(c) === 'Open game folder') (c.props as any).onSelected();
	}
	managed = 0;
	browseOf = undefined;
	return { top: top.length, names: [...names, ...inside], manage: inside, browsed };
}

let steamOpen: ((path: string) => unknown) | null = null;

/** Steam's "Browse local files" opens a shortcut's start folder: for a GOG or Epic game that is the folder of our store helper. The
 * game's own folder opens instead. */
function browseGameFolder() {
	const sys = (globalThis as any).SteamClient?.System;
	if (steamOpen || typeof sys?.OpenLocalDirectoryInSystemExplorer !== 'function') return;
	const open = (steamOpen = sys.OpenLocalDirectoryInSystemExplorer);
	sys.OpenLocalDirectoryInSystemExplorer = function (path: string, ...rest: unknown[]) {
		const helper = /\\Steam Nativefier\\?$/i.test(String(path ?? '').replace(/"/g, '').replace(/\//g, '\\'));
		return open.call(sys, (helper && gameFolder(menuApp)) || path, ...rest);
	};
}

export function startNativeMenu() {
	browseGameFolder();
	(window as any).__gpeLibraryMenuItems = items;
	(window as any).__gpeManageMenu = manage;
}

export function stopNativeMenu() {
	if (steamOpen) (globalThis as any).SteamClient.System.OpenLocalDirectoryInSystemExplorer = steamOpen;
	steamOpen = null;
	delete (window as any).__gpeLibraryMenuItems;
	delete (window as any).__gpeManageMenu;
}

// debugging aid (CDP): `__gpeNativeMenu.status()` (renders > 0 after a right-click means the patch is live)
(globalThis as any).__gpeNativeMenu = { plan: menuPlan, status: () => ({ installed: !!(window as any).__gpeLibraryMenuItems, renders, managed, lastError }) };
