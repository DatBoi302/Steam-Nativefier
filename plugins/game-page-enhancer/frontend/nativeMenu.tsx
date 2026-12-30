import { MenuGroup, MenuItem, MenuSeparator } from 'millennium';
import { cloneElement, isValidElement } from 'react';
import { getLibraryDocument } from './dom';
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
import { cloudMenuOn, openCloud } from './cloudSaves';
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
let managed = 0; // the game whose Manage sub-menu took "Game files" and "Uninstall" in (0: an older patch, they stay outside)

type Entry = { key: string; label: string; run: () => void };
/** What we offer for a game, by place: two sub-menus of ours beside Manage, and what Steam has in Manage for its own games. */
export type MenuPlan = { saves: Entry[]; art: Entry[]; files: Entry[]; uninstall: Entry[] };

/** "Adjust logo" works on the page that is open. */
const logoHere = (appid: number) => getOwnLogo() && getCurrentAppid() === appid && !!getLibraryDocument().querySelector(steamSel('topCap', 'BoxSizerValidRegion'));

export function menuPlan(appid: number): MenuPlan {
	const shortcut = isShortcutApp(appid);
	const real = (shortcut ? getOverride(appid) : appid) ?? 0;
	const game = { appid, real, name: gameLabel(appid, real), native: !shortcut };
	const on = <T,>(yes: unknown, e: T): T[] => (yes ? [e] : []);
	return {
		saves: [
			...on(saveMenuOn(appid), { key: 'save', label: 'Open save location', run: () => openSaveLocationFor(appid) }),
			...on(saveMenuOn(appid), { key: 'copies', label: 'Earlier saves…', run: () => openSaveCopies(appid) }),
			...on(cloudMenuOn(appid), { key: 'cloud', label: 'Cloud saves…', run: () => openCloud(appid) }),
			...on(workshopMenuOn(appid), { key: 'workshop', label: 'Open Workshop folder', run: () => void openWorkshopFor(appid) }),
		],
		art: [
			{ key: 'sgdb', label: 'Browse SteamGridDB…', run: () => openSgdbBrowser({ ...game, slot: menuSlot(appid) }) },
			{ key: 'stylize', label: 'Stylize capsule…', run: () => openStylizer(game) },
			...on(logoHere(appid), { key: 'logo', label: 'Adjust logo…', run: () => void openLogoEditor(appid) }),
		],
		files: on(keeper(appid), { key: 'files', label: 'Game files…', run: () => openGameFiles(appid) }),
		uninstall: on(canUninstall(appid), { key: 'uninstall', label: 'Uninstall…', run: () => void uninstallGame(appid) }),
	};
}

const draw = (e: Entry) => (
	<MenuItem key={'gpe-' + e.key} onSelected={() => void setTimeout(e.run, 60)}>
		<span data-gpe-native-menu={e.key}>{e.label}</span>
	</MenuItem>
);
/** Steam's own sub-menu; one entry alone needs none. The mark is on its name, since the entries are only there while it is open. */
const group = (key: string, label: string, list: Entry[]) =>
	list.length < 2 || breaks.menuflat ? (
		list.map(draw)
	) : (
		<MenuGroup key={'gpe-' + key} label={(<span data-gpe-native-menu={key}>{label}</span>) as unknown as string}>
			{list.map(draw)}
		</MenuGroup>
	);

const only = (apps: Array<{ appid: number }>) => (apps?.length === 1 ? apps[0]?.appid || 0 : 0);

/** After "Manage": Saves and Artwork. */
function items(apps: Array<{ appid: number }>) {
	try {
		const appid = only(apps);
		if (!appid) return null;
		renders++;
		menuApp = appid;
		const p = menuPlan(appid);
		return [group('saves', 'Saves', p.saves), group('art', 'Artwork', p.art), ...(managed === appid ? [] : [...p.files, ...p.uninstall].map(draw))];
	} catch (e) {
		lastError = String(e); // never throw into Steam's render
		return null;
	}
}

/** Steam's Manage sub-menu with "Game files" under "Browse local files" and "Uninstall" at the end, where Steam has it for its own games. */
function manage(menu: any, apps: Array<{ appid: number }>) {
	managed = 0;
	try {
		const appid = only(apps);
		if (!appid || !isValidElement(menu)) return menu;
		const { files, uninstall } = menuPlan(appid);
		const kids: any[] = [(menu.props as any).children].flat();
		const at = kids.findIndex((k) => k?.props?.children === labelText('browseLocalFiles'));
		if (files.length) kids.splice(at < 0 ? kids.length : at + 1, 0, ...files.map(draw));
		if (uninstall.length) kids.push(<MenuSeparator key="gpe-line" />, ...uninstall.map(draw));
		managed = appid;
		return files.length || uninstall.length ? cloneElement(menu, undefined, ...kids) : menu;
	} catch (e) {
		lastError = String(e);
		return menu;
	}
}

/** Run diagnostics: what a game's menu gets from us. `top` = lines beside Manage, `names` = every entry wherever it is, `manage` = what stands in Manage, in order. */
export function probeMenu(appid: number): { top: number; names: string[]; manage: string[] } {
	const text = (e: any): string => (typeof e === 'string' ? e : isValidElement(e) ? text((e.props as any).children) : '');
	const names: string[] = [];
	const walk = (list: any): any[] => [list].flat(3).filter(isValidElement);
	const steam = <MenuGroup label="Manage">{[<MenuItem key="b">{labelText('browseLocalFiles')}</MenuItem>, <MenuItem key="h">{labelText('hideGame')}</MenuItem>]}</MenuGroup>;
	const inside = walk((manage(steam, [{ appid }]) as any).props.children).map((e) => text(e) || '-');
	const top = walk(items([{ appid }]));
	for (const e of top) {
		const own = walk((e.props as any).children).filter((c) => (c.props as any).onSelected);
		names.push(...(own.length ? own.map(text) : [text(e)]));
	}
	managed = 0;
	return { top: top.length, names: [...names, ...inside], manage: inside };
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
