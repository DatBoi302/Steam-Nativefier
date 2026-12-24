import { type Achievement, type AchievementData, addListSource } from './matchStore';
import { accountsNow, getAccounts } from './accounts';
import { breaks } from './diag/breaks';
import { asJson } from './bridge';
import { importRecords } from './importer';
import { notifyPrefChanged } from './prefBus';

/**
 * Achievements of Xbox / Microsoft Store games, from the signed-in Xbox account (backend/xboxlive.lua). Read only: the game unlocks, this shows.
 * Names, pictures, progress and dates are Xbox's own, so a game needs no Steam page. Which game a shortcut is stands in its import record
 * (never guessed); its Xbox number is asked once. The last answer of each game is kept in a small database of this page and shown at once, also
 * offline or signed out. An answer that is no list never replaces a copy.
 */

/** What is known of a shortcut's game: Xbox's number for it and how many achievements it has. `id`: the product, so a changed record is noticed. */
type Known = { id: string; title: string; n: number };
type Copy = { who: string; at: number; list: Achievement[]; count?: number };
type Answer = { ok: boolean; who?: string; data?: any; error?: string };

const KNOWN = 'gpe-xbox-titles';
const LONG = 100; // a list up to this long is asked for whole every time; a longer one (up to a megabyte) only when the number of unlocks changed
const MIN_GAP = 25_000; // between two looks at one game; under the minute of the watcher, or a page opened meanwhile makes it skip a turn

const product = (shortcut: number): string | undefined => {
	const r = importRecords()[String(shortcut)];
	return r?.store === 'xbox' && r.id ? r.id : undefined;
};

let known: Record<string, Known> | undefined;
/** Damaged entries are left out, never an error. Pure. */
export function readKnown(text: string | null): Record<string, Known> {
	const out: Record<string, Known> = {};
	try {
		for (const [k, v] of Object.entries((JSON.parse(text || '{}') ?? {}) as Record<string, any>)) if (/^\d+$/.test(k) && /^\d+$/.test(v?.title) && typeof v.id === 'string') out[k] = { id: v.id, title: v.title, n: Number(v.n) || 0 };
	} catch {
		/* damaged: asked again */
	}
	return out;
}
const all = () => (known ??= readKnown(localStorage.getItem(KNOWN)));
const knownOf = (shortcut: number): Known | undefined => {
	const k = all()[String(shortcut)];
	return k && k.id === product(shortcut) ? k : undefined;
};
function setKnown(shortcut: number, k: Known): void {
	if (mock) return; // a test keeps nothing
	const next: Record<string, Known> = {};
	for (const [id, v] of Object.entries(all())) if (product(Number(id))) next[id] = v; // games no longer in Steam are forgotten
	next[String(shortcut)] = k;
	known = next;
	try {
		localStorage.setItem(KNOWN, JSON.stringify(next));
	} catch {
		/* asked again next time */
	}
	notifyPrefChanged();
}

export const isXboxGame = (shortcut: number): boolean => !!product(shortcut);
/** Its achievements are known and it has some. */
export const hasXboxList = (shortcut: number): boolean => (knownOf(shortcut)?.n ?? 0) > 0;
/** Xbox was asked and the game has none. */
export const xboxHasNone = (shortcut: number): boolean => knownOf(shortcut)?.n === 0;

// ---- Xbox's answers ----------------------------------------------------------------------------------------------------------------------

/** Tests answer the calls themselves. */
type Mock = (title: string, what: 'all' | 'count', more: string) => unknown;
let mock: Mock | null = null;
export function setXboxMock(f: Mock | null): void {
	mock = f;
	mem.clear();
	looked.clear();
	errors.clear();
}

const lang = () => (/^[a-z]{2}-[A-Z]{2}$/.test(navigator.language) ? navigator.language : 'en-US');
const ask = async (title: string, what: 'all' | 'count', more = ''): Promise<Answer> => {
	if (mock) return { ok: true, who: 'diag', data: mock(title, what, more) };
	return asJson<Answer>(await backend.xbox_achievements(title, what, more, lang()));
};

