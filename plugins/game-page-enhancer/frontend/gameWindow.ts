import { asJson } from './bridge';
import { appidOf } from './launchGlobal';
import { gameFolder } from './importer';
import { readLaunch } from './launchOptions';
import { getGameMonitor } from './prefs';
import { gameInfoOf } from './saveLocation';
import { isHelperDir } from './storeOrigin';

/**
 * The window of a game, seen from outside (backend `winprobe.lua`): which monitors there are, which window has the focus, whether it fills a
 * monitor, and "Open on monitor": a few seconds after a game with a chosen monitor is started, its window is moved there.
 */

export type Monitor = { l: number; t: number; r: number; b: number; primary: boolean };
export type Probe = { ok: boolean; hwnd: number; pid?: number; path?: string; rect?: { l: number; t: number; r: number; b: number }; monitor?: Monitor; fullscreen?: boolean; iconic?: boolean };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/+$/, '').toLowerCase();

export const monitorKey = (m: Monitor) => `${m.l},${m.t},${m.r},${m.b}`;

export async function listMonitors(): Promise<Monitor[]> {
	try {
		const r = asJson<{ ok: boolean; monitors: Monitor[] }>(await backend.win_monitors());
		return r.ok ? r.monitors : [];
	} catch {
		return [];
	}
}

/** The window that has the focus right now, or null when it cannot be read. */
export async function probeWindow(): Promise<Probe | null> {
	try {
		const r = asJson<Probe>(await backend.win_probe());
		return r.ok ? r : null;
	} catch {
		return null;
	}
}

let names: Array<{ name: string; primary: boolean }> | null = null;

/** Brand and model of every monitor in the order of the monitors' left edges (Windows' own names, asked once). */
export async function loadMonitorNames(): Promise<void> {
	if (names) return;
	try {
		const r = asJson<{ names: Array<{ name: string; primary: boolean }> }>(await backend.win_monitor_names());
		names = r.names ?? [];
	} catch {
		names = [];
	}
}

/** "Main monitor · Dell S2721DGF", "Left monitor · LG": where it is, then what it is (the name when Windows tells it). */
export function monitorLabel(m: Monitor, all: Monitor[]): string {
	const sorted = [...all].sort((a, b) => a.l - b.l);
	const nm = names && names.length === all.length ? names[sorted.indexOf(m)]?.name : '';
	let where = 'Other monitor';
	if (m.primary) where = 'Main monitor';
	else {
		const main = all.find((x) => x.primary);
		if (main) {
			if (m.r <= main.l + 2) where = 'Left monitor';
			else if (m.l >= main.r - 2) where = 'Right monitor';
			else if (m.b <= main.t + 2) where = 'Monitor above';
			else if (m.t >= main.b - 2) where = 'Monitor below';
		}
	}
	const sameSide = all.filter((x) => !x.primary && x !== m && (x.r <= (all.find((y) => y.primary)?.l ?? 0) + 2) === (m.r <= (all.find((y) => y.primary)?.l ?? 0) + 2));
	const n = !m.primary && sameSide.length ? ` ${sorted.filter((x) => !x.primary).indexOf(m) + 1}` : '';
	return `${where}${n}${nm ? ' · ' + nm : ''}`;
}

const watching = new Set<number>();

/** The folder the game's own program is in. A store's game starts through our helper, so its shortcut names the helper's folder instead. */
export async function programFolder(appid: number): Promise<string> {
	const own = [gameFolder(appid), (await gameInfoOf(appid)).dir, (await readLaunch(appid)).folder];
	return (own.find((d) => d && !isHelperDir(d)) ?? '').replace(/\\/g, '/').replace(/\/+$/, '');
}

/** After a launch: moves the game's window onto the chosen monitor (polling the focused window for up to 90 s; stops 9 s after the last move). */
async function watchLaunch(appid: number) {
	const key = getGameMonitor(appid);
	if (!key || watching.has(appid)) return;
	watching.add(appid);
	try {
		const target = (await listMonitors()).find((m) => monitorKey(m) === key);
		const under = await programFolder(appid);
		if (!target || !under) return; // the monitor is not connected, or the game's folder is unknown
		const prefix = norm(under);
		const start = Date.now();
		let lastMove = 0;
		while (Date.now() - start < 90_000) {
			await sleep(1000);
			const p = await probeWindow();
			if (!p?.hwnd || p.iconic || !p.path || !p.path.startsWith(prefix + '/')) continue;
			const r = asJson<{ ok: boolean; moved?: boolean }>(await backend.win_move(p.hwnd, under, target.l, target.t, target.r, target.b));
			if (r.moved) lastMove = Date.now();
			if (lastMove && Date.now() - lastMove > 9000) break;
		}
	} catch (e) {
		console.warn('[GamePageEnhancer] open on monitor: ' + String(e));
	} finally {
		watching.delete(appid);
	}
}

let started = false;

export function startOpenOnMonitor() {
	if (started) return;
	started = true;
	try {
		(globalThis as any).SteamClient?.Apps?.RegisterForGameActionUserRequest?.((_id: number, game: string | number, action: string) => {
			if (action === 'LaunchApp') void watchLaunch(appidOf(game));
		});
	} catch (e) {
		console.warn('[GamePageEnhancer] could not watch game launches for "open on monitor": ' + String(e));
	}
}

// debugging aid (CDP): `await __gpeWin.monitors()`, `await __gpeWin.probe()`, `__gpeWin.watch(appid)`
(globalThis as any).__gpeWin = { folder: programFolder, monitors: listMonitors, probe: probeWindow, watch: watchLaunch };
