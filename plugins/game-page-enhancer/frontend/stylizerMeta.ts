/**
 * Steam store data -> the metadata block the VHS cover engine prints (`meta` of a sidecar job).
 * Pure functions, no imports: drop into the plugin's frontend. Mirrors Scipts/steam_meta.py (same output, parity-tested on 24 apps, see Plugin-Ready/parity_test.ts).
 *
 * Sources (all key-less, CORS-ok from the plugin realm, see the millennium skill gotchas):
 *   details  https://store.steampowered.com/api/appdetails?appids=ID&l=english&cc=us            -> .[ID].data
 *   reviews  https://store.steampowered.com/appreviews/ID?json=1&num_per_page=0&language=all    -> .query_summary
 *   tagIds   https://api.steampowered.com/IStoreBrowseService/GetItems/v1  (store_items[0].tagids, already vote-ordered; the plugin's storeMeta.ts already fetches it)
 *   tagNames https://api.steampowered.com/IStoreService/GetTagList/v1/?language=english         -> response.tags [{tagid,name}] (446 entries, cache for weeks)
 */
export type StoreDetails = {
	name?: string; developers?: string[]; publishers?: string[]; release_date?: { date?: string }; genres?: { description: string }[];
	categories?: { id: number; description: string }[]; required_age?: number | string; ratings?: Record<string, { rating?: string }>;
	content_descriptors?: { ids?: number[] }; metacritic?: { score?: number }; short_description?: string; is_free?: boolean;
};
export type ReviewSummary = { total_positive?: number; total_reviews?: number };
export type CoverMeta = {
	title: string; subtitle: string; dev: string; publisher: string; year: string; tags: string[]; all_tags: string[]; badge: string; slogan: string;
	rating: string; score: string; catno: string; runtime: string; appid: number; emblem?: string;
};

const ESRB: Record<string, string> = { rp: '', ec: 'ALL', e: 'ALL', e10: '10+', t: '13+', m: '17+', ao: '18+' };
/** original taglines keyed by lower-case store tag / genre; the store's tag vote order decides which one wins */
const SLOGAN_BY_TAG: Record<string, string> = {
	horror: 'YOU ARE NOT ALONE', 'survival horror': 'NO ONE HEARS YOU', 'psychological horror': 'TRUST NOTHING', 'souls-like': 'PREPARE TO PERISH', 'dark fantasy': 'DARKNESS REMEMBERS',
	roguelike: 'DIE. LEARN. REPEAT.', roguelite: 'ONE MORE RUN', 'action roguelike': 'DIE. LEARN. REPEAT.', 'roguelike deckbuilder': 'DRAW YOUR DESTINY', deckbuilding: 'DRAW YOUR DESTINY',
	metroidvania: 'EXPLORE EVERY SHADOW', 'precision platformer': 'ONE MORE TRY', platformer: 'JUMP RIGHT IN', 'pixel graphics': 'PIXEL PERFECT', 'farming sim': 'HARVEST DAYS',
	'life sim': 'LIVE THE DREAM', 'open world': 'NO MAP. NO LIMITS.', space: 'LOST IN THE VOID', 'story rich': 'EVERY CHOICE COUNTS', detective: 'TRUST NO ONE', cyberpunk: 'WELCOME TO TOMORROW',
	anime: 'THE STORY CONTINUES', jrpg: 'A LEGEND UNFOLDS', racing: 'FLOOR IT', puzzle: 'THINK AGAIN', 'falling blocks': 'STACK THE ODDS', rpg: 'YOUR LEGEND AWAITS',
	'social deduction': 'SOMEONE IS LYING', 'online co-op': 'BETTER TOGETHER', 'co-op': 'BETTER TOGETHER', 'third-person shooter': 'LOCK. LOAD. LIVE.', fps: 'FAST. LOUD. LETHAL.', shooter: 'LOCK. LOAD. LIVE.',
	strategy: 'OUTPLAY EVERYONE', rts: 'OUTPLAY EVERYONE', sandbox: 'BUILD YOUR WORLD', survival: 'SURVIVE THE NIGHT', mystery: 'THE TRUTH IS OUT THERE', exploration: 'BEYOND THE HORIZON',
	cult: 'JOIN THE FLOCK', cute: 'ADORABLY WICKED', violent: 'TURN IT UP', gore: 'RIP AND TEAR', adventure: 'THE ADVENTURE BEGINS', action: 'MAXIMUM IMPACT', indie: 'MADE WITH HEART',
};
/** tags that describe the store page, not the game: never printed on a cover */
const SKIP_TAGS = new Set(['nudity', 'sexual content', 'mature', 'great soundtrack', 'singleplayer', 'multiplayer', 'atmospheric', 'difficult', 'female protagonist', 'story rich', 'choices matter',
	'multiple endings', 'funny', 'replay value', 'colorful', 'early access', 'free to play', 'controller', 'local multiplayer', 'online co-op', 'pvp', 'pve', 'co-op', 'casual']);

