import { breaks } from './diag/breaks';

/**
 * Pictures that were on screen before are there again at once: the address that worked is remembered (no .png try that fails first), it is loaded and
 * decoded with the page instead of a moment later, and the latest ones stay in memory. Without it every tab change blinks its artwork.
 */
const known = new Map<string, number>(); // how many pixels it has
const bad = new Set<string>();
const kept = new Map<string, HTMLImageElement>();
const KEEP = 48;

window.addEventListener('gpe-art-changed', () => (known.clear(), bad.clear(), kept.clear()));

export function keepPicture(url: string, doc: Document, pixels = 0): void {
	if (!/^https?:/.test(url)) return;
	if (pixels || !known.has(url)) known.set(url, pixels);
	const had = kept.get(url);
	kept.delete(url);
	const i = had ?? doc.createElement('img');
	if (!had) i.src = url;
	kept.set(url, i);
	if (kept.size > KEEP) kept.delete(kept.keys().next().value as string);
}

/** An address with no picture behind it, tried outside the page (rowArt.ts). */
export const missedPicture = (url: string): void => void (known.delete(url), bad.add(url));

/** Remembers every picture that loads under `host` (one listener; it goes with the element). */
export function keepPictures(host: HTMLElement): void {
	const on = (type: 'load' | 'error', f: (url: string) => void) => host.addEventListener(type, (e) => (e.target as Element).tagName === 'IMG' && f((e.target as HTMLImageElement).src), true);
	host.addEventListener(
		'load',
		(e) => {
			const i = e.target as HTMLImageElement;
			if (i.tagName !== 'IMG' || i.closest('.gpe-ghosts')) return;
			bad.delete(i.src);
			keepPicture(i.src, host.ownerDocument, i.naturalWidth * i.naturalHeight);
		},
		true,
	);
	on('error', missedPicture);
}

const bare = (u: string): string => u.replace(/\.(png|jpg)(?=\?|$)/, '');
/**
 * Where to start in a list of addresses to try: the first that has not failed, or the same picture as the other kind of file when that is the one that worked.
 * Never further down because something there worked before: a wide picture not seen yet would be passed over for the page header behind it in the list.
 */
export function startAt(list: string[]): number {
	const i = list.findIndex((u) => !bad.has(u));
	if (i < 0) return 0;
	const good = list.findIndex((u, j) => j >= i && known.has(u) && (breaks.wideskip || bare(u) === bare(list[i])));
	return good >= 0 ? good : i;
}
/** None of them is there (until artwork changes). */
export const noneOf = (list: string[]): boolean => list.every((u) => bad.has(u));

/**
 * A picture that was never on screen is held unseen until it is whole, then fades in, once. Held from the start: a browser draws a picture before it says that it has
 * loaded, so a fade that begins with `load` takes away what was already there. A known picture gets none of this.
 */
function late(i: HTMLImageElement | null): void {
	if (!i || i.naturalWidth || breaks.picpop) return;
	const hold = i.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 6e4 });
	const on = (): void => {
		i.removeEventListener('load', on);
		if (hold.playState !== 'running') return;
		hold.cancel();
		i.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250, easing: 'ease-out' });
	};
	i.addEventListener('load', on);
}

/** For an <img>, before its `src`. Decoding holds up the drawing, so only so much is unpacked with the page (30 covers took 80 to 110 ms); the rest of a long list follows by itself. */
const AT_ONCE = 3e6; // pixels
let asked = 0;
/** `row`: a cover in a list. Its row fades in, so the picture may come a moment after it and holds nothing up. */
export function picLoad(src: string, row = false) {
	if (!known.has(src)) return { loading: 'lazy', decoding: 'async', ref: late } as const;
	if (!asked) setTimeout(() => (asked = 0), 0);
	if (row) return { loading: 'eager', decoding: 'async' } as const;
	asked += known.get(src) || 5e5;
	return asked > AT_ONCE ? ({ loading: 'lazy', decoding: 'async' } as const) : ({ loading: 'eager', decoding: 'sync' } as const);
}
