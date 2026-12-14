/**
 * Web lookups made from the page itself instead of the Lua backend. The backend answers one call at a time and its HTTP is slow
 * (measured 1.2-1.8 s per request vs 0.3-0.4 s here), so while it waits on a web service every other call of the page waits too.
 * Only for services that allow the page to read them (CORS); measured 2026-12-14:
 *   allowed: store appdetails, api.steamcmd.net, ISteamNews/GetNewsForApp
 *   blocked: store appreviews, store events (news feed), GetNumberOfCurrentPlayers -> these stay in the backend
 * Every caller keeps the backend call as its fallback, so a service that stops allowing the page later still works (only slower).
 * The results are built exactly like the backend's (news.lua `app_info`, rpc_functions.lua `get_latest_build`).
 */

/** JSON from `url`, or null on any failure (network, blocked, not 200, not JSON). */
export async function fetchJson<T>(url: string, timeoutMs = 12_000): Promise<T | null> {
	try {
		const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
		return res.ok ? ((await res.json()) as T) : null;
	} catch {
		return null;
	}
}

// ---- text, as news.lua `to_plain` / `truncate` make it (byte limits, Lua's %s = space \t \n \v \f \r) ----------------------------
const LUA_SPACE = '[ \\t\\n\\v\\f\\r]';
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const enc = new TextEncoder();
const dec = new TextDecoder();

/** Cuts `s` to at most `limit` UTF-8 bytes without splitting a character, at a word boundary when one is past 60 %, plus "…". */
function truncate(s: string, limit: number): string {
	const bytes = enc.encode(s);
	if (bytes.length <= limit) return s;
	let cut = limit;
	while (cut > 0 && bytes[cut] !== undefined && bytes[cut] >= 0x80 && bytes[cut] < 0xc0) cut--; // landed mid-character
	let piece = bytes.subarray(0, cut);
	// last whitespace byte in the piece (1-based position as Lua's `()` gives), used when it is past 60 % of the limit
	let space = -1;
	for (let i = piece.length - 1; i >= 0; i--) {
		const b = piece[i];
		if (b === 32 || (b >= 9 && b <= 13)) {
			space = i + 1;
			break;
		}
	}
	if (space > 0 && space > limit * 0.6) piece = piece.subarray(0, space - 1);
	return dec.decode(piece) + '…';
}

/** Steam's BBCode / light HTML down to plain text (never markup), at most `limit` bytes. */
export function toPlain(raw: unknown, limit: number): string {
	let s = typeof raw === 'string' ? raw : '';
	s = s.replace(/[\u{10000}-\u{10FFFF}]/gu, ''); // emoji: Steam's browser has no font for them
	s = s.replace(/️/g, '');
	s = s.replace(/\[img[^\]]*\][\s\S]*?\[\/img\]/g, '');
	s = s.replace(new RegExp(`\\{STEAM_CLAN_IMAGE\\}[^\\]${LUA_SPACE.slice(1, -1)}]*`, 'g'), '');
	s = s.replace(/\[\*\]/g, ' • ');
	s = s.replace(/\[\/\*\]/g, ' ');
	s = s.replace(/\[\/?[A-Za-z][^\]]*\]/g, ' ');
	s = s.replace(/<[^>]*>/g, ' ');
	s = s.replace(/&#(\d+);/g, (_, n: string) => (Number(n) < 128 ? String.fromCharCode(Number(n)) : ' '));
	s = s.replace(/&([A-Za-z]+);/g, (_, e: string) => ENTITIES[e] ?? ' ');
	s = s.replace(new RegExp(`${LUA_SPACE}+`, 'g'), ' ');
	s = s.replace(new RegExp(`^${LUA_SPACE}*|${LUA_SPACE}*$`, 'g'), '');
	return truncate(s, limit);
}

// ---- store facts (news.lua `app_info`, without the review summary: that service blocks the page) ----------------------------------
type StoreList = Array<{ id?: number | string; description?: string } | string>;

function namesOf(list: StoreList | undefined): string[] {
	return (Array.isArray(list) ? list : []).map((v) => {
		let text = typeof v === 'object' && v ? String(v.description) : String(v);
		if (text.startsWith('#')) {
			text = text.replace(/^#category_/, '').replace(/^#tag_/, '').replace(/^#/, '').replace(/_/g, ' ');
			text = text.charAt(0).toUpperCase() + text.slice(1);
		}
		return text;
	});
}

function idsOf(list: StoreList | undefined): number[] {
	const out: number[] = [];
	for (const v of Array.isArray(list) ? list : []) if (typeof v === 'object' && v && Number.isFinite(Number(v.id)) && v.id !== '' && v.id !== null) out.push(Number(v.id));
	return out;
}

/** The store's facts for Steam game `appid` as the backend's `get_app_info` returns them, minus `reviews`; null when the page cannot read the store. */
export async function storeFacts(appid: number): Promise<Record<string, unknown> | null> {
	const data = await fetchJson<Record<string, { success?: boolean; data?: any }>>(`https://store.steampowered.com/api/appdetails?appids=${appid}&l=english`);
	if (!data) return null;
	const entry = data[String(appid)];
	if (!entry || !entry.success || typeof entry.data !== 'object' || !entry.data) return { ok: false, error: 'store has no details for this app' };
	const d = entry.data;
	let hasCards = false;
	let hasWorkshop = false;
	for (const c of Array.isArray(d.categories) ? d.categories : []) {
		if (c?.id === 29) hasCards = true;
		else if (c?.id === 30 || c?.id === 51) hasWorkshop = true;
	}
	const out: Record<string, unknown> = {
		ok: true,
		has_cards: hasCards,
		has_workshop: hasWorkshop,
		metacritic: typeof d.metacritic === 'object' && d.metacritic ? d.metacritic.score : undefined,
		website: typeof d.website === 'string' ? d.website : undefined,
		name: d.name,
		dlc_count: Array.isArray(d.dlc) ? d.dlc.length : 0,
		short_description: toPlain(d.short_description, 400),
		developers: d.developers ?? [],
		publishers: d.publishers ?? [],
		release_date: typeof d.release_date === 'object' && d.release_date ? d.release_date.date : undefined,
		genres: namesOf(d.genres),
		categories: namesOf(d.categories),
		category_ids: idsOf(d.categories),
	};
	for (const k of Object.keys(out)) if (out[k] === undefined || out[k] === null) delete out[k]; // as the backend's JSON leaves nil fields out
	return out;
}

// ---- newest public build (rpc_functions.lua `get_latest_build`) -----------------------------------------------------------------
const buildCache = new Map<number, { at: number; r: { ok: boolean; buildid?: string; updated?: number; error?: string } }>();

/** `{ ok, buildid, updated }` like the backend's answer, or null when the page cannot reach the service (the caller asks the backend then). */
export async function latestBuildWeb(appid: number): Promise<{ ok: boolean; buildid?: string; updated?: number; error?: string } | null> {
	const hit = buildCache.get(appid);
	if (hit && Date.now() - hit.at < 6 * 3600_000) return hit.r;
	const data = await fetchJson<any>(`https://api.steamcmd.net/v1/info/${appid}`);
	if (!data) return null;
	const branch = data?.data?.[String(appid)]?.depots?.branches?.public;
	if (!branch || typeof branch !== 'object' || !branch.buildid) return { ok: false, error: 'No public build listed.' };
	const updated = Number(branch.timeupdated);
	const r = { ok: true, buildid: String(branch.buildid), ...(Number.isFinite(updated) ? { updated } : {}) };
	buildCache.set(appid, { at: Date.now(), r });
	return r;
}
