import { type Achievement, type AchievementData, addListSource } from './matchStore';
import { breaks } from './diag/breaks';
import { asJson } from './bridge';
import { notifyPrefChanged } from './prefBus';

/**
 * RetroAchievements (retroachievements.org): achievements of console games. The emulator is signed in there and does the unlocking; this only READS
 * the list and the user's unlocks and shows them where Steam shows its own. A console game has no Steam page, so list, names, pictures and
 * percentages all come from the site. Which game a shortcut is, the user says (retroCard.tsx); it is never guessed.
 *
 * The site allows pages to ask it directly, so nothing here goes through the backend (whose requests wait for each other). The last answer of each
 * game is kept in a small database of this page: a page shows that copy at once, also offline or without a key, and news replace it.
 * The site's answer is the whole truth: progress reset there is reset here. An answer that is no list never replaces a copy.
 * The key starts with `gpe-key-`, which keeps it out of automatic backups; addresses hold it, so none is ever logged.
 */

/** `none`: the site knows the game but has no achievements for it (yet). */
export type RetroLink = { id: number; title: string; sys: number; sysName: string; icon?: string; none?: boolean };
export type RetroGame = { id: number; title: string; icon: string; n: number; h?: string[] };
/** What a game file is. `sure`: told by its fingerprint; `unlike`: the name fits, but the site does not know this very copy. */
export type Known = { id: number; title: string; icon: string; n: number; sysName: string; sure: boolean; unlike: boolean };
export type RetroInfo = { developer?: string; publisher?: string; genre?: string; released?: string; box?: string; shots: string[] };
type Row = Achievement & { hard?: boolean };
type Copy = { id: number; who: string; at: number; title: string; list: Row[]; info?: RetroInfo };
type Answer<T> = { ok: boolean; data?: T; error?: string };

const SITE = 'https://retroachievements.org';
const MEDIA = 'https://media.retroachievements.org';
const LINKS = 'gpe-retro';
const USER = 'gpe-retro-user';
const KEY = 'gpe-key-retro';
const MIN_GAP = 25_000; // between two looks at one game; well under the minute of the watcher, or a page opened meanwhile makes it skip a turn
const DAY = 86_400_000;

const read = (k: string): string => {
	try {
		return (localStorage.getItem(k) ?? '').trim();
	} catch {
		return '';
	}
};
const write = (k: string, v: string): void => {
	try {
		if (v.trim()) localStorage.setItem(k, v.trim());
		else localStorage.removeItem(k);
		notifyPrefChanged();
	} catch (e) {
		console.warn('[GamePageEnhancer] could not save a setting: ' + String(e));
	}
};
export const getRetroUser = () => read(USER);
export const setRetroUser = (v: string) => (looked.clear(), (restUntil = 0), write(USER, v));
export const getRetroKey = () => read(KEY);
export const setRetroKey = (v: string) => (looked.clear(), (restUntil = 0), write(KEY, v));
export const hasRetroAccount = () => !!mock || (!!getRetroUser() && !!getRetroKey());
export const retroGameUrl = (id: number) => `${SITE}/game/${id}`;
export const RETRO_KEY_PAGE = `${SITE}/settings`;

// ---- which game a shortcut is ------------------------------------------------------------------------------------------------------------

let links: Record<string, RetroLink> = {};
let linksText = ''; // what `links` was read from: settings restored from a backup are noticed
/** Damaged or foreign entries are left out, never an error. Pure. */
export function readLinks(text: string): Record<string, RetroLink> {
	const out: Record<string, RetroLink> = {};
	try {
		const j = JSON.parse(text || '{}');
		for (const [k, v] of Object.entries((j && typeof j === 'object' ? j : {}) as Record<string, any>))
			if (/^\d+$/.test(k) && Number.isSafeInteger(v?.id) && v.id > 0) out[k] = { id: v.id, title: String(v.title ?? ''), sys: Number(v.sys) || 0, sysName: String(v.sysName ?? ''), icon: typeof v.icon === 'string' ? v.icon : undefined, ...(v.none === true ? { none: true } : {}) };
	} catch {
		/* damaged: no links */
	}
	return out;
}
const all = (): Record<string, RetroLink> => {
	const t = read(LINKS);
	if (t !== linksText) (linksText = t), (links = readLinks(t));
	return links;
};
export const retroLink = (shortcut: number): RetroLink | undefined => all()[String(shortcut)];
const linkHeard = new Set<() => void>();
/** Runs when a game is linked or let go: its console's mark follows at once. */
export const onRetroLink = (f: () => void): void => void linkHeard.add(f);
export function setRetroLink(shortcut: number, link: RetroLink | null): void {
	const next = { ...all() };
	if (link) next[String(shortcut)] = link;
	else delete next[String(shortcut)];
	write(LINKS, Object.keys(next).length ? JSON.stringify(next) : '');
	linkHeard.forEach((f) => f());
}
export const retroLinkCount = () => Object.keys(all()).length;

