import { breaks } from './breaks';
import type { Out, Status } from './types';

/**
 * The squares beside Developer: one per check of the newest run, kept so they still say what they stand for after Steam restarts.
 * Only what a square shows is kept (result, name, what was seen); the report itself is the .zip.
 */
export interface Square {
	id: string;
	s: Status;
	title: string;
	detail?: string;
}
interface Kept {
	at: number;
	list: Square[];
}
const KEY = 'gpe-diag-last';
const MAX_DETAIL = 260;

const SAYS: Record<Status, string> = { P: 'Passed', I: 'Good to know', W: 'Worth a look', F: 'Failed', S: 'Not run' };
const LOOK: Record<Status, string> = { P: 'ok', I: 'i', W: 'w', F: 'f', S: '' };

export const squareOf = (o: Out): Square => ({ id: o.id, s: o.status, title: o.title, detail: o.detail ? (o.detail.length > MAX_DETAIL ? o.detail.slice(0, MAX_DETAIL) + '…' : o.detail) : undefined });
export const squareLook = (q: Square): string => LOOK[q.s] ?? '';
/** What the tooltip says; a passed check needs no more than its name. */
export function squareTip(q: Square): string | undefined {
	if (breaks.squares) return undefined;
	const head = `${SAYS[q.s] ?? q.s}: ${q.title}`;
	return q.s !== 'P' && q.detail ? `${head}\n${q.detail}` : head;
}

/** The names behind "3 to look at", failed ones first; what was found is on the squares. */
export function lookTip(l: Square[], max = 8): string {
	const names = [...l].sort((a, b) => Number(b.s === 'F') - Number(a.s === 'F')).map((q) => `${SAYS[q.s]}: ${q.title}`);
	return names.length > max ? [...names.slice(0, max), `and ${names.length - max} more`].join('\n') : names.join('\n');
}

export function keepRun(out: Out[], part: boolean): void {
	try {
		let list = out.map(squareOf);
		if (part) {
			// a run of only some checks renews those and leaves the others as they were
			const now = new Map(list.map((q) => [q.id, q]));
			const old = lastKept()?.list ?? [];
			list = [...old.map((q) => now.get(q.id) ?? q), ...list.filter((q) => !old.some((o) => o.id === q.id))];
		}
		localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), list } satisfies Kept));
	} catch {
		/* no room: the squares are empty after a restart */
	}
}

export function lastKept(): Kept | null {
	try {
		const k = JSON.parse(localStorage.getItem(KEY) ?? 'null');
		return k && Array.isArray(k.list) && k.list.length ? k : null;
	} catch {
		return null;
	}
}
