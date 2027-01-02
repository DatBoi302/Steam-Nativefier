import { gameKind, type GameKind } from './gameType';
import { bytesText } from './installPlaces';
import { overviewCard } from './prefs';

/**
 * What the banner of the Overview can tell about the library: cards (five games and one fact each) and single numbers. Which of them are shown is drawn at
 * random each time the settings window opens; a card or number the library has too little for is not in the draw. Only reads what Steam already holds in memory.
 */

export type Store = 'steam' | GameKind;
export const ORDER: Store[] = ['steam', 'standalone', 'gog', 'epic', 'itch', 'xbox'];
const GAME = 1;
const SHORTCUT = 1073741824;
const YEAR = 365.25 * 86400;

export type App = { id: number; name: string; store: Store; min: number; two: number; last: number; installed: boolean; bytes: number; bought: number; released: number; liked: number; tags: number[] };
type Progress = { id: number; got: number; of: number };
export type Library = { apps: App[]; games: number; min: number; installed: number; never: number; perfect: number; ach: number; almost: Progress[]; friends: Array<{ id: number; who: string }>; by: Record<Store, { n: number; min: number }> };

/** A line of a card. `w`: how long its bar is, 0 to 1; without it there is no bar. `id` 0: not a game. */
export type Line = { id: number; name: string; store?: Store; text: string; w?: number };
export type Fact = { id: string; title: string; lines: Line[] };
export type Num = { id: string; n: string; l: string; s?: string };

const G = globalThis as any;

export function readLibrary(): Library {
	const l: Library = { apps: [], games: 0, min: 0, installed: 0, never: 0, perfect: 0, ach: 0, almost: [], friends: [], by: Object.fromEntries(ORDER.map((k) => [k, { n: 0, min: 0 }])) as Library['by'] };
	try {
		for (const a of G.appStore?.allApps ?? []) {
			if (a.app_type !== GAME && a.app_type !== SHORTCUT) continue;
			const id = a.appid >>> 0;
			const own = a.app_type === GAME;
			const store: Store = own ? 'steam' : gameKind(id);
			const min = Number(a.minutes_playtime_forever) || 0;
			const app: App = {
				id,
				name: String(a.display_name),
				store,
				min,
				two: Number(a.minutes_playtime_last_two_weeks) || 0,
				last: Number(a.rt_last_time_played) || 0,
				installed: !!a.installed,
				bytes: own && a.installed ? Number(a.size_on_disk) || 0 : 0, // Steam knows no size of the others
				bought: own ? Number(a.rt_purchased_time) || 0 : 0,
				released: own ? Number(a.rt_original_release_date || a.rt_steam_release_date) || 0 : 0,
				liked: own ? Number(a.review_percentage_with_bombs) || 0 : 0,
				tags: own ? [...(a.m_setStoreTags ?? [])].slice(0, 6) : [],
			};
			l.apps.push(app);
			l.games++;
			l.min += min;
			if (app.installed) l.installed++;
			if (!min && !app.last) l.never++;
			l.by[store].n++;
			l.by[store].min += min;
		}
		for (const v of G.appAchievementProgressCache?.m_achievementProgress?.mapCache?.values?.() ?? []) {
			const got = Number(v?.unlocked) || 0;
			l.ach += got;
			if (v?.all_unlocked && v.total > 0) l.perfect++;
			else if (v?.total > 0 && got / v.total >= 0.6) l.almost.push({ id: v.appid >>> 0, got, of: v.total });
		}
		// only what Steam's friends list already shows: the game a friend is in, or was last seen in. Nobody is asked for anything
		for (const f of G.friendStore?.allFriends ?? []) {
			const id = Number(f?.persona?.m_unGamePlayedAppID || f?.m_nAppIDLastSeenPlaying) || 0;
			const who = String(f?.persona?.m_strPlayerName ?? '');
			if (id && who) l.friends.push({ id, who });
		}
	} catch {
		/* Steam is still loading: what was counted so far */
	}
	return l;
}

const num = (n: number): string => n.toLocaleString();
export const hours = (min: number): string => (min >= 600 ? `${num(Math.round(min / 60))} h` : min >= 60 ? `${(min / 60).toFixed(1)} h` : `${min} min`);
const month = (t: number): string => new Date(t * 1000).toLocaleDateString(undefined, { year: 'numeric', month: 'short' });

/** The same seed gives the same order, so what was drawn stays while Steam is still filling in its numbers. */
export function shuffled<T>(list: T[], seed: number): T[] {
	let s = Math.floor(seed * 2 ** 31) || 1;
	const out = [...list];
	for (let i = out.length - 1; i > 0; i--) {
		s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
		const j = Math.floor((s / 2 ** 31) * (i + 1));
		[out[i], out[j]] = [out[j], out[i]];
	}
	return out;
}

/** Tags that nearly every game has say nothing about what is played. */
const PLAIN_TAGS = new Set([4182, 3859, 3843, 4711, 9, 492, 597, 7368, 1685, 3841, 128]);

