import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { applyPlaybarLayout, getPlaybarLayout, PLAYBAR_ITEMS, playbarDefaults, type StatScope } from './playbarHost';
import { setPlaybarHidden, setPlaybarOrder, playbarFor } from './prefs';
import { useSlide } from './motion';
import { Chip } from './settingsGroup';
import { ResetBtn, Seg } from './settingsKit';

/**
 * Settings -> Game Page -> "Play Bar": which stats the bar in line with the Play button shows and in what order, separately for Steam games
 * and non-Steam games (never per game), as chips to press and drag.
 * Steam's own boxes (Cloud status, Last played, Play time) are ordered / hidden too; they are never removed, only moved or hidden.
 */


let scope: StatScope = 'nonsteam';
const listeners = new Set<() => void>();
const bump = () => listeners.forEach((f) => f());
const useBump = () => {
	const [, tick] = useState(0);
	useEffect(() => {
		const f = () => tick((n) => n + 1);
		listeners.add(f);
		return () => void listeners.delete(f);
	}, []);
};
const defaults = playbarDefaults;
const infoOf = (id: string) => PLAYBAR_ITEMS.find((i) => i.id === id)!;

let resets = 0; // the list below reads its order again after a reset

/** On the line above the chips: put the shown list back as it was, and which list is shown (Steam or non-Steam games). */
export function PlaybarScope() {
	useBump();
	const layout = getPlaybarLayout(scope);
	const isDefault = JSON.stringify(layout.order) === JSON.stringify(defaults(scope)) && layout.hidden.size === 0;
	const reset = () => {
		setPlaybarOrder(scope, defaults(scope));
		setPlaybarHidden(scope, []);
		applyPlaybarLayout();
		resets++;
		bump();
	};
	return (
		<>
			<ResetBtn on={!isDefault} onClick={reset} />
			<KindSeg label="Play bar of" steam="Steam" other="Non-Steam" />
		</>
	);
}

const START = 5; // px the mouse moves before a press is a drag

/**
 * Which stats the bar shows and in which order. A press shows or hides one, dragging moves it (the others glide aside), and so do the arrow keys.
 * The dragged one hangs on the mouse by an animation that stands still, not by inline style (see motion.tsx).
 */
