import { breaks } from './diag/breaks';
import { redrawApps } from './appOverviewRefresh';
import { asJson } from './bridge';
import { registered } from './steamParts';
import { isShortcutApp, shortcutOfLaunch } from './matchStore';
import { originalName } from './renamer';

/**
 * Play time of non-Steam games, the way Steam shows it for its own: the numbers are written into the games' overviews
 * (`minutes_playtime_forever`, `minutes_playtime_last_two_weeks`, `rt_last_time_played`), so Steam's own Play time / Last played boxes, sorting
 * by play time and the hover cards all use them.
 *
 *  - Sessions come from Steam's own app lifetime events (launch / quit) with a heartbeat every minute while a game runs (a crash then costs at
 *    most a minute); the backend (`playtime.lua`) keeps them per shortcut appid, so renaming a game never breaks the link.
 *  - The overviews are filled by wrapping `collectionStore.OnAppOverviewChange` (Steam calls it whenever it rebuilds them) and once at start.
 *  - Steam counts some of them too (localconfig.vdf, seen 2026-12-31: 150 of 1400): the higher count is shown, unless the user typed one.
 *  - The hours the "Non-Steam Playtimes" plugin recorded are imported once (by game name; its file is only read, never changed); names that
 *    match no game are listed in the settings.
 */

type Sum = { f: number; w: number; l: number; /** typed by the user */ h?: boolean };
const G = globalThis as any;
const store = () => G.appStore;
const coll = () => G.collectionStore;

let sums: Record<string, Sum> = {};
const KEY_TRACK = 'gpe-pt-track';
const KEY_IMPORT = 'gpe-pt-import';

export const getPlaytimeTracking = (): boolean => localStorage.getItem(KEY_TRACK) !== 'false';
export const setPlaytimeTracking = (v: boolean) => localStorage.setItem(KEY_TRACK, String(v));

export type ImportResult = { at: number; imported: number; unmatched: string[]; error?: string };
export function lastImport(): ImportResult | null {
	try {
		return JSON.parse(localStorage.getItem(KEY_IMPORT) ?? 'null');
	} catch {
		return null;
	}
}

// ---- the overviews -------------------------------------------------------------------------------------------------------

function overviews(): any[] {
	const m = store()?.m_mapApps as Map<number, any> | undefined;
	return m ? [...m.values()].filter((ov) => ov && isShortcutApp(ov.appid)) : [];
}

/** Our record of a game wins every read of its play time (a theme or plugin that writes Steam's partial count back would show that instead). */
const OWNED: Array<[string, 'f' | 'w']> = [['minutes_playtime_forever', 'f'], ['minutes_playtime_last_two_weeks', 'w']];
function own(ov: any) {
	const done: WeakSet<object> = (G.__gpePtOwned2 ??= new WeakSet());
	if (done.has(ov)) return;
	done.add(ov);
	for (const [key, k] of OWNED) {
		const d = Object.getOwnPropertyDescriptor(ov, key);
		if (d && !d.configurable) {
			// games on screen: Steam makes the field a locked MobX value. Every write runs through its `enhancer`, so ours decides there
			const sym = Object.getOwnPropertySymbols(ov).find((s) => String(s).includes('mobx'));
			const box = sym && ov[sym]?.values_?.get?.(key);
			if (typeof box?.enhancer === 'function') {
				const orig = box.enhancer;
				box.enhancer = (v: unknown, ...rest: unknown[]) => orig(G.__gpePtSum?.(ov.appid)?.[k] ?? v, ...rest);
			}
			continue; // no such value: the plain assignment in fill() still applies
		}
		let raw = d?.value;
		Object.defineProperty(ov, key, {
			configurable: true,
			enumerable: true,
			get() {
				const theirs = d?.get ? d.get.call(this) : raw;
				return G.__gpePtSum?.(ov.appid)?.[k] ?? theirs; // through the global: a hot reload answers with the newest module's numbers
			},
			set(v) {
				if (d?.set) d.set.call(this, v);
				else raw = v;
			},
		});
	}
}

function fill(ov: any) {
	const s = sums[String(ov.appid)];
	if (!s) {
		// no hours of ours (counting off, or never played since): Steam's own last start still has to count in "Last played"
		ov.rt_last_time_played = lastPlayed(Number(ov.rt_last_time_played) || 0, ov);
		return;
	}
	own(ov);
	ov.minutes_playtime_forever = s.f;
	ov.minutes_playtime_last_two_weeks = s.w;
	ov.rt_last_time_played = lastPlayed(s.l, ov);
}

/**
 * The later of our last session and the start Steam noted on the entry (`rt_last_time_played_or_installed`, for a shortcut its LastPlayTime). A
 * session we could not follow (counting switched off, a launch reported under another id) must never push a game back in "Last played".
 */
export const lastPlayed = (ours: number, ov: any): number => Math.max(ours || 0, Number(ov?.rt_last_time_played_or_installed) || 0);

const drawn = new Map<number, string>();
const REDRAW_MAX = 40; // the shelf of recent games holds far fewer

