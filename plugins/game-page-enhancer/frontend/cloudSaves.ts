import { asJson } from './bridge';
import { breaks } from './diag/breaks';
import { getLibraryDocument } from './dom';
import { cloudStoreOf, careTitle, toast } from './importer';
import { appidOf } from './launchGlobal';
import { shortcutOfLaunch } from './matchStore';
import { getCurrentAppid } from './pageWatcher';
import { registerStat, setPlaybarAbsent, setStat } from './playbarHost';
import { about, capFor, copyDone, saveWhy } from './saveCopies';
import { registered } from './steamParts';
import { running, statBox } from './storeUpdates';

/**
 * Cloud saves of Epic and GOG games: what is remembered per game, when a sync runs (before playing and after), and the "Cloud status" item in the
 * play bar. The backend decides and does the work (cloudsync.lua); the windows are in cloudWindows.tsx.
 * Nothing here ever keeps a game from starting: whatever fails, is slow or never answers, the game starts. Only closing "Which save?" does not start it.
 */
export type Side = { files: number; size: number; at?: number };
export type Reason = 'both' | 'damagedHere' | 'damagedCloud' | 'first' | 'hidden' | 'unfinished' | 'split';
export type Answer = { done?: boolean; ok: boolean; why?: string; what?: string; did?: 'nothing' | 'remember' | 'upload' | 'download' | 'ask'; here?: Side; cloud?: Side; facts?: string; reason?: Reason; moved?: boolean };
/** `own`: what was chosen for this game; without it the global default counts. */
export type Info = { live: boolean; on: boolean; own?: boolean; ok: boolean; why?: string };
export type Last = { at: number; files: number; size: number };
/** One game: the last sync that was checked, a question that waits, or why the last try did not work. */
export type Known = { last?: Last; ask?: Answer; why?: string; what?: string; busy?: boolean };
export type Pick = 'here' | 'cloud';
type Store = 'epic' | 'gog';

export const STORE: Record<Store, string> = { epic: 'Epic', gog: 'GOG' };
const G = globalThis as any;
const KEY = 'gpe-cloud-state';
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// ---- what is known ------------------------------------------------------------------------------------------------------------------------

let live = false;
let on = new Set<number>();
let byDefault = false;
export const cloudDefault = (): boolean => byDefault;
const jobs = new Map<number, Job>();
const subs = new Set<() => void>();
export const onCloud = (f: () => void): (() => void) => {
	subs.add(f);
	return (): void => void subs.delete(f);
};
const kept = (): Record<string, Known> => {
	try {
		return JSON.parse(localStorage.getItem(KEY) || '{}') ?? {};
	} catch {
		return {};
	}
};
export const known = (appid: number): Known => ({ ...kept()[String(appid >>> 0)], busy: jobs.has(appid >>> 0) });
function keep(appid: number, k: Known): void {
	const all = kept();
	const { busy: _, ...rest } = k;
	all[String(appid >>> 0)] = rest;
	localStorage.setItem(KEY, JSON.stringify(all));
}
function emit(): void {
	for (const f of [...subs]) f();
	refresh();
}
export const isOn = (appid: number): boolean => on.has(appid >>> 0);
export const isLive = (): boolean => live;
/** The UI is there: live, or looked at before that (`preview`, which syncs nothing: the backend refuses). */
let preview = false;
export const shown = (): boolean => live || preview;
let onShown: (on: boolean) => void = () => undefined;
export function whenShown(f: typeof onShown): void {
	onShown = f;
	f(shown());
}
function show(): void {
	setPlaybarAbsent('cloudsync', !shown() && !pretended);
	onShown(shown());
}
export function previewCloud(to: boolean): void {
	preview = to;
	show();
	emit();
}
async function load(): Promise<void> {
	const r = asJson<{ live?: boolean; on?: string; default?: boolean }>(await backend.cloud_on());
	live = r?.live === true;
	byDefault = r?.default === true;
	show();
	on = new Set(String(r?.on ?? '').split(',').filter(Boolean).map((x) => Number(x) >>> 0));
	emit();
}
/** `to` undefined: this game follows the global default again. */
export async function turn(appid: number, to?: boolean): Promise<void> {
	await backend.cloud_enable(appid >>> 0, to === undefined ? '' : to ? 'on' : 'off');
	await load();
}
export async function turnAll(to: boolean): Promise<void> {
	await backend.cloud_default(to);
	await load();
}
/** With the global default on, a game that was installed since then joins in. */
const joined = async (appid: number): Promise<void> => (byDefault && !isOn(appid) && cloudStoreOf(appid) ? load() : undefined);