export function PlaybarChips({ off, flash }: { off: boolean; flash: string | null }) {
	useBump();
	const [layout, setLayout] = useState(() => getPlaybarLayout(scope));
	const [held, setHeld] = useState<string | null>(null);
	const [live, setLive] = useState('');
	const box = useRef<HTMLDivElement | null>(null);
	const order = useRef<string[]>(layout.order);
	const stop = useRef<(() => void) | null>(null);
	const hand = useRef<{ id: string; x: number; y: number; dx: number; dy: number; at?: Animation } | null>(null);
	order.current = layout.order;
	useSlide(box);

	useEffect(() => setLayout(getPlaybarLayout(scope)), [scope, resets]);
	useEffect(() => () => stop.current?.(), []);

	const chipOf = (id: string) => box.current?.querySelector<HTMLElement>(`[data-r="pb-${id}"]`) ?? null;
	/** Hangs the held chip under the mouse, wherever its place in the grid is now. */
	const hang = () => {
		const h = hand.current;
		const e = h && chipOf(h.id);
		if (!h || !e) return;
		const b = (e.offsetParent as HTMLElement).getBoundingClientRect();
		const to = `${h.x - h.dx - b.left - e.offsetLeft}px ${h.y - h.dy - b.top - e.offsetTop}px`;
		const next = e.animate([{ translate: to }, { translate: to }], { duration: 1, fill: 'forwards' });
		h.at?.cancel();
		h.at = next;
	};
	useLayoutEffect(hang);

	const commit = (nextOrder: string[], nextHidden: Set<string>) => {
		setPlaybarOrder(scope, nextOrder);
		setPlaybarHidden(scope, [...nextHidden]);
		setLayout({ order: nextOrder, hidden: nextHidden });
		applyPlaybarLayout();
		bump();
	};
	const toggle = (id: string) => {
		const hidden = new Set(layout.hidden);
		if (!hidden.delete(id)) hidden.add(id);
		commit(layout.order, hidden);
	};
	const dragged = useRef(false); // the click that ends a drag is not a press

	const down = (id: string) => (e: React.PointerEvent<HTMLElement>) => {
		if (e.button !== 0) return;
		dragged.current = false;
		const chip = e.currentTarget;
		const doc = chip.ownerDocument; // listen on the document: another order moves the chip's DOM node
		const r = chip.getBoundingClientRect();
		const [x0, y0] = [e.clientX, e.clientY];
		const move = (ev: PointerEvent) => {
			if (!hand.current) {
				if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < START) return;
				dragged.current = true;
				hand.current = { id, x: ev.clientX, y: ev.clientY, dx: x0 - r.left, dy: y0 - r.top };
				setHeld(id);
			}
			const h = hand.current;
			[h.x, h.y] = [ev.clientX, ev.clientY];
			// the place whose middle is nearest to the middle of the held chip
			const b = (chipOf(id)!.offsetParent as HTMLElement).getBoundingClientRect();
			const [mx, my] = [h.x - h.dx + r.width / 2 - b.left, h.y - h.dy + r.height / 2 - b.top];
			const list = order.current;
			const far = (k: string): number => ((c) => (c ? Math.hypot(c.offsetLeft + c.offsetWidth / 2 - mx, c.offsetTop + c.offsetHeight / 2 - my) : 1e9))(chipOf(k));
			const to = list.reduce((best, k, i) => (far(k) < far(list[best]) ? i : best), 0);
			const from = list.indexOf(id);
			if (to !== from) {
				const next = list.slice();
				next.splice(to, 0, next.splice(from, 1)[0]);
				order.current = next;
				setLayout((l) => ({ ...l, order: next }));
			}
			hang();
		};
		const end = () => {
			doc.removeEventListener('pointermove', move);
			doc.removeEventListener('pointerup', end);
			doc.removeEventListener('pointercancel', end);
			stop.current = null;
			const h = hand.current;
			hand.current = null;
			if (!h) return;
			// from the hand into its place
			const e1 = chipOf(id);
			const was = e1 && getComputedStyle(e1).translate;
			h.at?.cancel();
			if (e1 && was && was !== 'none') e1.animate([{ translate: was }, { translate: '0 0' }], { duration: 200, easing: 'cubic-bezier(.2, 0, 0, 1)' });
			setHeld(null);
			setPlaybarOrder(scope, order.current);
			applyPlaybarLayout();
			bump();
		};
		doc.addEventListener('pointermove', move);
		doc.addEventListener('pointerup', end);
		doc.addEventListener('pointercancel', end);
		stop.current = end;
	};

	/** The arrow keys move the chip one place. */
	const key = (id: string) => (e: React.KeyboardEvent) => {
		const d = /^Arrow(Up|Left)$/.test(e.key) ? -1 : /^Arrow(Down|Right)$/.test(e.key) ? 1 : 0;
		if (!d) return;
		e.preventDefault();
		const list = order.current.slice();
		const i = list.indexOf(id);
		const j = i + d;
		if (j < 0 || j >= list.length) return;
		[list[i], list[j]] = [list[j], list[i]];
		commit(list, layout.hidden);
		setLive(`${infoOf(id).label}: number ${j + 1} of ${list.length}`);
		requestAnimationFrame(() => chipOf(id)?.focus());
	};

	return (
		<div className="gw-chips gw-drag" ref={box}>
			{layout.order.map((id) => {
				const it = infoOf(id);
				return (
					<Chip
						key={id === 'cloudsync' ? 'cloud' : id}
						id={`pb-${id}`}
						label={CHIP_NAME[id] ?? it.label}
						on={!layout.hidden.has(id)}
						off={off}
						flash={flash === `pb-${id}`}
						data-s={id === 'cloudsync' ? 'cloud' : id}
						data-held={held === id ? '' : undefined}
						aria-description="Drag it, or press an arrow key, to move it"
						onPointerDown={down(id)}
						onKeyDown={key(id)}
						onClick={() => (dragged.current ? (dragged.current = false) : toggle(id))}
					>
						<svg className="gw-grip" viewBox="0 0 8 14" aria-hidden="true">
							{[2, 7, 12].flatMap((y) => [2, 6].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.2" />))}
						</svg>
					</Chip>
				);
			})}
			<span className="gwl-live" aria-live="polite">
				{live}
			</span>
		</div>
	);
}
/** Titles on chips, short enough for four beside each other. */
const CHIP_NAME: Record<string, string> = { cloud: 'Cloud', cloudsync: 'Cloud', lastplayed: 'Last Played', playtime: 'Play Time', size: 'Size On Disk', players: 'Players', owned: 'Owned On', dateadded: 'Added' };

/** What the live page picture draws: the stats of the chosen list, in order (Steam or non-Steam as last picked here). */
export const usePlaybarTick = useBump;
export const playbarStats = (): { id: string; label: string }[] => {
	const layout = getPlaybarLayout(scope);
	return layout.order.filter((id) => !layout.hidden.has(id)).map((id) => ({ id, label: infoOf(id).label }));
};

export const playbarTally = (): string => `${playbarStats().length} of ${getPlaybarLayout(scope).order.length}`;

/** Whether our play bar is switched on for the games of the chosen list. */
export const playbarScopeOn = (): boolean => playbarFor(shownIsShortcut());

/** The page picture and the list show the same kind of game: chosen above the list or under the picture. */
export const shownIsShortcut = (): boolean => scope !== 'steam';
/** Steam | Non-Steam over the page's header: it drops in while the mouse is on the picture, and is gone again after it (extra.css). */
export function PageKind() {
	useBump();
	return (
		<span className="gwv-kind">
			<KindSeg label="Page shown" steam="Steam" other="Non-Steam" />
		</span>
	);
}
const KindSeg = ({ label, steam, other }: { label: string; steam: string; other: string }) => (
	<Seg
		view
		cls="gwp-seg"
		label={label}
		opts={[
			{ v: 'steam', l: steam },
			{ v: 'nonsteam', l: other },
		]}
		value={scope}
		onChange={(v) => {
			scope = v as StatScope;
			bump();
		}}
	/>
);
