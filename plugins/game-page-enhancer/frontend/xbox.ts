import { asJson } from './bridge';
import { getXboxLayer } from './prefs';
import { breaks } from './diag/breaks';

/**
 * Xbox / Microsoft Store: what the page can ask Microsoft's public catalogue itself (no sign-in), and the backend's reading of what Windows has
 * installed (xbox.lua). A game is known by its product id; the package family is what Windows starts and removes it by.
 */

/** The shop's start page: its PC games. */
export const XBOX_HOME = 'https://www.xbox.com/games/all-games/pc';

/** What the game's page shows: the words and pictures of its store page. */
export type XboxText = { about?: string; short?: string; made?: string; published?: string; released?: string; genres: string[]; tags: string[]; shots: string[]; rating?: { stars: number; count: number } };
export type XboxProduct = { id: string; title: string; family: string; size: number; free: boolean; pc: boolean; cover?: string; icon?: string; hero?: string; wide?: string; text: XboxText };

const CATALOGUE = 'https://displaycatalog.mp.microsoft.com/v7.0/products';
export const xboxPage = (id: string) => `https://apps.microsoft.com/detail/${id}`;
/** The product id in an address of Microsoft's two shop sites. */
export const xboxIdIn = (url: string): string | undefined => /^https:\/\/(?:apps\.microsoft\.com\/(?:[\w-]+\/)?detail|www\.xbox\.com\/(?:[\w-]+\/)?games\/store\/[^/]+)\/([a-z0-9]{12})(?:[/?#]|$)/i.exec(url)?.[1].toUpperCase();

const market = (): string => /[-_]([A-Z]{2})$/.exec(String(navigator.language))?.[1] ?? 'US';
const https = (u?: string) => (u ? (u.startsWith('//') ? 'https:' + u : u) : undefined);

type Raw = {
	ProductId: string;
	Properties?: { PackageFamilyName?: string; Category?: string; Categories?: string[]; Attributes?: Array<{ Name?: string }> };
	MarketProperties?: Array<{ OriginalReleaseDate?: string; UsageData?: Array<{ AggregateTimeSpan?: string; AverageRating?: number; RatingCount?: number }> }>;
	LocalizedProperties?: Array<{ ProductTitle?: string; ProductDescription?: string; ShortDescription?: string; DeveloperName?: string; PublisherName?: string; Images?: Array<{ ImagePurpose?: string; Uri?: string; Width?: number; Height?: number }> }>;
	DisplaySkuAvailabilities?: Array<{
		Sku?: { Properties?: { Packages?: Array<{ PackageFamilyName?: string; MaxDownloadSizeInBytes?: number; PlatformDependencies?: Array<{ PlatformName?: string }> }>; BundledSkus?: Array<{ BigId?: string }> } };
		Availabilities?: Array<{ Actions?: string[]; OrderManagementData?: { Price?: { ListPrice?: number } } }>;
	}>;
};

/** Microsoft's marks for what a game can do; the ones not listed say nothing to a player. */
const CAN: Record<string, string> = {
	SinglePlayer: 'Single-player',
	XblLocalMultiplayer: 'Local multiplayer',
	XblOnlineMultiplayer: 'Online multiplayer',
	XblOnlineMultiPlayer: 'Online multiplayer',
	XblLocalCoop: 'Local co-op',
	XblOnlineCoop: 'Online co-op',
	XblCrossPlatformMultiPlayer: 'Cross-platform',
	XblAchievements: 'Xbox achievements',
	XblCloudSaves: 'Xbox cloud saves',
	XPA: 'Xbox Play Anywhere',
};
const clean = (s?: string) => (s ?? '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim() || undefined;
const once = (l: Array<string | undefined>): string[] => l.filter((x, i): x is string => !!x && l.indexOf(x) === i);

function readText(p: Raw): XboxText {
	const l = p.LocalizedProperties?.[0];
	const m = p.MarketProperties?.[0];
	const u = m?.UsageData?.find((x) => x.AggregateTimeSpan === 'AllTime');
	const day = m?.OriginalReleaseDate?.slice(0, 10);
	return {
		about: clean(l?.ProductDescription),
		short: clean(l?.ShortDescription),
		made: clean(l?.DeveloperName),
		published: clean(l?.PublisherName),
		released: day && day > '1980' && day < '2100' ? day : undefined, // "no date yet" is written as the year 2799
		genres: once([p.Properties?.Category, ...(p.Properties?.Categories ?? [])]).filter((x) => x !== 'Other'),
		tags: once((p.Properties?.Attributes ?? []).map((a) => CAN[a.Name ?? ''])),
		shots: once((l?.Images ?? []).filter((i) => i.ImagePurpose === 'Screenshot').map((i) => https(i.Uri))).slice(0, 7),
		rating: u?.AverageRating && u.RatingCount ? { stars: u.AverageRating, count: u.RatingCount } : undefined,
	};
}

/** Reads one catalogue entry. `inside`: the products a bundle holds (an edition has no package of its own). */
export function readProduct(p: Raw): XboxProduct & { inside: string[] } {
	const l = p.LocalizedProperties?.[0];
	const pic = (...kinds: string[]) => https(kinds.map((k) => l?.Images?.filter((i) => i.ImagePurpose === k).sort((a, b) => (b.Width ?? 0) * (b.Height ?? 0) - (a.Width ?? 0) * (a.Height ?? 0))[0]?.Uri).find(Boolean));
	const skus = p.DisplaySkuAvailabilities ?? [];
	const packs = skus.flatMap((s) => s.Sku?.Properties?.Packages ?? []).filter((k) => k.PlatformDependencies?.some((d) => /^Windows\.(Desktop|Universal)$/.test(d.PlatformName ?? '')));
	return {
		id: p.ProductId,
		title: l?.ProductTitle ?? '',
		family: packs.find((k) => k.PackageFamilyName)?.PackageFamilyName ?? p.Properties?.PackageFamilyName ?? '',
		size: Math.max(0, ...packs.map((k) => k.MaxDownloadSizeInBytes ?? 0)),
		free: skus.some((s) => s.Availabilities?.some((a) => a.Actions?.includes('Purchase') && a.OrderManagementData?.Price?.ListPrice === 0)),
		pc: packs.length > 0,
		cover: pic('Poster', 'BoxArt', 'Tile', 'Logo'), // an older game has no poster
		text: readText(p),
		hero: pic('SuperHeroArt', 'TitledHeroArt'),
		wide: pic('TitledHeroArt'),
		icon: pic('Logo', 'Tile', 'BoxArt'),
		inside: skus.flatMap((s) => (s.Sku?.Properties?.BundledSkus ?? []).map((b) => b.BigId ?? '')).filter((x, i, all) => !!x && all.indexOf(x) === i),
	};
}

const known = new Map<string, XboxProduct>();
async function ask(ids: string[]): Promise<Raw[]> {
	const r = await fetch(`${CATALOGUE}?bigIds=${ids.join(',')}&market=${market()}&languages=en-US`, { credentials: 'omit' });
	if (!r.ok) throw new Error('offline');
	return ((await r.json()) as { Products?: Raw[] }).Products ?? [];
}

/** One product; for an edition or bundle the PC game in it. null = the catalogue has no such product. Throws when it does not answer. */
export async function xboxProduct(id: string): Promise<XboxProduct | null> {
	const have = known.get(id);
	if (have) return have;
	const p = (await ask([id])).map(readProduct)[0];
	if (!p) return null;
	let hit: XboxProduct = p;
	if (!p.pc && p.inside.length) {
		const inner = (await ask(p.inside.slice(0, 20))).map(readProduct).filter((x) => x.pc).sort((a, b) => b.size - a.size)[0];
		if (inner) hit = { ...inner, free: p.free, cover: inner.cover ?? p.cover, hero: inner.hero ?? p.hero, wide: inner.wide ?? p.wide, icon: inner.icon ?? p.icon };
	}
	known.set(id, hit);
	return hit;
}

/** The shortcut that opens Steam's overlay, as Windows counts it: 1 Alt + 2 Ctrl + 4 Shift + 8 Windows. */
export function overlayKey(): { key: number; mod: number } {
	const k = (globalThis as any).settingsStore?.m_ClientSettings?.overlay_key;
	return k?.key_code ? { key: k.key_code, mod: (k.alt_key ? 1 : 0) + (k.ctrl_key ? 2 : 0) + (k.shift_key ? 4 : 0) + (k.meta_key ? 8 : 0) } : { key: 9, mod: 4 };
}
/** Tells the starter about the switch and the shortcut; it reads them when the next Xbox game starts. */
export function syncXboxLayer(): void {
	const k = overlayKey();
	void Promise.resolve(backend.xbox_layer_set(getXboxLayer(), k.key, k.mod)).catch(() => null);
}

/** The product ids of PC Game Pass right now. */
let pass: Promise<Set<string>> | undefined; // through the backend: Microsoft lets no web page read it
export function gamePass(): Promise<Set<string>> {
	pass ??= backend.xbox_pass(market()).then((a) => {
		const r = asJson<{ ok: boolean; ids?: string[] }>(a);
		if (!r.ok) pass = undefined; // asked again next time
		return new Set(r.ids ?? []);
	});
	return pass;
}

/** Why an install stopped, in words. `failed 0x...`: a code of Windows nothing better is known for. */
export const XBOX_WHY: Record<string, string> = {
	notOwned: 'The account in the Microsoft Store app does not own this game. Buy it there, or start Game Pass, then press Install again.',
	storeSignedOut: 'Nobody is signed in to the Microsoft Store app. Sign in there, then press Install again.',
	offline: 'The Microsoft Store could not be reached.',
	space: 'There is not enough room on the drive Windows puts new games on.',
	services: 'A Windows service the Microsoft Store needs is switched off.',
	noStore: 'This Windows has no Microsoft Store.',
	wifi: 'Windows waits for Wi-Fi: this connection is set to metered.',
	battery: 'Windows waits until the battery is charged.',
};
export function xboxWhy(e?: string): string {
	if (!e) return '';
	if (breaks.xbox) return e;
	const code = /^failed (0x[0-9A-F]{8})$/i.exec(e)?.[1];
	return XBOX_WHY[e] ?? (code ? `Windows stopped the install with the code ${code}. The Microsoft Store may say more.` : `${e[0].toUpperCase()}${e.slice(1).replace(/\.?$/, '.')}`);
}

/** Reads anew what Windows has installed. True once it is there; false = it could not be read (what was known stays). */
export async function xboxRefresh(online: boolean, ms = 20_000): Promise<boolean> {
	if (breaks.xbox) return false;
	const r = asJson<{ ok: boolean; at?: number }>(await backend.xbox_refresh(online));
	for (const end = Date.now() + ms; r.ok && Date.now() < end; ) {
		await new Promise((x) => setTimeout(x, 250));
		const s = asJson<{ done: boolean; error?: string }>(await backend.xbox_fresh(r.at ?? 0));
		if (s.done) return !s.error;
	}
	return false;
}

/** The drive the newest Xbox game went to. */
export const xboxDrive = async (): Promise<{ drive?: string; free?: number; total?: number }> => asJson(await backend.xbox_drive());

/** How the last install ended, for the report (no title): the only trace of what a Game Pass game said on somebody else's PC. */
const LAST = 'gpe-xbox-last';
export function noteXbox(id: string, state: string, error?: string, code?: string): void {
	void gamePass()
		.catch(() => new Set<string>())
		.then((s) => localStorage.setItem(LAST, JSON.stringify({ id, state, error, code, inPass: s.has(id), at: new Date().toISOString().slice(0, 16) })));
}
export const lastXbox = (): unknown => {
	try {
		return JSON.parse(localStorage.getItem(LAST) ?? 'null');
	} catch {
		return null;
	}
};

/** After a start of an Xbox game: why Windows refused it, or undefined. */
export function startWhy(code?: string): string | undefined {
	if (!code || code === 'ok') return undefined;
	if (/803F8001|803F8003|803F8006|803F8008|803F9000/i.test(code)) return 'No licence for it on this PC. Its Game Pass may have ended, or it belongs to another Microsoft account.';
	if (/80270254|80073D?0?0?/i.test(code) && !/^0x80070005$/i.test(code)) return `Its files need a repair or an update (${code}). The Microsoft Store does that.`;
	return `Windows refused to start it (${code}).`;
}

(globalThis as any).__gpeXbox = { product: xboxProduct, pass: gamePass, refresh: xboxRefresh, drive: xboxDrive };