/** The next state after an answer. A failed try keeps what was known, a question waits until it is answered. */
export function after(k: Known, a: Answer, now: number): Known {
	if (!a.ok) return { ...k, busy: undefined, why: a.why ?? 'failed', what: a.what };
	if (a.did === 'ask') return { last: k.last, ask: a };
	const s = a.did === 'download' ? a.cloud : a.here;
	return { last: { at: now, files: s?.files ?? 0, size: s?.size ?? 0 } };
}

/** What went wrong, and what to do about it. */
export function cloudWhy(store: Store, why?: string, what?: string): string {
	const s = STORE[store];
	const words: Record<string, string> = {
		offline: `${s} could not be reached. It is tried again when you play.`,
		slow: `${s} took too long, so the game started first. It is tried again after you stop.`,
		signedOut: `You are not signed in to ${s}. Sign in again in Settings > Stores > Accounts.`,
		revoked: `You are not signed in to ${s}. Sign in again in Settings > Stores > Accounts.`,
		refused: `${s} refused it. Sign in again in Settings > Stores > Accounts, then try again.`,
		notOwned: `The ${s} account you are signed in with does not own this game. Sign in with the account that does.`,
		noCloud: `This game has no cloud saves at ${s}. Earlier saves on this PC still work.`,
		unknownFolder: 'The folder of this game’s saves is not known. Start the game once, then try again.',
		notInstalled: 'The game is not installed on this PC. Install it first.',
		cloudFull: `There is no room left for this game in the ${s} cloud. Delete old saves in the game, then try again.`,
		cloudChanged: 'Another PC was saving at the same moment. Try again in a minute.',
		cloudDamaged: `The save in the ${s} cloud cannot be read whole, so nothing was replaced here. Play on the PC that sent it, so it is sent again.`,
		uploadFailed: `${s} did not keep the save as it was sent. Your save here is untouched. Try again.`,
		odd: `${s} answered in a way this version does not know, so nothing was changed. Look for an update of Steam Nativefier.`,
		badName: `The ${s} cloud holds a file with a name Windows cannot use, so nothing was changed. Your save here still works.`,
		nothingThere: 'That side has no save to use. Choose the other one.',
		cutOff: 'It was cut off. Your save is as it was. Try again.',
		wrongFolder: `The save folder ${s} names holds more than saves, so it is not synced. Earlier saves on this PC still work.`,
		running: 'The game is still running. It is tried again after you stop.',
		noHelper: 'The program that syncs could not be built on this PC. Settings > About > Run diagnostics shows why.',
		otherJob: 'Another sync is still running. Try again in a moment.',
		started: 'The game started first. It is tried again after you stop.',
		notYet: 'Cloud saves are not switched on in this version yet.',
		off: 'Syncing is off for this game. Turn it on first.',
		notAdded: 'Only games you added as Epic or GOG can sync.',
		theirs: store === 'epic' ? 'The Epic Games Launcher installed this game and syncs its saves itself.' : 'GOG Galaxy knows this game and syncs its saves itself. To do it here, switch on “Start GOG games without GOG Galaxy” in Settings > Stores.',
		notSure: 'It was installed before the plugin kept track. Open Cloud status and answer the question there.',
		notMine: 'You said this copy is not from your GOG account, so it is not synced.',
	};
	if (words[why ?? '']) return words[why ?? ''];
	const other = saveWhy(why, what);
	return other === saveWhy() ? 'It did not work, and nothing was changed. Try again; if it keeps failing, run Settings > About > Run diagnostics.' : other;
}
/** Every reason the engine or the backend can give (diagnostics: each has its own words). */
export const REASONS = 'offline slow signedOut revoked refused notOwned noCloud unknownFolder notInstalled cloudFull cloudChanged cloudDamaged uploadFailed odd badName nothingThere cutOff wrongFolder running noHelper otherJob started notYet off notAdded theirs notSure notMine busy inUse locked unreadable full noAccess tooLarge'.split(' ');

