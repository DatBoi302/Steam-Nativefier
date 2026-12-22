/**
 * Pictures that were on screen before are there again at once: the address that worked is remembered (no .png try that fails first), it is loaded and
 * decoded with the page instead of a moment later, and the latest ones stay in memory. Without it every tab change blinks its artwork.
 */
const known = new Set<string>();
const bad = new Set<string>();
const kept = new Map<string, HTMLImageElement>();
const KEEP = 48;

window.addEventListener('gpe-art-changed', () => (known.clear(), bad.clear(), kept.clear()));

export function keepPicture(url: string, doc: Document): void {
	if (!/^https?:/.test(url)) return;
	known.add(url);
	const had = kept.get(url);
	kept.delete(url);
	const i = had ?? doc.createElement('img');
	if (!had) i.src = url;
	kept.set(url, i);
	if (kept.size > KEEP) kept.delete(kept.keys().next().value as string);
}

/** Remembers every picture that loads under `host` (one listener; it goes with the element). */
export function keepPictures(host: HTMLElement): void {
	const on = (type: 'load' | 'error', f: (url: string) => void) => host.addEventListener(type, (e) => (e.target as Element).tagName === 'IMG' && f((e.target as HTMLImageElement).src), true);
	on('load', (url) => (bad.delete(url), keepPicture(url, host.ownerDocument)));
	on('error', (url) => (known.delete(url), bad.add(url)));
}

/** Where to start in a list of addresses to try: the one that worked last time, else the first that has not failed. */
export function startAt(list: string[]): number {
	const good = list.findIndex((u) => known.has(u));
	return good >= 0 ? good : Math.max(0, list.findIndex((u) => !bad.has(u)));
}
/** None of them is there (until artwork changes). */
export const noneOf = (list: string[]): boolean => list.every((u) => bad.has(u));

/** For an <img>, before its `src`. Decoding holds up the drawing, so only as many as fit on a screen are asked for at once; the rest of a long list follows by itself. */
const AT_ONCE = 30;
let asked = 0;
export function picLoad(src: string) {
	if (!known.has(src)) return { loading: 'lazy', decoding: 'async' } as const;
	if (!asked) setTimeout(() => (asked = 0), 0);
	return ++asked > AT_ONCE ? ({ loading: 'lazy', decoding: 'async' } as const) : ({ loading: 'eager', decoding: 'sync' } as const);
}
