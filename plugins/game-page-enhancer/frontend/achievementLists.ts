import { getAutoAchLists } from './prefs';
import { asJson } from './bridge';
import { addIcons, getRow, scanGame } from './emulators';
import { snapshotMembers, snapshotSave, snapshotStatus } from './emulatorSnapshot';
import { afterFirstRun } from './firstRun';
import { clearAchievementCache, getAllMatches, getMatchInfo, isExcluded, onMatchesChanged } from './matchStore';

/**
 * The achievement list of a matched game's emulator, kept right without a click (backend: emulators.sync_list):
 * - a game with no list gets one, once (marked in achievement_lists.json, so an Undo stays undone);
 * - when a game's match is corrected, a list this plugin wrote for the other game is replaced (the old file stays as .gpe-bak).
 * A list someone else put there is never touched here (the emulator card offers that, after a confirmation). Only a match the user set, or an
 * exact name match, counts: these are files in the game's folder. Slow and silent on purpose.
 */

const SURE = 0.95; // the matcher's exact-name score is 0.98; 0.93 is a match on a folder / exe name, 0.75 one the name only contains
const START_MS = 120_000;
const EVERY_MS = 3 * 60 * 60_000;
const GAP_MS = 2000;
const RETRY_MS = 24 * 60 * 60_000; // no emulator there yet, or no list to be had (none on Steam / offline)

type Mark = { appid: number; status: string; at: number };
export type SyncResult = { ok: boolean; action?: 'added' | 'replaced' | 'present' | 'no_list' | 'other'; appid_fixed?: boolean; count?: number; icons?: string[]; error?: string };
export type ListState = { ok: boolean; has?: boolean; matches?: boolean; pictures_missing?: number; appid_files?: Array<{ path: string; value: string }>; count?: number };

