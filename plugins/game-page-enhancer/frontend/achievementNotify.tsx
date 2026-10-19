import { createElement } from 'react';
import { asJson } from './bridge';
import { fmtPercent, isRare, rarityTier } from './achievementParts';
import { refreshAchievementsSection } from './libraryLinks';
import { clearAchievementCache, getAchievements, getOverride, isExcluded, isShortcutApp, shortcutOfLaunch, type Achievement } from './matchStore';
import { getSoundPlan, getTierPlan, patchSteamNotificationSounds, playFile } from './notifySound';
import { getAchNotifyEnabled } from './prefs';
import { resolveSteamId3 } from './steamUser';

/**
 * Steam-style toast ("Achievement Unlocked") when a matched non-Steam game unlocks an achievement.
 *
 * Detection: Steam tells us when a game starts / stops (`GameSessions.RegisterForAppLifetimeNotifications`).
 * While one of OUR matched non-Steam games runs, its save file (found by the achievements backend) is re-read
 * every 2.5 s through `get_achievement_digest` -- a tiny RPC that parses only that one file -- and compared
 * with what was unlocked when the game started. Whatever is new is announced within a couple of seconds;
 * nothing runs while no such game is open. If no save exists yet (the first unlock creates it) the full
 * search is repeated only every 20 s.
 *
 * Toast: Millennium's `__TOASTER_INSTANCE.toast` pushes a notification through Steam's own NotificationStore, so it
 * is the same toast window, position, sound and skin as Steam's native ones. The achievement's icon is the logo.
 */

const POLL_MS = 2500;
const SEARCH_MS = 5000; // no save yet: look again soon, the first unlock creates it and its toast should not wait half a minute
const MAX_TOASTS = 3; // more unlocks than this at once get one summary toast

type Digest = { ok: boolean; found: boolean; ids?: Array<{ id: string; time?: number }> };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

type Toaster = { toast: (data: Record<string, unknown>) => unknown };
const getToaster = (): Toaster | undefined => (globalThis as any).__TOASTER_INSTANCE;

const TEST_ICON =
	'data:image/svg+xml;utf8,' +
	encodeURIComponent(
		'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f6d365"/><stop offset="1" stop-color="#c47f17"/></linearGradient></defs><rect width="64" height="64" fill="#2b2f38"/><rect x="3" y="3" width="58" height="58" rx="6" fill="none" stroke="url(#g)" stroke-width="2"/><path d="M20 14h24v12a12 12 0 0 1-24 0z" fill="url(#g)"/><path d="M20 18h-6v4a8 8 0 0 0 8 8M44 18h6v4a8 8 0 0 1-8 8" fill="none" stroke="url(#g)" stroke-width="3"/><rect x="29" y="38" width="6" height="8" fill="url(#g)"/><rect x="22" y="46" width="20" height="5" rx="1" fill="url(#g)"/></svg>',
	);

/**
 * Steam drops toasts while a fullscreen window sits on the main monitor: its toast manager asks `Window.DefaultMonitorHasFullscreenWindow()`
 * and, when true, calls `NotificationStore.ClearAllToastNotifications()` (the queue is emptied before anything is drawn; the unlock SOUND is
 * ours, so it still played). The "Fullscreen Notifications Fix" plugin removes that call for good and re-measures the screen on every focus
 * change; the user reports that it can pull a game out of fullscreen. Here the same two things happen only around OUR toast: the clear is
 * ignored for the few seconds the toast lives, and the usable area is set to the full monitor once so the toast is not placed in the
 * taskbar gap. Only borderless fullscreen can show a toast over a game (exclusive fullscreen owns the screen); that cannot be fixed here.
 */
function allowToastOverFullscreen(ms: number) {
	const g = globalThis as any;
	try {
		const store = g.NotificationStore;
		if (store?.ClearAllToastNotifications && !store.__gpeClearPatched) {
			const orig = store.ClearAllToastNotifications;
			store.ClearAllToastNotifications = function (this: unknown, ...a: unknown[]) {
				if (Date.now() < (store.__gpeHoldUntil ?? 0)) return; // an instance of this plugin that was reloaded keeps working: the deadline lives on the store
				return orig.apply(this, a);
			};
			store.__gpeClearPatched = true;
		}
		if (store) store.__gpeHoldUntil = Date.now() + ms;
		void (async () => {
			if (!(await g.SteamClient?.Window?.DefaultMonitorHasFullscreenWindow?.())) return;
			await g.FocusedAppWindowStore?.QueryDefaultMonitorDimensions?.();
			const m = g.FocusedAppWindowStore?.m_defaultMonitor;
			if (m?.m_full) m.m_usable = m.m_full;
		})().catch(() => undefined);
	} catch (e) {
		console.warn('[GamePageEnhancer] could not prepare the toast for a fullscreen game: ' + String(e));
	}
}

