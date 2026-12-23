import { MenuItem } from 'millennium';
import { careGame, openGameFiles } from './storeUpdates';
import { canUninstall, gameFolder, uninstallGame } from './importer';
import { gameLabel, getOverride, isShortcutApp } from './matchStore';
import { menuSlot, openSaveLocationFor, openWorkshopFor, saveMenuOn, workshopMenuOn } from './saveLocation';
import { cloudMenuOn, openCloud } from './cloudSaves';
import { openSaveCopies } from './saveCopies';
import { openSgdbBrowser, openStylizer } from './sgdbBrowser';

/**
 * Our entries in Steam's game context menu, built by STEAM'S OWN menu code: a served-code patch (backend/main.lua) calls
 * `window.__gpeLibraryMenuItems(apps)` after "Manage" on every render of the menu, so they never arrive late or get lost in a re-render.
 * Each entry carries `data-gpe-native-menu`; while those are on screen the DOM injection (saveLocation.ts) leaves its copies out, and
 * when the patch stops matching a future Steam the injection takes over by itself. Idea from SteamGridDB-Millennium; the code is our own.
 */

let renders = 0;
let lastError = '';
let menuApp = 0; // the game whose menu was drawn last

function items(apps: Array<{ appid: number }>) {
	try {
		const appid = apps?.length === 1 ? apps[0]?.appid : 0;
		if (!appid) return null;
		renders++;
		menuApp = appid;
		const shortcut = isShortcutApp(appid);
		const real = (shortcut ? getOverride(appid) : appid) ?? 0;
		const game = { appid, real, name: gameLabel(appid, real), native: !shortcut };
		const entries: Array<{ key: string; label: string; run: () => void }> = [];
		if (saveMenuOn(appid)) entries.push({ key: 'save', label: 'Open save location', run: () => openSaveLocationFor(appid) });
		if (saveMenuOn(appid)) entries.push({ key: 'copies', label: 'Earlier saves…', run: () => openSaveCopies(appid) });
		if (workshopMenuOn(appid)) entries.push({ key: 'workshop', label: 'Open Workshop folder', run: () => void openWorkshopFor(appid) });
		entries.push({ key: 'sgdb', label: 'Browse SteamGridDB…', run: () => openSgdbBrowser({ ...game, slot: menuSlot(appid) }) });
		entries.push({ key: 'stylize', label: 'Stylize capsule…', run: () => openStylizer(game) });
		if (careGame(appid)) entries.push({ key: 'files', label: 'Game files…', run: () => openGameFiles(appid) });
		if (cloudMenuOn(appid)) entries.push({ key: 'cloud', label: 'Cloud saves…', run: () => openCloud(appid) });
		if (canUninstall(appid)) entries.push({ key: 'uninstall', label: 'Uninstall…', run: () => void uninstallGame(appid) });
		return entries.map((e) => (
			<MenuItem key={'gpe-' + e.key} onSelected={() => void setTimeout(e.run, 60)}>
				<span data-gpe-native-menu={e.key}>{e.label}</span>
			</MenuItem>
		));
	} catch (e) {
		lastError = String(e); // never throw into Steam's render
		return null;
	}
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
}

export function stopNativeMenu() {
	if (steamOpen) (globalThis as any).SteamClient.System.OpenLocalDirectoryInSystemExplorer = steamOpen;
	steamOpen = null;
	delete (window as any).__gpeLibraryMenuItems;
}

// debugging aid (CDP): `__gpeNativeMenu.status()` (renders > 0 after a right-click means the patch is live)
(globalThis as any).__gpeNativeMenu = { status: () => ({ installed: !!(window as any).__gpeLibraryMenuItems, renders, lastError }) };