/** stores often open with a real marketing line ('Dig, fight, explore, build!'): accept the first sentence when it is short and not a description */
export function firstSentenceTagline(desc: string, name = ''): string {
	const t = (desc || '').replace(/<[^>]+>/g, '').trim(); const m = /^(.{8,38}?[.!?])(\s|$)/s.exec(t); if (!m) return '';
	const s = m[1].trim(), low = s.toLowerCase();
	if (name && low.includes(name.toLowerCase().split(':')[0].slice(0, 12))) return '';
	if (/\b(is an?|are the|is the|adds|expansion|features|you are|you play|set in|based on)\b/.test(low)) return '';
	return s.replace(/\.$/, '').toUpperCase();
}
/** real lines only: override > curated table (Resources/taglines.json, keyed by appid) > first store sentence. '' = print the tags instead. `invent` enables the old tag-keyed fallback table. */
export function makeSlogan(tags: string[], desc = '', appid = 0, name = '', override = '', curated: Record<string, string> = {}, invent = false): string {
	if (override) return override.toUpperCase();
	if (curated[String(appid)]) return curated[String(appid)].toUpperCase();
	const ex = firstSentenceTagline(desc, name); if (ex) return ex;
	if (!invent) return '';
	for (const t of tags) { const s = SLOGAN_BY_TAG[t.toLowerCase()]; if (s) return s; }
	return '';
}
export function cleanCompany(n: string | undefined): string {
	return (n || '').replace(/,?\s+(Inc\.?|LLC|L\.L\.C\.|Ltd\.?|Limited|Co\.?|Corp\.?|GmbH|S\.A\.|AB|Pty)\b\.?/gi, '').replace(/^[ ,]+|[ ,]+$/g, '').replace(/\s{2,}/g, ' ');
}
export function splitTitle(name: string | undefined): [string, string] {
	const n = (name || '').replace(/[™®©]/g, '').trim();
	const m = /^(.*?)(?:\s+-\s+|:\s+)(.*)$/s.exec(n);
	return m && m[1].trim().length >= 4 ? [m[1].trim(), m[2].trim()] : [n, ''];
}
export function playersBadge(cats: StoreDetails['categories'], free?: boolean): string {
	const ids = new Set((cats || []).map((c) => c.id)); const low = (cats || []).map((c) => c.description.toLowerCase());
	if (free) return 'FREE TO PLAY';
	if (ids.has(20) || low.includes('mmo')) return 'MMO';
	if (ids.has(38) || ids.has(9) || low.some((x) => x.includes('co-op'))) return 'CO-OP';
	if (ids.has(36) || low.some((x) => x.includes('pvp'))) return 'ONLINE PVP';
	if (ids.has(1) || low.includes('multi-player')) return 'MULTIPLAYER';
	if (ids.has(2) || low.includes('single-player')) return '1 PLAYER';
	return '';
}
export function ratingText(d: StoreDetails): string {
	const age = parseInt(String(d.required_age ?? 0), 10) || 0;
	if (age) return `${age}+`;
	const r = d.ratings || {};
	if (r.esrb) { const v = ESRB[String(r.esrb.rating ?? '').toLowerCase()] ?? ''; if (v) return v; }
	if (r.pegi && /^\d+$/.test(String(r.pegi.rating ?? ''))) return `${parseInt(String(r.pegi.rating), 10)}+`;
	const ids = d.content_descriptors?.ids || [];
	return ids.some((i) => i === 1 || i === 2 || i === 5) ? '18+' : '';
}
/** Python's round() is banker's rounding; only differs from Math.round on exact .5 */
const pyRound = (x: number) => { const f = Math.floor(x), d = x - f; return d > 0.5 ? f + 1 : d < 0.5 ? f : f % 2 === 0 ? f : f + 1; };

/** `userTags` = community tag names in vote order (store page / GetItems tagids -> names). Falls back to genres only when empty. */
export function toCoverMeta(appid: number, details: StoreDetails | null, reviews: ReviewSummary | null, userTags: string[] = [], curated: Record<string, string> = {}, tagline = ''): CoverMeta {
	const d = details || {}; const [title, sub] = splitTitle(d.name || `APP ${appid}`);
	const devs = d.developers || [], pubs = d.publishers || [];
	const dev = devs.length ? cleanCompany(devs[0]) : ''; /* no placeholder studio */ const pub0 = pubs.length ? cleanCompany(pubs[0]) : ''; const pub = pub0 && pub0 !== dev ? pub0 : '';
	const ym = /(19|20)\d\d/.exec(d.release_date?.date || ''); const year = ym ? ym[0] : ''; // no invented year
	const genres = (d.genres || []).map((g) => g.description);
	const all = Array.from(new Set([...userTags, ...genres])); const shown = all.filter((t) => !SKIP_TAGS.has(t.toLowerCase())).slice(0, 5);
	const mc = d.metacritic?.score; const tot = reviews?.total_reviews || 0, pos = reviews?.total_positive || 0;
	const score = mc ? `${Math.trunc(mc)}|CRITIC SCORE` : tot >= 200 ? `${pyRound((100 * pos) / tot)}%|USER SCORE` : '';
	const words = title.match(/[A-Za-z0-9]+/g) || []; const ini = words.slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'V';
	return {
		title: title.toUpperCase(), subtitle: sub.toUpperCase(), dev, publisher: pub, year, tags: shown, all_tags: all,
		badge: playersBadge(d.categories, d.is_free), slogan: makeSlogan(all, d.short_description, appid, d.name || '', tagline, curated), rating: ratingText(d), score,
		catno: `${ini}-${String(appid % 10000).padStart(4, '0')}`, runtime: `${90 + (appid % 61)} MIN`, appid,
	};
}