// ---- one sync -----------------------------------------------------------------------------------------------------------------------------

export type Job = { done: Promise<Answer>; stop: () => Promise<boolean> };

function sync(appid: number, playing: boolean, pick?: Pick, facts?: string): Job {
	const id = appid >>> 0;
	const now = jobs.get(id);
	if (now && !pick) return now; // the one after playing is still at it
	let named: (ticket: string) => void = () => undefined;
	const ticket = new Promise<string>((r) => (named = r));
	const run = async (): Promise<Answer> => {
		if (now) await now.done;
		const r = asJson<{ ok: boolean; ticket?: string; why?: string }>(await backend.cloud_sync(id, JSON.stringify({ title: careTitle(id), playing, cap: capFor(id) * 1048576, pick, facts })));
		if (!r?.ok || !r.ticket) return { ok: false, why: r?.why ?? 'failed' };
		named(r.ticket);
		for (let n = 0, t0 = Date.now(); Date.now() - t0 < 30 * 60_000; n++) {
			await pause(n < 20 ? 150 : 600);
			const a = asJson<Answer>(await backend.cloud_synced(r.ticket));
			if (a?.done) return a.ok === undefined ? { ok: false, why: 'failed' } : a;
		}
		return { ok: false, why: 'cutOff' };
	};
	const job: Job = {
		done: run()
			.catch((x): Answer => (console.warn('[GamePageEnhancer] cloud save: ' + String(x)), { ok: false, why: 'failed' }))
			.then((a) => {
				named('');
				if (jobs.get(id) === job) jobs.delete(id);
				keep(id, after(known(id), a, Math.round(Date.now() / 1000)));
				emit();
				return a;
			}),
		stop: async () => {
			const t = await ticket; // (a sync that is just being started may not slip through)
			return !t || asJson<{ stopped?: boolean }>(await backend.cloud_stop(t))?.stopped === true;
		},
	};
	jobs.set(id, job);
	emit();
	return job;
}
export const syncNow = async (appid: number, pick?: Pick, facts?: string): Promise<Answer> => sync(appid, (await about(appid)).playing, pick, facts).done;

// ---- before playing -----------------------------------------------------------------------------------------------------------------------

/** `ask` has to answer "play" when nobody can see the question: a start from the desktop with the library closed or behind other windows. */
export type Io = { sync: (pick?: Pick, facts?: string) => Job; ask: (a: Answer, bad?: Answer) => Promise<Pick | 'play' | 'close'>; run: () => void; quiet?: boolean };
const never = (ms: number) => new Promise<undefined>((r) => setTimeout(() => r(undefined), ms));

/** The answer in time, or the sync is told to leave the save alone. Only while files are being put in place (no network any more) is it waited for. */
async function inTime(j: Job, ms: number, place: number): Promise<Answer> {
	const a = await (breaks.cloudwait ? j.done : Promise.race([j.done, never(ms)]));
	if (a) return a;
	const stopped = await Promise.race([j.stop().catch(() => false), never(Math.min(place / 4, 5000))]);
	return (stopped ? undefined : await Promise.race([j.done, never(place)])) ?? { ok: false, why: 'slow' };
}

