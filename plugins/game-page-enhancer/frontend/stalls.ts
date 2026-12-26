/**
 * When Steam's picture stands still, Chromium knows which script held it up ("long animation frames"). All plugins share one thread with Steam,
 * so "it stutters since I added games" can be anybody's work: this keeps the sums, and Run diagnostics names who it was. Costs nothing while
 * nothing is slow (Chromium only calls for frames over 50 ms).
 */
import { breaks } from './diag/breaks';
import { getLibraryDocument } from './dom';
import { getCurrentPath } from './pageWatcher';

const LONG = 150; // ms; shorter ones are hardly seen
export type Stall = { n: number; ms: number; max: number; where: string };
const sums = new Map<string, Stall>();
const G = globalThis as any;

export function whoseScript(url: string): string {
	const m = /\/(?:plugins|star)\/([^/]+)\//.exec(url); // a packed plugin (.star) has an address of its own
	if (m) return /gamepageenhancer/i.test(m[1]) ? 'Steam Nativefier' : `plugin ${m[1]}`;
	if (/\/(?:skins|themes)\//.test(url)) return 'the theme';
	return /steamloopback\.host/.test(url) ? 'Steam' : /millennium\.ftp/.test(url) ? 'Millennium' : 'unknown';
}
function add(who: string, ms: number): void {
	if (ms < LONG || G.__gpeDiagRunning) return; // a run opens dozens of pages itself
	const s = sums.get(who) ?? { n: 0, ms: 0, max: 0, where: '' };
	if (ms > s.max) s.where = getCurrentPath().replace(/\d{5,}/g, '#').slice(0, 60);
	sums.set(who, { n: s.n + 1, ms: s.ms + ms, max: Math.max(s.max, ms), where: s.where });
}

export const stalls = (): Array<Stall & { who: string }> => [...sums].map(([who, s]) => ({ who, ...s, ms: Math.round(s.ms), max: Math.round(s.max) })).sort((a, b) => b.ms - a.ms);

/** The scripts of one frame, each put down to its owner; what is left is Steam laying the page out and drawing it (themes, big pictures). */
export function readFrame(e: any): Array<[string, number]> {
	const by = new Map<string, number>();
	for (const s of e.scripts ?? []) {
		const who = whoseScript(String(s.sourceURL ?? ''));
		by.set(who, (by.get(who) ?? 0) + (s.duration ?? 0));
	}
	const end = e.startTime + e.duration;
	if (e.styleAndLayoutStart) by.set('drawing', end - e.styleAndLayoutStart);
	return [...by];
}

let seen: PerformanceObserver[] = [];
function look(win: any): void {
	const Obs = win?.PerformanceObserver;
	if (!Obs?.supportedEntryTypes?.includes('long-animation-frame')) return;
	const o = new Obs((list: PerformanceObserverEntryList) => {
		for (const e of list.getEntries()) for (const [who, ms] of readFrame(e)) add(who, ms);
	});
	o.observe({ type: 'long-animation-frame' });
	seen.push(o);
}

export function startStalls(): void {
	(G.__gpeStallsOff as (() => void) | undefined)?.();
	G.__gpeStallsOff = (): void => (seen.forEach((o) => o.disconnect()), (seen = []), undefined);
	look(window); // plugins and Steam's own code run here
	const lib = getLibraryDocument()?.defaultView;
	if (lib && lib !== window) look(lib); // the drawing happens here
}

/** For Run diagnostics: is a stall of ours heard and put down to us? */
export async function probeStall(): Promise<string> {
	const Obs = (window as any).PerformanceObserver;
	if (!Obs?.supportedEntryTypes?.includes('long-animation-frame')) return 'this Steam does not report long frames';
	const got: Array<[string, number]> = [];
	const o = new Obs((l: PerformanceObserverEntryList) => l.getEntries().forEach((e) => got.push(...readFrame(e))));
	o.observe({ type: 'long-animation-frame' });
	try {
		await new Promise<void>((r) =>
			setTimeout(() => {
				const end = performance.now() + (breaks.stall ? 1 : 180);
				while (performance.now() < end);
				r();
			}, 0),
		);
		for (let i = 0; i < 20 && !got.some(([w, ms]) => w === 'Steam Nativefier' && ms > 100); i++) await new Promise((r) => setTimeout(r, 100));
	} finally {
		o.disconnect();
	}
	return got.some(([w, ms]) => w === 'Steam Nativefier' && ms > 100) ? '' : `a stall of 180 ms made by us was put down to ${got.map(([w, ms]) => `${w} ${Math.round(ms)}`).join(', ') || 'nobody'}`;
}
G.__gpeStalls = stalls;
