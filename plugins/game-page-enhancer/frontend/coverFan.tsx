import { useEffect, useState } from 'react';
import { gameKind, type GameKind } from './gameType';
import { picLoad, startAt } from './pics';

/** A few overlapping covers (the concept's "fan"): real pictures of the games meant, never stand-ins. */

const SHORTCUT = 1073741824;
export const coverOf = (appid: number) => `https://steamloopback.host/customimages/${appid}p.png`;

/** Up to `n` shortcut appids of games of a kind that have a cover of their own. */
export function appsOfKind(kind: GameKind, n = 5): number[] {
	const out: number[] = [];
	try {
		for (const a of (globalThis as any).appStore?.allApps ?? []) {
			if (a.app_type !== SHORTCUT || !a.custom_images_found) continue;
			const id = a.appid >>> 0;
			if (gameKind(id) === kind) out.push(id);
			if (out.length >= n) break;
		}
	} catch {
		/* the list is not ready: no fan yet */
	}
	return out;
}

export function Img({ src, fallback, className }: { src: string; fallback?: string; className?: string }) {
	const first = () => [src, fallback ?? src][startAt([src, fallback ?? src])];
	const [s, setS] = useState(first);
	useEffect(() => setS(first()), [src]); // eslint-disable-line react-hooks/exhaustive-deps
	return <img className={className} {...picLoad(s)} src={s} alt="" draggable={false} onError={() => (fallback && s !== fallback ? setS(fallback) : setS(''))} style={s ? undefined : { visibility: 'hidden' }} />;
}

/** `srcs` are picture addresses; a shortcut cover is tried as .png then .jpg. */
export function Fan({ srcs, className = '' }: { srcs: string[]; className?: string }) {
	if (!srcs.length) return null;
	return (
		<span className={`gwf ${className}`} aria-hidden="true">
			{srcs.map((s) => (
				<Img key={s} src={s} fallback={s.replace(/p\.png$/, 'p.jpg')} />
			))}
		</span>
	);
}
