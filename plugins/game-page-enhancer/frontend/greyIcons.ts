/**
 * Locked-achievement art that is really grey, for Steam's own achievements page / section (which draws `icon_unachieved` as it is,
 * with no filter of its own). Steam's "grey" art is whatever the developer uploaded: often a colour picture (or the colour icon
 * itself in emulator lists), so a locked achievement would show in colour. Each picture is measured once: art that is already grey
 * is used as it is; anything else gets a greyscale copy drawn here (a data URL). Memory cache only, a game's icons take well under
 * a second. Steam's CDN on cloudflare sends no CORS header, the same files on fastly do, so pictures are read from there.
 */

const done = new Map<string, string>(); // source url -> url to show (itself when already grey, else a greyscale data URL)
const failed = new Map<string, number>(); // when: a hiccup of the net is tried again a minute later
const SAT_LIMIT = 28; // max channel spread of the 95th-percentile pixel: JPEG noise on grey art stays far below this

const readable = (url: string) => url.replace('://shared.cloudflare.steamstatic.com/', '://shared.fastly.steamstatic.com/');

function load(url: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const im = new Image();
		im.crossOrigin = 'anonymous';
		im.onload = () => resolve(im);
		im.onerror = () => reject(new Error('load'));
		im.src = readable(url);
	});
}

async function convert(url: string): Promise<void> {
	const im = await load(url);
	const w = Math.min(im.naturalWidth || 64, 256);
	const h = Math.min(im.naturalHeight || 64, 256);
	const c = document.createElement('canvas');
	c.width = w;
	c.height = h;
	const g = c.getContext('2d', { willReadFrequently: true })!;
	g.drawImage(im, 0, 0, w, h);
	const px = g.getImageData(0, 0, w, h).data; // throws on a tainted canvas (no CORS): the caller keeps the original
	const spreads: number[] = [];
	let seeThrough = false;
	for (let i = 0; i < px.length; i += 16) {
		if (px[i + 3] < 255) seeThrough = true;
		if (px[i + 3] < 32) continue; // transparent pixels say nothing
		spreads.push(Math.max(px[i], px[i + 1], px[i + 2]) - Math.min(px[i], px[i + 1], px[i + 2]));
	}
	spreads.sort((a, b) => a - b);
	const p95 = spreads.length ? spreads[Math.floor(spreads.length * 0.95)] : 0;
	if (p95 <= SAT_LIMIT) {
		done.set(url, url);
		return;
	}
	g.clearRect(0, 0, w, h);
	g.filter = 'grayscale(1)';
	g.drawImage(im, 0, 0, w, h);
	// PNG whenever the picture has see-through pixels (a JPEG would fill them black), whatever its address says
	done.set(url, c.toDataURL(seeThrough || /\.png($|\?)/i.test(url) || url.startsWith('data:image/png') ? 'image/png' : 'image/jpeg', 0.92));
}

/** The grey picture for a locked achievement, when it is known yet (else undefined: show the original meanwhile). */
export function greyOf(url: string | undefined): string | undefined {
	return url ? done.get(url) : undefined;
}

/** Measures / converts the pictures not seen yet. True when anything new became known (the caller re-seeds). */
export async function prepareGrey(urls: Array<string | undefined>): Promise<boolean> {
	const todo = [...new Set(urls.filter((u): u is string => !!u && !done.has(u) && Date.now() - (failed.get(u) ?? 0) > 60_000 && !u.startsWith('data:image/svg')))];
	if (!todo.length) return false;
	let i = 0;
	const worker = async () => {
		while (i < todo.length) {
			const u = todo[i++];
			try {
				await convert(u);
			} catch {
				failed.set(u, Date.now());
			}
		}
	};
	await Promise.all([worker(), worker(), worker(), worker()]);
	return todo.some((u) => done.has(u));
}

// debugging aid (CDP): `__gpeGrey.size()`, `__gpeGrey.get(url)`
(globalThis as any).__gpeGrey = { size: () => done.size, failed: () => [...failed.keys()], get: (u: string) => done.get(u) };