function show(title: string, body: string, subtext: string | undefined, iconUrl: string | undefined, plan = getSoundPlan()) {
	const toaster = getToaster();
	if (!toaster) {
		console.warn('[GamePageEnhancer] no toaster available for the achievement notification');
		return;
	}
	allowToastOverFullscreen(7000 + 1500);
	toaster.toast({
		title,
		body,
		subtext,
		logo: iconUrl ? createElement('img', { src: iconUrl, alt: '', style: { width: '100%', height: '100%', borderRadius: 3, objectFit: 'cover', display: 'block' } }) : undefined,
		duration: 7000,
		sound: plan.steam ? undefined : 0, // Steam plays `sound` whenever it is non-zero (its playSound flag is never forwarded)
		showNewIndicator: false,
	});
	if (plan.path) void playFile(plan.path);
}

function toastFor(a: Achievement) {
	const rare = isRare(a);
	const sub = rare && a.percent !== undefined ? `Rare · ${fmtPercent(a.percent)} of players` : a.desc || (a.percent !== undefined ? `${fmtPercent(a.percent)} of players have this` : undefined);
	show('Achievement Unlocked', a.name, sub, a.icon, getTierPlan(rarityTier(a)));
}

/** A sample toast for the settings page's "Test" button. */
export function showTestAchievementToast() {
	show('Achievement Unlocked', 'Scrap Lord', 'Rare · 3.2% of players', TEST_ICON);
}

async function announce(shortcut: number, resolved: number, fresh: Array<{ id: string; time?: number }>) {
	clearAchievementCache();
	const data = await getAchievements(resolved, shortcut);
	const byId = new Map((data.list ?? []).map((a) => [a.id.toLowerCase(), a] as const));
	const items = fresh
		.slice()
		.sort((x, y) => (x.time ?? 0) - (y.time ?? 0))
		.map((f) => byId.get(f.id.toLowerCase()) ?? ({ id: f.id, name: f.id, earned: true } as Achievement));
	items.slice(0, MAX_TOASTS).forEach(toastFor);
	if (items.length > MAX_TOASTS) show('Achievements Unlocked', `${items.length - MAX_TOASTS} more`, undefined, undefined);
	refreshAchievementsSection();
}

const warmed = new Set<string>();
const keep: HTMLImageElement[] = []; // keeps the requests alive until they finish

/** Downloads the (coloured) icons of a game's still-locked achievements so the first toast shows its image at once. */
async function prefetchIcons(shortcut: number, resolved: number) {
	try {
		const data = await getAchievements(resolved, shortcut);
		for (const a of data.list ?? []) {
			if (a.earned || !a.icon || warmed.has(a.icon)) continue;
			warmed.add(a.icon);
			const img = new Image();
			img.src = a.icon;
			keep.push(img);
		}
	} catch (e) {
		console.warn('[GamePageEnhancer] could not prefetch achievement icons: ' + String(e));
	}
}

const running = new Map<number, { stopped: boolean }>();

/** Unlock times in a save are seconds since 1970 (some emulators write milliseconds). */
const unlockSeconds = (t?: number) => (t ? (t > 1e12 ? Math.floor(t / 1000) : t) : 0);

