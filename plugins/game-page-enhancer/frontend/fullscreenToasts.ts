import { createElement } from 'react';
import { breaks } from './diag/breaks';
import { probeWindow } from './gameWindow';
import { openGamePage } from './windowFront';
import { getFullscreenToastsAll, getGameToastMode, getToastFsMode, getToastOverTracked } from './prefs';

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

/** Marks the toasts of this plugin (`data.gpe`): Steam's clear of the queue leaves them alone, so they are shown once the game lets go of the focus. */
export const OWN_TOAST_KEY = 'gpe';

function patchClear(store: StoreEx) {
	if (!store.ClearAllToastNotifications || store.__gpeClearPatched) return;
	const orig = store.ClearAllToastNotifications;
	store.ClearAllToastNotifications = function (this: any, ...a: unknown[]) {
		// the switch and the deadline live on the store, so an instance of this plugin that was reloaded keeps working
		if (store.__gpeHoldAll || Date.now() < (store.__gpeHoldUntil ?? 0)) return;
		const queue: any[] | undefined = this?.m_rgNotificationToasts;
		const own = Array.isArray(queue) ? queue.filter((n) => n?.data?.[OWN_TOAST_KEY]) : [];
		const r = orig.apply(this, a);
		if (own.length) {
			this.m_rgNotificationToasts = own; // an unlock of ours is not dropped, it waits for its turn
			this.DispatchNextToast?.();
		}
		return r;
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
			store.__gpeHoldUntil = Math.max(Date.now(), store.__gpeHoldUntil ?? 0) + ms; // toasts wait for each other: each one adds its time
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

/**
 * While a game that Steam tracks has the focus (the Steam overlay is hooked into it) Steam hands toasts to that game's overlay location and the
 * desktop location draws nothing: our toast would wait in the queue until the game ends. Setting the overlay focus to 0 for the life of the toast
 * makes the desktop toast window draw it (setting "Show Over Games Steam Tracks", on by default). Measured (The Last Flight, Over the Hill): ANY
 * window that appears on the monitor of such a game minimizes it a few seconds later (a plain topmost WinForms window does the same), a toast on
 * the OTHER monitor leaves it alone. Steam gives no way to ask where the game's window is (`DefaultMonitorHasFullscreenWindow()` is true for a
 * game on any screen), so the description of the setting says so.
 */
export function showOverTrackedGame(ms: number, appid?: number, f = (globalThis as any).FocusedAppWindowStore) {
	const per = appid ? getGameToastMode(appid) : 'default';
	if (per === 'close' || (per === 'default' && !getToastOverTracked())) return;
	if (!f || (!f.m_unFocusedOverlayAppID && !over)) return;
	// two unlocks at once: the second toast is drawn after the first, so the time is added up
	const was = f.m_unFocusedOverlayAppID || over!.was;
	const until = Math.max(Date.now(), breaks.twins ? 0 : (over?.until ?? 0)) + ms;
	clearTimeout(over?.timer);
	f.m_unFocusedOverlayAppID = 0;
	const timer = setTimeout(() => {
		over = undefined;
		// not for a game that was closed meanwhile: Steam would send its toasts to an overlay that is gone
		if (f.m_unFocusedOverlayAppID === 0 && stillRuns(was)) f.m_unFocusedOverlayAppID = was;
	}, until - Date.now());
	over = { was, until, timer };
}
let over: { was: number; until: number; timer: ReturnType<typeof setTimeout> } | undefined;
/** Run diagnostics: is the window of a toast still open? */
export const overGameNow = (): boolean => !!over;
const stillRuns = (appid: number): boolean => {
	const all = (globalThis as any).SteamUIStore?.RunningApps;
	return !Array.isArray(all) || all.some((a: any) => a?.appid >>> 0 === appid >>> 0);
};

// ---- holding notifications back while a game fills the screen -----------------------------------------------------------------------

/**
 * A window on top of a fullscreen game can knock it out of fullscreen (a borderless Unity game minimizes a few seconds after ANY window appears on
 * its monitor). So, while a window fills the MAIN monitor (where Steam puts its toasts) and the setting says "wait", an unlock does not raise a toast:
 * its sound plays at once and the toast waits. When the screen is free again (the game is left or closed) one toast tells what happened meanwhile.
 */
export type HeldToast = {
	/** shown in the summary */
	name: string;
	icon?: string;
	/** the game the unlock belongs to: a click on the summary opens its page */
	appid?: number;
	/** a toast that is simply shown later (the free games) instead of being part of the summary */
	later?: () => void;
};

const held: HeldToast[] = [];
let heldTimer: ReturnType<typeof setInterval> | undefined;

async function mainMonitorFull(): Promise<boolean> {
	const p = await probeWindow();
	return !!p && !!p.fullscreen && !p.iconic && !!p.monitor?.primary;
}

/** Toasts of games set to "After it closes" (game page menu), per game: shown when that game stops running. */
const heldToClose = new Map<number, HeldToast[]>();

function release() {
	summarize(held.splice(0, held.length));
}

/** The game stopped: its toasts that waited for that are shown now (one summary). */
export function releaseHeldForGame(appid: number) {
	// a moment for the desktop to come back from the game (and for an unlock announced while the game was closing to join the summary)
	setTimeout(() => {
		const items = heldToClose.get(appid);
		heldToClose.delete(appid);
		if (items?.length) summarize(items);
	}, 1500);
}

function summarize(items: HeldToast[]) {
	if (!items.length) return;
	const toaster = (globalThis as any).__TOASTER_INSTANCE as { toast: (d: Record<string, unknown>) => unknown } | undefined;
	const sums = items.filter((i) => !i.later);
	items.filter((i) => i.later).forEach((i) => i.later?.());
	if (!sums.length || !toaster) return;
	const names = sums.slice(0, 3).map((i) => i.name).join(', ') + (sums.length > 3 ? ` and ${sums.length - 3} more` : '');
	const icon = sums[0].icon;
	toaster.toast({
		title: sums.length === 1 ? 'Achievement Unlocked' : `${sums.length} Achievements Unlocked`,
		body: names,
		subtext: 'While you were playing',
		logo: icon ? createElement('img', { src: icon, alt: '', style: { width: '100%', height: '100%', borderRadius: 3, objectFit: 'cover', display: 'block' } }) : undefined,
		duration: 9000,
		onClick: sums[0].appid ? () => openGamePage(sums[0].appid!) : undefined,
		sound: 0, // the sound played when the unlock happened; Steam's chime must not play again now
		showNewIndicator: false,
		[OWN_TOAST_KEY]: true,
	});
}

/** True when the toast is held back (the caller then plays its sound and shows nothing). */
export async function holdWhileFullscreen(entry: HeldToast): Promise<boolean> {
	const per = entry.appid ? getGameToastMode(entry.appid) : 'default';
	if (per === 'now') return false;
	if (per === 'close' && entry.appid) {
		heldToClose.set(entry.appid, [...(heldToClose.get(entry.appid) ?? []), entry]);
		return true;
	}
	if (getToastFsMode() !== 'wait') return false;
	if (!(await mainMonitorFull())) return false;
	held.push(entry);
	if (!heldTimer) {
		let freeFor = 0;
		heldTimer = setInterval(() => {
			void mainMonitorFull().then((full) => {
				freeFor = full ? 0 : freeFor + 1;
				if (freeFor >= 2) {
					clearInterval(heldTimer);
					heldTimer = undefined;
					release();
				}
			});
		}, 3000);
	}
	return true;
}

// debugging aid (CDP): `__gpeHeld.list()`
(globalThis as any).__gpeHeld = { list: () => held.slice(), release, toClose: () => [...heldToClose.entries()], releaseGame: releaseHeldForGame };