/** Within three days of today's date, in a year before. */
export function yearsAgo(t: number, now = Date.now()): boolean {
	if (!t || now - t * 1000 < 300 * 864e5) return false;
	const off = ((now / 1000 - t) / 86400) % 365.2425; // days from the same day of some year: most games are out by this, without six dates for each
	if (Math.min(off, 365.2425 - off) > 6) return false;
	const d = new Date(t * 1000);
	const y = new Date(now).getFullYear();
	return [y - 1, y, y + 1].some((x) => Math.abs(new Date(x, d.getMonth(), d.getDate(), 12).getTime() - now) < 3.5 * 864e5);
}

/** Every card this library has enough for (three lines or more). */
export function facts(l: Library, seed: number): Fact[] {
	const now = Date.now() / 1000;
	const top = (list: App[], by: (a: App) => number) => [...list].sort((a, b) => by(b) - by(a));
	const line = (a: App, text: string, w?: number): Line => ({ id: a.id, name: a.name, store: a.store, text, w });
	/** Five of the best twenty-five, so a card is not the same five games every time. */
	const some = (list: App[], by: (a: App) => number) => top(shuffled(top(list, by).slice(0, 25), seed).slice(0, 5), by);
	const scale = (list: App[], by: (a: App) => number, text: (n: number) => string) => list.slice(0, 5).map((a) => line(a, text(by(a)), by(a) / by(list[0])));
	const byId = new Map(l.apps.map((a) => [a.id, a]));

	const tags = new Map<number, number>();
	for (const a of l.apps) if (a.min) for (const t of a.tags) if (!PLAIN_TAGS.has(t)) tags.set(t, (tags.get(t) ?? 0) + a.min);
	const kinds = [...tags].sort((a, b) => b[1] - a[1]).map(([t, min]) => ({ min, name: String(G.appStore?.GetLocalizationForStoreTag?.(t) ?? '') })).filter((t) => t.name).slice(0, 5);

	const played = new Map<App, string[]>();
	for (const f of l.friends) {
		const a = byId.get(f.id);
		if (a) played.set(a, [...(played.get(a) ?? []), f.who]);
	}

	const all: Fact[] = [
		{ id: 'played', title: 'Most Played', lines: scale(top(l.apps.filter((a) => a.min), (a) => a.min), (a) => a.min, hours) },
		{ id: 'lately', title: 'Last Two Weeks', lines: scale(top(l.apps.filter((a) => a.two), (a) => a.two), (a) => a.two, hours) },
		{
			id: 'almost',
			title: 'Almost All Achievements',
			lines: shuffled(l.almost.filter((p) => byId.has(p.id)).sort((a, b) => b.got / b.of - a.got / a.of).slice(0, 15), seed).slice(0, 5).sort((a, b) => b.got / b.of - a.got / a.of).map((p) => line(byId.get(p.id)!, `${p.got} of ${p.of}`, p.got / p.of)),
		},
		{ id: 'dust', title: 'Gathering Dust', lines: some(l.apps.filter((a) => a.min >= 600 && a.last && now - a.last > 2 * YEAR), (a) => now - a.last).map((a) => line(a, `Last played ${new Date(a.last * 1000).getFullYear()}`)) },
		{ id: 'liked', title: 'Loved By Others, Never Started', lines: some(l.apps.filter((a) => !a.min && !a.last && a.liked >= 88), (a) => a.liked).map((a) => line(a, `${a.liked} %`, a.liked / 100)) },
		{ id: 'waiting', title: 'Installed, Never Played', lines: some(l.apps.filter((a) => a.installed && !a.min && !a.last), (a) => a.bytes).map((a) => line(a, a.bytes ? bytesText(a.bytes) : '')) },
		{ id: 'oldest', title: 'Oldest Games', lines: top(l.apps.filter((a) => a.released), (a) => -a.released).slice(0, 5).map((a) => line(a, String(new Date(a.released * 1000).getFullYear()))) },
		{ id: 'first', title: 'Your First On Steam', lines: top(l.apps.filter((a) => a.bought), (a) => -a.bought).slice(0, 5).map((a) => line(a, month(a.bought))) },
		{ id: 'largest', title: 'Largest Installs', lines: scale(top(l.apps.filter((a) => a.bytes), (a) => a.bytes), (a) => a.bytes, bytesText) },
		{ id: 'wait', title: 'Longest Wait To Be Started', lines: some(l.apps.filter((a) => a.bought && !a.min && !a.last), (a) => now - a.bought).map((a) => line(a, `Since ${new Date(a.bought * 1000).getFullYear()}`)) },
		{ id: 'day', title: 'Around This Day', lines: top(l.apps.filter((a) => yearsAgo(a.last) || yearsAgo(a.bought)), (a) => a.min).slice(0, 5).map((a) => line(a, yearsAgo(a.last) ? `Played ${new Date(a.last * 1000).getFullYear()}` : `Bought ${new Date(a.bought * 1000).getFullYear()}`)) },
		{ id: 'friends', title: 'Friends Play This', lines: [...played].slice(0, 5).map(([a, who]) => line(a, who.length > 1 ? `${who.length} friends` : who[0])) },
		{ id: 'kinds', title: 'What You Play', lines: kinds.map((t) => ({ id: 0, name: t.name, text: hours(t.min), w: t.min / kinds[0].min })) },
	];
	return all.filter((f) => f.lines.length >= 3);
}

