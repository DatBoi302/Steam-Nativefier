import { achGame, getAchievements, isShortcutApp } from './matchStore';
import { registered } from './steamParts';
import { seededAchievements, seedNativeAchievements } from './nativeAchievements';
import { getAchievementsEnabled } from './prefs';
import { registerSteamPart } from './steamParts';

/**
 * Steam's overlay (Shift+Tab) Achievements and Game Overview for non-Steam games that have achievements.
 *
 * The overlay's own code keeps shortcuts out in three places:
 *  1. the toolbar entries `Achievements` / `GameOverview` have `buttonVisible: app => !app.BIsShortcut()`;
 *  2. the Achievements window draws only when `appDetailsStore.GetAchievements(appid).nTotal > 0` (always 0 for a shortcut);
 *  3. the Game Overview window returns null for a shortcut (opened by the served-code patch in backend/main.lua, which asks
 *     `window.__gpeOverlayOverview(appid)`).
 * The lists inside come from the same cache nativeAchievements.ts fills, so a starting game only needs seeding. Every hook is
 * a pass-through for anything that is not a seeded shortcut, and is undone on unload. When Steam changes any of these, that
 * part simply stays hidden. Research: Steam Cartridges `surfaces/overlay-achievements` (MIT).
 */

const g = globalThis as any;
const running = new Set<number>();
const preparing = new Set<number>();
/** Achievements that could not be loaded: the toolbar asks at every draw, so not again for a while. */
const failed = new Map<number, number>();
const RETRY = 5 * 60_000;
const undo: Array<() => void> = [];
const state = { toolbar: false, details: false };
let timer: ReturnType<typeof setTimeout> | undefined;
/** how often Steam reached our hooks (0 = the overlay never asked), and the last events */
const calls = { toolbar: 0, details: 0 };
const log: string[] = [];
const note = (s: string) => {
	log.push(new Date().toISOString().slice(11, 23) + ' ' + s);
	if (log.length > 50) log.shift();
};

const allowed = (appid: number) => getAchievementsEnabled() && achGame(appid) !== undefined;
const shown = (appid: number) => (isShortcutApp(appid) && allowed(appid) ? seededAchievements(appid) : null);

/** Fills Steam's cache for a shortcut that is starting (its page may never have been opened). */
async function prepare(appid: number) {
	if (!isShortcutApp(appid) || preparing.has(appid) || !allowed(appid)) return;
	const real = achGame(appid);
	if (real === undefined) return;
	preparing.add(appid);
	try {
		const data = await getAchievements(real, appid);
		const ok = !!data?.list?.length && seedNativeAchievements(appid, data, real);
		if (ok) failed.delete(appid);
		else failed.set(appid, Date.now());
		note(`prepare ${appid}: ${data?.list?.length ?? 0} achievements, seeded ${ok}`);
	} catch (e) {
		failed.set(appid, Date.now());
		console.warn('[GamePageEnhancer] overlay achievements: ' + String(e));
	} finally {
		preparing.delete(appid);
	}
}

