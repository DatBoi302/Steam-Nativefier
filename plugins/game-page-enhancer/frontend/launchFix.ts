import { asJson } from './bridge';
import { breaks } from './diag/breaks';
import { getRow, OWN_FAMILY, scanGame } from './emulators';
import { getOverride, isShortcutApp, onMatchesChanged, shortcutOfLaunch } from './matchStore';
import { onAppPage } from './pageWatcher';
import { isStubExe, storeOrigin } from './storeOrigin';

/**
 * Background launch fix for gbe_fork games that quit right after starting (backend: launcher.lua).
 *
 * Steam starts a non-Steam shortcut with SteamAppId = the shortcut's own id; gbe_fork hands that to the game, and games that check their AppID
 * quit (A Tale of Silent Depths). Nothing can be detected before a launch, so it is fixed when it shows: a gbe_fork game that Steam started
 * and that ended within QUICK_MS can be pointed at gpe_launch.exe (beside the game's exe), which starts the game with its real AppID. A player
 * closing the game within a minute looks the same, so a window asks first (launchAsk.tsx): "Fix It", or "I Closed It", which is remembered. Closed
 * without an answer it asks again next time. A game that ran longer than that without the launcher is never asked about. One session past QUICK_MS through the
 * launcher keeps the fix for good; two quick exits IN A ROW through it mean it did not help, and it is undone by itself (the shortcut points at
 * the game again); the game is not tried again. Page Settings > Steam Emulator shows the fix and turns it on and off by hand; that choice stays.
 */

const QUICK_MS = 60_000;
const TRIED = 'gpe-launchfix-tried'; // { [shortcut]: 'applied' | 'applied-quick' | 'kept' | 'undone' | 'failed' | 'fine' (ran without it) | 'off' (by the user) | 'mine' (the player closed it) }
const NAME = 'gpe_launch.exe';
const NAME_AS_EXE = '\\' + NAME;

type Fixed = { exe: string; dir: string; game_dir?: string; appid: number; at: number; wrapped?: boolean; gone?: boolean };
let fixed: Record<string, Fixed> = {};
const starts = new Map<number, number>();
const watchers = new Set<() => void>();
export const onLaunchFix = (f: () => void): (() => void) => (watchers.add(f), () => void watchers.delete(f));
const hasOwn = (row?: ReturnType<typeof getRow>): boolean => !!row?.installs?.some((i) => i.family === OWN_FAMILY && (i.live || !i.shadowed));

/** 'fix' answers with what went wrong, '' when it is done; 'mine' = the player closed it: not asked again. */
export type FixAnswer = (a: 'fix' | 'mine') => Promise<string>;
let ask: ((title: string, answer: FixAnswer) => void) | undefined;
let dropAsk = (): void => undefined;
export const setLaunchAsk = (f: typeof ask, drop: () => void): void => void ((ask = f), (dropAsk = drop));

export const hasLaunchFix = (shortcut: number): boolean => !!fixed[String(shortcut >>> 0)];
/** Can the launcher do anything for this game: it carries a Steam emulator that reads the AppID Steam sets, and its Steam page is known. */
export const canLaunchFix = async (shortcut: number): Promise<boolean> => hasLaunchFix(shortcut) || (!!getOverride(shortcut) && hasOwn(getRow(shortcut) ?? (await scanGame(shortcut))));

/** What a finished session means. `via`: it ran through the launcher; `own`: the game carries the emulator the fix is for. */
export function fixStep(state: string | undefined, quick: boolean, via: boolean, own: boolean): '' | 'apply' | 'fine' | 'kept' | 'applied-quick' | 'undo' {
	if (via) {
		if (!quick) return state === 'applied' || state === 'applied-quick' ? 'kept' : '';
		return state === 'applied' ? 'applied-quick' : state === 'applied-quick' ? 'undo' : '';
	}
	if (state && !breaks.launchfix) return '';
	return quick ? 'apply' : own ? 'fine' : '';
}
const log: string[] = [];
const note = (s: string) => {
	log.push(new Date().toISOString().slice(11, 19) + ' ' + s);
	if (log.length > 50) log.shift();
};

const sc = () => (globalThis as any).SteamClient;
const unq = (s?: string) => (s ?? '').trim().replace(/^"|"$/g, '');
const tried = (): Record<string, string> => {
	try {
		return JSON.parse(localStorage.getItem(TRIED) ?? '{}') ?? {};
	} catch {
		return {};
	}
};
const setTried = (id: number, v: string) => localStorage.setItem(TRIED, JSON.stringify({ ...tried(), [id]: v }));

