import { asJson } from './bridge';
import { afterFirstRun } from './firstRun';
import { getAllMatches, isExcluded } from './matchStore';
import { resolveSteamId3 } from './steamUser';

/**
 * In the background: every matched non-Steam game's achievement list (the game's own steam_settings file + Steam's schema) and unlocks are
 * read into the backend's permanent memory (achievement_data/known_<id>.json, progress_<id>.json), so a game update, a developer deleting
 * achievements or an uninstall can never lose them, even for games whose page was not opened since (TerraScape lost 16 this way,
 * 2026-11-30). Runs after Steam opens and every EVERY_MS after that (games also run outside Steam), and for one game when it closes.
 * Slow on purpose: one game every GAP_MS (local reads; Steam's schema only when its cache is stale).
 */

const KEY = 'gpe-achmemory-at'; // when the last pass ran: a UI reload shortly after does not repeat it
const FRESH_MS = 60 * 60_000;
const EVERY_MS = 3 * 60 * 60_000;
const START_MS = 90_000;
const GAP_MS = 1500;
const log: string[] = [];
let running = false;

/** Reads one game's list and unlocks into the backend's memory. */
export async function rememberGame(real: number, shortcut: number): Promise<boolean> {
	const id3 = (await resolveSteamId3()) ?? '';
	return asJson<{ ok: boolean }>(await backend.remember_achievements(real, shortcut, id3)).ok;
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function pass(force = false): Promise<number> {
	if (running || (!force && Date.now() - Number(localStorage.getItem(KEY) ?? 0) < FRESH_MS)) return 0;
	running = true;
	let done = 0;
	try {
		for (const [shortcut, real] of getAllMatches()) {
			if (isExcluded(shortcut)) continue;
			try {
				if (await rememberGame(real, shortcut)) done++;
			} catch (e) {
				log.push(`${real}: ${String(e)}`);
			}
			await wait(GAP_MS);
		}
		localStorage.setItem(KEY, String(Date.now()));
		log.push(`${new Date().toISOString()}: ${done} games remembered`);
		if (log.length > 30) log.splice(0, log.length - 30);
	} finally {
		running = false;
	}
	return done;
}

export function startAchievementMemory() {
	const g = globalThis as any;
	clearInterval(g.__gpeAchMemoryTimer); // a hot reload of this plugin
	const run = (): void => void pass().catch((): void => {});
	setTimeout((): void => afterFirstRun(run), START_MS);
	g.__gpeAchMemoryTimer = setInterval(run, EVERY_MS);
}

// debugging aid (CDP): `await __gpeAchMemory.run()` runs the pass now (ignores the once-a-day mark), `.log()`, `.status()`
(globalThis as any).__gpeAchMemory = {
	run: () => pass(true),
	log: () => log.slice(),
	status: () => ({ running, lastPass: Number(localStorage.getItem(KEY) ?? 0) }),
};