const isResolver = (v: any): boolean =>
	typeof v === 'function' &&
	v.length === 1 &&
	// checked by shape BEFORE calling: arbitrary functions of Steam's must not be run
	/^function [\w$]+\([\w$]+\)\{(?:const|let|var) [\w$]+=[\w$]+\[[\w$]+\];return typeof [\w$]+=="function"\?/.test(Function.prototype.toString.call(v)) &&
	v('Achievements')?.tooltipToken === '#AppOverlay_Toolbar_Achievements';

function hook(target: any, name: string, make: (original: any) => any) {
	const had = Object.prototype.hasOwnProperty.call(target, name);
	const original = target[name];
	const ours = make(original);
	target[name] = ours;
	undo.push(() => {
		if (target[name] !== ours) return; // someone wrapped on top of us: leave theirs
		if (had) target[name] = original;
		else delete target[name];
	});
}

/** The shortcut a toolbar callback is asked about, when it is one we have achievements for. */
function ours(app: any): boolean {
	try {
		if (!app?.BIsShortcut?.()) return false;
		const appid = Number(app.appid);
		calls.toolbar++;
		const have = !!shown(appid);
		note(`toolbar asked ${appid}: ${have ? 'show' : 'not seeded'}`);
		if (have) return true;
		if (Date.now() - (failed.get(appid) ?? 0) > RETRY) void prepare(appid);
		return false;
	} catch {
		return false;
	}
}

function hookToolbar(): boolean {
	if (state.toolbar) return true;
	let resolve: any;
	try {
		resolve = g.MILLENNIUM_API?.findModuleExport?.((v: any) => {
			try {
				return isResolver(v);
			} catch {
				return false;
			}
		});
	} catch {
		return false;
	}
	const achievements = resolve?.('Achievements');
	const overview = resolve?.('GameOverview');
	if (typeof achievements?.buttonVisible !== 'function') return false;
	hook(achievements, 'buttonVisible', (orig) => (app: any, details: any) => orig(app, details) || ours(app));
	if (typeof achievements.buttonDisabled === 'function') hook(achievements, 'buttonDisabled', (orig) => (app: any, details: any) => (ours(app) ? false : orig(app, details)));
	if (typeof overview?.buttonVisible === 'function') hook(overview, 'buttonVisible', (orig) => (app: any, details: any) => orig(app, details) || ours(app));
	state.toolbar = true;
	return true;
}

const summaries = new Map<number, { key: string; value: unknown }>();

function hookDetails(): boolean {
	if (state.details) return true;
	const store = g.appDetailsStore;
	if (typeof store?.GetAchievements !== 'function') return false;
	hook(
		store,
		'GetAchievements',
		(orig) =>
			function (this: any, appid: number) {
				// only while the game runs (= the overlay can be open): the library pages keep reading what they read before
				const have = running.has(appid) ? shown(appid) : null;
				if (!have) return orig.call(this, appid);
				calls.details++;
				const key = `${have.done}/${have.total}`;
				let s = summaries.get(appid);
				if (!s || s.key !== key) summaries.set(appid, (s = { key, value: { nTotal: have.total, nAchieved: have.done, vecHighlight: [], vecUnachieved: [], vecAchievedHidden: [] } }));
				return s.value;
			},
	);
	state.details = true;
	return true;
}

export function stopOverlayAchievements() {
	clearTimeout(timer);
	while (undo.length) undo.pop()!();
	state.toolbar = state.details = false;
	delete g.__gpeOverlayOverview;
}

export function startOverlayAchievements() {
	g.__gpeOverlayStop?.(); // hooks of an earlier load of this plugin
	g.__gpeOverlayStop = stopOverlayAchievements;
	// Steam loads the overlay's code with a game, and looking through all of its modules takes 20 to 50 ms: only while a shortcut runs, fewer and fewer times
	const look = (n = 0): void => {
		clearTimeout(timer);
		if ((hookDetails() && running.size && hookToolbar()) || !running.size || n > 7) return;
		timer = setTimeout(() => look(n + 1), 3000 * 2 ** n);
	};
	g.__gpeOverlayOverview = (appid: number) => !!shown(Number(appid));
	try {
		const reg = registered('overlay achievements: game starts and stops', g.SteamClient?.GameSessions, 'RegisterForAppLifetimeNotifications', (n: { unAppID: number; bRunning: boolean }) => {
			if (!isShortcutApp(n.unAppID)) return;
			note(`${n.unAppID} ${n.bRunning ? 'started' : 'stopped'}`);
			if (n.bRunning) {
				running.add(n.unAppID);
				void prepare(n.unAppID);
				look();
			} else running.delete(n.unAppID);
		});
		undo.push(() => reg?.unregister?.());
		for (const app of g.SteamUIStore?.RunningApps ?? []) {
			if (!isShortcutApp(app.appid)) continue;
			running.add(app.appid);
			void prepare(app.appid);
		}
	} catch (e) {
		console.warn('[GamePageEnhancer] overlay achievements: could not watch games starting: ' + String(e));
	}
	look();
}

// debugging aid (CDP): `__gpeOverlay.status()`, `await __gpeOverlay.pretendRunning(appid)` (as if that shortcut had started; `.stopped(appid)` undoes it)
g.__gpeOverlay = {
	status: () => ({ ...state, running: [...running], calls: { ...calls } }),
	log: () => log.slice(),
	pretendRunning: async (appid: number) => {
		running.add(appid);
		await prepare(appid);
		return shown(appid);
	},
	stopped: (appid: number) => running.delete(appid),
};

registerSteamPart('overlay achievements view', 'achievements in the in-game overlay', () => (globalThis as any).MILLENNIUM_API?.findModuleExport?.((e: any) => { try { return isResolver(e); } catch { return false; } }) ?? null, 'the overlay keeps Steam\'s own view (no list for non-Steam games)');