/** Studio marks: the developer / publisher store pages carry the studio's own avatar (184x184, usually its logo). No API: two page reads.
 *  1) app page HTML -> slugs;  2) `https://store.steampowered.com/<developer|publisher>/<slug>` HTML -> og:image avatar url (`https://avatars.fastly.steamstatic.com/<hash>_full.jpg`).
 *  Fetch the HTML in the Lua backend (`http.request`, cookies birthtime=631152001; lastagecheckage=1-0-1990), the avatar through the backend too (not CORS-readable). Cache per slug, forever. */
export function studioSlugs(appPageHtml: string): { developer: string[]; publisher: string[] } {
	const out = { developer: [] as string[], publisher: [] as string[] };
	for (const m of appPageHtml.matchAll(/href="https:\/\/store\.steampowered\.com\/(developer|publisher)\/([^"?\/]+)/g)) { const l = out[m[1] as 'developer' | 'publisher']; if (!l.includes(m[2])) l.push(m[2]); }
	return out;
}
export function studioAvatarUrl(studioPageHtml: string): string | null {
	const m = /property="og:image"\s+content="(https:\/\/avatars[^"]+)"/.exec(studioPageHtml); return m ? m[1] : null;
}

// ---- fetching (added by the plugin; the functions above are the delivered, parity-tested mapper) ---------------------------------------------

const metaCache = new Map<number, Promise<CoverMeta>>();
let tagNames: Promise<Record<number, string>> | null = null;

/** The community tag names of the store, by id (key-less; 446 entries; kept in memory for the session). */
function getTagNames(): Promise<Record<number, string>> {
	tagNames ??= (async () => {
		try {
			const res = await fetch('https://api.steampowered.com/IStoreService/GetTagList/v1/?language=english', { signal: AbortSignal.timeout(20_000) });
			const tags: Array<{ tagid: number; name: string }> = (await res.json())?.response?.tags ?? [];
			return Object.fromEntries(tags.map((t) => [t.tagid, t.name]));
		} catch {
			tagNames = null;
			return {};
		}
	})();
	return tagNames;
}

async function getJson<T>(url: string): Promise<T | null> {
	try {
		const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
		return res.ok ? ((await res.json()) as T) : null;
	} catch {
		return null;
	}
}

/**
 * The metadata block a cover prints for Steam game `real` (store data, review score, the community tags in vote order). Cached per game for the
 * session; offline it still returns a title-only block, so a cover can always be made.
 */
export function fetchCoverMeta(real: number, fallbackName: string, curated: Record<string, string> = {}, tagline = ''): Promise<CoverMeta> {
	const key = real;
	let p = metaCache.get(key);
	if (!p) {
		p = (async () => {
			const details = (await getJson<Record<string, { success: boolean; data?: StoreDetails }>>(`https://store.steampowered.com/api/appdetails?appids=${real}&l=english&cc=us`))?.[String(real)];
			const reviews = (await getJson<{ query_summary?: ReviewSummary }>(`https://store.steampowered.com/appreviews/${real}?json=1&num_per_page=0&language=all`))?.query_summary ?? null;
			const input = encodeURIComponent(JSON.stringify({ ids: [{ appid: real }], context: { language: 'english', country_code: 'US' }, data_request: { include_tag_count: 20 } }));
			const items = await getJson<{ response?: { store_items?: Array<{ tagids?: number[] }> } }>(`https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${input}`);
			const ids = items?.response?.store_items?.[0]?.tagids ?? [];
			const names = ids.length ? await getTagNames() : {};
			const userTags = ids.map((i) => names[i]).filter((n): n is string => typeof n === 'string');
			const d = details?.success && details.data ? details.data : { name: fallbackName };
			return toCoverMeta(real, d, reviews, userTags, curated, '');
		})();
		metaCache.set(key, p);
	}
	return p.then((m) => ({ ...m, slogan: tagline ? tagline.toUpperCase() : m.slogan }));
}

/** Lower-case letters and digits of a studio's name: the file name (`<slug>.png`) of the user's own logo of it in the add-on's studios folder. */
export const studioSlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '');
