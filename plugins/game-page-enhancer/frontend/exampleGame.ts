import { gameKind } from './gameType';
import { picSources } from './gamePic';
import { getOverride, isShortcutApp } from './matchStore';
import { useEffect, useState } from 'react';
import { keepPicture } from './pics';
import { breaks } from './diag/breaks';
import { warmShots } from './shots';

/**
 * The example game the settings window draws its pictures with (Artwork, Emulator profile and automation, About, ...). One shared choice:
 *  - the game picked in About, else
 *  - the game whose page the window was opened from (when it has all its pictures), else
 *  - a random one, picked each time the window opens, never one of the last five, and the SAME one on every page while the window is open.
 * Only games with a real cover, wide cover, hero and logo qualify (found by loading them, so a missing file never leaves an empty frame).
 *
 * One game everywhere gets tiresome, so it leads and others play with it: the lead wears the window (backdrop, Overview, About), the sample page and the artwork page.
 * Every other picture has a guest of its own (`useGuest`), and rows of covers come from a shuffled library (`deck`). All drawn anew each time the window opens,
 * then the same until it closes.
 *
 * With About > Influence Artwork the game the Overview's box tells about goes before all of these (overviewArt.ts, `setLead`). It can be a Steam game: the
 * artwork of the window is then its own, while the live previews, which show what is done to non-Steam games, keep the example.
 */

const SHORTCUT = 1073741824;
const KEY_RECENT = 'gpe-example-recent';
const KEY_PICK = 'gpe-example-pick';
export const PICTURES = ['p', '', '_hero', '_logo'] as const;
const file = (id: number, key: string, ext: string) => `https://steamloopback.host/customimages/${id}${key}.${ext}`;

let current = 0;
let worn = 0; // the pick, when it is no example for the previews (a Steam game, or one without all four pictures): the window wears it all the same
let epoch = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

const recent = (): number[] => {
	try {
		return (JSON.parse(localStorage.getItem(KEY_RECENT) ?? '[]') as number[]).slice(0, 5);
	} catch {
		return [];
	}
};
export const getPick = (): number => Number(localStorage.getItem(KEY_PICK) ?? 0) || 0;
export function setPick(id: number) {
	if (id) localStorage.setItem(KEY_PICK, String(id));
	else localStorage.removeItem(KEY_PICK);
	void choose();
}

/** Does this game have all four pictures? (loads each, png then jpg). */
const has = new Map<number, Promise<boolean>>();
window.addEventListener('gpe-art-changed', () => has.clear());
const loads = (u: string, wide = 2): Promise<boolean> =>
	new Promise((ok) => {
		const i = new Image();
		i.onload = () => (keepPicture(u, document, i.naturalWidth * i.naturalHeight), ok(i.naturalWidth >= wide));
		i.onerror = () => ok(false);
		i.src = u;
	});
function complete(id: number): Promise<boolean> {
	let p = has.get(id);
	if (!p) {
		// an icon saved as the wide picture is no picture to show large
		p = Promise.all(PICTURES.map(async (k) => (await loads(file(id, k, 'png'), k === '_logo' ? 2 : 200)) || (await loads(file(id, k, 'jpg'), k === '_logo' ? 2 : 200)))).then((r) => r.every(Boolean));
		has.set(id, p);
	}
	return p;
}

export function gamesWithPictures(): Array<{ appid: number; name: string }> {
	const out: Array<{ appid: number; name: string }> = [];
	try {
		for (const a of (globalThis as any).appStore?.allApps ?? []) if (a.app_type === SHORTCUT && a.custom_images_found) out.push({ appid: a.appid >>> 0, name: String(a.display_name) });
	} catch {
		/* not ready */
	}
	return out;
}

/** Every game that can be looked for in About: the above, games that are on Steam, and Steam's own. */
export function libraryGames(): Array<{ appid: number; name: string }> {
	const out: Array<{ appid: number; name: string }> = [];
	for (const a of (globalThis as any).appStore?.allApps ?? []) if (a.app_type === 1 || (a.app_type === SHORTCUT && (a.custom_images_found || (getOverride(a.appid >>> 0) ?? 0) > 0))) out.push({ appid: a.appid >>> 0, name: String(a.display_name) });
	return out;
}

let seed = Math.floor(Math.random() * 2 ** 31);
/** Another order each time the settings window opens. One game's place does not depend on the others, so a game that is added or removed moves nothing else. */
export function mixed<T>(list: T[], key: (x: T) => number | string, salt = 0): T[] {
	if (breaks.sameart) return list;
	const rank = (k: number | string): number => {
		let h = seed ^ Math.imul(salt + 1, 0x9e3779b1);
		for (const c of String(k)) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
		h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
		return (h ^ (h >>> 13)) >>> 0;
	};
	return list.map((x) => ({ x, r: rank(key(x)) })).sort((a, b) => a.r - b.r).map((o) => o.x);
}
/** The library's games with pictures, shuffled. `salt`: another order of the same opening. */
export const deck = (salt = 0) => mixed(gamesWithPictures(), (g) => g.appid, salt);

/** The library's own games of one store (by what the importer recorded), shuffled. */
export function storeGames(kind: string, n = 8): Array<{ appid: number; name: string }> {
	return deck().filter((g) => gameKind(g.appid) === kind).slice(0, n);
}

