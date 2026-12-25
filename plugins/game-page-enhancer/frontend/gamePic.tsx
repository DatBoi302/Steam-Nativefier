import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { picLoad, startAt } from './pics';

/**
 * One picture of a game, from the first source that loads: the user's own file (Steam serves it as .png or .jpg), then the official picture of the
 * Steam game it is (matched to), then the shortcut's other pictures. Nothing that loads = nothing drawn, so a frame keeps its plain background.
 */

const KEY = { cover: 'p', wide: '', hero: '_hero' } as const;
const OFFICIAL = { cover: ['library_600x900.jpg'], wide: ['header.jpg', 'capsule_616x353.jpg'], hero: ['library_hero.jpg'] } as const;
export type PicKind = keyof typeof KEY;

/** Steam keeps one address per picture, so a new file only shows once the address changes: this number follows every change. */
const bumped = new Map<number, number>();
let allBumped = Date.now();
export const artStamp = (appid: number): number => Math.max(allBumped, bumped.get(appid) ?? 0, ((window as any).appStore?.GetAppOverviewByAppID?.(appid)?.rt_custom_image_mtime ?? 0) * 1000);

/** The stamp of one game, redrawing when its artwork changes. */
export function useArtStamp(appid: number): number {
	const [, redraw] = useState(0);
	useEffect(() => {
		const on = (e: Event): void => {
			const only = (e as CustomEvent).detail?.appid as number | undefined;
			if (only && only !== appid) return;
			if (only) bumped.set(only, Date.now());
			else allBumped = Date.now();
			redraw((n) => n + 1);
		};
		window.addEventListener('gpe-art-changed', on);
		return () => window.removeEventListener('gpe-art-changed', on);
	}, [appid]);
	return artStamp(appid);
}

const own = (appid: number, kind: PicKind) => ['png', 'jpg'].map((ext) => `https://steamloopback.host/customimages/${appid}${KEY[kind]}.${ext}?v=${artStamp(appid)}`);
const official = (real: number, kind: PicKind) => (real > 0 ? OFFICIAL[kind].map((f) => `https://shared.steamstatic.com/store_item_assets/steam/apps/${real}/${f}`) : []);

export function picSources(appid: number, real: number, kind: PicKind, first: string[] = []): string[] {
	const other: PicKind[] = kind === 'cover' ? ['wide'] : kind === 'wide' ? ['hero'] : ['wide']; // a tall cover never fills a wide frame: only a slice of it would show
	return [...first, ...(appid ? own(appid, kind) : []), ...official(real, kind), ...other.flatMap((k) => [...(appid ? own(appid, k) : []), ...official(real, k)])];
}

export function GamePic({ appid, real, kind, first, last, className, style }: { appid: number; real: number; kind: PicKind; /** tried before anything else (a store's own cover) */ first?: string[]; /** tried after everything else */ last?: string[]; className?: string; style?: CSSProperties }) {
	useArtStamp(appid);
	const list = [...new Set([...picSources(appid, real, kind, first), ...(last ?? [])])]; // the same address twice would neither load nor fail again
	const id = list.join('|');
	const [n, setN] = useState(() => startAt(list));
	useEffect(() => setN(startAt(list)), [id]); // eslint-disable-line react-hooks/exhaustive-deps
	// nothing loaded: the file may be on its way (artwork being replaced), so the list is tried once more
	const again = useRef('');
	useEffect(() => {
		if (n < list.length || again.current === id) return undefined;
		const t = setTimeout(() => {
			again.current = id;
			setN(0);
		}, 4000);
		return () => clearTimeout(t);
	}, [n, id]); // eslint-disable-line react-hooks/exhaustive-deps
	if (n >= list.length) return null;
	return <img key={list[n]} {...picLoad(list[n])} loading="eager" src={list[n]} alt="" draggable={false} className={className} style={style} onError={(e) => ((e.currentTarget.style.visibility = 'hidden'), setN((x) => x + 1))} />;
}
