import { useEffect, useState } from 'react';
import type { GameKind } from './gameType';
import { storeGames } from './exampleGame';
import { breaks } from './diag/breaks';
import { noneOf, picLoad, startAt } from './pics';

/** A few overlapping covers (the concept's "fan"): real pictures of the games meant, never stand-ins. */

export const coverOf = (appid: number) => `https://steamloopback.host/customimages/${appid}p.png`;

/** Up to `n` shortcut appids of games of a kind that have a cover of their own, others each time the settings open. */
export function appsOfKind(kind: GameKind, n = 5): number[] {
	return storeGames(kind, n).map((g) => g.appid);
}

export function Img({ src, fallback, className, onMissing }: { src: string; fallback?: string; className?: string; onMissing?: () => void }) {
	const first = () => [src, fallback ?? src][startAt([src, fallback ?? src])];
	const [s, setS] = useState(first);
	useEffect(() => setS(first()), [src]); // eslint-disable-line react-hooks/exhaustive-deps
	return <img className={className} {...picLoad(s)} src={s} alt="" draggable={false} onError={() => (fallback && s !== fallback ? setS(fallback) : (setS(''), onMissing?.()))} style={s ? undefined : { visibility: 'hidden' }} />;
}

/**
 * `srcs` are picture addresses; a shortcut cover is tried as .png then .jpg. More than `n` of them are spares: a cover that turns out to be missing gives its place to
 * the next one, so the others stay where they are.
 */
export function Fan({ srcs, className = '', n = 5 }: { srcs: string[]; className?: string; n?: number }) {
	const jpg = (s: string) => s.replace(/p\.png$/, 'p.jpg');
	const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set(breaks.fangap ? [] : srcs.filter((s) => noneOf([s, jpg(s)]))));
	const slots = srcs.slice(0, n);
	const spare = srcs.slice(n).filter((s) => !gone.has(s));
	const shown = slots.map((s) => (gone.has(s) ? spare.shift() : s)).filter((s): s is string => !!s);
	if (!shown.length) return null;
	return (
		<span className={`gwf ${className}`} aria-hidden="true">
			{shown.map((s) => (
				<Img key={s} src={s} fallback={jpg(s)} onMissing={breaks.fangap ? undefined : () => setGone((g) => new Set(g).add(s))} />
			))}
		</span>
	);
}