/** Picks the game for this opening of the window: the owner's own choice, else another random one every time, wherever the window is opened from. */
export async function choose() {
	const my = ++epoch;
	const pool = gamesWithPictures();
	const pick = getPick();
	let id = 0;
	let own = 0;
	if (pick && pool.some((g) => g.appid === pick) && (await complete(pick))) id = pick;
	if (!id && pick && !breaks.pickown && (await drawable(pick))) own = pick;
	if (!id) {
		const last = recent();
		const order = pool.map((g) => g.appid).filter((x) => !last.includes(x)).sort(() => Math.random() - 0.5);
		const fall = pool.map((g) => g.appid).filter((x) => last.includes(x));
		for (const c of [...order, ...fall]) {
			if (my !== epoch) return;
			if (await complete(c)) {
				id = c;
				break;
			}
		}
	}
	if (my !== epoch) return;
	if (id && id !== current && !recent().includes(id)) localStorage.setItem(KEY_RECENT, JSON.stringify([id, ...recent()].slice(0, 5)));
	current = id;
	worn = own;
	emit();
}

// ---- the guests ----
const GUESTS = 6;
let cast: number[] = [];
let full = false; // all found, or there are no more
let star = 0; // plays the sample page when the lead can not: it needs screenshots, so a game that is on Steam
const onSteam = (id: number): boolean => (getOverride(id) ?? 0) > 0;
/** The settings window opens: a new lead, new guests, a new order. */
export async function openCast(): Promise<void> {
	seed = Math.floor(Math.random() * 2 ** 31);
	const mine = seed;
	const before = cast;
	cast = [];
	full = false;
	star = 0;
	await choose();
	for (const { appid } of deck(1).slice(0, 80)) {
		if (mine !== seed || (cast.length >= GUESTS && star)) break;
		if (appid === current || before.includes(appid) || (cast.length >= GUESTS && !onSteam(appid))) continue;
		if (!(await complete(appid)) || mine !== seed) continue;
		if (cast.length < GUESTS) cast.push(appid);
		if (!star && onSteam(appid)) star = appid;
		emit();
	}
	if (mine !== seed) return;
	full = true;
	emit();
	void warmShots(getOverride(starNow()) ?? 0);
}
const starNow = (): number => {
	const id = lead && leadFull ? lead : current;
	return onSteam(id) || getPick() === id || (lead && leadFull) ? id : star || id;
};
/** The game of one of the previews (0 to 5); 0 until it is found, so none of them starts with another one. */
export function useGuest(i: number): number {
	const id = useExampleGame();
	return breaks.sameart ? id : cast[i] ?? (full ? cast[i % cast.length] ?? id : 0);
}
/** The game of the sample page: the lead, or a guest when the lead is not on Steam and was not picked by hand. */
export function useStar(): number {
	const id = useExampleGame();
	return breaks.sameart ? id : starNow();
}

/** The example game right now (0 until one is found). */
export const exampleGame = () => current;

/** A game with where its pictures are: files of the user's own, and the Steam game it is. */
export function artOf(id: number): { appid: number; real: number } {
	const own = isShortcutApp(id);
	const custom = own || !!(globalThis as any).appStore?.GetAppOverviewByAppID?.(id)?.custom_images_found;
	return { appid: custom ? id : 0, real: own ? getOverride(id) ?? 0 : id };
}
/** The first address that loads, so a game without a wide picture is passed over instead of leaving the window bare. */
async function drawable(id: number): Promise<boolean> {
	const { appid, real } = artOf(id);
	for (const u of picSources(appid, real, 'hero')) if (await loads(u)) return true;
	return false;
}
let led: number[] = [];
let lead = 0;
let leadFull = false;
let turn = 0;
/** The games the artwork follows, best first; none = it follows the example. `next`: the one after the current. */
export async function setLead(ids: number[], next = false): Promise<void> {
	if (!next && ids.join() === led.join()) return;
	led = ids;
	const my = ++turn;
	const put = (id: number, full: boolean): void => {
		if (id === lead && full === leadFull) return;
		lead = id;
		leadFull = full;
		emit();
	};
	if (!ids.length) return put(0, false);
	const from = next ? ids.indexOf(lead) + 1 : 0;
	if (!next) put(ids[0], false); // at once, so the window does not open on one game and turn to another
	for (const id of [...ids.slice(from), ...ids.slice(0, from)]) {
		const ok = await drawable(id);
		if (my !== turn) return;
		if (!ok) continue;
		put(id, false);
		const full = isShortcutApp(id) && (await complete(id));
		if (my === turn) put(id, full);
		return;
	}
	put(0, false);
}
export const artGameNow = (): number => lead || worn || current;
/** The game whose artwork the window wears; `led` = it is the one the Overview's box tells about. */
export function useArtGame(): { id: number; led: boolean } {
	const id = useExampleGame();
	return lead ? { id: lead, led: true } : { id: worn || id, led: false };
}

export function useExampleGame(): number {
	const [, n] = useState(0);
	useEffect(() => {
		const f = () => n((x) => x + 1);
		subs.add(f);
		if (!current && !epoch) void choose();
		return () => void subs.delete(f);
	}, []);
	return lead && leadFull ? lead : current;
}