// ---- the site ----------------------------------------------------------------------------------------------------------------------------

/** Tests answer the calls themselves: `(endpoint, params) => parsed answer`, or a number for a refusal with that status. */
type Mock = (endpoint: string, params: Record<string, string>) => unknown;
let mock: Mock | null = null;
export const setRetroMock = (f: Mock | null): void => {
	mock = f;
	mem.clear();
	looked.clear();
	restUntil = 0;
};

let restUntil = 0; // the site asked for a pause, or refused the key: not asked again before
const why = (status: number): string =>
	status === 401 || status === 403 ? 'RetroAchievements did not accept the key.' : status === 404 || status === 422 ? 'RetroAchievements does not know that name.' : status === 429 ? 'Asked too often. Try again in a minute.' : `RetroAchievements answered with an error (${status}).`;

async function ask<T>(endpoint: string, params: Record<string, string>, key = getRetroKey()): Promise<Answer<T>> {
	if (mock) {
		const r = mock(endpoint, params);
		return typeof r === 'number' ? { ok: false, error: why(r) } : { ok: true, data: r as T };
	}
	if (!key) return { ok: false, error: 'Add your RetroAchievements name and key first.' };
	if (Date.now() < restUntil) return { ok: false, error: 'RetroAchievements is resting. Try again in a minute.' };
	try {
		const res = await fetch(`${SITE}/API/${endpoint}.php?${new URLSearchParams({ ...params, y: key })}`, { signal: AbortSignal.timeout(20_000) });
		if (!res.ok) {
			if (res.status === 429 || res.status >= 500) restUntil = Date.now() + Math.max(60, Number(res.headers.get('Retry-After')) || 0) * 1000;
			return { ok: false, error: why(res.status) };
		}
		return { ok: true, data: (await res.json()) as T };
	} catch {
		return { ok: false, error: 'RetroAchievements could not be reached.' }; // the error text could hold the address, and with it the key
	}
}

/** The "Test" button: does this name and key get an answer? */
export async function testRetro(user = getRetroUser(), key = getRetroKey()): Promise<{ ok: boolean; message: string }> {
	if (!user || !key) return { ok: false, message: user ? 'Paste your key first.' : 'Type your user name first.' };
	restUntil = 0;
	const r = await ask<{ User?: string; TotalPoints?: number }>('API_GetUserProfile', { u: user }, key);
	if (!r.ok) return { ok: false, message: r.error };
	return r.data?.User ? { ok: true, message: `Works. Signed in as ${r.data.User}.` } : { ok: false, message: 'RetroAchievements does not know that name.' };
}

// ---- kept answers ------------------------------------------------------------------------------------------------------------------------

let dbp: Promise<IDBDatabase | null> | undefined;
function db(): Promise<IDBDatabase | null> {
	return (dbp ??= new Promise((done) => {
		try {
			const q = indexedDB.open('gpe-retro', 1);
			q.onupgradeneeded = () => q.result.createObjectStore('kv');
			q.onsuccess = () => done(q.result);
			q.onerror = q.onblocked = () => done(null);
		} catch {
			done(null);
		}
	}));
}
async function kept<T>(key: string): Promise<T | undefined> {
	const d = mock ? null : await db();
	if (!d) return undefined;
	return new Promise((done) => {
		const q = d.transaction('kv').objectStore('kv').get(key);
		q.onsuccess = () => done(q.result as T | undefined);
		q.onerror = () => done(undefined);
	});
}
async function keep(key: string, value: unknown): Promise<void> {
	const d = mock ? null : await db();
	try {
		d?.transaction('kv', 'readwrite').objectStore('kv').put(value, key);
	} catch (e) {
		console.warn('[GamePageEnhancer] RetroAchievements copy: ' + String(e));
	}
}

