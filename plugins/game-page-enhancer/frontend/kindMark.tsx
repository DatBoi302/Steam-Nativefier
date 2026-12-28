import { breaks } from './diag/breaks';
import { gameKind, KIND_NAMES } from './gameType';
import { isShortcutApp } from './matchStore';
import { logoPath, STORES } from './overlayArt';
import { consoleName, ownStore } from './overlays';
import { Glyph } from './storeGlyphs';

/** Where a game is from: Steam, its store or its console, each with the logo the overlays draw. A game from nowhere has the plain pad (`d` is ''). */
export function markOf(appid: number): { key: string; name: string; d: string } {
	const kind = isShortcutApp(appid) ? gameKind(appid) : null;
	const key = kind ? ownStore(appid) : 'steam';
	return { key, name: kind ? consoleName(appid) || KIND_NAMES[kind] : 'Steam', d: key && !breaks.kindmark ? logoPath(key) : '' };
}

export function KindMark({ appid, size = 18 }: { appid: number; size?: number }) {
	const { key, name, d } = markOf(appid);
	return (
		<b className={`gm-kind ${key || 'standalone'}`} role="img" aria-label={name} title={name} style={key && STORES[key] ? { color: STORES[key].dot } : undefined}>
			<Glyph k={d ? key : 'standalone'} path={d} size={size} />
		</b>
	);
}
