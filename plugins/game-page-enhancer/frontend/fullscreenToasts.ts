import { getFullscreenToastsAll } from './prefs';

/**
 * Steam drops toasts while a fullscreen window sits on the main monitor: its toast manager asks `Window.DefaultMonitorHasFullscreenWindow()`
 * and, when true, calls `NotificationStore.ClearAllToastNotifications()` (the queue is emptied before anything is drawn; the unlock SOUND is
 * ours, so it still played). The "Fullscreen Notifications Fix" plugin removes that call for good and re-measures the screen on every focus
 * change; the user reports that it can pull a game out of fullscreen.
 *
 * Two modes here:
 *  - around OUR toast (`allowToastOverFullscreen`): the clear is ignored for the few seconds the toast lives, and the usable area is set to the
 *    full monitor once so the toast is not placed in the taskbar gap;
 *  - for Steam's OWN toasts too (the setting "Steam's own notifications over fullscreen games", `applyFullscreenToastsSetting`): the clear is
 *    ignored all the time and the usable area follows every focus change, like the separate plugin.
 *
 * Measured on The Last Flight (borderless, Steam overlay loaded): while a game that Steam tracks has the focus, Steam hands toasts to that
 * game's OVERLAY location and the desktop one does not draw; our toast (a Millennium type the overlay window does not know) is not drawn there
 * either. Forcing the desktop location shows it, but the toast window then takes the foreground from the game and a borderless Unity game
 * minimizes. Only borderless fullscreen can show a toast over a game (exclusive fullscreen owns the screen); that cannot be fixed here.
 */

type StoreEx = { ClearAllToastNotifications?: (...a: unknown[]) => unknown; __gpeClearPatched?: boolean; __gpeHoldUntil?: number; __gpeHoldAll?: boolean };

function patchClear(store: StoreEx) {
	if (!store.ClearAllToastNotifications || store.__gpeClearPatched) return;
	const orig = store.ClearAllToastNotifications;
	store.ClearAllToastNotifications = function (this: unknown, ...a: unknown[]) {
		// the deadline and the switch live on the store, so an instance of this plugin that was reloaded keeps working
		if (store.__gpeHoldAll || Date.now() < (store.__gpeHoldUntil ?? 0)) return;
		return orig.apply(this, a);
	};
	store.__gpeClearPatched = true;
}

/** The monitor's usable area becomes its full area while a fullscreen window is on it (no taskbar gap above the toast). */
async function useFullMonitor() {
	const g = globalThis as any;
	if (!(await g.SteamClient?.Window?.DefaultMonitorHasFullscreenWindow?.())) return;
	await g.FocusedAppWindowStore?.QueryDefaultMonitorDimensions?.();
	const m = g.FocusedAppWindowStore?.m_defaultMonitor;
	if (m?.m_full) m.m_usable = m.m_full;
}

export function allowToastOverFullscreen(ms: number) {
	const g = globalThis as any;
	try {
		const store: StoreEx | undefined = g.NotificationStore;
		if (store) {
			patchClear(store);
			store.__gpeHoldUntil = Date.now() + ms;
		}
		void useFullMonitor().catch(() => undefined);
	} catch (e) {
		console.warn('[GamePageEnhancer] could not prepare the toast for a fullscreen game: ' + String(e));
	}
}

/** Applies the setting "Steam's own notifications over fullscreen games" (on startup and when it is switched). */
export function applyFullscreenToastsSetting() {
	const g = globalThis as any;
	try {
		g.__gpeFsToastsOff?.(); // a hot reload of this plugin / the switch turned off
		g.__gpeFsToastsOff = undefined;
		const store: StoreEx | undefined = g.NotificationStore;
		if (store) store.__gpeHoldAll = false;
		if (!getFullscreenToastsAll() || !store) return;
		patchClear(store);
		store.__gpeHoldAll = true;
		const reg = g.SteamClient?.System?.UI?.RegisterForFocusChangeEvents?.((): void => void useFullMonitor().catch(() => undefined));
		g.__gpeFsToastsOff = () => {
			store.__gpeHoldAll = false;
			reg?.unregister?.();
		};
		void useFullMonitor().catch(() => undefined);
	} catch (e) {
		console.warn('[GamePageEnhancer] could not apply the fullscreen toast setting: ' + String(e));
	}
}