// ---- consoles and their games (the search) -----------------------------------------------------------------------------------------------

/** A list kept for `days`; an old one still serves when the site does not answer. */
async function listOf<T>(key: string, days: number, get: () => Promise<Answer<T[]>>): Promise<Answer<T[]>> {
	const old = await kept<{ at: number; data: T[] }>(key);
	if (old && Date.now() - old.at < days * DAY) return { ok: true, data: old.data };
	const r = await get();
	if (r.ok && r.data.length) void keep(key, { at: Date.now(), data: r.data });
	return !r.ok && old ? { ok: true, data: old.data } : r;
}
export const retroSystems = (): Promise<Answer<{ id: number; name: string }[]>> =>
	listOf('systems', 30, async () => {
		const r = await ask<any[]>('API_GetConsoleIDs', { a: '1', g: '1' });
		if (!r.ok) return { ok: false, error: r.error };
		const data = (Array.isArray(r.data) ? r.data : []).filter((x) => x?.ID && x?.Name).map((x) => ({ id: Number(x.ID), name: String(x.Name) }));
		return { ok: true, data: data.sort((a, b) => a.name.localeCompare(b.name)) };
	});
/** Every game the site knows for a console, also those without achievements (`n` 0): their official names and the fingerprints of their files. */
const everyGame = (sys: number): Promise<Answer<RetroGame[]>> =>
	listOf('all:' + sys, 7, async () => {
		const r = await ask<any[]>('API_GetGameList', { i: String(sys), h: '1' });
		if (!r.ok) return { ok: false, error: r.error };
		return { ok: true, data: (Array.isArray(r.data) ? r.data : []).filter((x) => x?.ID && x?.Title).map((x) => ({ id: Number(x.ID), title: String(x.Title), icon: x.ImageIcon ? MEDIA + x.ImageIcon : '', n: Number(x.NumAchievements) || 0, h: Array.isArray(x.Hashes) ? x.Hashes.map((y: unknown) => String(y).toLowerCase()) : [] })) };
	});
export const retroGames = async (sys: number): Promise<Answer<RetroGame[]>> => {
	const r = await everyGame(sys);
	return r.ok ? { ok: true, data: (r.data ?? []).filter((g) => g.n > 0) } : r;
};

