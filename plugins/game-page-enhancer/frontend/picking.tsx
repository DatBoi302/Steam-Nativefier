import type { ReactNode } from 'react';
import { breaks } from './diag/breaks';
import { Sym } from './symbols';

/**
 * Picking several games in a list with filters (Games, Add Games). What is picked stays picked when another store or filter is chosen, so the
 * panel beside it always says how many of the picked games the list does not show, and names them.
 */

type Keys = { shift: boolean; ctrl: boolean };

/** The picked games after a click on `id`. `from`: the one clicked before. Games the list does not show stay picked, except on a plain click. Pure. */
export function pickNext<T>(was: T[], shown: T[], id: T, from: T | null, { shift, ctrl }: Keys): T[] {
	const a = from === null ? -1 : shown.indexOf(from);
	if (shift && a >= 0) {
		const b = shown.indexOf(id);
		const range = shown.slice(Math.min(a, b), Math.max(a, b) + 1);
		return breaks.pickhide ? range : [...was.filter((x) => !shown.includes(x)), ...range];
	}
	if (shift && was.length && !breaks.pickhide) return was.includes(id) ? was : [...was, id]; // the one clicked before is not in this list
	if (ctrl) return was.includes(id) ? was.filter((x) => x !== id) : [...was, id];
	return [id];
}

/** Ctrl+A: everything the list shows, and what was picked elsewhere. */
export const pickAll = <T,>(was: T[], shown: T[]): T[] => (breaks.pickhide ? shown : [...was.filter((x) => !shown.includes(x)), ...shown]);

/** "8 games picked", and how many of them the list does not show. */
export function PickedCount<T>({ ids, shown }: { ids: T[]; shown: T[] }) {
	const away = ids.filter((x) => !shown.includes(x)).length;
	return (
		<h2 className="gwy-n">
			{ids.length} games picked{away > 0 && <small>{away} outside this view</small>}
		</h2>
	);
}

export type PickedRow = { id: string | number; name: string; note?: ReactNode; pic: ReactNode; /** the list beside it does not show this one */ away: boolean };
const MOST = 7;

export function PickedList({ rows, onDrop }: { rows: PickedRow[]; onDrop: (id: never) => void }) {
	const away = rows.filter((r) => r.away);
	const list = [...away, ...rows.filter((r) => !r.away)].slice(0, MOST);
	return (
		<ul className="gwy-pl">
			{list.map((r) => (
				<li key={r.id} data-away={r.away || undefined}>
					{r.pic}
					<span>
						<b>{r.name}</b>
						<small>{r.note}</small>
					</span>
					<button type="button" className="gs-btn sm gs-ic gh" aria-label={`Unpick ${r.name}`} data-tip="Unpick" onClick={() => onDrop(r.id as never)}>
						<Sym name="x" size={12} />
					</button>
				</li>
			))}
			{rows.length > MOST && <li className="more">and {rows.length - MOST} more</li>}
		</ul>
	);
}
