/**
 * What the work we do while a game page opens costs, in milliseconds on this PC. Counted all the time (two clock reads per call), so Run
 * diagnostics can tell on somebody else's PC which part of ours slows page changes down.
 */
import { breaks } from './diag/breaks';

export type Cost = { ms: number; n: number; max: number };
const costs = new Map<string, Cost>();
let pages = 0;
export const countPage = (): void => void pages++;
export const pageCosts = (): { pages: number; parts: Record<string, Cost> } => ({ pages, parts: Object.fromEntries(costs) });

export function timed<T>(part: string, work: () => T): T {
	const t = performance.now();
	try {
		return work();
	} finally {
		const ms = performance.now() - t + (breaks.slowpage ? 1000 : 0);
		const c = costs.get(part) ?? { ms: 0, n: 0, max: 0 };
		costs.set(part, { ms: c.ms + ms, n: c.n + 1, max: Math.max(c.max, ms) });
	}
}

(globalThis as any).__gpePageCosts = pageCosts;