/** Cards already on screen (Recent Games) do not watch these numbers: they kept "0 min" from before ours were loaded. Redraws the ones that changed. */
function redrawChanged(list: any[]) {
	const changed = list.filter((ov) => {
		const s = sums[String(ov.appid)];
		if (!s || running.has(ov.appid)) return false; // a running game changes every minute: redrawn when it quits
		const now = `${s.f}/${s.w}`;
		if (drawn.get(ov.appid) === now) return false;
		drawn.set(ov.appid, now);
		return true;
	});
	changed.sort((a, b) => (b.rt_last_time_played || 0) - (a.rt_last_time_played || 0));
	if (changed.length) redrawApps(changed.slice(0, REDRAW_MAX).map((ov) => ov.appid));
}

let failed = '';
let retries = 0;
/** For Run diagnostics: does the way we tell Steam suit a collection that fills itself by a filter? Any library can have one. */
export function probeTell(): string {
	const c = coll();
	if (typeof G.__gpePtOrig !== 'function' && typeof c?.OnAppOverviewChange !== 'function') return 'Steam has no such call any more';
	let got: unknown[] = [];
	const had = Object.prototype.hasOwnProperty.call(c, 'OnAppOverviewChange');
	const was = c.OnAppOverviewChange;
	try {
		c.OnAppOverviewChange = (...a: unknown[]): void => void (got = a);
		coll()?.OnAppOverviewChange?.([], ...(breaks.ptone ? [] : [[]]));
	} finally {
		if (had) c.OnAppOverviewChange = was;
		else delete c.OnAppOverviewChange;
	}
	return Array.isArray(got[1]) ? '' : 'the list of removed games is missing';
}

/** For Run diagnostics: why Steam still does not know our play times, or ''. */
export const pushFailed = (): string => failed;

/** Two lists, changed and removed: without the second one Steam fails at the first collection that fills itself by a filter ("t is not iterable"). Told again a little later when it fails. */
function tell(list: any[]): void {
	try {
		if (breaks.pttell) throw new Error('refused');
		coll()?.OnAppOverviewChange?.(list, ...(breaks.ptone ? [] : [[]]));
		failed = '';
		retries = 0;
	} catch (e) {
		failed = String(e);
		if (retries++ < 5) setTimeout((): void => push(), 4000 * retries);
		else console.warn('[GamePageEnhancer] could not refresh the play times: ' + failed);
	}
}

/** Writes the numbers into the overviews and tells Steam (list sort order, hover cards) they changed. */
function push(appid?: number) {
	const list = appid ? overviews().filter((o) => o.appid === appid) : overviews();
	for (const ov of list) fill(ov);
	if (list.length) {
		tell(list);
		redrawChanged(list);
	}
}

export async function refreshPlaytime(appid?: number) {
	try {
		const r = asJson<{ ok: boolean; apps?: Record<string, Sum> }>(await backend.pt_all());
		if (r.ok && r.apps && !Array.isArray(r.apps)) sums = r.apps;
	} catch {
		return;
	}
	push(appid);
}

/** Minutes of a game, for the Page Settings field. */
export const minutesOf = (appid: number): number => sums[String(appid)]?.f ?? 0;

/** Sets the total play time of a game (Page Settings). */
export async function setPlaytimeMinutes(appid: number, minutes: number): Promise<boolean> {
	try {
		const r = asJson<{ ok: boolean }>(await backend.pt_set(String(appid), minutes));
		if (r.ok) await refreshPlaytime(appid);
		return r.ok;
	} catch {
		return false;
	}
}

