import { useRef, type CSSProperties, type ReactNode } from 'react';
import type { StudioApi } from './studioState';

/** Small shared pieces of the Stylizer window (icons, the fan stack, helpers for the fly-outs). Markup and class names are the mock-up's (Docs/mockups/stylizer-v2-b2.html). */

const ICONS: Record<string, ReactNode> = {
	dice: (
		<>
			<rect x="3.5" y="3.5" width="17" height="17" rx="4" />
			<circle className="d" cx="8.5" cy="8.5" r="1.4" />
			<circle className="d" cx="15.5" cy="8.5" r="1.4" />
			<circle className="d" cx="12" cy="12" r="1.4" />
			<circle className="d" cx="8.5" cy="15.5" r="1.4" />
			<circle className="d" cx="15.5" cy="15.5" r="1.4" />
		</>
	),
	pin: <path d="M12 17v5M8 3h8l-1 7 3 3v2H6v-2l3-3z" />,
	search: (
		<>
			<circle cx="11" cy="11" r="6.5" />
			<path d="M16 16l5 5" />
		</>
	),
	x: <path d="M6 6l12 12M18 6 6 18" />,
	hash: <path d="M9.5 4 8 20M16 4l-1.5 16M4.5 9h15.5M4 15h15.5" />,
	check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
	info: (
		<>
			<circle cx="12" cy="12" r="9" />
			<path d="M12 11v5M12 8v.01" />
		</>
	),
	refresh: <path d="M20 12a8 8 0 1 1-2.5-5.8M20 4v5h-5" />,
	'Cover types': <path d="M12 3l9 5-9 5-9-5zM3 13l9 5 9-5" />,
	Layout: (
		<>
			<rect x="3" y="3" width="18" height="18" rx="2" />
			<path d="M3 9h18M9 21V9" />
		</>
	),
	Spine: (
		<>
			<rect x="4" y="3" width="5" height="18" rx="1" />
			<rect x="9" y="3" width="11" height="18" rx="1" />
		</>
	),
	Title: <path d="M5 7V4h14v3M12 4v16M9 20h6" />,
	Artwork: (
		<>
			<rect x="3" y="4" width="18" height="16" rx="2" />
			<circle cx="9" cy="10" r="1.8" />
			<path d="M3 17l5-4 4 3 3-2 6 4" />
		</>
	),
	Colour: <path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" />,
	Wear: <path d="M4 7c3-3 5 3 8 0s5 3 8 0M4 13c3-3 5 3 8 0s5 3 8 0M4 19c3-3 5 3 8 0s5 3 8 0" />,
	Print: <path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6-5.3-3-5.3 3 1.2-6L3.4 9.3l6-.7z" />,
	Advanced: (
		<>
			<path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
			<circle cx="16" cy="7" r="2" />
			<circle cx="8" cy="17" r="2" />
		</>
	),
	l: <path d="M15 5l-7 7 7 7" />,
	r: <path d="M9 5l7 7-7 7" />,
};

/** An icon of the set above (`.ico` strokes follow the text colour). */
export function I({ n, className }: { n: string; className?: string }) {
	return (
		<svg className={`ico ${className ?? ''}`} viewBox="0 0 24 24" aria-hidden="true">
			{ICONS[n] ?? null}
		</svg>
	);
}
export function Chev() {
	return (
		<svg className="chev" viewBox="0 0 24 24" aria-hidden="true">
			<path d="M6 9l6 6 6-6" />
		</svg>
	);
}

const ICON_OPEN = (
	<svg viewBox="0 0 24 24" aria-hidden="true">
		<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" />
	</svg>
);

/** The cards of a stack as a fan: the front card first. A card whose picture is not there yet is a dark card (the stack is built before the pictures arrive). */
export function FanStack({ imgs, cw, sw, sh, sel, count, sp, kind, gid, label, onOpen }: { imgs: Array<string | null | undefined>; cw: number; sw: number; sh: number; sel: boolean; count?: number; sp: number; kind: string; gid?: string; label: string; onOpen: (el: HTMLElement) => void }) {
	const ref = useRef<HTMLDivElement>(null);
	const open = () => ref.current && onOpen(ref.current);
	return (
		<div
			ref={ref}
			className={`stk ${sel ? 'sel' : ''}`}
			tabIndex={0}
			role="button"
			aria-label={label}
			data-k={kind}
			data-g={gid}
			style={{ ['--cw' as any]: cw + 'px', ['--sw' as any]: sw + 'px', ['--sh' as any]: sh + 'px', ['--sp' as any]: sp } as CSSProperties}
			onClick={open}
			onKeyDown={(e) => {
				if (e.key === 'Enter' || e.key === ' ') {
					e.preventDefault();
					open();
				}
			}}
		>
			{imgs.map((src, i) => {
				const n = Math.ceil(i / 2);
				const s = i % 2 ? -1 : 1;
				const dx = i ? s * n * Math.round(cw * 0.13) : 0;
				const r = i ? s * n * 6 : 0;
				const dy = i ? n * -2 : 0;
				return (
					<div key={i} className={`c ${i === 0 ? 'front' : ''}`} style={{ ['--dx' as any]: dx + 'px', ['--dy' as any]: dy + 'px', ['--r' as any]: r + 'deg', zIndex: imgs.length - i } as CSSProperties}>
						{src ? <img src={src} alt="" /> : null}
						{i === 0 && <span className="open">{ICON_OPEN}</span>}
						{i === 0 && count ? <span className="cnt">{count}</span> : null}
					</div>
				);
			})}
		</div>
	);
}

/** The pieces the fly-outs and popovers need: the overlay layer, the workspace they fly into, and the settings column. */
export function flyParts(s: StudioApi) {
	const root = s.root.current;
	const host = s.ov.current;
	const area = root?.querySelector<HTMLElement>('.gst-lo') ?? null;
	const column = root?.querySelector<HTMLElement>('.gst-ls') ?? null;
	return host && area && column ? { host, area, column } : null;
}

/** Wear and Busy cards: the labels and one-line descriptions shown under the flown-out cards (the engine's own descriptions are longer). */
export const WEAR_TEXT: Record<string, [string, string]> = {
	all: ['All', 'Any wear'],
	pristine: ['Pristine', 'In plastic or mint'],
	average: ['Average', 'Shelf-worn, light creases'],
	poor: ['Poor', 'Torn edges, stains, sun-fade'],
};
export const BUSY_TEXT: Record<string, [string, string]> = {
	all: ['All', 'Any amount of print'],
	clean: ['Clean', 'One label, nothing else'],
	balanced: ['Balanced', 'A sticker or two'],
	loaded: ['Loaded', 'Burst, price, banner, seal'],
};
export const GROUP_SHORT: Record<string, string> = { 'retail-classic': 'Retail', 'art-forward': 'Art-forward', 'graphic-80s': 'Graphic 80s', 'paper-and-print': 'Paper & Print', 'pulp-and-dark': 'Pulp & Dark', 'screen-and-tech': 'Screen & Tech' };
