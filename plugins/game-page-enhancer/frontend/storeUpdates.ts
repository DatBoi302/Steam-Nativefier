import { asJson } from './bridge';
import { breaks } from './diag/breaks';
import { appidFor, careIdOf, copies, copyOf } from './importer';
import { bytesText } from './installPlaces';
import { downloadOf, downloadWhy, lookAtDownloads, onDownloads, onInstallDone, onWorkDone, type Job } from './itchInstall';
import { getUpdatesAuto, getUpdatesLook } from './prefs';
import { registerStat, setStat } from './playbarHost';
import { getCurrentAppid } from './pageWatcher';
import { steamClass } from './steamSelectors';

/**
 * Newer versions of the games this plugin installed from Epic, GOG and itch.io, and how the last work on each went (backend care.lua).
 * The stores are asked in the background, in small steps; the work itself is a job of the download list, with Steam's own state on the
 * Play button. Shown by the Game files window, the "Update" item in the play bar and Settings > Stores > Updates.
 */

export type CareStore = 'epic' | 'gog' | 'itch' | 'xbox';
export type Update = { store: CareStore; game: string; appid?: string; title?: string; folder?: string; have?: string; offer?: string; size?: number; dlc?: number };
export type Work = 'update' | 'verify' | 'repair' | 'add' | 'remove';
/** How the last work on a game ended. `found`: damaged, missing, all files. `back`: how many a repair had to bring back. */
export type Result = { work: Work; state: string; found?: number[]; back?: number; note?: string; error?: string; dlc?: string; offer?: string; at: number; /** its fault was told in the window */ seen?: boolean };
type Answer = { ok: boolean; at?: number; list?: Update[]; missed?: { store: CareStore; why: string }[]; mine?: string[]; busy?: boolean };

export const STORE: Record<CareStore, string> = { epic: 'Epic Games', gog: 'GOG', itch: 'itch.io', xbox: 'Xbox' };
/** The store as it is spoken of: "as Epic delivered them". */
export const SHORT: Record<CareStore, string> = { epic: 'Epic', gog: 'GOG', itch: 'itch.io', xbox: 'Xbox' };

let known: Answer = { ok: false };
let looking = false;
const listeners = new Set<() => void>();
export function onCare(f: () => void) {
	listeners.add(f);
	return (): void => void listeners.delete(f);
}
const emit = (): void => {
	listeners.forEach((f) => f());
	refreshStat();
};
/** Run diagnostics: as it is before the first answer; call what comes back to have it as it was. */
export function forgetMine(): () => void {
	const { mine } = known;
	known = { ...known, mine: undefined };
	return () => void (known.mine ??= mine);
}
export const careState = () => ({ ...known, looking });

const KEY = 'gpe-care-last';
const lasts = (): Record<string, Result> => {
	try {
		return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
	} catch {
		return {};
	}
};
export const lastWork = (appid: number): Result | undefined => lasts()[String(appid >>> 0)];
export function keepWork(appid: number, r?: Result): void {
	const all = lasts();
	delete all[String(appid >>> 0)];
	if (r) all[String(appid >>> 0)] = r;
	const kept = Object.entries(all).sort(([, a], [, b]) => b.at - a.at).slice(0, 100);
	localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(kept)));
}

/** What a job that ended leaves to say. Cancelled: nothing. The helper's sentences can be any length: cut here, not only on screen. */
export function resultOf(j: Job, before: Result | undefined, at: number, offer?: string): Result | undefined {
	if (j.state === 'cancelled') return undefined;
	const n = (j.found ?? '').split(',').map(Number);
	const found = j.found && n.length === 3 && n.every((x) => x >= 0) ? n : undefined;
	const cut = (s?: string) => (s ? (s.length > 400 ? `${s.slice(0, 399)}…` : s) : undefined);
	return { work: j.work as Work, state: j.state, found, back: j.work === 'repair' && before?.found ? before.found[0] + before.found[1] : undefined, note: cut(j.note), error: j.state === 'error' ? cut(downloadWhy(j)) ?? 'It did not work.' : undefined, dlc: before?.dlc, offer, at };
}