/** "2h 30m", "90m", "1.5h", "2:30" or a bare number of hours: minutes, or null when it is not a time. */
export function parseDuration(text: string): number | null {
	const t = text.trim().toLowerCase();
	if (!t) return null;
	let m = t.match(/^(\d+):(\d{1,2})$/);
	if (m) return Number(m[1]) * 60 + Number(m[2]);
	m = t.match(/^(?:(\d+(?:[.,]\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*m(?:in(?:ute)?s?)?)?$/);
	if (m && (m[1] || m[2])) return Math.round(Number((m[1] ?? '0').replace(',', '.')) * 60 + Number(m[2] ?? 0));
	m = t.match(/^(\d+(?:[.,]\d+)?)$/);
	return m ? Math.round(Number(m[1].replace(',', '.')) * 60) : null;
}

export const formatDuration = (minutes: number): string => (minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`);

// ---- sessions --------------------------------------------------------------------------------------------------------------

const running = new Map<number, { iid: string; timer: ReturnType<typeof setInterval> }>();

async function launch(appid: number) {
	if (!getPlaytimeTracking() || running.has(appid)) return;
	const iid = Math.random().toString(36).slice(2, 12);
	const timer = setInterval((): void => void beat(appid), 60_000);
	running.set(appid, { iid, timer });
	try {
		await backend.pt_event(String(appid), 'launch', iid);
	} catch {
		/* backend restarting: the next heartbeat opens the session */
	}
	await refreshPlaytime(appid);
}

async function beat(appid: number) {
	const run = running.get(appid);
	if (!run) return;
	try {
		await backend.pt_event(String(appid), 'heartbeat', run.iid);
	} catch {
		return;
	}
	await refreshPlaytime(appid);
}

async function quit(appid: number) {
	const run = running.get(appid);
	if (!run) return;
	clearInterval(run.timer);
	running.delete(appid);
	try {
		await backend.pt_event(String(appid), 'quit', run.iid);
	} catch {
		/* the heartbeat already holds nearly all of it */
	}
	await refreshPlaytime(appid);
}

// ---- import --------------------------------------------------------------------------------------------------------------

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** Reads the other plugin's hours (by game name) into ours. Safe to run again: it replaces what an earlier run added. */
export async function importOtherPlaytimes(): Promise<ImportResult> {
	const res: ImportResult = { at: Date.now(), imported: 0, unmatched: [] };
	try {
		const r = asJson<{ ok: boolean; names?: Record<string, number> }>(await backend.pt_other_names());
		if (!r.ok || !r.names) {
			res.error = 'The Non-Steam Playtimes file was not found.';
			return res;
		}
		const byName = new Map<string, number>();
		// two entries of one name: the one played last has the hours, the other is most often a leftover
		for (const ov of overviews().sort((a, b) => lastPlayed(0, a) - lastPlayed(0, b))) {
			for (const n of [ov.display_name, originalName(ov.appid)]) if (typeof n === 'string' && n.trim()) byName.set(norm(n), ov.appid);
		}
		// a renamed game stands there under its old and its new name: both are its hours, and one import replaces the one before
		const names = new Map<number, string[]>();
		for (const [name, sessions] of Object.entries(r.names)) {
			const appid = byName.get(norm(name));
			if (appid && sessions > 0) names.set(appid, [...(names.get(appid) ?? []), name]);
			else if (sessions > 0) res.unmatched.push(name);
		}
		for (const [appid, list] of names) {
			const done = asJson<{ ok: boolean }>(await backend.pt_import(String(appid), JSON.stringify(list)));
			if (done.ok) res.imported++;
			else res.unmatched.push(...list);
		}
		await refreshPlaytime();
	} catch (e) {
		res.error = 'The import did not work (is the plugin backend restarting?): ' + String(e);
	}
	try {
		localStorage.setItem(KEY_IMPORT, JSON.stringify(res));
	} catch {
		/* not kept */
	}
	return res;
}

// ---- start ---------------------------------------------------------------------------------------------------------------------

export function startPlaytime() {
	// the newest module instance answers the wrapper: a hot reload must not stack another layer on Steam's method
	G.__gpePtSum = (appid: number) => sums[String(appid)];
	G.__gpePtApply = (list: any[]) => {
		for (const ov of list ?? []) if (ov && isShortcutApp(ov.appid)) fill(ov);
	};
	const c = coll();
	if (c && !G.__gpePtOrig && typeof c.OnAppOverviewChange === 'function') {
		G.__gpePtOrig = c.OnAppOverviewChange;
		c.OnAppOverviewChange = function (this: unknown, list: any[], ...rest: unknown[]) {
			try {
				G.__gpePtApply?.(list);
			} catch {
				/* never in the way of Steam's own update */
			}
			return G.__gpePtOrig.call(this, list, ...rest);
		};
	}
	try {
		G.__gpePtReg?.unregister?.();
		G.__gpePtReg = registered('play time: game starts and stops', G.SteamClient?.GameSessions, 'RegisterForAppLifetimeNotifications', (e: { unAppID: number; bRunning: boolean }) => {
			// the last events Steam sent (debug: __gpeLifetime), to see under which id a game is reported
			(G.__gpeLifetime ??= []).push({ id: e.unAppID, running: e.bRunning, at: Date.now() });
			if (G.__gpeLifetime.length > 20) G.__gpeLifetime.shift();
			const id = shortcutOfLaunch(e.unAppID);
			if (!id) return;
			void (e.bRunning ? launch(id) : quit(id));
		});
	} catch (e) {
		console.warn('[GamePageEnhancer] could not follow game launches: ' + String(e));
	}
	void (async () => {
		await refreshPlaytime();
		// games already running (the plugin was reloaded mid-game)
		for (const a of (G.SteamUIStore?.RunningApps ?? []) as Array<{ appid: number }>) {
			const id = shortcutOfLaunch(a.appid);
			if (id) void launch(id);
		}
		if (!lastImport()) await importOtherPlaytimes();
	})();
}

/** The play time record of a non-Steam game (minutes in total / in the last two weeks, epoch of the last session), undefined when there is none. */
export const playtimeSummary = (appid: number): Sum | undefined => sums[String(appid)];

G.__gpePlaytime = { shortcutOfLaunch, sums: () => sums, refreshPlaytime, importOtherPlaytimes, parseDuration, running: () => [...running.keys()], setMinutes: setPlaytimeMinutes, simulate: (appid: number, kind: 'launch' | 'quit') => (kind === 'launch' ? launch(appid) : quit(appid)) };
