import { asJson } from './bridge';
import { afterFirstRun } from './firstRun';
import { getAllMatches, isExcluded } from './matchStore';
import { resolveSteamId3 } from './steamUser';

/**
 * Once a day, in the background: every matched non-Steam game's achievement list (the game's own steam_settings file + Steam's schema)
 * is read into the backend's permanent memory (achievement_data/known_<id>.json), so a game update or a developer deleting achievements
 * can never turn unlocks back into raw ids, even for games whose page was not opened since (TerraScape lost 16 this way, 2026-11-30).
 * Slow on purpose: one game every GAP_MS, starting START_MS after Steam opens (local reads; Steam's schema only when its cache is stale).
 */

const KEY = 'gpe-achmemory-day';
const START_MS = 90_000;
const GAP_MS = 1500;
const log: string[] = [];
let running = false;

const today = () => new Date().toISOString().slice(0, 10);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function pass(force = false): Promise<number> {
	if (running || (!force && localStorage.getItem(KEY) === today())) return 0;
	running = true;
	let done = 0;
	try {
		const id3 = (await resolveSteamId3()) ?? '';
		for (const [shortcut, real] of getAllMatches()) {
			if (isExcluded(shortcut)) continue;
			try {
				const r = asJson<{ ok: boolean; known?: number }>(await backend.remember_achievements(real, shortcut, id3));
				if (r.ok) done++;
			} catch (e) {
				log.push(`${real}: ${String(e)}`);
			}
			await wait(GAP_MS);
		}
		localStorage.setItem(KEY, today());
		log.push(`${today()}: ${done} games remembered`);
		if (log.length > 30) log.splice(0, log.length - 30);
	} finally {
		running = false;
	}
	return done;
}

export function startAchievementMemory() {
	setTimeout((): void => afterFirstRun(() => void pass().catch((): void => {})), START_MS);
}

// debugging aid (CDP): `await __gpeAchMemory.run()` runs the pass now (ignores the once-a-day mark), `.log()`, `.status()`
(globalThis as any).__gpeAchMemory = {
	run: () => pass(true),
	log: () => log.slice(),
	status: () => ({ running, lastDay: localStorage.getItem(KEY) }),
};