/** "Legend of Zelda, The: Ocarina of Time (USA)" -> its words without case, accents, "the" and what stands in brackets. */
const words = (s: string): string[] =>
	s
		.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
		.normalize('NFD')
		.replace(/[\u0300-\u036f'’]/g, '')
		.toLowerCase()
		.split(/[^\p{L}\p{N}]+/u)
		.filter((w) => w && w !== 'the');
/** The games whose title has every word typed (the last one may be half typed), the closest first. Pure. */
export function findRetro(games: RetroGame[], query: string, max = 5): RetroGame[] {
	const q = words(query);
	if (!q.length) return [];
	const hits: { g: RetroGame; s: number }[] = [];
	for (const g of games) {
		const t = words(g.title);
		if (!q.every((w, i) => t.some((x) => (i === q.length - 1 ? x.startsWith(w) : x === w)))) continue;
		// fewer other words is closer; fan-made versions ("~Hack~") and extra sets ("[Subset - …]") come after the game itself
		hits.push({ g, s: t.length - q.length + (t[0] === q[0] ? 0 : 1) + (/^~|\[subset/i.test(g.title) ? 50 : 0) });
	}
	return hits.sort((a, b) => a.s - b.s || a.g.title.localeCompare(b.g.title)).slice(0, max).map((h) => h.g);
}

/** The game a file is: the one with this fingerprint, else the only one with exactly this name. Pure. */
export function knownAs(games: RetroGame[], hash: string | undefined, name: string): { game: RetroGame; sure: boolean } | undefined {
	const by = breaks.retro || !hash ? undefined : games.find((g) => g.h?.includes(hash.toLowerCase()));
	if (by) return { game: by, sure: true };
	const w = words(name).join(' ');
	const same = w ? games.filter((g) => words(g.title).join(' ') === w) : [];
	return same.length === 1 ? { game: same[0], sure: false } : undefined;
}
export async function identifyRetro(file: string, sys: number, name: string): Promise<Known | undefined> {
	const r = await everyGame(sys);
	if (!r.ok || !r.data) return undefined;
	const h = asJson<{ hash?: string }>(await backend.console_hash(file, sys)).hash;
	const k = knownAs(r.data, h, name);
	const sysName = (await retroSystems()).data?.find((s) => s.id === sys)?.name ?? '';
	return k && { id: k.game.id, title: k.game.title, icon: k.game.icon, n: k.game.n, sysName, sure: k.sure, unlike: !k.sure && !!h };
}

// ---- a game's list and unlocks -----------------------------------------------------------------------------------------------------------

const mem = new Map<number, Copy>();
const looked = new Map<number, number>(); // game -> when the site was asked last
const errors = new Map<number, string>();
export const retroError = (game: number) => errors.get(game);

/** "2016-03-12 17:47:29" is UTC. */
const seconds = (s: unknown): number => (typeof s === 'string' && s ? Math.floor(Date.parse(s.replace(' ', 'T').replace(/([+-]\d\d:?\d\d|Z)?$/, (z) => z || 'Z')) / 1000) || 0 : 0);

/** The site's answer -> our list, latest unlocks first, then the game's own order; null when it is no list. Pure. */
export function parseRetro(j: any): { title: string; list: Row[] } | null {
	const rows = j && typeof j === 'object' && j.Achievements && typeof j.Achievements === 'object' ? (Object.values(j.Achievements) as any[]).filter((a) => a?.ID && a?.Title) : [];
	if (!rows.length) return null;
	const players = Number(j.NumDistinctPlayers) || Number(j.NumDistinctPlayersCasual) || 0;
	const at = (a: any): string => a.DateEarned || a.DateEarnedHardcore || '';
	rows.sort((a, b) => seconds(at(b)) - seconds(at(a)) || (Number(a.DisplayOrder) || 0) - (Number(b.DisplayOrder) || 0) || a.ID - b.ID);
	return {
		title: String(j.Title ?? ''),
		list: rows.map((a) => ({
			id: String(a.ID),
			name: String(a.Title),
			desc: String(a.Description ?? ''),
			icon: a.BadgeName ? `${MEDIA}/Badge/${a.BadgeName}.png` : undefined,
			icongray: a.BadgeName ? `${MEDIA}/Badge/${a.BadgeName}_lock.png` : undefined,
			earned: !breaks.retro && !!at(a),
			time: seconds(at(a)) || undefined,
			percent: players ? Math.min(100, (100 * (Number(a.NumAwarded) || 0)) / players) : undefined,
			hard: !!a.DateEarnedHardcore || undefined,
		})),
	};
}

/** What the site says about the game itself. Pure. */
export function parseInfo(j: any): RetroInfo | null {
	if (!j || typeof j !== 'object' || !j.ID || !j.Title) return null;
	const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
	const pic = (v: unknown) => (typeof v === 'string' && /^\/Images\/\w+\.\w+$/.test(v) && !/\/0{5}[1-3]\.png$/.test(v) ? MEDIA + v : undefined); // 000001-3: "no picture"
	return { developer: s(j.Developer), publisher: s(j.Publisher), genre: s(j.Genre), released: s(j.Released)?.slice(0, 10), box: pic(j.ImageBoxArt), shots: [pic(j.ImageIngame), pic(j.ImageTitle)].filter((x): x is string => !!x) };
}

async function copyOf(game: number): Promise<Copy | undefined> {
	const c = mem.get(game) ?? (await kept<Copy>('game:' + game));
	const me = getRetroUser().toLowerCase();
	if (!c || (me && c.who !== me && !mock)) return undefined; // another account's unlocks are its own
	mem.set(game, c);
	return c;
}

const asking = new Map<number, Promise<boolean>>();
/** Asks the site for a shortcut's game. True when the list or an unlock is new. `force`: also right after the last look. */
export function refreshRetro(shortcut: number, force = false): Promise<boolean> {
	const link = retroLink(shortcut);
	if (!link || !hasRetroAccount()) return Promise.resolve(false);
	const running = asking.get(link.id);
	if (running) return running;
	if (Date.now() - (looked.get(link.id) ?? 0) < (force ? (mock ? 0 : 3000) : MIN_GAP)) return Promise.resolve(false);
	const p = look(link.id).finally(() => asking.delete(link.id));
	asking.set(link.id, p);
	return p;
}
async function look(game: number): Promise<boolean> {
	looked.set(game, Date.now());
	const who = getRetroUser();
	const r = await ask<any>('API_GetGameInfoAndUserProgress', { g: String(game), u: who });
	if (who !== getRetroUser()) return false; // the account was changed meanwhile
	const info = r.ok ? parseInfo(r.data) : null;
	const bare = Object.entries(all()).filter(([, l]) => l.id === game && l.none);
	// the site knows the game and has no achievements for it: that is an answer too, for a game linked as such
	const got = r.ok ? (parseRetro(r.data) ?? (info && bare.length ? { title: String(r.data.Title), list: [] as Row[] } : null)) : null;
	if (got?.list.length) for (const [id, l] of bare) setRetroLink(Number(id), { ...l, none: undefined }); // it has some now
	if (!got) {
		errors.set(game, r.ok ? 'RetroAchievements has no list for this game.' : r.error);
		return false;
	}
	errors.delete(game);
	const old = await copyOf(game);
	const sig = (l?: Row[]) => (l ?? []).map((a) => `${a.id}:${a.time ?? ''}:${a.earned ? 1 : 0}:${a.hard ? 1 : 0}:${a.name}:${a.icon}`).join('|');
	const copy: Copy = { id: game, who: who.toLowerCase(), at: Date.now(), ...got, info: info ?? undefined };
	mem.set(game, copy);
	void keep('game:' + game, copy);
	return sig(old?.list) !== sig(got.list);
}

/** What a page shows: the copy at once, or the first answer of the site. */
export async function retroData(shortcut: number): Promise<AchievementData> {
	const link = retroLink(shortcut);
	if (!link) return { ok: true, found: false };
	let c = await copyOf(link.id);
	if (!c) {
		await refreshRetro(shortcut, true);
		c = await copyOf(link.id);
	}
	if (!c) return { ok: true, found: false };
	const earned = c.list.filter((a) => a.earned).length;
	const hard = c.list.filter((a) => a.hard).length;
	return { ok: true, found: true, source: 'RetroAchievements', path: hard ? `${hard} of ${earned} in hardcore mode` : '', total: c.list.length, earned, list: c.list };
}

/** For the watcher of a running game: what is unlocked in the copy (the watcher asks the site itself, once a minute). */
export async function retroDigest(shortcut: number): Promise<{ ok: boolean; found: boolean; ids: { id: string; time?: number }[] }> {
	const link = retroLink(shortcut);
	const c = link && (await copyOf(link.id));
	return { ok: true, found: !!c, ids: (c?.list ?? []).filter((a) => a.earned).map((a) => ({ id: a.id, time: a.time })) };
}

/** The facts and pictures of a console game, for its page. The copy, or the first answer of the site. */
export async function retroInfo(shortcut: number): Promise<RetroInfo | undefined> {
	const link = retroLink(shortcut);
	if (!link) return undefined;
	if (!(await copyOf(link.id))?.info) await refreshRetro(shortcut, true);
	return (await copyOf(link.id))?.info;
}
/** The picture of the game's box, when the site was asked about it before. */
export const retroBox = async (game: number): Promise<string | undefined> => (await copyOf(game))?.info?.box;

addListSource({ mine: (id) => !!retroLink(id), link: (id) => !!retroLink(id) && !retroLink(id)!.none, data: retroData, refresh: refreshRetro, digest: retroDigest });

// debugging aid (CDP): `__gpeRetro.setMock((endpoint, params) => answer)` answers for the site, `null` ends it
(globalThis as any).__gpeRetro = { setMock: setRetroMock, link: setRetroLink, get: retroLink, data: retroData, refresh: refreshRetro, info: retroInfo, identify: identifyRetro };
