import { gameKind } from './gameType';
import { useEffect, useState } from 'react';

/**
 * The example game the settings window draws its pictures with (Artwork, Emulator profile and automation, About, ...). One shared choice:
 *  - the game picked in About, else
 *  - the game whose page the window was opened from (when it has all its pictures), else
 *  - a random one, picked each time the window opens, never one of the last five, and the SAME one on every page while the window is open.
 * Only games with a real cover, wide cover, hero and logo qualify (found by loading them, so a missing file never leaves an empty frame).
 */

const SHORTCUT = 1073741824;
const KEY_RECENT = 'gpe-example-recent';
const KEY_PICK = 'gpe-example-pick';
export const PICTURES = ['p', '', '_hero', '_logo'] as const;
const file = (id: number, key: string, ext: string) => `https://steamloopback.host/customimages/${id}${key}.${ext}`;

let current = 0;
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
	void choose(0);
}

/** Does this game have all four pictures? (loads each, png then jpg). */
const has = new Map<number, Promise<boolean>>();
function complete(id: number): Promise<boolean> {
	let p = has.get(id);
	if (!p) {
		const load = (u: string) => new Promise<boolean>((ok) => {
			const i = new Image();
			i.onload = () => ok(i.naturalWidth > 1);
			i.onerror = () => ok(false);
			i.src = u;
		});
		p = Promise.all(PICTURES.map(async (k) => (await load(file(id, k, 'png'))) || (await load(file(id, k, 'jpg'))))).then((r) => r.every(Boolean));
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

/** The library's own games of one store (by what the importer recorded), art first. */
export function storeGames(kind: string, n = 8): Array<{ appid: number; name: string }> {
	return gamesWithPictures().filter((g) => gameKind(g.appid) === kind).slice(0, n);
}

/** Picks the game for this opening of the window. `from` is the game whose page the window was opened from. */
export async function choose(from: number) {
	const my = ++epoch;
	const pool = gamesWithPictures();
	const pick = getPick();
	let id = 0;
	if (pick && pool.some((g) => g.appid === pick) && (await complete(pick))) id = pick;
	else if (from && pool.some((g) => g.appid === from) && (await complete(from))) id = from;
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
	emit();
}

/** The example game right now (0 until one is found). */
export const exampleGame = () => current;

export function useExampleGame(): number {
	const [, n] = useState(0);
	useEffect(() => {
		const f = () => n((x) => x + 1);
		subs.add(f);
		if (!current && !epoch) void choose(0);
		return () => void subs.delete(f);
	}, []);
	return current;
}
