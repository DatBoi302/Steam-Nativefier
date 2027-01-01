import { useEffect, useRef, useState } from 'react';
import { PLUGIN_VERSION } from './appversion';
import { GLYPH, LIVE, STILL } from './brandIcons';
import { iconPlayer } from './brandMotion';
import { breaks } from './diag/breaks';

/**
 * The project's icon. Each place has its own drawing, chosen in the icon mixer (assets/Icon Mixer.cmd) and written to brandIcons.ts by its Deploy button.
 * Millennium's plugin list gets a one-colour "SN".
 */
export type BrandPlace = 'about' | 'modules' | 'settings' | 'other';

/** Same box as every logo of ours (`gs-logo` sets the size), no tinted background behind the picture. */
export const BrandLogo = ({ place = 'other' }: { place?: BrandPlace }) => (
	<div className="gs-logo" style={{ background: 'none', boxShadow: 'none', borderRadius: 0, overflow: 'visible' }}>
		<img src={STILL[place]} alt="" draggable={false} style={{ width: '100%', height: '100%', display: 'block' }} />
	</div>
);

/** The mouse as seen from the middle of an element, in half widths. */
const from = (el: Element, e: { clientX: number; clientY: number }): [number, number] => {
	const b = el.getBoundingClientRect();
	return [((e.clientX - b.x) / b.width) * 2 - 1, ((e.clientY - b.y) / b.height) * 2 - 1];
};

/**
 * The small icon in the settings: a picture until the mouse comes, then its letters lift off the plate, lean after the mouse, and drop back. Pressed, or with each
 * new `burst`, the S and the N come apart and snap together again.
 */
export const BrandHover = ({ place, burst }: { place: BrandPlace; burst?: number }) => {
	const host = useRef<HTMLDivElement | null>(null);
	const player = useRef<any>(null);
	const [live, setLive] = useState(false);
	useEffect(() => () => player.current?.stop(), []);
	const wake = (): any => {
		if (!LIVE[place] || !host.current || breaks.iconstuck) return null;
		player.current ??= iconPlayer(host.current, LIVE[place]);
		setLive(true);
		return player.current;
	};
	const enter = (): void => wake()?.hover(true);
	useEffect(() => void (burst && wake()?.burst()), [burst]); // eslint-disable-line react-hooks/exhaustive-deps
	return (
		<div className="gs-logo gwo-intro gwo-hover" data-live={live || undefined} onPointerEnter={enter} onPointerMove={(e) => player.current?.tilt(...from(e.currentTarget, e))} onPointerLeave={() => player.current?.hover(false)} onClick={burst === undefined ? () => wake()?.burst() : undefined}>
			<img src={STILL[place]} alt="" draggable={false} />
			<div ref={host} />
		</div>
	);
};

const usePlayer = (place: BrandPlace, intro: boolean) => {
	const host = useRef<HTMLDivElement | null>(null);
	const player = useRef<any>(null);
	useEffect(() => {
		if (!host.current || !LIVE[place]) return undefined;
		player.current = iconPlayer(host.current, LIVE[place]);
		if (intro && !breaks.iconstuck) player.current.intro(600);
		return () => player.current?.stop();
	}, []);
	return { host, player };
};

/** About: plays its intro, leans after the mouse (less, the further away it is); a click lifts it, the next takes the letters apart, the third puts it back. */
export const BrandLive = ({ place }: { place: BrandPlace }) => {
	const { host, player } = usePlayer(place, true);
	useEffect(() => {
		const doc = host.current?.ownerDocument;
		const move = (e: PointerEvent): void => host.current && player.current?.near(...from(host.current, e));
		const gone = (): void => player.current?.tilt(0, 0);
		doc?.addEventListener('pointermove', move, { passive: true });
		doc?.documentElement.addEventListener('pointerleave', gone);
		return () => {
			doc?.removeEventListener('pointermove', move);
			doc?.documentElement.removeEventListener('pointerleave', gone);
		};
	}, []);
	return (
		<button
			type="button"
			className="gwo-live"
			aria-label="Steam Nativefier icon"
			onClick={() => player.current?.click()}
		>
			<div ref={host} />
		</button>
	);
};

const SEEN = 'gpe-icon-played';
const BrandIntro = ({ place }: { place: BrandPlace }) => {
	const { host } = usePlayer(place, true);
	useEffect(() => localStorage.setItem(SEEN, PLUGIN_VERSION), []);
	return <div className="gs-logo gwo-intro" ref={host} />;
};
/** The plugin's line in the modules box: still, but the first time after an update it plays the intro. */
export const BrandOnce = ({ place, burst = 0 }: { place: BrandPlace; /** one more = come apart once */ burst?: number }) => {
	const fresh = useRef(!!LIVE[place] && localStorage.getItem(SEEN) !== PLUGIN_VERSION).current;
	return fresh && !burst ? <BrandIntro place={place} /> : <BrandHover place={place} burst={burst} />;
};

/** One-colour "SN" for Millennium's plugin list (follows the text colour like the other plugins' icons). */
export const BrandGlyph = () => (
	<svg viewBox="0 0 512 512" width="16" height="16" fill="currentColor">
		<path fillRule="evenodd" d={GLYPH} />
	</svg>
);