export const updateFor = (appid: number): Update | undefined => {
	const c = careIdOf(appid);
	return c && known.list?.find((u) => u.store === c.store && u.game === c.game);
};
/** The shortcut an update belongs to (Epic's answer names only the game). */
export const shortcutFor = (u: Update): number | undefined => (u.appid ? Number(u.appid) >>> 0 : appidFor(u.store, u.game));
/** Installed by this plugin, so it can be looked after here. */
export function careGame(appid: number): { store: CareStore; game: string } | undefined {
	const c = careIdOf(appid);
	return c && (c.store === 'epic' || c.store === 'xbox' || known.mine?.includes(String(appid >>> 0))) ? c : undefined;
}

/** Who brings a game up to date: this plugin, the launcher that installed it, or the user. undefined = not installed, or not known yet. */
export type Keeper = 'here' | 'epic' | 'gog' | 'hand';
export function keeperOf(copy: { store: CareStore; launcher: boolean } | undefined, ours: boolean, asked: boolean): Keeper | undefined {
	if (ours) return 'here';
	if (!copy) return undefined;
	if (copy.launcher && copy.store === 'epic') return 'epic';
	return asked ? (copy.launcher && copy.store === 'gog' ? 'gog' : 'hand') : undefined; // (Galaxy takes up what GOG's installer put there, also when it ran from here) whose install it is comes with the first answer of the backend
}
export const keeper = (appid: number): Keeper | undefined => keeperOf(copyOf(appid), !!careGame(appid), !!known.mine);
export const KEEPER: Record<Exclude<Keeper, 'here'>, string> = { epic: 'Epic Games Launcher updates it', gog: 'GOG Galaxy updates it', hand: 'You update it yourself' };
/** Installed by this plugin before it noted what it installs: which version is there is not known. */
export const early = (appid: number): boolean => keeper(appid) === 'hand' && !!careIdOf(appid);
/** The games on this PC that cannot be updated from here. */
export const others = (): Array<{ id: number; title: string; by: Exclude<Keeper, 'here'>; store: CareStore }> =>
	copies()
		.flatMap((g) => {
			const by = keeper(g.id);
			return by && by !== 'here' ? [{ ...g, by, store: copyOf(g.id)!.store }] : [];
		})
		.sort((a, b) => a.title.localeCompare(b.title));

async function ask(force: boolean, peek = false): Promise<boolean> {
	const a = asJson<Answer>(await backend.care_updates(force, peek));
	if (!a?.ok) return false;
	// Lua sends an empty list as an object
	known = { ...a, list: Array.isArray(a.list) ? a.list : [], missed: Array.isArray(a.missed) ? a.missed : undefined, mine: Array.isArray(a.mine) ? a.mine : [] };
	return !!a.busy;
}

/** Asks the stores (at most every six hours, unless `force`). */
export async function lookForUpdates(force = false): Promise<void> {
	if (looking) return;
	looking = true;
	emit();
	try {
		for (let n = 0, busy = await ask(force); busy && n < 200; n++) {
			emit();
			await new Promise((r) => setTimeout(r, 1200));
			busy = await ask(false);
		}
	} catch (e) {
		console.warn('[GamePageEnhancer] looking for updates: ' + String(e));
	} finally {
		looking = false;
		emit();
	}
	void autoUpdate();
}

const G = globalThis as any;
export const running = (appid?: number): boolean => (G.SteamUIStore?.RunningApps ?? []).some((a: any) => appid === undefined || a.appid >>> 0 === appid >>> 0);

