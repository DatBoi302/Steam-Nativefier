import { applyOfficial, getApplied, getArtState, isOurOfficial, SLOTS, type ArtSlot, type ArtState } from './artwork';
import { getAllMatches, getOverride, isShortcutApp, onMatchesChanged } from './matchStore';
import { getArtOnMatch } from './prefs';

/**
 * Steam's official artwork the moment a non-Steam game gets its Steam match (Settings, Artwork; off by default).
 *
 * It listens to the match list itself, not to the places that make a match (page visit, settings, pasted address, store id), so a new way of
 * matching is covered without a change here. Matches that already exist when Steam starts are never touched.
 */

/** The slots a fresh match may fill: empty ones, and ones still holding a picture this plugin put there for another game. Never the user's own. */
export function slotsToFill(state: ArtState, applied: Record<string, { real: number; ext: string }>, real: number, ours: (slot: ArtSlot, file?: string) => boolean): ArtSlot[] {
	return SLOTS.map((s) => s.slot).filter((slot) => {
		const file = state[slot];
		const rec = applied[slot];
		// an icon has no file that tells whose it is: only one we put there ourselves is replaced
		if (slot === 'icon') return !!rec && rec.real !== real;
		if (!file) return true;
		if (!rec || rec.real === real) return false;
		return rec.real ? ours(slot, file) : file.toLowerCase().endsWith('.' + rec.ext); // real 0: a stand-in picture
	});
}

/** Matches in `now` that are new or point at another game than in `before`. */
export const freshMatches = (before: Map<number, number>, now: Array<[number, number]>): Array<[number, number]> => now.filter(([id, real]) => before.get(id) !== real);

let known: Map<number, number> | null = null;
let held = false;
let queue: Promise<unknown> = Promise.resolve();

/** Restoring a backup brings back many matches, and its own pictures: the next change of the list is only noted. */
export const holdAutoArt = (on: boolean): void => void (held = on);

async function fill(appid: number, real: number) {
	// the match can be undone or changed while this waits its turn
	const still = () => getArtOnMatch() && getOverride(appid) === real && isShortcutApp(appid);
	if (!still()) return;
	const state = await getArtState(appid);
	if (!state) return;
	let n = 0;
	for (const slot of slotsToFill(state, getApplied(appid), real, (s, f) => isOurOfficial(appid, s, f))) {
		if (!still()) break;
		const info = SLOTS.find((s) => s.slot === slot)!;
		// looked at again right before writing: the user (or the importer) may have set a picture meanwhile
		const file = (await getArtState(appid))?.[slot];
		if (slot !== 'icon' && file !== state[slot]) continue;
		if ((await applyOfficial(info, appid, real, !!file, file)) === 'applied') n++;
	}
	if (n) {
		console.log(`[GamePageEnhancer] ${n} official picture(s) set for ${appid}, matched to ${real}`);
		window.dispatchEvent(new CustomEvent('gpe-art-changed', { detail: { appid } }));
	}
}

function onChange() {
	const now = getAllMatches();
	const fresh = known && !held ? freshMatches(known, now) : [];
	known = new Map(now);
	if (!getArtOnMatch()) return;
	// one game at a time: matching a whole list must not start hundreds of downloads
	for (const [id, real] of fresh) queue = queue.then(() => fill(id, real)).catch((e) => console.warn('[GamePageEnhancer] artwork for a new match: ' + String(e)));
}

export function startAutoArt() {
	onMatchesChanged(onChange);
}
