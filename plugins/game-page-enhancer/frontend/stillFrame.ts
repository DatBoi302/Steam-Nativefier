import { breaks } from './diag/breaks';

/**
 * One frame of an animated SteamGridDB picture, painted on a canvas. A <video> that only stands still keeps its connection to their server for good, and
 * Steam opens six at most: in a grid of animated pictures the rest stayed black, the big one beside it too. So a few are read at a time and each lets go
 * of its connection as soon as its frame is painted.
 */
const AT_ONCE = 3;
const LIMIT = 12_000;
type Job = { url: string; canvas: HTMLCanvasElement; off: boolean; bad: () => void; stop?: () => void };
const waiting: Job[] = [];
let busy = 0;

/** Many fade in from black, so a frame a few seconds in. */
const moment = (d: number): number => (Number.isFinite(d) ? Math.min(4, d * 0.3) : 0);

function read(job: Job, again = 0): void {
	const v = job.canvas.ownerDocument.createElement('video');
	let over = false;
	const end = (ok: boolean): void => {
		if (over) return;
		over = true;
		clearTimeout(timer);
		v.onloadeddata = v.onseeked = v.onerror = null;
		if (!breaks.stillhold) {
			v.removeAttribute('src');
			v.load(); // lets go of the connection
		}
		if (!ok && !job.off && again < 2) return void setTimeout(() => read(job, again + 1), 500); // Steam's player stumbles over some when they are moved
		busy--;
		if (!ok && !job.off) job.bad();
		next();
	};
	const paint = (): boolean => {
		if (!v.videoWidth) return false;
		const k = Math.min(1, 480 / v.videoWidth);
		job.canvas.width = Math.round(v.videoWidth * k);
		job.canvas.height = Math.round(v.videoHeight * k);
		job.canvas.getContext('2d')?.drawImage(v, 0, 0, job.canvas.width, job.canvas.height);
		job.canvas.dataset.painted = '1';
		return true;
	};
	const timer = setTimeout(() => end(v.readyState >= 2 && paint()), LIMIT);
	job.stop = () => end(true);
	v.muted = true;
	v.preload = 'auto';
	v.onerror = () => end(false);
	v.onloadeddata = () => {
		if (again) return end(paint()); // after a stumble its first frame has to do
		v.currentTime = moment(v.duration);
	};
	v.onseeked = () => end(paint());
	v.src = job.url;
}

/** How many are being read now. */
export const readingNow = (): number => busy;

function next(): void {
	while (busy < (breaks.stillhold ? 99 : AT_ONCE) && waiting.length) {
		const job = waiting.shift()!;
		if (job.off) continue;
		busy++;
		read(job);
	}
}

/** Paints a frame once the canvas comes into view. Returns the way to call it off. */
export function stillFrame(canvas: HTMLCanvasElement, url: string, bad: () => void): () => void {
	const job: Job = { url, canvas, off: false, bad };
	const View = (canvas.ownerDocument.defaultView as any).IntersectionObserver as typeof IntersectionObserver;
	const eye = new View((seen) => {
		if (!seen.some((e) => e.isIntersecting)) return;
		eye.disconnect();
		waiting.push(job);
		next();
	}, { rootMargin: '200px' });
	eye.observe(canvas);
	return () => {
		eye.disconnect();
		job.off = true;
		job.stop?.();
	};
}
