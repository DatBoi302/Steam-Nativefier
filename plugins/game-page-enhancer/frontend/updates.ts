import { repairCopies } from './copyCheck';
import { asJson } from './bridge';
import { MODULE_NAMES } from './moduleNames';
import { downloadRelease } from './emulators';
import { firstRunActive } from './firstRun';
import { bringSteamToFront } from './windowFront';
import { allowToastOverFullscreen, OWN_TOAST_KEY } from './fullscreenToasts';
import { getUpdateChecks, getUpdatePending, getUpdateSkipped, setUpdatePending, setUpdateSkipped } from './prefs';
import { installStart, installState } from './stylizer';

/**
 * Update detection and one-click updates for the plugin and its modules (backend/updates.lua has the long explanation).
 *  - A check runs 30 s after start and every 6 h (backend answers from its own 6 h cache, so the extra
 *    calls cost nothing). One Steam toast per waiting version per Steam session; a click opens Settings > Modules & backup, where the Update /
 *    Skip buttons are (Steam's toasts have no buttons). Nothing is ever installed without a click.
 *  - Plugin update: backend downloads + verifies, Millennium's installer swaps the .star, backend re-checks the file; then
 *    the user is asked about restarting Steam (the new code runs after it).
 *  - Debug (CDP): __gpeUpdates.check(force) / .status() / .fake(version, id) / .clearFakes() / .log
 */

export type UpdId = 'plugin' | 'stylizer' | 'gbe' | 'steamless';
export type UpdItem = { id: UpdId; installed?: string; installed_flag?: boolean; latest?: string; update?: boolean; notes?: string; size?: number; why?: string; pinned?: boolean; skipped?: boolean; fake?: boolean; restart?: boolean };
export type UpdState = { ok: boolean; at: number; current: string; items: Partial<Record<UpdId, UpdItem>>; error?: string };

export const UPD_NAMES: Record<UpdId, string> = { plugin: 'Steam Nativefier', ...MODULE_NAMES };

const log: string[] = [];
const note = (s: string) => {
	log.push(new Date().toISOString().slice(11, 19) + ' ' + s);
	if (log.length > 60) log.shift();
};

const call = async <T>(p: Promise<unknown>, ms = 60_000): Promise<T> => {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<never>((_, no) => {
		timer = setTimeout(() => no(new Error('The plugin did not answer in time (it may be restarting).')), ms);
	});
	try {
		return asJson<T>((await Promise.race([p, late])) as unknown as string);
	} finally {
		clearTimeout(timer);
	}
};

let state: UpdState = { ok: true, at: 0, current: '', items: {} };
const fakes: Partial<Record<UpdId, string>> = {};
const listeners = new Set<() => void>();
export const subscribeUpdates = (fn: () => void): (() => void) => {
	listeners.add(fn);
	return () => void listeners.delete(fn);
};
const emit = () => listeners.forEach((f) => f());
export const getUpdateState = (): UpdState => state;

/** The backend's answer with the skipped versions and any simulated update applied. */
function shape(raw: UpdState): UpdState {
	const skipped = getUpdateSkipped();
	const pending = getUpdatePending();
	const items: UpdState['items'] = {};
	for (const id of Object.keys(raw.items ?? {}) as UpdId[]) {
		const it = { ...raw.items[id]!, id };
		const f = fakes[id];
		if (f) Object.assign(it, { latest: f, update: true, fake: true, notes: it.notes || 'Simulated update (debug).' });
		if (pending[id] && it.id === 'plugin') {
			// installed on disk, runs after the next Steam restart: no second Update button
			if (raw.current && versionAtLeast(raw.current, pending[id])) setUpdatePending(id, null);
			else Object.assign(it, { update: false, restart: true, latest: pending[id] });
		}
		it.skipped = !!it.update && !!it.latest && skipped[id] === it.latest;
		items[id] = it;
	}
	for (const id of Object.keys(fakes) as UpdId[]) if (!items[id]) items[id] = { id, latest: fakes[id], update: true, fake: true, skipped: false, notes: 'Simulated update (debug).' };
	return { ...raw, items };
}

let raw: UpdState = state;