async function watch(shortcut: number, resolved: number, token: { stopped: boolean }) {
	const id3 = (await resolveSteamId3()) ?? '';
	const startedAt = Math.floor(Date.now() / 1000);
	let known: Set<string> | null = null; // lower-cased ids already unlocked (baseline = the state when the game started)
	let noSaveAtStart = false;
	// An unlock dated BEFORE this session is not news, whatever shows it now: a save that first appears (or is rewritten, or is read half-written)
	// while the game runs can list everything earned in earlier sessions at once, and that must not play the sound or raise toasts.
	// (Some emulators stamp LOCAL time as if it were UTC: up to 14 h early, so anything younger than that counts as this session.)
	const isOld = (t?: number) => !!t && unlockSeconds(t) < startedAt - 90 - 15 * 3600;
	while (!token.stopped) {
		let delay = POLL_MS;
		try {
			const d = asJson<Digest>(await backend.get_achievement_digest(resolved, shortcut, id3));
			if (token.stopped) return;
			if (d.ok && d.found) {
				const ids = d.ids ?? [];
				if (known === null) {
					known = new Set(ids.map((i) => i.id.toLowerCase()));
					void prefetchIcons(shortcut, resolved);
				} else {
					let fresh = ids.filter((i) => !known!.has(i.id.toLowerCase()));
					const stale = fresh.filter((i) => isOld(i.time));
					// the save only appeared while the game ran and holds several entries without dates: they are the old ones, not a burst of new unlocks
					const burst = noSaveAtStart && fresh.length > 1 && fresh.every((i) => !i.time);
					// a save that did not exist when the game started and shows up with exactly ONE entry is the first unlock being written: always news
					if (noSaveAtStart && fresh.length === 1) fresh.forEach((i) => (i.time = undefined));
					if (stale.length || burst) {
						console.log('[GamePageEnhancer] achievement watch: ' + (burst ? fresh.length + ' undated entries appeared at once' : stale.length + ' entries older than this session') + ' taken as already unlocked (no sound, no toast)');
						fresh.forEach((i) => (burst || isOld(i.time)) && known!.add(i.id.toLowerCase()));
						fresh = burst ? [] : fresh.filter((i) => !isOld(i.time));
					}
					noSaveAtStart = false;
					if (fresh.length) {
						fresh.forEach((i) => known!.add(i.id.toLowerCase()));
						console.log('[GamePageEnhancer] achievement watch: announcing ' + fresh.map((i) => i.id).join(', '));
						await announce(shortcut, resolved, fresh);
					}
				}
			} else if (d.ok) {
				if (known === null) {
					void prefetchIcons(shortcut, resolved);
					noSaveAtStart = true;
				}
				known ??= new Set(); // no save yet: the first unlock creates it (the entries that show up with it are checked against the session start above)
				delay = SEARCH_MS;
			}
		} catch (e) {
			console.warn('[GamePageEnhancer] achievement watch failed: ' + String(e));
			delay = SEARCH_MS;
		}
		await sleep(delay);
	}
}

function onLifetime(n: { unAppID: number; bRunning: boolean }) {
	const shortcut = shortcutOfLaunch(n.unAppID) || n.unAppID;
	const prev = running.get(shortcut);
	if (!n.bRunning) {
		if (prev) prev.stopped = true;
		running.delete(shortcut);
		return;
	}
	if (prev || !getAchNotifyEnabled() || !isShortcutApp(shortcut) || isExcluded(shortcut)) return;
	const resolved = getOverride(shortcut);
	if (!resolved) return;
	const token = { stopped: false };
	running.set(shortcut, token);
	void watch(shortcut, resolved, token);
}

export function startAchievementNotifications() {
	const g = globalThis as any;
	g.__gpeToastTest = showTestAchievementToast; // debug: a sample toast
	try {
		g.__gpeAchStop?.(); // a hot reload of this plugin: stop the previous instance's watchers first
		g.__gpeSoundUnpatch?.();
	} catch {
		/* nothing to stop */
	}
	try {
		g.__gpeSoundUnpatch = patchSteamNotificationSounds();
	} catch (e) {
		console.warn('[GamePageEnhancer] could not patch Steam notification sounds: ' + String(e));
	}
	try {
		const reg = g.SteamClient?.GameSessions?.RegisterForAppLifetimeNotifications?.(onLifetime);
		g.__gpeAchStop = () => {
			reg?.unregister?.();
			running.forEach((t) => (t.stopped = true));
			running.clear();
		};
	} catch (e) {
		console.warn('[GamePageEnhancer] could not watch game start / stop: ' + String(e));
	}
}

// debugging aid (CDP): `__gpeAchWatch(shortcutAppid)` starts watching as if that game had just started (no need to launch it)
(globalThis as any).__gpeAchWatch = (shortcut: number) => onLifetime({ unAppID: shortcut, bRunning: true });
(globalThis as any).__gpeAchTest = showTestAchievementToast;