const log: string[] = [];
const note = (s: string) => {
	log.push(`${new Date().toISOString().slice(11, 19)} ${s}`);
	if (log.length > 200) log.shift();
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let running = false;
let queue: Promise<unknown> = Promise.resolve(); // one game at a time, pass and corrections alike

export function sureMatch(shortcut: number): number {
	const m = getMatchInfo(shortcut);
	if (!m?.appid || m.appid <= 0 || isExcluded(shortcut)) return 0;
	return m.source === 'manual' || (m.confidence ?? 0) >= SURE ? m.appid : 0;
}

export async function listState(real: number, settingsDir: string): Promise<ListState> {
	return asJson<ListState>(await backend.emu_sync_list(real, settingsDir, 'check'));
}

/**
 * A snapshot of the settings folder would call a list written here a change, and offer to restore the other game's: it is taken again
 * after the write, but only when nothing else differed from it (returns that second step).
 */
async function followSnapshot(shortcut: number, settingsDir: string): Promise<() => Promise<unknown>> {
	const row = getRow(shortcut);
	const member = row && (await snapshotMembers(shortcut, row.installs)).find((m) => m.settings === settingsDir);
	if (!row || !member) return async () => {};
	const s = await snapshotStatus(member.key, row.dir);
	const ours = (f: string) => /(^|[\\/])(achievements\.json|steam_appid\.txt)$|^images[\\/]/i.test(f);
	if (!s.exists || ![...(s.changed ?? []), ...(s.missing ?? [])].every(ours)) return async () => {};
	return () => snapshotSave(member.key, row.dir, settingsDir);
}

/** One install: the list (and pictures) made to be `real`'s. `force` only after the user confirmed. */
export async function syncList(shortcut: number, real: number, settingsDir: string, mode: 'fill' | 'correct' | 'force'): Promise<SyncResult> {
	const retake = await followSnapshot(shortcut, settingsDir);
	const r = asJson<SyncResult>(await backend.emu_sync_list(real, settingsDir, mode));
	// sequential: the batched way opens a console window for a moment
	if (r.ok && r.icons?.length) await addIcons(settingsDir, r.icons, undefined, true);
	if (r.ok && (r.action === 'added' || r.action === 'replaced' || r.appid_fixed)) await retake();
	return r;
}

async function marks(): Promise<Record<string, Mark>> {
	const m = asJson<{ marks?: Record<string, Mark> }>(await backend.ach_list_marks()).marks;
	return m && !Array.isArray(m) ? m : {};
}

/** Deals with one game. `dry`: says what it would look at, writes nothing. */
async function one(shortcut: number, real: number, correct: boolean, dry = false): Promise<string> {
	const row = await scanGame(shortcut);
	const installs = (row?.installs ?? []).filter((i) => i.family === 'gbe' && i.settings && !i.shadowed && i.live !== false);
	if (!installs.length) return 'no_emulator';
	const done: string[] = [];
	for (const i of installs) {
		const s = await listState(real, i.settings!); // most games need nothing: only a look, then
		const seen = !s.has ? (s.count ? 'would_add' : 'no_list') : s.matches === false ? 'other' : 'present';
		// pictures: a download cut short (Steam closed, the plugin reloaded) is picked up again
		if (dry || !(seen === 'would_add' || !!s.pictures_missing || (correct && (seen === 'other' || !!s.appid_files?.[0])))) {
			done.push(seen);
			continue;
		}
		const r = await syncList(shortcut, real, i.settings!, correct ? 'correct' : 'fill');
		if (!r.ok) return 'failed';
		done.push(r.action ?? 'present');
		if (r.action === 'added' || r.action === 'replaced' || r.appid_fixed) note(`${row!.name}: ${r.action}${r.appid_fixed ? ', AppID file corrected' : ''} (${real})`);
	}
	if (!dry && done.some((d) => d === 'added' || d === 'replaced')) {
		clearAchievementCache();
		await scanGame(shortcut);
	}
	return ['would_add', 'added', 'replaced', 'other', 'no_list'].find((s) => done.includes(s)) ?? 'present';
}

async function handle(shortcut: number, changed: boolean, seen: Record<string, Mark>): Promise<boolean> {
	const real = sureMatch(shortcut);
	if (!real) return false;
	const mark = seen[String(shortcut)];
	const correct = changed || (!!mark && mark.appid !== real);
	const retry = mark && (mark.status === 'no_emulator' || mark.status === 'no_list') && Date.now() - mark.at * 1000 > RETRY_MS;
	if (mark && !correct && !retry) return false;
	const status = await one(shortcut, real, correct);
	if (status !== 'failed') await backend.ach_list_mark(shortcut, real, status);
	return true;
}

function enqueue<T>(job: () => Promise<T>): Promise<T> {
	const next = queue.then(job, job);
	queue = next.catch((): void => {});
	return next;
}

async function pass(): Promise<number> {
	if (running) return 0;
	running = true;
	let done = 0;
	try {
		const seen = await marks();
		const apps = (globalThis as any).appStore;
		for (const [shortcut] of getAllMatches()) {
			if (apps?.GetAppOverviewByAppID && !apps.GetAppOverviewByAppID(shortcut)) continue; // a match kept from a shortcut that is gone
			try {
				if (!(await enqueue(() => handle(shortcut, false, seen)))) continue;
				done++;
			} catch (e) {
				note(`${shortcut}: ${String(e)}`);
			}
			await wait(GAP_MS);
		}
		note(`pass done: ${done} games looked at`);
	} finally {
		running = false;
	}
	return done;
}

export function startAchievementLists() {
	const g = globalThis as any;
	clearInterval(g.__gpeAchListsTimer); // a hot reload of this plugin
	const run = (): void => void (getAutoAchLists() ? pass().catch((e): void => note(String(e))) : undefined);
	setTimeout((): void => afterFirstRun(run), START_MS);
	g.__gpeAchListsTimer = setInterval(run, EVERY_MS);
	// a match the user changes is dealt with at once; newly guessed ones wait for the next pass
	let known = new Map(getAllMatches());
	onMatchesChanged(() => {
		const now = new Map(getAllMatches());
		for (const [shortcut, real] of now) {
			const before = known.get(shortcut);
			if (before && before !== real && getAutoAchLists()) void enqueue(async () => handle(shortcut, true, await marks())).catch((e): void => note(`${shortcut}: ${String(e)}`));
		}
		// a removed match keeps its old AppID here, so matching it again to another game still counts as a change
		known = new Map([...known, ...now]);
	});
}

// debugging aid (CDP): `await __gpeAchLists.dry()` says what a pass would find (writes nothing), `.run()`, `.one(shortcut)`, `.log()`, `.status()`
(globalThis as any).__gpeAchLists = {
	run: pass,
	one: (shortcut: number) => enqueue(async () => handle(shortcut, false, {})),
	dry: async (only?: number[]) => {
		const out: Array<[number, number, string]> = [];
		for (const [shortcut] of getAllMatches()) {
			const real = sureMatch(shortcut);
			if (!real || (only && !only.includes(shortcut))) continue;
			out.push([shortcut, real, await enqueue(() => one(shortcut, real, false, true))]);
		}
		return out;
	},
	log: () => log.slice(),
	status: () => ({ running }),
};