export const isLauncherExe = (exe?: string) => unq(exe).replace(/\//g, '\\').toLowerCase().endsWith('\\' + NAME);

/**
 * The game's own exe for a shortcut that may point at our launcher (version, display). A shortcut that starts the game through another
 * program (conhost, explorer, a store launcher: storeOrigin.ts) gives the game's exe when the store's records name it, else '' -- never
 * conhost.exe as "the game". `exe` unchanged otherwise.
 */
export function realShortcutExe(appid: number, exe?: string): string {
	if (isStubExe(exe)) return storeOrigin(appid)?.exe ?? '';
	if (!isLauncherExe(exe)) return unq(exe);
	const f = fixed[String(appid >>> 0)];
	return f?.exe ? f.exe.replace(/\//g, '\\') : unq(exe);
}

/** The shortcut's exe as Steam has it. appDetailsStore only knows it for games whose page was opened: otherwise ask Steam for the details first. */
async function shortcutExe(id: number): Promise<string> {
	const store = (globalThis as any).appDetailsStore;
	const now = () => unq(store?.GetAppDetails?.(id)?.strShortcutExe);
	if (now() || !store?.RegisterForAppData) return now();
	let reg: any;
	try {
		reg = store.RegisterForAppData(id, () => {});
		for (let i = 0; i < 20 && !now(); i++) await new Promise((r) => setTimeout(r, 150));
	} catch {
		/* fall through with what is known */
	} finally {
		try {
			reg?.unregister?.();
		} catch {
			/* already gone */
		}
	}
	return now();
}

async function refresh() {
	try {
		const r = asJson<{ ok: boolean; games?: Record<string, Fixed> }>(await backend.launch_fix_list());
		fixed = r.games ?? {};
		watchers.forEach((f) => f());
	} catch {
		/* keep what we had */
	}
}

/** `byHand`: the user turned it on; it then stays until they turn it off. Answers with what went wrong. */
async function apply(shortcut: number, byHand = false): Promise<string> {
	const real = getOverride(shortcut);
	const exe = await shortcutExe(shortcut);
	const row = getRow(shortcut) ?? (await scanGame(shortcut));
	if (!real || !exe || !row || !hasOwn(row)) return 'This game cannot use it.';
	const r = asJson<{ ok: boolean; launcher?: string; moved?: boolean; error?: string }>(await backend.launch_fix_apply(real, shortcut, exe, row.dir));
	if (!r.ok || !r.launcher) {
		note(`apply ${shortcut} failed: ${r.error ?? '?'}`);
		if (!byHand) setTried(shortcut, 'failed');
		return /saves/.test(r.error ?? '') ? 'Its saves could not be copied, so nothing was changed.' : 'That did not work. Nothing was changed.';
	}
	sc()?.Apps?.SetShortcutExe?.(shortcut, `"${r.launcher.replace(/\//g, '\\')}"`);
	setTried(shortcut, byHand ? 'kept' : 'applied');
	await refresh();
	note(`applied ${shortcut} (${real})${r.moved ? ', saves copied' : ''}`);
	return '';
}

/** The launcher carries the AppID it was made with, and that wins over the emulator's own file: a corrected match rewrites it. */
async function followMatch() {
	await refresh();
	let changed = false;
	for (const [id, f] of Object.entries(fixed)) {
		const real = getOverride(Number(id));
		if (!f.wrapped || !real || real === f.appid) continue;
		const r = asJson<{ ok: boolean; error?: string }>(await backend.launch_fix_apply(real, Number(id), f.exe, f.game_dir ?? f.dir));
		note(`${id}: AppID ${f.appid} -> ${real}${r.ok ? '' : ` failed: ${r.error ?? '?'}`}`);
		changed = true;
	}
	if (changed) await refresh();
}

async function undo(shortcut: number, byHand = false): Promise<string> {
	const r = asJson<{ ok: boolean; exe?: string }>(await backend.launch_fix_undo(shortcut));
	if (!r.ok) {
		note(`${shortcut}: not undone, its saves could not be copied back. ${byHand ? 'Asked by the user' : 'Tried again after the next quick exit'}`);
		return 'Its saves could not be copied back, so the fix stays on.';
	}
	// (not when the shortcut was pointed at something else by hand meanwhile)
	if (r.exe && isLauncherExe((await shortcutExe(shortcut)) || NAME_AS_EXE)) sc()?.Apps?.SetShortcutExe?.(shortcut, `"${r.exe.replace(/\//g, '\\')}"`);
	setTried(shortcut, byHand ? 'off' : 'undone');
	await refresh();
	note(`undone ${shortcut}: ${byHand ? 'turned off by the user' : 'it still closed at once'}`);
	return '';
}

/** The launcher was deleted while the shortcut still points at it: the game could not start any more. Its page puts the shortcut back on the game. */
async function repair(shortcut: number): Promise<void> {
	if (!hasLaunchFix(shortcut)) return;
	await refresh();
	if (!fixed[String(shortcut >>> 0)]?.gone || breaks.launchgone) return;
	note(`${shortcut}: the launcher is gone from its folder`);
	await undo(shortcut, true);
}

const running = (shortcut: number): boolean => starts.has(shortcut) || ((globalThis as any).SteamUIStore?.RunningApps ?? []).some((a: any) => a.appid >>> 0 === shortcut >>> 0);
/** The switch on the game page. Answers with what went wrong, '' when it is done. Nothing moves while the game runs: it has its files open. */
export async function setLaunchFix(shortcut: number, on: boolean): Promise<string> {
	if (running(shortcut)) return 'Close the game first.';
	return on ? apply(shortcut, true) : undo(shortcut, true);
}

/** Asks before the first time. Only for a game it can do something for. */
async function offer(shortcut: number): Promise<void> {
	if (!getOverride(shortcut) || !(await shortcutExe(shortcut)) || !hasOwn(getRow(shortcut) ?? (await scanGame(shortcut)))) return;
	note(`${shortcut}: asked`);
	offerWith((globalThis as any).appStore?.GetAppOverviewByAppID?.(shortcut)?.display_name ?? 'This game', async (a) => {
		if (a === 'fix') return running(shortcut) ? 'Close the game first.' : apply(shortcut);
		setTried(shortcut, 'mine');
		note(`${shortcut}: the player closed it`);
		return '';
	});
}
/** Nothing is done until the window has its answer. */
export function offerWith(title: string, answer: FixAnswer): void {
	if (breaks.launchask) void answer('fix');
	else ask?.(title, answer);
}

async function onLifetime(n: { unAppID: number; bRunning: boolean }): Promise<void> {
	const shortcut = shortcutOfLaunch(n.unAppID) || n.unAppID;
	if (!isShortcutApp(shortcut)) return;
	if (n.bRunning) {
		starts.set(shortcut, Date.now());
		dropAsk();
		return;
	}
	const t0 = starts.get(shortcut);
	starts.delete(shortcut);
	if (!t0) return;
	const quick = Date.now() - t0 <= QUICK_MS;
	const state = tried()[shortcut];
	// a fixed game is known from the backend's list (always loaded); the exe needs the app details, which may not be loaded yet
	const viaLauncher = !!fixed[String(shortcut >>> 0)] || isLauncherExe(await shortcutExe(shortcut));
	// Nothing Steam reports tells "the player closed it" from "it quit by itself" (no exit code; an AppID-check quit exits cleanly too), so a
	// quick quit is never taken as proof on its own: one longer session through the launcher keeps the fix for good, and only two quick exits
	// IN A ROW through it undo it (a player closing a fixed game within a minute must not break it again for good).
	const step = fixStep(state, quick, viaLauncher, hasOwn(getRow(shortcut)));
	if (!step) return;
	if (step === 'apply') return void offer(shortcut).catch((e) => note('offer threw: ' + String(e)));
	if (step === 'undo') return void undo(shortcut).catch((e) => note('undo threw: ' + String(e)));
	setTried(shortcut, step);
	note(`${shortcut} ${step}: ${quick ? 'closed quickly' : `ran past ${QUICK_MS / 1000} s`}${viaLauncher ? ' through the launcher' : ' without the launcher'}`);
}

export function startLaunchFix() {
	const g = globalThis as any;
	try {
		g.__gpeLaunchFixStop?.();
	} catch {
		/* nothing to stop */
	}
	void followMatch().catch((e): void => note('match check threw: ' + String(e)));
	onAppPage((id) => void repair(id).catch((e): void => note('repair threw: ' + String(e))));
	onMatchesChanged(() => void followMatch().catch((e): void => note('match check threw: ' + String(e))));
	try {
		const reg = sc()?.GameSessions?.RegisterForAppLifetimeNotifications?.((n: { unAppID: number; bRunning: boolean }): void => void onLifetime(n).catch((e): void => note('lifetime threw: ' + String(e))));
		g.__gpeLaunchFixStop = () => reg?.unregister?.();
	} catch (e) {
		console.warn('[GamePageEnhancer] launch fix: could not watch game start / stop: ' + String(e));
	}
}

// debugging aid (CDP): `__gpeLaunchFix.state()`, `.log()`, `await .simulate(shortcut, seconds)`, `await .apply(shortcut)` / `.undo(shortcut)` by hand, `.forget(shortcut)` (may be tried again)
(globalThis as any).__gpeLaunchFix = {
	state: () => ({ fixed, tried: tried(), running: [...starts.keys()] }),
	log: () => log.slice(),
	/** run the stop handler as if `shortcut` had run for `seconds` (state machine test without starting the game; may apply / undo for real) */
	simulate: async (shortcut: number, seconds: number) => {
		starts.set(shortcut, Date.now() - seconds * 1000);
		await onLifetime({ unAppID: shortcut, bRunning: false });
		return tried()[shortcut];
	},
	/** the question for a made-up game; the answers go nowhere */
	ask: (title: string) => offerWith(title, async () => ''),
	apply,
	undo,
	refresh,
	repair,
	forget: (id: number) => {
		const t = tried();
		delete t[id];
		localStorage.setItem(TRIED, JSON.stringify(t));
	},
};
