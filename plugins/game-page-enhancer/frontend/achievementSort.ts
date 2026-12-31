import { asJson } from './bridge';
import { breaks } from './diag/breaks';
import { achGame, getAchievements, sourceOf, type AchievementData } from './matchStore';
import { getAchievementsEnabled } from './prefs';
import { resolveSteamId3 } from './steamUser';

/**
 * The library's "Sort by achievement percentage" for non-Steam games. Steam asks its own progress cache (two methods, one share per game); for a
 * shortcut it finds nothing there, shows 0 % and asks its servers about an app that does not exist. The two methods of that one object answer
 * for shortcuts from what our game pages show; Steam's cache and the file it is saved in are never written.
 *
 * Like Steam's: a game not read yet, or played since, is queued when the library asks for it, so nothing is read before somebody sorts.
 */

/** Unlocked, how many there are (0 = the game has none, -1 = not known), and when it was read (seconds). */
export type Share = [got: number, of: number, at: number];

const KEY = 'gpe-ach-share';
const SHORTCUT_MIN = 0x80000000;
const DAY = 86400;
const GAP_MS = 60;
const G = globalThis as any;
const now = (): number => Math.floor(Date.now() / 1000);

const known = new Map<number, Share>();
const queue = new Set<number>();
let working = false;
let off: (() => void) | undefined;

function load(): void {
	try {
		for (const [k, v] of Object.entries(JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {})) if (Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)) known.set(Number(k), v as Share);
	} catch {
		/* read again when asked for */
	}
}
const keep = (): void => localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(known)));

/** What a list says. Without the game's full list the number of achievements is unknown: "2 of 2" would sort as complete. */
export const shareOf = (d: AchievementData): Share => [d.list?.filter((a) => a.earned).length ?? 0, !d.ok || d.partial ? -1 : (d.list?.filter((a) => !a.archived || a.earned).length ?? 0), now()];

/** Percent for Steam's sort; undefined = not a game of ours to answer for. */
export const percent = (s: Share | undefined): number => (s && s[1] > 0 ? (100 * s[0]) / s[1] : 0);

async function read(appid: number): Promise<Share> {
	const real = achGame(appid);
	if (real === undefined) return [0, 0, now()];
	// not through getAchievements for a Steam list: it would keep hundreds of whole lists in memory
	return shareOf(sourceOf(appid) ? await getAchievements(real, appid) : asJson<AchievementData>(await backend.get_achievements(real, appid, (await resolveSteamId3()) ?? '', true)));
}

/** Everything that drew a percentage is drawn again: Steam's observers follow the holder of its map, so it gets an equal one (same map). */
function redraw(): void {
	const c = G.appAchievementProgressCache;
	const old = c?.m_achievementProgress;
	if (old) c.m_achievementProgress = Object.assign(Object.create(Object.getPrototypeOf(old)), old);
}

async function work(): Promise<void> {
	if (working) return;
	working = true;
	let news = 0;
	let drawn = Date.now();
	try {
		for (const appid of queue) {
			const was = known.get(appid);
			const s = await read(appid).catch((): Share => [was?.[0] ?? 0, was?.[1] ?? -1, now()]); // asked again tomorrow, or when it was played
			queue.delete(appid);
			known.set(appid, s);
			if (!was || was[0] !== s[0] || was[1] !== s[1]) news++;
			if (news && Date.now() - drawn > 4000) {
				[news, drawn] = [0, Date.now()];
				keep();
				redraw();
			}
			await new Promise((r) => setTimeout(r, GAP_MS));
		}
	} finally {
		working = false;
		keep();
		if (news) redraw();
	}
}

/** Our answer for a shortcut; reads it (later) when it is unknown, a day old, or the game was played since. */
function ask(appid: number): Share | undefined {
	const s = known.get(appid);
	const played = Number(G.appStore?.GetAppOverviewByAppID?.(appid)?.rt_last_time_played) || 0;
	if ((!s || s[2] < played || now() - s[2] > DAY) && !queue.has(appid)) {
		queue.add(appid);
		setTimeout((): void => void work(), 100);
	}
	return s;
}

/** A game page just showed this list: the library need not read it again. */
export function noteShare(appid: number, data: AchievementData): void {
	if (appid < SHORTCUT_MIN || !data.list?.length) return;
	const s = shareOf(data);
	const was = known.get(appid);
	known.set(appid, s);
	if (was && was[0] === s[0] && was[1] === s[1]) return;
	keep();
	redraw();
}

export function startAchievementSort(): void {
	const c = G.appAchievementProgressCache;
	const proto = c && Object.getPrototypeOf(c);
	if (typeof proto?.GetAchievementProgress !== 'function' || typeof proto.BGameHasAchievements !== 'function') return; // another Steam: its own sort stays
	load();
	const mine = (appid: number): boolean => appid >= SHORTCUT_MIN && !breaks.achsort && getAchievementsEnabled();
	c.GetAchievementProgress = function (this: any, appid: number): number {
		if (!mine(appid)) return proto.GetAchievementProgress.call(this, appid);
		void this.m_achievementProgress; // observed: `redraw` reaches whoever asked
		return percent(ask(appid));
	};
	c.BGameHasAchievements = function (this: any, appid: number): boolean {
		if (!mine(appid)) return proto.BGameHasAchievements.call(this, appid);
		void this.m_achievementProgress;
		return known.get(appid)?.[1] !== 0;
	};
	off = () => {
		delete c.GetAchievementProgress;
		delete c.BGameHasAchievements;
	};
}
export function stopAchievementSort(): void {
	off?.();
	off = undefined;
}

/** Run diagnostics: made-up games, asked the way the library asks. */
export function probeSort(): { bad: string[]; known: number; waiting: number } {
	const c = G.appAchievementProgressCache;
	const bad: string[] = [];
	const at = now();
	const cases: Array<[string, Share, number, boolean]> = [
		['3 of 4', [3, 4, at], 75, true],
		['all of them', [9, 9, at], 100, true],
		['none yet', [0, 12, at], 0, true],
		['a game without achievements', [0, 0, at], 0, false],
		['a game whose full list is unknown', [2, -1, at], 0, true],
	];
	const id = 4090000077;
	try {
		for (const [what, s, pct, has] of cases) {
			known.set(id, s);
			const [p, h] = [c.GetAchievementProgress(id), c.BGameHasAchievements(id)];
			if (p !== pct || h !== has) bad.push(`${what}: ${p} %, ${h ? 'has' : 'has no'} achievements`);
		}
	} finally {
		known.delete(id);
		queue.delete(id);
	}
	const map: Map<number, any> | undefined = c.m_achievementProgress?.mapCache;
	if (map?.has(id)) bad.push('a made-up game got into Steam’s own cache');
	const steam = [...(map?.values() ?? [])].slice(0, 20).filter((v) => G.appStore?.GetAppOverviewByAppID?.(v.appid));
	if (steam.some((v) => c.GetAchievementProgress(v.appid) !== v.percentage)) bad.push('a Steam game’s percentage is not Steam’s any more');
	return { bad, known: known.size, waiting: queue.size };
}
G.__gpeAchSort = { probe: probeSort, known, ask, queue };
