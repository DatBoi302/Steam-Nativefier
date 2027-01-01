import { lightenArt, SLOTS, type ArtSlot } from './artwork';
import { asJson } from './bridge';
import { notifyPrefChanged } from './prefBus';
import { LIGHTEN_FROM } from './slimArt';
import { resolveSteamId3 } from './steamUser';

/**
 * Custom pictures so big that the page of their game opens slowly (animated ones, mostly), and one button that makes them all lighter. Each
 * original is kept in the plugin's `art_originals` folder. A picture that cannot get smaller is not offered again.
 */
export type Big = { appid: number; slot: ArtSlot; file: string; size: number };
const KEY_ASIS = 'gpe-art-asis2'; // 2: animations can become AVIF since 2027-01, so those that did not get smaller before are tried again
const mark = (b: Big): string => `${b.file}:${b.size}`;
const asIs = (): string[] => {
	try {
		return JSON.parse(localStorage.getItem(KEY_ASIS) ?? '[]') as string[];
	} catch {
		return [];
	}
};

let list: Big[] = [];
let told = ''; // what it is doing, or what came of it
let run: Promise<string> | null = null;
let queue: Big[] = [];
/** How far each game is that was asked for: waiting, a share of 100, or what came of it. */
export type Far = 'wait' | number | 'done' | 'small' | 'failed';
const far = new Map<number, Far>();
export const howFar = (appid: number): Far | undefined => far.get(appid);
export const bigPictures = (): Big[] => list;
export const bigShown = (): boolean => !!list.length || !!told;
export const bigBusy = (): boolean => !!run;
const say = (s: string): void => ((told = s), notifyPrefChanged());
const mb = (n: number): number => Math.round(n / 1048576);
const nameOf = (id: number): string | undefined => (globalThis as any).appStore?.GetAppOverviewByAppID?.(id)?.display_name;

/** Every one on this PC, also those of games that are gone. */
export async function readBig(from = LIGHTEN_FROM): Promise<Big[]> {
	const id3 = await resolveSteamId3();
	return id3 ? asJson<{ list?: Big[] }>(await backend.art_heavy(id3, from)).list ?? [] : [];
}
export async function lookForBig(): Promise<void> {
	if (run) return;
	const skip = asIs();
	list = (await readBig()).filter((b) => nameOf(b.appid) && !skip.includes(mark(b)));
	far.clear();
	say('');
}

export type HeavyGame = { appid: number; name: string; /** "Header and cover" */ what: string; mb: number };
const WHAT: Partial<Record<ArtSlot, string>> = { hero: 'header', capsule: 'cover', wide: 'wide cover', logo: 'logo' };
/** The games they belong to, the heaviest first. */
export function heavyGames(of = list): HeavyGame[] {
	return [...new Set(of.map((b) => b.appid))]
		.map((appid) => {
			const own = of.filter((b) => b.appid === appid);
			const what = own.map((b) => WHAT[b.slot] ?? 'picture').join(' and ');
			return { appid, name: nameOf(appid) ?? '', what: what[0].toUpperCase() + what.slice(1), mb: mb(own.reduce((n, b) => n + b.size, 0)) };
		})
		.sort((a, b) => b.mb - a.mb);
}
export function bigText(): string {
	if (told) return told;
	const n = heavyGames().length;
	return `${n} game${n === 1 ? '' : 's'}, ${mb(list.reduce((t, b) => t + b.size, 0))} MB`;
}

/** Of some games, or of all. More can be asked for while it works. */
export function optimizeArt(ids?: number[]): Promise<string> {
	for (const b of list) {
		if ((ids && !ids.includes(b.appid)) || queue.includes(b)) continue;
		queue.push(b);
		if (typeof far.get(b.appid) !== 'number') far.set(b.appid, 'wait');
	}
	notifyPrefChanged();
	return (run ??= work().finally(() => ((run = null), notifyPrefChanged())));
}
/** `only`: for a try with one made-up game. */
(globalThis as any).__gpeBigArt = { look: lookForBig, list: bigPictures, far: howFar, optimize: (only: Big[], ids?: number[]) => ((list = only), optimizeArt(ids)) };
async function work(): Promise<string> {
	if (!queue.length) return told || 'Nothing left to do';
	let done = 0;
	let failed = 0;
	let was = 0;
	const bad = new Set<number>(); // a game with two pictures: one that failed is told
	while (queue.length) {
		const b = queue[0];
		const slot = SLOTS.find((s) => s.slot === b.slot);
		const show = (share: number): void => (far.set(b.appid, share), say(`${nameOf(b.appid) ?? ''}${share ? `, ${share} %` : '…'}`));
		show(0);
		const r = slot ? await lightenArt(b.appid, slot, b.file, (d, t) => t > 1 && show(Math.round((100 * d) / t))) : 'failed';
		if (r === 'done') ((done++), (was += b.size));
		else if (r === 'failed') (failed++, bad.add(b.appid));
		else localStorage.setItem(KEY_ASIS, JSON.stringify([...asIs(), mark(b)].slice(-200)));
		if (r !== 'failed') list = list.filter((x) => x !== b);
		queue = queue.filter((x) => x !== b);
		far.set(b.appid, queue.some((x) => x.appid === b.appid) ? 'wait' : bad.has(b.appid) ? 'failed' : r);
	}
	const text = failed ? `${failed} could not be optimized. Nothing of theirs was changed.` : done ? `${done} optimized (${mb(was)} MB before)` : 'They cannot get much smaller';
	say(failed || !list.length ? text : '');
	return text;
}
