import { applyOfficial, type ArtSlot, type ArtState, getApplied, getArtSizes, getArtState, SLOTS } from './artwork';
import { asJson } from './bridge';
import { breaks } from './diag/breaks';
import { getAllMatches, getOverride, isShortcutApp, onMatchesChanged } from './matchStore';
import { artNoFallback, artPreferSgdb, artReplaceCustom, artReplaceOfficial, artReplaceStylized, getArtOnMatch, isIconLocked } from './prefs';
import { applySgdb, DEFAULT_FILTERS, loadFilters, loadPictures, type SgdbItem } from './sgdb';
import { resolveSteamId3 } from './steamUser';
import { getLook, isCoverFile, retireCover } from './stylizer';

/**
 * Artwork for non-Steam games without opening the artwork window: the moment a game gets its Steam match (Settings, Artwork; off by
 * default), and for the games picked under "Your Games". Both follow the same choices: Steam or SteamGridDB first, and which pictures may be
 * replaced. Nothing that holds a picture is touched unless its kind is switched on, and the user's own pictures are copied away first.
 *
 * It listens to the match list itself, not to the places that make a match (page visit, settings, pasted address, store id), so a new way of
 * matching is covered without a change here. Matches that already exist when Steam starts are never touched.
 */

/** What a slot holds. `wrong`: ours, from another match, or a stand-in. `sgdb`: put there by this file. `unsure`: a stylized cover or the user's own. */
export type Held = 'empty' | 'wrong' | 'official' | 'sgdb' | 'custom' | 'stylized' | 'unsure';
export type Rules = { sgdb: boolean; official: boolean; custom: boolean; stylized: boolean; /** only the preferred source */ alone?: boolean };
export const artRules = (): Rules => ({ sgdb: artPreferSgdb.get(), official: artReplaceOfficial.get(), custom: artReplaceCustom.get(), stylized: artReplaceStylized.get(), alone: artNoFallback.get() });

/** Which source is asked first; the other one fills what it does not have (Steam often has no logo or hero for an older game), unless switched off. */
export const sourcesFor = (r: Rules): Array<'steam' | 'sgdb'> => (breaks.artother ? ['steam'] : r.sgdb ? ['sgdb', 'steam'] : ['steam', 'sgdb']).slice(0, r.alone && !breaks.artalone ? 1 : 2) as Array<'steam' | 'sgdb'>;

/** `any`: take the other source when the preferred one has nothing. `only`: there is a picture already, so it only gives way to the preferred source. */
export function planFor(held: Held, r: Rules): 'any' | 'only' | null {
	if (held === 'empty' || held === 'wrong') return 'any';
	const ok =
		held === 'official' ? r.official
		: held === 'custom' ? r.custom
		: held === 'sgdb' ? r.custom && !r.sgdb // already from the preferred source otherwise
		: held === 'stylized' ? r.stylized
		: r.stylized && r.custom;
	return ok ? 'only' : null;
}

type Rec = { real: number; ext: string; sig?: string };
/** The same file as the one noted: its type, and its size when both are known (another picture of the same type is the user's own). */
const sameFile = (file: string, ext: string, len: number | undefined, size: number | undefined) => file.toLowerCase().endsWith('.' + ext) && (!len || !size || Math.ceil(size / 3) * 4 === len);

export function heldIn(slot: ArtSlot, real: number, file: string | undefined, size: number | undefined, applied: Rec | undefined, sgdb: { real: number; size: number; ext: string } | undefined, cover: boolean | null | undefined): Held {
	if (slot === 'icon') {
		// an icon has no file that tells whose it is: one we did not put there counts as the user's own
		if (sgdb) return sgdb.real === real ? 'sgdb' : 'wrong';
		return applied ? (applied.real === real ? 'official' : 'wrong') : 'custom';
	}
	if (!file) return 'empty';
	if (cover) return 'stylized';
	if (cover === null) return 'unsure';
	if (sgdb && size === sgdb.size && file.toLowerCase().endsWith('.' + sgdb.ext)) return sgdb.real === real ? 'sgdb' : 'wrong';
	if (applied && sameFile(file, applied.ext, Number(applied.sig?.split(':')[0]) || 0, size)) return applied.real === real ? 'official' : 'wrong';
	return 'custom';
}

// ---- pictures from SteamGridDB this file applied (kept apart from the official ones: those get refreshed, these never) -----------------

const KEY_SGDB = 'gpe-art-auto-sgdb-v1';
type SgdbRec = { real: number; size: number; ext: string };
function sgdbAll(): Record<string, Partial<Record<ArtSlot, SgdbRec>>> {
	try {
		const raw = JSON.parse(localStorage.getItem(KEY_SGDB) ?? '{}');
		return raw && typeof raw === 'object' ? raw : {};
	} catch {
		return {};
	}
}
function noteSgdb(appid: number, slot: ArtSlot, rec: SgdbRec | null) {
	const all = sgdbAll();
	if (!rec && !all[appid]?.[slot]) return;
	const of = (all[appid] ??= {});
	if (rec) of[slot] = rec;
	else delete of[slot];
	if (!Object.keys(of).length) delete all[appid];
	try {
		localStorage.setItem(KEY_SGDB, JSON.stringify(all));
	} catch {
		/* not kept: the picture counts as the user's own */
	}
}

/** The picture taken without asking: the best rated still one with the game's name on it, in English or without a language, nothing adult or joking. */
export function pickSgdb(slot: ArtSlot, list: SgdbItem[]): SgdbItem | undefined {
	const fits = list.filter((i) => !i.nsfw && !i.humor && !i.epilepsy && !i.animated && (!(i as { language?: string }).language || (i as { language?: string }).language === 'en'));
	return (slot === 'logo' || slot === 'icon' ? fits.find((i) => i.style === 'official') : undefined) ?? fits[0];
}
const PLAIN: Partial<Record<ArtSlot, string[]>> = { capsule: ['alternate', 'white_logo', 'material'], wide: ['alternate', 'white_logo', 'material'], hero: ['alternate', 'material'], logo: ['official', 'white', 'custom'] };