/** Starts work on a game: undefined, or why not in words. */
export async function startWork(appid: number, what: Work, dlc?: { app: string; title: string }): Promise<string | undefined> {
	const c = careIdOf(appid);
	if (!c) return 'This copy was not installed from here.';
	const r = asJson<{ ok: boolean; error?: string }>(await backend.care_start(appid >>> 0, c.store, c.game, what, dlc?.app ?? '').catch(() => '{}'));
	if (!r?.ok) {
		const e = r?.error ?? 'it could not be started';
		return e === 'busy' ? 'Something is already being done with this game.' : e === 'signedOut' ? `Sign in to ${SHORT[c.store]} first, in Settings > Stores.` : e === 'offline' ? `${SHORT[c.store]} did not answer. Try again later.` : `${e[0].toUpperCase()}${e.slice(1)}.`;
	}
	const before = lastWork(appid);
	// kept for the sentence at the end: which DLC, and how many files a repair brings back
	if (dlc || what === 'repair') keepWork(appid, { work: what, state: 'running', found: what === 'repair' ? before?.found : undefined, dlc: dlc?.title, at: Math.floor(Date.now() / 1000) });
	lookAtDownloads();
	return undefined;
}

/** "Update by itself": when no game runs. Never GOG (its installer asks for permission), and not again after it failed for the same version. */
export function autoPick(list: Update[], o: { on: boolean; playing: boolean; last: (appid: number) => Result | undefined; busy: (appid: number) => boolean; idOf?: (u: Update) => number | undefined }): number[] {
	if (!o.on || o.playing) return [];
	return list.flatMap((u) => {
		const id = (o.idOf ?? shortcutFor)(u);
		if (!id || (u.store === 'gog' && !breaks.halfstart) || o.busy(id)) return [];
		const l = o.last(id);
		return l?.work === 'update' && l.state === 'error' && l.offer === (u.offer ?? '') ? [] : [id];
	});
}
async function autoUpdate(): Promise<void> {
	if (looking) return;
	for (const id of autoPick(known.list ?? [], { on: getUpdatesAuto(), playing: running(), last: lastWork, busy: (x) => !!downloadOf(x) })) await startWork(id, 'update').catch(() => undefined);
}

/** True while files of this game are half old and half new, or are being worked on: starting it now would fail, or harm the work. */
export function workBlocks(j?: Pick<Job, 'work' | 'begun' | 'state' | 'store'>): boolean {
	if (!j?.work || j.work === 'verify' || breaks.halfstart) return false;
	return !!j.begun || ['installing', 'unpacking', 'verifying'].includes(j.state) || (j.store === 'epic' && (j.state === 'downloading' || j.state === 'pausing'));
}

export function startStoreUpdates(): void {
	onWorkDone((id, j) => {
		const now = Math.floor(Date.now() / 1000);
		keepWork(id, resultOf(j, lastWork(id), now, updateFor(id)?.offer ?? ''));
		if (j.work === 'update' && j.state === 'done') known = { ...known, list: known.list?.filter((u) => u !== updateFor(id)) };
		emit();
		void ask(false, true).then(emit).catch(() => undefined);
	});
	onInstallDone(() => void (breaks.minestale || ask(false, true).then(emit).catch(() => undefined)));
	onDownloads(refreshStat);
	void ask(false, true).then(emit).catch(() => undefined);
	const look = (): void => {
		if (getUpdatesLook() && !running()) void lookForUpdates();
	};
	clearInterval(G.__gpeCareLook);
	clearTimeout(G.__gpeCareFirst);
	G.__gpeCareFirst = setTimeout(look, 90_000);
	G.__gpeCareLook = setInterval(look, 30 * 60_000); // the backend asks a store at most every six hours
}

// ---- play bar -----------------------------------------------------------------------------------------------------------------------------

export const CARE_ICONS = {
	down: 'M12 4v11M7.5 11l4.5 4.5 4.500-4.500M5 20h14',
	sync: 'M20 11a8 8 0 0 0-14.500-3.500M4 4v4h4M4 13a8 8 0 0 0 14.500 3.500M20 20v-4h-4',
	pause: 'M9 6v12M15 6v12',
	warn: 'M12 4l9 16H3zM12 10v4M12 17v.1',
	ok: 'M20.500 12a8.500 8.500 0 1 1-17 0 8.500 8.500 0 0 1 17 0M8.500 12.200l2.400 2.400 4.600-5',
};
export type StatInfo = { icon: keyof typeof CARE_ICONS; label: string; text: string; tone?: 'warn' };