/** a >= b for dotted numeric versions ('0.10.0' >= '0.9.0'). */
function versionAtLeast(a: string, b: string): boolean {
	const x = a.split('.').map(Number);
	const y = b.split('.').map(Number);
	for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
	return true;
}

/** Asks the backend (cached 6 h there; `force` asks again now) and raises a toast for each newer version not announced before. */
export async function checkUpdates(force = false, announce = true): Promise<UpdState> {
	try {
		raw = await call<UpdState>(backend.updates_check(force), 90_000);
		note(`check force=${force}: ` + Object.values(raw.items ?? {}).map((i) => `${i.id} ${i.installed ?? '-'}→${i.latest ?? i.why ?? '?'}${i.update ? '*' : ''}`).join(', '));
	} catch (e) {
		note('check failed: ' + String(e));
		raw = { ...state, ok: false, error: String(e) };
	}
	state = shape(raw);
	emit();
	if (announce && getUpdateChecks()) announceNew();
	return state;
}

export const pendingUpdates = (): UpdItem[] => Object.values(state.items).filter((i): i is UpdItem => !!i && !!i.update && !i.skipped);

type Toaster = { toast: (data: Record<string, unknown>) => unknown };

/**
 * One toast per version per Steam session: a waiting update is announced again after every Steam start (or UI reload), so it is
 * not forgotten; Skip silences that version for good. The record lives on the JS context, so a reload of this plugin alone
 * (a rebuild, Millennium restarting the backend) does not repeat it.
 */
const sessionToasted = (): Record<string, string> => ((globalThis as any).__gpeUpdToasted ??= {});

function announceNew() {
	const toasted = sessionToasted();
	for (const it of pendingUpdates()) {
		if (!it.latest || (toasted[it.id] === it.latest && !it.fake)) continue;
		toasted[it.id] = it.latest;
		showUpdateToast(it);
	}
}

export function showUpdateToast(it: UpdItem) {
	const toaster = (globalThis as any).__TOASTER_INSTANCE as Toaster | undefined;
	if (!toaster) return;
	allowToastOverFullscreen(12000 + 1500);
	toaster.toast({
		title: 'Update available',
		body: `${UPD_NAMES[it.id]} ${it.latest} is available`,
		subtext: 'Click to update or skip: Settings > Modules & backup',
		duration: 12000,
		showNewIndicator: false,
		onClick: () => {
			bringSteamToFront(); // the toast may be clicked while Steam is minimised or behind a game
			(globalThis as any).__gpeSettings?.open?.('data.mods');
		},
		[OWN_TOAST_KEY]: true,
	});
	note(`toast ${it.id} ${it.latest}`);
}

export function skipUpdate(id: UpdId) {
	const v = state.items[id]?.latest;
	if (v) setUpdateSkipped(id, v);
	state = shape(raw);
	emit();
}
export function unskipUpdate(id: UpdId) {
	setUpdateSkipped(id, null);
	state = shape(raw);
	emit();
}

export function fakeUpdate(version = '99.0.0', id: UpdId = 'plugin') {
	fakes[id] = version;
	state = shape(raw);
	emit();
	announceNew();
	return state.items[id];
}
export function clearFakes() {
	for (const id of Object.keys(fakes) as UpdId[]) delete fakes[id];
	state = shape(raw);
	emit();
}

// ---- running an update -------------------------------------------------------------------------------------------------------

export type Progress = (text: string) => void;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function installed(version: string | undefined, by: string | undefined): { ok: true; version?: string; by?: string } {
	if (version) setUpdatePending('plugin', version);
	note(`plugin ${version} installed by ${by}`);
	state = shape(raw);
	emit();
	return { ok: true, version, by };
}