/** From Play to the start. Every way out starts the game, except closing the question. */
export async function beforePlay(io: Io, t = { sync: 8000, pick: 120_000, place: 120_000 }): Promise<'played' | 'closed'> {
	try {
		const a = await inTime(io.sync(), t.sync, t.place);
		for (let q: Answer | undefined = a.ok && a.did === 'ask' ? a : undefined, bad: Answer | undefined; q; ) {
			const c = await io.ask(q, bad);
			if (c === 'close') return 'closed';
			if (c === 'play') break;
			const r: Answer = await inTime(io.sync(c, q.facts), t.pick, t.place);
			if (r.ok && r.did !== 'ask') break;
			if (r.ok) (q = r), (bad = undefined); // the saves changed meanwhile
			else bad = r; // asked for a save and did not get it: said, not played over
		}
	} catch (x) {
		if (!io.quiet) console.warn('[GamePageEnhancer] cloud save before playing: ' + String(x));
	}
	io.run();
	return 'played';
}

const holding = new Set<number>();
const passing = new Map<number, number>();
let askWindow: (appid: number, a: Answer, bad: Answer | undefined, seen: boolean) => Promise<Pick | 'play' | 'close'> = async () => 'play';
let asked: () => void = () => undefined;
export const setAskWindow = (f: typeof askWindow, done: () => void): void => void ((askWindow = f), (asked = done));

/** Play was pressed (anywhere in Steam). True: held back, it starts by itself in a moment. */
export function hold(action: number, id: number, what: string, o: { on: boolean; cancel: (action: number) => void; io: Io }): boolean {
	if (what !== 'LaunchApp' || !o.on) return false;
	if ((passing.get(id) ?? 0) > Date.now()) {
		passing.delete(id);
		return false; // our own start
	}
	o.cancel(action);
	if (holding.has(id)) return true; // pressed again while it waits
	holding.add(id);
	void beforePlay({
		...o.io,
		run: () => {
			passing.set(id, Date.now() + 30_000);
			o.io.run();
		},
	}).finally(() => holding.delete(id));
	return true;
}

/** After playing: like Steam's own cloud, silent unless there is something to choose. */
async function afterPlaying(id: number): Promise<void> {
	for (let n = 0; n < 5; n++) {
		await pause(n ? 20_000 : 8000);
		await Promise.race([copyDone(id), never(150_000)]); // the copy of what was just played comes first
		if (!isOn(id) || (await about(id)).playing) return;
		const a = await sync(id, false).done;
		if (a.ok && a.did === 'ask') return toast('Choose a save', careTitle(id) ?? 'Your game', 'It was also played somewhere else', undefined, () => openCloud(id));
		if (a.ok || !['running', 'inUse', 'busy', 'locked', 'otherJob', 'cloudChanged'].includes(a.why ?? '')) return;
	}
}

/** The same start as Steam's own Play button. */
function startGame(id: number): void {
	asked();
	G.SteamClient.Apps.RunGame(G.appStore?.GetAppOverviewByAppID?.(id)?.GetGameID?.() ?? String(id), '', -1, 100);
}

export function startCloudSaves(): void {
	const A = G.SteamClient;
	G.__gpeCloudPlay = { hold, startGame, pretend: pretendCloud, preview: previewCloud, sync: syncNow };
	addStat();
	void load().catch(() => undefined);
	G.__gpeCloudStarts?.unregister?.();
	G.__gpeCloudStarts = registered('cloud saves before playing', A?.Apps, 'RegisterForGameActionStart', (action: number, game: string | number, what: string) => {
		const id = appidOf(game) >>> 0;
		if (!live || !on.has(id) || running(id) || known(id).why === 'noCloud') return; // (asked again after playing)
		const seen = getLibraryDocument()?.hasFocus() === true;
		hold(action, id, what, { on: true, cancel: (a) => A.Apps.CancelGameAction(a), io: { sync: (p, f) => sync(id, false, p, f), ask: (a, bad) => askWindow(id, a, bad, seen), run: () => startGame(id) } });
	});
	G.__gpeCloudEnds?.unregister?.();
	G.__gpeCloudEnds = registered('cloud saves after playing', A?.GameSessions, 'RegisterForAppLifetimeNotifications', (e: { unAppID: number; bRunning: boolean }) => {
		const id = (shortcutOfLaunch(e.unAppID) || e.unAppID) >>> 0;
		if (!e.bRunning && live && cloudStoreOf(id)) void joined(id).then(() => (isOn(id) ? afterPlaying(id) : undefined)).catch((x) => console.warn('[GamePageEnhancer] cloud save after playing: ' + String(x)));
	});
}