/** A version worth showing: Epic's build names can be long ("prod-windows-2994.1"). */
export const shortVersion = (v?: string): string => (v && v.length <= 16 ? v : '');
export const pct = (j: Job): number => (j.total ? Math.min(100, Math.floor((j.done / j.total) * 100)) : 0);

/** What the play bar says while something is done to the files; null: nothing. An update that waits is the dot on the store button (attention.ts). */
export function statOf(j: Job | undefined): StatInfo | null {
	if (j?.work) {
		if (j.state === 'paused') return { icon: 'pause', label: j.work === 'update' ? 'Update' : 'Files', text: `Paused${j.total ? ` at ${pct(j)}%` : ''}`, tone: 'warn' };
		if (j.state === 'queued') return { icon: 'pause', label: j.work === 'update' ? 'Update' : 'Files', text: 'Waiting' };
		if (j.work === 'verify' || j.state === 'verifying') return { icon: 'sync', label: 'Files', text: j.total ? `${pct(j)}%` : 'Checking' };
		if (j.state === 'installing' || j.state === 'unpacking') return { icon: 'sync', label: 'Updating', text: 'Installing' };
		return { icon: 'down', label: j.work === 'update' ? 'Updating' : 'Files', text: j.total ? `${bytesText(j.done).replace(/ [KMG]B$/, (m) => (bytesText(j.total).endsWith(m) ? '' : m))} of ${bytesText(j.total)}` : 'Starting' };
	}
	return null;
}
let openWindow: (appid: number) => void = () => undefined;
export const setCareWindow = (f: typeof openWindow): void => void (openWindow = f);
export const openGameFiles = (appid: number): void => openWindow(appid);

/** A play bar item of our own that can be clicked: icon, label, value. Shared with Cloud status (cloudSaves.tsx). */
export function statBox(doc: Document, i: { d: string; label: string; text: string; color?: string; title: string; spin?: boolean }, go: () => void): HTMLElement {
	const cls = (n: string) => steamClass('playbar', n);
	const el = doc.createElement('div');
	el.className = `${cls('GameStat')} ${cls('ClickablePlayBarItem')}`;
	el.setAttribute('role', 'button');
	el.tabIndex = 0;
	el.style.cursor = 'pointer';
	el.title = i.title;
	const color = i.color ? `color:${i.color}` : '';
	el.innerHTML =
		`<div class="${cls('GameStatIcon')}" style="${color}"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${i.d}"/></svg></div>` +
		`<div class="${cls('GameStatRight')}"><div class="${cls('PlayBarLabel')}"></div><div class="${cls('PlayBarDetailLabel')}" style="white-space:nowrap;font-variant-numeric:tabular-nums;${color}"></div></div>`;
	const [label, text] = [...el.lastElementChild!.children] as HTMLElement[];
	label.textContent = i.label;
	text.textContent = i.text;
	if (i.spin && !doc.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches) el.querySelector('svg')!.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(360deg)' }], { duration: 1100, iterations: Infinity });
	el.onclick = go;
	el.onkeydown = (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), go());
	return el;
}
const build = (doc: Document, i: StatInfo): HTMLElement =>
	statBox(doc, { d: CARE_ICONS[i.icon], label: i.label, text: i.text, color: i.tone === 'warn' ? '#f0b45a' : '', title: 'Open Updates' }, () => openGameFiles(getCurrentAppid() ?? 0));
const infoFor = (appid: number) => (careGame(appid) ? statOf(downloadOf(appid)) : null);
function refreshStat(): void {
	const id = getCurrentAppid();
	if (id) setStat('update', id, infoFor(id));
}
registerStat<StatInfo>({ id: 'update', label: 'Update', scopes: ['nonsteam'], build, compute: async (appid: number) => infoFor(appid) });
