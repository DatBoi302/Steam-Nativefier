import { getLibraryDocument } from './dom';

/**
 * What a click on one of our toasts does: bring Steam's main window forward (it may be minimised, or behind a game) and take it where the toast points.
 * The toast window is a window of its own and cannot navigate the library by itself.
 */

/** Restores and raises the main Steam window. */
export function bringSteamToFront() {
	try {
		const w = getLibraryDocument().defaultView as any;
		const win = w?.SteamClient?.Window;
		win?.ShowWindow?.(9); // SW_RESTORE: from minimised, a no-op otherwise
		win?.BringToFront?.();
		win?.SetKeyFocus?.(true);
	} catch (e) {
		console.warn('[GamePageEnhancer] could not bring Steam to the front: ' + String(e));
	}
}

/** Opens a game's own page in the library (a non-Steam shortcut id works as well), out from under the settings window. */
export function openGamePage(appid: number) {
	bringSteamToFront();
	try {
		(globalThis as any).__gpeSettings?.close?.();
		(globalThis as any).SteamUIStore?.Navigate?.(`/library/app/${appid}`);
	} catch (e) {
		console.warn('[GamePageEnhancer] could not open the game page: ' + String(e));
	}
}
