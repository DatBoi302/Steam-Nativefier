import { createElement } from 'react';
import { asJson } from './bridge';
import { getRow, scanGame } from './emulators';
import { allowToastOverFullscreen, OWN_TOAST_KEY } from './fullscreenToasts';
import { getOverride, isShortcutApp, onMatchesChanged, shortcutOfLaunch } from './matchStore';
import { isStubExe, storeOrigin } from './storeOrigin';

/**
 * Background launch fix for gbe_fork games that quit right after starting (backend: launcher.lua).
 *
 * Steam starts a non-Steam shortcut with SteamAppId = the shortcut's own id; gbe_fork hands that to the game, and games that check their AppID
 * quit (A Tale of Silent Depths). Nothing can be detected before a launch, so it is fixed when it shows: a gbe_fork game that Steam started
 * and that ended within QUICK_MS is pointed at gpe_launch.exe (beside the game's exe), which starts the game with its real AppID. One quiet
 * toast says to start it again. A player closing the game within a minute looks the same and gets the fix too (harmless: the game still runs
 * through the launcher). One session past QUICK_MS through the launcher keeps the fix for good; two quick exits IN A ROW through it mean it
 * did not help, and it is undone by itself (the shortcut points at the game again); the game is not tried again. No settings, nothing to click.
 */

const QUICK_MS = 60_000;
const TRIED = 'gpe-launchfix-tried'; // { [shortcut]: 'applied' | 'applied-quick' | 'kept' | 'undone' | 'failed' }
const NAME = 'gpe_launch.exe';

type Fixed = { exe: string; dir: string; game_dir?: string; appid: number; at: number; wrapped?: boolean };
let fixed: Record<string, Fixed> = {};
const starts = new Map<number, number>();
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
	} catch {
		/* keep what we had */
	}
}

function toast(name: string) {
	const toaster = (globalThis as any).__TOASTER_INSTANCE;
	if (!toaster?.toast) return;
	allowToastOverFullscreen(9000);
	toaster.toast({
		title: name,
		body: 'Closed within a minute. If it quit by itself, that is fixed now: start it again.',
		logo: createElement('div', { style: { width: '100%', height: '100%', display: 'grid', placeItems: 'center', fontSize: 22 } }, '↻'),
		duration: 9000,
		showNewIndicator: false,
		[OWN_TOAST_KEY]: true,
	});
}

async function apply(shortcut: number) {
	const real = getOverride(shortcut);
	const exe = await shortcutExe(shortcut);
	const d = (globalThis as any).appDetailsStore?.GetAppDetails?.(shortcut);
	const row = getRow(shortcut) ?? (await scanGame(shortcut));
	if (!real || !exe || !row) return;
	const gbe = row.installs?.some((i) => i.family === 'gbe' && (i.live || !i.shadowed));
	if (!gbe) return;
	const r = asJson<{ ok: boolean; launcher?: string; moved?: boolean; error?: string }>(await backend.launch_fix_apply(real, shortcut, exe, row.dir));
	if (!r.ok || !r.launcher) {
		note(`apply ${shortcut} failed: ${r.error ?? '?'}`);
		setTried(shortcut, 'failed');
		return;
	}
	sc()?.Apps?.SetShortcutExe?.(shortcut, `"${r.launcher.replace(/\//g, '\\')}"`);
	setTried(shortcut, 'applied');
	await refresh();
	note(`applied ${shortcut} (${real})${r.moved ? ', saves copied' : ''}`);
	toast(d?.strDisplayName ?? (globalThis as any).appStore?.GetAppOverviewByAppID?.(shortcut)?.display_name ?? 'Game');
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

async function undo(shortcut: number) {
	const r = asJson<{ ok: boolean; exe?: string }>(await backend.launch_fix_undo(shortcut));
	if (r.ok && r.exe) sc()?.Apps?.SetShortcutExe?.(shortcut, `"${r.exe.replace(/\//g, '\\')}"`);
	setTried(shortcut, 'undone');
	await refresh();
	note(`undone ${shortcut}: it still closed at once`);
}

async function onLifetime(n: { unAppID: number; bRunning: boolean }) {
	const shortcut = shortcutOfLaunch(n.unAppID) || n.unAppID;
	if (!isShortcutApp(shortcut)) return;
	if (n.bRunning) {
		starts.set(shortcut, Date.now());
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
	if (viaLauncher) {
		if (!quick) {
			if (state === 'applied' || state === 'applied-quick') {
				setTried(shortcut, 'kept');
				note(`kept ${shortcut}: ran past ${QUICK_MS / 1000} s through the launcher`);
			}
		} else if (state === 'applied') {
			setTried(shortcut, 'applied-quick');
			note(`${shortcut} closed quickly through the launcher (1 of 2 before undo)`);
		} else if (state === 'applied-quick') void undo(shortcut);
		return;
	}
	if (quick && !state) void apply(shortcut).catch((e) => note('apply threw: ' + String(e)));
}

export function startLaunchFix() {
	const g = globalThis as any;
	try {
		g.__gpeLaunchFixStop?.();
	} catch {
		/* nothing to stop */
	}
	void followMatch().catch((e): void => note('match check threw: ' + String(e)));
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
	apply,
	undo,
	forget: (id: number) => {
		const t = tried();
		delete t[id];
		localStorage.setItem(TRIED, JSON.stringify(t));
	},
};