/** Xbox hands out the original picture, up to several megabytes; this asks for one that fits a list. Only some sizes are allowed (128, 150, 200, 208, 300: tried; 256 is refused). */
export const small = (url: unknown): string | undefined => (typeof url === 'string' && /^https?:\/\/images-eds(-ssl)?\.xboxlive\.com\/image\?/.test(url) ? url.replace(/^http:\/\/images-eds\./, 'https://images-eds-ssl.') + '&w=200&h=200' : typeof url === 'string' && url.startsWith('https://') ? url : undefined);
/** An unlock's time; "never" is written as the year 1. */
const seconds = (s: unknown): number | undefined => {
	const t = typeof s === 'string' ? Math.floor(Date.parse(s) / 1000) : 0;
	return t > 1_000_000_000 ? t : undefined;
};

/** Xbox's answer -> our list, latest unlocks first, then the game's own order; null when it is no list. Pure. */
export function parseXbox(j: any): Achievement[] | null {
	if (!j || typeof j !== 'object' || !Array.isArray(j.achievements)) return null;
	const rows = (j.achievements as any[])
		.filter((a) => a?.id && a.name && (!a.isRevoked || a.progressState === 'Achieved') && (a.achievementType ?? 'Persistent') === 'Persistent')
		.map((a): Achievement => {
			const earned = !breaks.xbox && a.progressState === 'Achieved';
			const steps = Array.isArray(a.progression?.requirements) ? a.progression.requirements : [];
			const max = steps.length === 1 ? Number(steps[0].target) : 0;
			const share = Number(a.rarity?.currentPercentage);
			return {
				id: String(a.id),
				name: String(a.name),
				desc: String((earned ? a.description : a.lockedDescription || a.description) ?? ''),
				hidden: (a.isSecret === true && !earned) || undefined,
				icon: small(a.mediaAssets?.find?.((m: any) => m?.type === 'Icon')?.url),
				earned,
				time: earned ? seconds(a.progression?.timeUnlocked) : undefined,
				percent: a.rarity && share >= 0 && share <= 100 ? share : undefined,
				progress: !earned && max > 1 && Number(steps[0].current) > 0 ? { cur: Math.min(max, Number(steps[0].current)), max } : undefined,
			};
		});
	return rows.sort((a, b) => (b.time ?? 0) - (a.time ?? 0)); // stable: the rest stays in the game's own order
}

// ---- kept answers ------------------------------------------------------------------------------------------------------------------------

let dbp: Promise<IDBDatabase | null> | undefined;
const db = (): Promise<IDBDatabase | null> =>
	(dbp ??= new Promise((done) => {
		try {
			const q = indexedDB.open('gpe-xbox', 1);
			q.onupgradeneeded = () => q.result.createObjectStore('kv');
			q.onsuccess = () => done(q.result);
			q.onerror = q.onblocked = () => done(null);
		} catch {
			done(null);
		}
	}));
const mem = new Map<string, Copy>();
async function copyOf(title: string): Promise<Copy | undefined> {
	let c = mem.get(title);
	if (!c && !mock) {
		const d = await db();
		c = d
			? await new Promise((done) => {
					const q = d.transaction('kv').objectStore('kv').get(title);
					q.onsuccess = () => done(q.result as Copy | undefined);
					q.onerror = () => done(undefined);
				})
			: undefined;
		if (c) mem.set(title, c);
	}
	return c;
}
async function keep(title: string, c: Copy): Promise<void> {
	mem.set(title, c);
	if (mock) return;
	try {
		(await db())?.transaction('kv', 'readwrite').objectStore('kv').put(c, title);
	} catch (e) {
		console.warn('[GamePageEnhancer] Xbox copy: ' + String(e));
	}
}

// ---- a game's list and unlocks -----------------------------------------------------------------------------------------------------------

const looked = new Map<number, number>();
const errors = new Map<number, string>();
const WORDS: Record<string, string> = {
	signedOut: 'Sign in to Xbox to see its achievements.',
	revoked: 'Microsoft ended the sign-in. Sign in to Xbox again.',
	offline: 'Xbox could not be reached.',
	noProfile: 'This Microsoft account has no Xbox profile yet. Make one on xbox.com.',
	region: 'Xbox is not available in the country of this account.',
	age: 'This is a child account: an adult of its family has to allow Xbox first.',
	refused: 'Xbox did not answer the question.',
};
export const xboxLiveWhy = (e?: string): string => WORDS[e ?? ''] ?? WORDS.refused;
export const xboxError = (shortcut: number) => errors.get(shortcut);