async function fromSgdb(slot: ArtSlot, appid: number, real: number, replacing: boolean): Promise<boolean> {
	const f = loadFilters();
	// the styles and sizes chosen in the artwork window count here too
	const r = await loadPictures(slot, { by: 'steam', id: real }, { ...DEFAULT_FILTERS, styles: { ...PLAIN, ...f.styles }, dims: f.dims, humor: false, animatedArt: false }, 0);
	const item = r.ok ? pickSgdb(slot, r.data) : undefined;
	if (!item || (await applySgdb(SLOTS.find((s) => s.slot === slot)!, appid, item, replacing)) !== 'applied') return false;
	const file = (await getArtState(appid))?.[slot];
	const size = (await getArtSizes(appid))[slot] ?? 0;
	noteSgdb(appid, slot, slot === 'icon' ? { real, size: 0, ext: 'png' } : file && size ? { real, size, ext: file.split('.').pop()!.toLowerCase() } : null);
	return true;
}

async function fromSteam(slot: ArtSlot, appid: number, real: number, file?: string): Promise<boolean> {
	if ((await applyOfficial(SLOTS.find((s) => s.slot === slot)!, appid, real, !!file, file)) !== 'applied') return false;
	noteSgdb(appid, slot, null);
	return true;
}

/** Matches in `now` that are new or point at another game than in `before`. */
export const freshMatches = (before: Map<number, number>, now: Array<[number, number]>): Array<[number, number]> => now.filter(([id, real]) => before.get(id) !== real);

let known: Map<number, number> | null = null;
let held = false;
let queue: Promise<unknown> = Promise.resolve();

/** Restoring a backup brings back many matches, and its own pictures: the next change of the list is only noted. */
export const holdAutoArt = (on: boolean): void => void (held = on);

/** One game, slot by slot, by the rules. `still` is asked before every slot. Resolves to the number of pictures set. */
async function fillGame(appid: number, real: number, still: () => boolean, newIcon = false): Promise<number> {
	const rules = artRules();
	const id3 = await resolveSteamId3();
	if (!id3 || !still()) return 0;
	let n = 0;
	for (const { slot } of SLOTS) {
		if (!still()) break;
		if (slot === 'icon' && isIconLocked(appid)) continue;
		// looked at right before each one: the user (or the importer) may have set a picture meanwhile
		const state: ArtState | null = await getArtState(appid);
		if (!state) break;
		const file = slot === 'icon' ? undefined : state[slot];
		const cover = slot === 'capsule' && file && getLook(appid) ? await isCoverFile(file) : undefined;
		const held = heldIn(slot, real, file, file ? (await getArtSizes(appid))[slot] : undefined, getApplied(appid)[slot], sgdbAll()[appid]?.[slot], cover === false ? undefined : cover);
		const plan = slot === 'icon' && newIcon ? 'any' : planFor(held, rules);
		if (!plan) continue;
		// the user's own pictures and covers are copied to the kept originals first; no copy, no change
		const own = held === 'custom' || held === 'stylized' || held === 'unsure';
		const keep = file ?? (slot === 'icon' && !newIcon ? state.icon : undefined); // an icon in Steam's folder; one from elsewhere stays where it is
		if (keep && own && !asJson<{ ok: boolean }>(await backend.art_keep_original(id3, keep.replace(/^.*[\\/]/, ''), true)).ok) continue;
		const order = sourcesFor(rules);
		let done = false;
		for (const from of plan === 'any' ? order : order.slice(0, 1)) {
			done = from === 'sgdb' ? await fromSgdb(slot, appid, real, !!file) : await fromSteam(slot, appid, real, file);
			if (done) break;
		}
		if (!done) continue;
		n++;
		if (held === 'stylized' || held === 'unsure') await retireCover(appid);
	}
	if (n) {
		console.log(`[GamePageEnhancer] ${n} picture(s) set for ${appid}, matched to ${real}`);
		window.dispatchEvent(new CustomEvent('gpe-art-changed', { detail: { appid } }));
	}
	return n;
}

/** Artwork for a list of games, one after the other, behind whatever is already being fetched. */
export function getArtworkFor(appids: number[], onStep: (i: number, of: number) => void): Promise<{ pictures: number; games: number; unmatched: number }> {
	const todo = appids.map((id) => [id, getOverride(id) ?? 0] as const).filter(([id, real]) => real > 0 && isShortcutApp(id));
	const job = queue.then(async () => {
		const out = { pictures: 0, games: 0, unmatched: appids.length - todo.length };
		for (const [i, [id, real]] of todo.entries()) {
			onStep(i + 1, todo.length);
			const n = await fillGame(id, real, () => getOverride(id) === real).catch(() => 0);
			out.pictures += n;
			if (n) out.games++;
		}
		return out;
	});
	queue = job.catch((): undefined => undefined);
	return job;
}

/** A game that was just added: every empty place, and its icon (so far only the one from its exe). */
export function fillAdded(appid: number, real: number, still: () => boolean): Promise<unknown> {
	const job = queue.then(() => fillGame(appid, real, still, true));
	queue = job.catch((): undefined => undefined);
	return job;
}

// the match can be undone or changed while a game waits its turn
const fill = (appid: number, real: number) => fillGame(appid, real, () => getArtOnMatch() && getOverride(appid) === real && isShortcutApp(appid));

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

// debugging aid (CDP)
(globalThis as any).__gpeAutoArt = { getArtworkFor, fillAdded, artRules };
