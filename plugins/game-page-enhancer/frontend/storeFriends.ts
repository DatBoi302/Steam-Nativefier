import { useEffect, useState } from 'react';
import { accountsNow, onAccounts } from './accounts';
import { asJson } from './bridge';
import { breaks } from './diag/breaks';
import { importRecords } from './importer';
import { getFriendStores, getStoreLookup } from './prefs';

/**
 * Friends from the signed-in Xbox, Epic and GOG accounts who played the game on screen (backend/storefriends.lua), for Steam's own box
 * "Friends who play" (friendsBox.tsx). Read only. A person the stores themselves say is the same one is shown once: Epic tells which Steam
 * account and which Xbox name a friend linked. Nothing is ever joined by a name that merely looks alike.
 */

export type FriendStore = 'xbox' | 'epic' | 'gog';
export const FRIEND_STORES: FriendStore[] = ['xbox', 'epic', 'gog'];
type Raw = { store: FriendStore; id: string; name: string; pic?: string; /** Xbox, GOG: minutes played */ min?: number; now?: boolean; /** Epic: unlocked, and of how many */ n?: number; of?: number; steam?: string; tag?: string };
export type StoreFriend = { key: string; name: string; pic?: string; now: boolean; min: number; steam?: string; in: Raw[] };
type Answer = { ok: boolean; people?: Raw[]; more?: boolean; why?: string };

const AGAIN = 5 * 60_000; // who plays now
const cache = new Map<number, { at: number; list: StoreFriend[] }>();
const running = new Map<number, Promise<void>>();
const listeners = new Set<() => void>();
const problems = new Map<FriendStore, string>();
let mock: Raw[] | null = null;

const rows = (v: unknown): Raw[] => (Array.isArray(v) ? v : []);

/** One entry per person, most played first. Pure. */
export function join(raw: Raw[]): StoreFriend[] {
	const out: StoreFriend[] = [];
	for (const r of [...raw].sort((a, b) => FRIEND_STORES.indexOf(a.store) - FRIEND_STORES.indexOf(b.store))) {
		if (!r?.id || !r.name) continue;
		const tag = r.tag?.toLowerCase();
		const same = r.store === 'epic' && tag && !breaks.friendtwice ? out.find((p) => p.in.some((x) => x.store === 'xbox' && x.name.toLowerCase() === tag)) : undefined;
		if (same) {
			same.in.push(r);
			same.steam ??= r.steam;
		} else out.push({ key: r.store + r.id, name: r.name, pic: r.pic, now: false, min: 0, steam: r.steam, in: [r] });
	}
	for (const p of out) {
		p.now = p.in.some((x) => x.now);
		p.min = Math.max(...p.in.map((x) => x.min ?? 0));
	}
	return out.sort((a, b) => Number(b.now) - Number(a.now) || b.min - a.min || Math.max(...b.in.map((x) => x.n ?? 0)) - Math.max(...a.in.map((x) => x.n ?? 0)) || a.name.localeCompare(b.name));
}

/** How many boxes on screen want this game. */
const wanted = new Map<number, number>();
let last: Promise<void> = Promise.resolve(); // one game after the other

/**
 * A store is read in parts. After each part everything else gets as long as that part took: the backend answers one call at a time.
 * A page that was left is not read on (null); the backend keeps how far it was.
 */
export async function readParts<T extends { more?: boolean }>(call: () => Promise<T | undefined>, here: () => boolean, rest = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<T | undefined | null> {
	let a: T | undefined;
	for (let i = 0; i < 60; i++) {
		if (!here() && !breaks.friendleft) return null;
		const t = performance.now();
		a = await call();
		if (!a?.more) break;
		await rest(Math.min(4000, Math.max(200, performance.now() - t)));
	}
	return a;
}

async function ask(real: number, appid: number): Promise<void> {
	const accounts = await accountsNow();
	const rec = importRecords()[String(appid)];
	const raw: Raw[] = [];
	const put = (): void => {
		cache.set(real, { at: Date.now(), list: join(raw) });
		listeners.forEach((l) => l());
	};
	for (const store of getFriendStores()) {
		if (!accounts?.[store]?.signedIn) continue;
		const a = await readParts(
			async () => asJson<Answer>(await backend.store_friends(store, real, rec?.store !== store ? '' : store === 'epic' ? rec.ns ?? '' : store === 'gog' ? rec.id : '', getStoreLookup())) ?? undefined,
			() => wanted.has(real),
		);
		if (a === null) return void cache.delete(real);
		if (a?.ok) problems.delete(store);
		else problems.set(store, a?.why ?? 'no answer');
		raw.push(...rows(a?.people));
		put();
	}
	put();
}

function load(real: number, appid: number): void {
	const c = cache.get(real);
	if (mock || running.has(real) || (c && Date.now() - c.at < AGAIN)) return;
	running.set(
		real,
		(last = last.then(() => ask(real, appid)))
			.catch((e) => console.warn('[GamePageEnhancer] friends of other stores: ' + String(e)))
			.finally(() => running.delete(real)),
	);
}

/** The people to add to the box of this game; empty until something is known. */
export function useStoreFriends(real: number, appid: number): StoreFriend[] {
	const [, tick] = useState(0);
	useEffect(() => {
		const draw = (): void => tick((n) => n + 1);
		listeners.add(draw);
		wanted.set(real, (wanted.get(real) ?? 0) + 1);
		const off = onAccounts(() => {
			cache.clear();
			load(real, appid);
		});
		load(real, appid);
		return () => {
			listeners.delete(draw);
			const n = (wanted.get(real) ?? 1) - 1;
			if (n) wanted.set(real, n);
			else wanted.delete(real);
			off();
		};
	}, [real, appid]);
	const on = getFriendStores();
	if (mock) return join(mock);
	const list = cache.get(real)?.list ?? [];
	return on.length === FRIEND_STORES.length ? list : list.filter((p) => p.in.some((x) => on.includes(x.store)));
}

/** The setting changed: asked again when the box is drawn. */
export const forgetStoreFriends = (): void => cache.clear();

/** For Run diagnostics: made-up people, never a store. */
export function setFriendsMock(list: Raw[] | null): void {
	mock = list;
	listeners.forEach((l) => l());
}
/** Counts and problems only, no names. */
export const storeFriendsStatus = () => ({ games: Object.fromEntries([...cache].map(([k, v]) => [k, v.list.length])), problems: Object.fromEntries(problems) });

export function tell(p: StoreFriend): string {
	const part = (r: Raw): string => {
		if (r.store !== 'epic') return (r.store === 'xbox' ? 'Xbox' : 'GOG') + (r.now ? ', playing now' : '') + (r.min ? `, ${r.min < 60 ? `${r.min} min` : `${(r.min / 60).toLocaleString(undefined, { maximumFractionDigits: 1 })} hours`}` : '');
		return 'Epic Games' + (r.n ? `, ${r.n}${r.of ? ` of ${r.of}` : ''} achievements` : '');
	};
	return `${p.name} · ${p.in.map(part).join(' · ')}`;
}
export const profileUrl = (p: StoreFriend): string => {
	const r = p.in[0];
	if (r.store === 'gog') return `https://www.gog.com/u/${encodeURIComponent(r.name)}`;
	return r.store === 'xbox' ? `https://www.xbox.com/play/user/${encodeURIComponent(r.name)}` : `https://store.epicgames.com/u/${encodeURIComponent(r.id)}`;
};
(globalThis as any).__gpeFriends = { status: storeFriendsStatus, mock: setFriendsMock };