const asking = new Map<number, Promise<boolean>>();
/** Asks Xbox for a shortcut's game. True when the list or an unlock is new. `force`: also right after the last look, and the whole list. */
export function refreshXbox(shortcut: number, force = false): Promise<boolean> {
	if (!product(shortcut)) return Promise.resolve(false);
	const running = asking.get(shortcut);
	if (running) return running;
	if (Date.now() - (looked.get(shortcut) ?? 0) < (mock ? 0 : force ? 3000 : MIN_GAP)) return Promise.resolve(false);
	const p = look(shortcut, force).finally(() => asking.delete(shortcut));
	asking.set(shortcut, p);
	return p;
}

async function look(shortcut: number, force: boolean): Promise<boolean> {
	const id = product(shortcut)!;
	const no = (e?: string): false => (errors.set(shortcut, xboxLiveWhy(e)), false);
	if (!mock && !(await accountsNow())?.xbox?.signedIn) return no(getAccounts()?.xbox?.needsSignIn ? 'revoked' : 'signedOut');
	looked.set(shortcut, Date.now());
	const title = knownOf(shortcut)?.title ?? (mock ? '1' : asJson<{ title?: string }>(await backend.xbox_title(id)).title);
	if (!title) return no('offline');
	const old = await copyOf(title);
	let count: number | undefined;
	if (old && old.list.length > LONG && !force) {
		const r = await ask(title, 'count');
		if (!r.ok) return no(r.error);
		count = Number(r.data?.titles?.[0]?.achievement?.currentAchievements);
		if (r.who === old.who && count === old.count && Date.now() - old.at < 3600_000) return errors.delete(shortcut), false; // once an hour the list is asked for anyway
	}
	const list: Achievement[] = [];
	let who = '';
	for (let more = '', i = 0; i < 10; i++) {
		const r = await ask(title, 'all', more);
		const part = r.ok ? parseXbox(r.data) : null;
		if (!part) return no(r.error); // half a list is no list
		who = r.who ?? '';
		list.push(...part);
		more = String(r.data?.pagingInfo?.continuationToken ?? '');
		if (!more) break;
	}
	list.sort((a, b) => (b.time ?? 0) - (a.time ?? 0));
	errors.delete(shortcut);
	if (!list.length && old?.list.length) return false; // an empty answer never replaces a list
	const sig = (l?: Achievement[]) => (l ?? []).map((a) => `${a.id}:${a.earned ? 1 : 0}:${a.time ?? ''}:${a.progress?.cur ?? ''}:${a.name}:${a.icon}`).join('|');
	await keep(title, { who, at: Date.now(), list, count });
	setKnown(shortcut, { id, title, n: list.length });
	return sig(old?.list) !== sig(list);
}

/** What a page shows: the copy at once, or Xbox's first answer. */
export async function xboxData(shortcut: number): Promise<AchievementData> {
	const get = async () => (knownOf(shortcut) ? copyOf(knownOf(shortcut)!.title) : undefined);
	let c = await get();
	if (!c) {
		await refreshXbox(shortcut, true);
		c = await get();
	}
	if (!c?.list.length) return { ok: true, found: false };
	return { ok: true, found: true, source: 'Xbox', path: '', total: c.list.length, earned: c.list.filter((a) => a.earned).length, list: c.list };
}

/** For the watcher of a running game: what is unlocked in the copy (the watcher asks Xbox itself, once a minute). */
async function digest(shortcut: number) {
	const k = knownOf(shortcut);
	const c = k && (await copyOf(k.title));
	return { ok: true, found: !!c, ids: (c?.list ?? []).filter((a) => a.earned).map((a) => ({ id: a.id, time: a.time })) };
}

addListSource({ mine: isXboxGame, link: hasXboxList, data: xboxData, refresh: refreshXbox, digest });

// debugging aid (CDP): `__gpeXboxLive.refresh(shortcut, true)`; setMock((title, 'all' | 'count') => answer) answers for Xbox, null ends it
(globalThis as any).__gpeXboxLive = { data: xboxData, refresh: refreshXbox, error: xboxError, known: all, setMock: setXboxMock };
