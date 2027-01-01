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
const KEY_ASIS = 'gpe-art-asis';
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
export const bigPictures = (): Big[] => list;
export const bigShown = (): boolean => !!list.length || !!told;
const say = (s: string): void => ((told = s), notifyPrefChanged());
const mb = (n: number): number => Math.round(n / 1048576);
const nameOf = (id: number): string | undefined => (globalThis as any).appStore?.GetAppOverviewByAppID?.(id)?.display_name;

/** Every one on this PC, also those of games that are gone. */
export async function readBig(): Promise<Big[]> {
	const id3 = await resolveSteamId3();
	return id3 ? asJson<{ list?: Big[] }>(await backend.art_heavy(id3, LIGHTEN_FROM)).list ?? [] : [];
}
export async function lookForBig(): Promise<void> {
	if (run) return;
	const skip = asIs();
	list = (await readBig()).filter((b) => nameOf(b.appid) && !skip.includes(mark(b)));
	say('');
}

export function bigText(): string {
	if (told) return told;
	const games = new Set(list.map((b) => b.appid)).size;
	return `${list.length} picture${list.length === 1 ? '' : 's'}, ${mb(list.reduce((n, b) => n + b.size, 0))} MB. ${games === 1 ? 'Its page opens' : 'Their pages open'} slowly.`;
}

export function optimizeAll(): Promise<string> {
	return (run ??= work().finally(() => void (run = null)));
}
/** `only`: for a try with one made-up game. */
(globalThis as any).__gpeBigArt = { look: lookForBig, list: bigPictures, optimize: (only: Big[]) => ((list = only), optimizeAll()) };
async function work(): Promise<string> {
	if (!list.length) return told || 'Nothing left to do';
	let done = 0;
	let failed = 0;
	const was = list.reduce((n, b) => n + b.size, 0);
	for (const [i, b] of [...list].entries()) {
		const slot = SLOTS.find((s) => s.slot === b.slot);
		if (!slot) continue;
		const head = `${i + 1} of ${list.length}: ${nameOf(b.appid) ?? ''}`;
		say(head);
		const r = await lightenArt(b.appid, slot, b.file, (d, t) => t > 1 && say(`${head}, ${Math.round((100 * d) / t)} %`));
		if (r === 'done') done++;
		else if (r === 'failed') failed++;
		else localStorage.setItem(KEY_ASIS, JSON.stringify([...asIs(), mark(b)].slice(-200)));
	}
	list = failed ? (await readBig()).filter((b) => list.some((x) => x.file === b.file && x.size === b.size) && !asIs().includes(mark(b))) : [];
	const text = failed ? `${failed} could not be optimized. Nothing of theirs was changed.` : done ? `${done} optimized (${mb(was)} MB before)` : 'They cannot get much smaller';
	say(text);
	return text;
}
