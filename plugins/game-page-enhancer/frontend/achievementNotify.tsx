import { createElement } from 'react';
import { asJson } from './bridge';
import { fmtPercent, isRare } from './achievementParts';
import { refreshAchievementsSection } from './libraryLinks';
import { clearAchievementCache, getAchievements, getOverride, isExcluded, isShortcutApp, type Achievement } from './matchStore';
import { getAchNotifyEnabled, getAchNotifySound } from './prefs';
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
const SEARCH_MS = 20_000;
const MAX_TOASTS = 3; // more unlocks than this at once get one summary toast

type Digest = { ok: boolean; found: boolean; ids?: Array<{ id: string; time?: number }> };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

type Toaster = { toast: (data: Record<string, unknown>) => unknown };
const getToaster = (): Toaster | undefined => (globalThis as any).__TOASTER_INSTANCE;

function show(title: string, body: string, subtext: string | undefined, iconUrl: string | undefined) {
	const toaster = getToaster();
	if (!toaster) {
		console.warn('[GamePageEnhancer] no toaster available for the achievement notification');
		return;
	}
	toaster.toast({
		title,
		body,
		subtext,
		logo: iconUrl ? createElement('img', { src: iconUrl, alt: '', style: { width: 64, height: 64, borderRadius: 3, objectFit: 'cover', display: 'block' } }) : undefined,
		duration: 7000,
		playSound: getAchNotifySound(),
		showNewIndicator: false,
	});
}

function toastFor(a: Achievement) {
	const rare = isRare(a);
	const sub = rare && a.percent !== undefined ? `Rare · ${fmtPercent(a.percent)} of players` : a.desc || (a.percent !== undefined ? `${fmtPercent(a.percent)} of players have this` : undefined);
	show('Achievement Unlocked', a.name, sub, a.icon);
}

/** A sample toast for the settings page's "Test" button. */
export function showTestAchievementToast() {
	show('Achievement Unlocked', 'Scrap Lord', 'Rare · 3.2% of players', undefined);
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

const running = new Map<number, { stopped: boolean }>();

async function watch(shortcut: number, resolved: number, token: { stopped: boolean }) {
	const id3 = (await resolveSteamId3()) ?? '';
	let known: Set<string> | null = null; // lower-cased ids already unlocked (baseline = the state when the game started)
	while (!token.stopped) {
		let delay = POLL_MS;
		try {
			const d = asJson<Digest>(await backend.get_achievement_digest(resolved, shortcut, id3));
			if (token.stopped) return;
			if (d.ok && d.found) {
				const ids = d.ids ?? [];
				if (known === null) {
					known = new Set(ids.map((i) => i.id.toLowerCase()));
				} else {
					const fresh = ids.filter((i) => !known!.has(i.id.toLowerCase()));
					if (fresh.length) {
						fresh.forEach((i) => known!.add(i.id.toLowerCase()));
						await announce(shortcut, resolved, fresh);
					}
				}
			} else if (d.ok) {
				known ??= new Set(); // no save yet: the first unlock creates it, and then everything in it is new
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
	const shortcut = n.unAppID;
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
	try {
		g.__gpeAchStop?.(); // a hot reload of this plugin: stop the previous instance's watchers first
	} catch {
		/* nothing to stop */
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
