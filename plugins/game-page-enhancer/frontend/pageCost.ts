/**
 * What the work we do while a game page opens costs, in milliseconds on this PC. Counted all the time (two clock reads per call), so Run
 * diagnostics can tell on somebody else's PC which part of ours slows page changes down.
 */
import { breaks } from './diag/breaks';

export type Cost = { ms: number; n: number; max: number };
const costs = new Map<string, Cost>();
let pages = 0;
let paused = false;
/** A check that tries sizes on is no page change: its work is not counted. */
export const pauseCosts = (on: boolean): void => void (paused = on);
export const countPage = (): void => void pages++;
export const pageCosts = (): { pages: number; parts: Record<string, Cost> } => ({ pages, parts: Object.fromEntries(costs) });

export function timed<T>(part: string, work: () => T): T {
	const t = performance.now();
	try {
		return work();
	} finally {
		const ms = performance.now() - t + (breaks.slowpage ? 1000 : 0);
		setLast(part, ms);
		const c = costs.get(part) ?? { ms: 0, n: 0, max: 0 };
		if (!paused) costs.set(part, { ms: c.ms + ms, n: c.n + 1, max: Math.max(c.max, ms) });
	}
}

const last = new Map<string, number>();
/**
 * How long a part rests before it looks at the page again after a change there. On most PCs a look takes 1 to 5 ms and it answers in the next
 * frame. Where asking Steam for sizes is dear (one user: 60 ms a time, 20 times a page, theme and 14 plugins), it takes a tenth of the time at most.
 */
export const restOf = (part: string): number => {
	const ms = last.get(part) ?? 0;
	return breaks.norest || ms < 8 ? 0 : Math.min(1500, ms * 10);
};
export const setLast = (part: string, ms: number): void => void last.set(part, ms);

(globalThis as any).__gpePageCosts = pageCosts;
