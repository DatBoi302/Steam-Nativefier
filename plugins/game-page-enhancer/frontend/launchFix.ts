import { createElement } from 'react';
import { asJson } from './bridge';
import { getRow, scanGame } from './emulators';
import { allowToastOverFullscreen, OWN_TOAST_KEY } from './fullscreenToasts';
import { getOverride, isShortcutApp, shortcutOfLaunch } from './matchStore';

/**
 * Background launch fix for gbe_fork games that quit right after starting (backend: launcher.lua).
 *
 * Steam starts a non-Steam shortcut with SteamAppId = the shortcut's own id; gbe_fork hands that to the game, and games that check their AppID
 * quit (A Tale of Silent Depths). Nothing can be detected before a launch, so it is fixed when it shows: a gbe_fork game that Steam started
 * and that ended within QUICK_MS is pointed at gpe_launch.exe (beside the game's exe), which starts the game with its real AppID. One quiet
 * toast says to start it again. If the next start ends just as fast, the fix did not help and is undone by itself (the shortcut points at the
 * game again); the game is not tried again. No settings, nothing to click.
 */

const QUICK_MS = 60_000;
const TRIED = 'gpe-launchfix-tried'; // { [shortcut]: 'applied' | 'undone' }
const NAME = 'gpe_launch.exe';

type Fixed = { exe: string; dir: string; appid: number; at: number; wrapped?: boolean };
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

/** The game's own exe for a shortcut that may point at our launcher (version, display); `exe` unchanged otherwise. */
export function realShortcutExe(appid: number, exe?: string): string {
	if (!isLauncherExe(exe)) return unq(exe);
	const f = fixed[String(appid >>> 0)];
	return f?.exe ? f.exe.replace(/\//g, '\\') : unq(exe);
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
		body: 'Closed right after starting. Fixed in the background: start it again.',
		logo: createElement('div', { style: { width: '100%', height: '100%', display: 'grid', placeItems: 'center', fontSize: 22 } }, '↻'),
		duration: 9000,
		showNewIndicator: false,
		[OWN_TOAST_KEY]: true,
	});
}

async function apply(shortcut: number) {
	const real = getOverride(shortcut);
	const d = (globalThis as any).appDetailsStore?.GetAppDetails?.(shortcut);
	const exe = unq(d?.strShortcutExe);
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

async function undo(shortcut: number) {
	const r = asJson<{ ok: boolean; exe?: string }>(await backend.launch_fix_undo(shortcut));
	if (r.ok && r.exe) sc()?.Apps?.SetShortcutExe?.(shortcut, `"${r.exe.replace(/\//g, '\\')}"`);
	setTried(shortcut, 'undone');
	await refresh();
	note(`undone ${shortcut}: it still closed at once`);
}

function onLifetime(n: { unAppID: number; bRunning: boolean }) {
	const shortcut = shortcutOfLaunch(n.unAppID) || n.unAppID;
	if (!isShortcutApp(shortcut)) return;
	if (n.bRunning) {
		starts.set(shortcut, Date.now());
		return;
	}
	const t0 = starts.get(shortcut);
	starts.delete(shortcut);
	if (!t0 || Date.now() - t0 > QUICK_MS) return;
	const exe = (globalThis as any).appDetailsStore?.GetAppDetails?.(shortcut)?.strShortcutExe;
	const state = tried()[shortcut];
	if (isLauncherExe(exe)) {
		if (state === 'applied') void undo(shortcut);
		return;
	}
	if (!state) void apply(shortcut).catch((e) => note('apply threw: ' + String(e)));
}

export function startLaunchFix() {
	const g = globalThis as any;
	try {
		g.__gpeLaunchFixStop?.();
	} catch {
		/* nothing to stop */
	}
	void refresh();
	try {
		const reg = sc()?.GameSessions?.RegisterForAppLifetimeNotifications?.(onLifetime);
		g.__gpeLaunchFixStop = () => reg?.unregister?.();
	} catch (e) {
		console.warn('[GamePageEnhancer] launch fix: could not watch game start / stop: ' + String(e));
	}
}

// debugging aid (CDP): `__gpeLaunchFix.state()`, `.log()`, `await .apply(shortcut)` / `.undo(shortcut)` by hand, `.forget(shortcut)` (may be tried again)
(globalThis as any).__gpeLaunchFix = {
	state: () => ({ fixed, tried: tried(), running: [...starts.keys()] }),
	log: () => log.slice(),
	apply,
	undo,
	forget: (id: number) => {
		const t = tried();
		delete t[id];
		localStorage.setItem(TRIED, JSON.stringify(t));
	},
};