/** Every number this library has something to say with. */
export function numbers(l: Library): Num[] {
	const year = new Date().getFullYear();
	const start = new Date(year, 0, 1).getTime() / 1000;
	const count = (f: (a: App) => boolean) => l.apps.filter(f).length;
	const part = (n: number) => `${Math.round((n / Math.max(1, l.games)) * 100)} % of all`;
	const two = l.apps.reduce((n, a) => n + a.two, 0);
	const bytes = l.apps.reduce((n, a) => n + a.bytes, 0);
	const played = count((a) => a.min > 0);
	const long = count((a) => a.min >= 6000);
	const nowadays = count((a) => a.last >= start);
	const fresh = count((a) => a.bought >= start);
	const liked = count((a) => a.liked >= 90);
	const bought = l.apps.map((a) => a.bought).filter(Boolean);
	const since = bought.length ? Math.min(...bought) : 0;
	const years = since ? Math.floor((Date.now() / 1000 - since) / YEAR) : 0;
	const all: Array<Num | false> = [
		l.min > 0 && { id: 'hours', n: hours(l.min), l: 'Played', s: two ? `${hours(two)} in two weeks` : undefined },
		l.installed > 0 && { id: 'installed', n: num(l.installed), l: 'Installed', s: bytes ? `Steam’s take ${bytesText(bytes)}` : undefined },
		l.never > 0 && { id: 'never', n: num(l.never), l: 'Never Played', s: part(l.never) },
		l.ach > 0 && { id: 'ach', n: num(l.ach), l: 'Achievements', s: 'In Steam games' },
		l.perfect > 0 && { id: 'perfect', n: num(l.perfect), l: l.perfect === 1 ? 'Perfect Game' : 'Perfect Games', s: 'All achievements' },
		years > 0 && { id: 'years', n: `${years} ${years === 1 ? 'year' : 'years'}`, l: 'On Steam', s: `Since ${month(since)}` },
		l.min >= 2880 && { id: 'days', n: `${num(Math.round(l.min / 1440))} days`, l: 'Played Nonstop', s: 'All games together' },
		nowadays > 0 && { id: 'nowadays', n: num(nowadays), l: `Played In ${year}`, s: part(nowadays) },
		fresh > 0 && { id: 'fresh', n: num(fresh), l: `New In ${year}`, s: 'Added on Steam' },
		played > 0 && { id: 'mean', n: hours(Math.round(l.min / played)), l: 'Per Game', s: 'Of the ones played' },
		long > 0 && { id: 'long', n: num(long), l: 'Over 100 Hours', s: part(long) },
		liked > 0 && { id: 'liked', n: num(liked), l: 'Highly Rated', s: '90 % or better' },
	];
	return all.filter((x): x is Num => !!x);
}

// ---- the draw: made when the settings window opens, the same until it closes ----
let seed = Math.random();
let card = '';
let lastCard = ''; // of the opening before: not twice in a row
let opened = 0;
/** Which opening of the settings window this is. */
export const opening = (): number => opened;
export function drawOverview(): void {
	opened++;
	seed = Math.random();
	lastCard = card || lastCard;
	card = '';
	nums = [];
}
/** The card of this opening, or the one picked in About; `next` draws the whole banner again. */
export function drawnFact(l: Library, next = false): Fact | undefined {
	if (next) {
		seed = Math.random();
		gone = nums;
		nums = [];
	}
	const all = facts(l, seed);
	const mine = all.find((f) => f.id === overviewCard.get());
	if (mine) return mine;
	const now = all.find((f) => f.id === card);
	if (now && !next) return now;
	const not = next ? card : lastCard;
	const got = shuffled(all.filter((f) => f.id !== not), seed)[0] ?? all[0];
	card = got?.id ?? '';
	return got;
}
/** Four numbers; the ones drawn stay when others join the draw later. */
let nums: string[] = [];
let gone: string[] = []; // the four before: another draw starts with the others
export function drawnNumbers(l: Library): Num[] {
	const all = numbers(l);
	if (nums.length < 4) nums = [...nums, ...shuffled(all, seed).map((x) => x.id).sort((a, b) => Number(gone.includes(a)) - Number(gone.includes(b))).filter((x) => !nums.includes(x))].slice(0, 4);
	return nums.map((id) => all.find((x) => x.id === id)).filter((x): x is Num => !!x);
}