// ---- play bar -----------------------------------------------------------------------------------------------------------------------------

export const CLOUD_ICONS = {
	cloud: 'M7 18a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18 10.3a3.9 3.9 0 0 1-.6 7.7z',
	ok: 'M7 18a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18 10.3a3.9 3.9 0 0 1-.6 7.7zM9.3 13l2 2 3.7-3.7',
	warn: 'M7 18a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18 10.3a3.9 3.9 0 0 1-.6 7.7zM12 10v3M12 15.5v.1',
	off: 'M7 18a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18 10.3a3.9 3.9 0 0 1-.6 7.7zM4 4l16 16',
	sync: 'M20 11a8 8 0 0 0-14.5-3.5M4 4v4h4M4 13a8 8 0 0 0 14.5 3.5M20 20v-4h-4',
};
export type Stat = { icon: keyof typeof CLOUD_ICONS; text: string; tone?: 'ok' | 'warn' };
export function cloudStat(on: boolean, k: Known): Stat {
	if (!on) return { icon: 'off', text: 'Off' };
	if (k.busy) return { icon: 'sync', text: 'Syncing' };
	if (k.why === 'noCloud') return { icon: 'off', text: 'Has none' };
	if (k.ask) return { icon: 'warn', text: 'Choose a save', tone: 'warn' };
	if (k.why || !k.last) return { icon: 'warn', text: 'Not synced yet', tone: 'warn' };
	return { icon: 'ok', text: 'Up To Date', tone: 'ok' };
}
let openIt: (appid: number) => void = () => undefined;
export const openCloud = (appid: number): void => openIt(appid);
export const setCloudWindow = (f: typeof openIt): void => void (openIt = f);
/** "Cloud saves..." in the game menu: also when the play bar item is hidden. */
export const cloudMenuOn = (appid: number): boolean => shown() && !!cloudStoreOf(appid);
/** Pictures and diagnostics: shown on the open page instead of the real state. */
let pretended: Stat | undefined;
export function pretendCloud(s?: Stat): void {
	pretended = s;
	show();
	refresh();
}
const statFor = (appid: number): Stat | null => pretended ?? (shown() && cloudStoreOf(appid) ? cloudStat(isOn(appid), known(appid)) : null);
function refresh(): void {
	const id = getCurrentAppid();
	if (id) setStat('cloudsync', id, statFor(id));
}
/** Registered at start, not while the modules load: they import each other. */
function addStat(): void {
	setPlaybarAbsent('cloudsync', true); // until the backend says it is live
	registerStat<Stat>({
		id: 'cloudsync',
		label: 'Cloud status',
		scopes: ['nonsteam'],
		build: (doc, s) =>
			statBox(doc, { d: CLOUD_ICONS[s.icon], label: 'Cloud status', text: s.text, color: s.tone === 'warn' ? '#f0b45a' : s.tone === 'ok' ? '#7cc576' : '', title: 'Open Cloud saves', spin: s.icon === 'sync' }, () => openCloud(getCurrentAppid() ?? 0)),
		compute: async (appid: number) => (await joined(appid).catch(() => undefined), statFor(appid)),
	});
}