/** Plugin: verified download, Millennium's installer swaps the .star, the backend confirms the file (or repairs it). */
export async function updatePlugin(progress: Progress): Promise<{ ok: boolean; error?: string; version?: string; by?: string }> {
	if (fakes.plugin) return { ok: false, error: 'This is a simulated update (debug): there is nothing to download.' };
	progress('Downloading and checking the new version…');
	const prep = await call<{ ok: boolean; url?: string; size?: number; version?: string; error?: string }>(backend.updates_plugin_prepare(), 300_000);
	if (!prep.ok || !prep.url) return { ok: false, error: prep.error ?? 'Could not download the update.' };
	progress('Installing…');
	let viaMillennium = true;
	try {
		const m = (globalThis as any).Millennium;
		await m.callServerMethod('core', 'Core_InstallPlugin', { download_url: prep.url, total_size: String(prep.size ?? 0) });
	} catch (e) {
		viaMillennium = false;
		note('Core_InstallPlugin failed: ' + String(e));
	}
	// Millennium swaps the file in the background and reloads the plugin's backend: wait for the new file to show up
	for (let i = 0; viaMillennium && i < 25; i++) {
		await wait(1000);
		try {
			const r = await call<{ ok: boolean; by?: string; version?: string }>(backend.updates_plugin_finish('check'), 20_000);
			if (r.ok) {
				await repairCopies().catch(() => false); // a hand-placed copy beside the new file would hang the next Steam start
				return installed(r.version ?? prep.version, r.by);
			}
		} catch {
			/* the backend is reloading: ask again */
		}
	}
	progress('Finishing the installation…');
	for (let i = 0; i < 6; i++) {
		try {
			const r = await call<{ ok: boolean; by?: string; version?: string; error?: string }>(backend.updates_plugin_finish('local'), 60_000);
			if (r.ok) await repairCopies().catch(() => false);
			return r.ok ? installed(r.version ?? prep.version, r.by) : { ok: false, error: r.error };
		} catch {
			await wait(1500);
		}
	}
	return { ok: false, error: 'The plugin did not answer. Try again.' };
}

/** A module: its own installer (Stylizer: the Stylizer card's worker, which keeps the user's studio logos; gbe_fork: the release download). */
export async function updateModule(id: UpdId, progress: Progress): Promise<{ ok: boolean; error?: string }> {
	if (fakes[id]) return { ok: false, error: 'This is a simulated update (debug): there is nothing to download.' };
	if (id === 'gbe') {
		progress('Downloading…');
		const r = await downloadRelease();
		return r.ok ? { ok: true } : { ok: false, error: r.error };
	}
	if (id === 'stylizer') {
		const s = await installStart('url');
		if (!s.ok) return { ok: false, error: s.error };
		for (let i = 0; i < 1800; i++) {
			await wait(1000);
			const st = await installState();
			if (st.phase === 'done') return { ok: true };
			if (st.phase === 'error') return { ok: false, error: st.error ?? 'The installation failed.' };
			progress(st.phase === 'download' && st.total ? `Downloading ${Math.round(((st.bytes ?? 0) / st.total) * 100)}%` : (st.msg ?? st.phase));
		}
		return { ok: false, error: 'The installation took too long.' };
	}
	return { ok: false, error: 'This module is not updated here.' };
}

/** Steam's own restart (the call Easy Restart makes on Windows). */
export function restartSteam() {
	(globalThis as any).SteamClient?.User?.StartRestart?.(true);
}

// ---- schedule ------------------------------------------------------------------------------------------------------------

let first: ReturnType<typeof setTimeout> | undefined;
let every: ReturnType<typeof setInterval> | undefined;

export function startUpdateChecks() {
	stopUpdateChecks();
	const tick = (): void => {
		// installing the modules the installer asked for: look a minute later instead of competing with those downloads for the backend
		if (firstRunActive()) {
			clearTimeout(first);
			first = setTimeout(tick, 60_000);
			return;
		}
		if (getUpdateChecks()) void checkUpdates(false);
	};
	first = setTimeout(tick, 30_000);
	every = setInterval(tick, 6 * 3600_000);
}
export function stopUpdateChecks() {
	clearTimeout(first);
	clearInterval(every);
}

(globalThis as any).__gpeUpdates = {
	check: (force = true): Promise<UpdState> => checkUpdates(force),
	status: (): UpdState => state,
	fake: fakeUpdate,
	clearFakes,
	skip: skipUpdate,
	unskip: unskipUpdate,
	log,
	stop: stopUpdateChecks,
};
