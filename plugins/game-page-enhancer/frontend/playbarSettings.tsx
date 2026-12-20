import { useEffect, useRef, useState } from 'react';
import { applyPlaybarLayout, getPlaybarLayout, PLAYBAR_ITEMS, type StatScope } from './playbarHost';
import { setPlaybarHidden, setPlaybarOrder } from './prefs';
import { Seg, Sw } from './settingsKit';

/**
 * Settings -> Game Page -> "Play Bar": which stats the bar in line with the Play button shows and in what order, separately for Steam games
 * and non-Steam games (never per game). A live preview strip on top, a drag list below (the same grip + switch look as the Links list).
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
const defaults = (sc: StatScope) => PLAYBAR_ITEMS.filter((i) => i.scopes.includes(sc)).map((i) => i.id);
const infoOf = (id: string) => PLAYBAR_ITEMS.find((i) => i.id === id)!;

/** The list: which stats the bar shows, in which order, for Steam or non-Steam games. */
export function PlaybarCard() {
	useBump();
	const [layout, setLayout] = useState(() => getPlaybarLayout(scope));
	const [dragging, setDragging] = useState<string | null>(null);
	const [live, setLive] = useState('');
	const rowRefs = useRef(new Map<string, HTMLDivElement>());
	const grips = useRef(new Map<string, HTMLElement>());
	const order = useRef<string[]>(layout.order);
	const off = useRef<(() => void) | null>(null);
	order.current = layout.order;

	useEffect(() => setLayout(getPlaybarLayout(scope)), [scope]);
	useEffect(() => () => off.current?.(), []);

	const commit = (nextOrder: string[], nextHidden: Set<string>) => {
		setPlaybarOrder(scope, nextOrder);
		setPlaybarHidden(scope, [...nextHidden]);
		setLayout({ order: nextOrder, hidden: nextHidden });
		applyPlaybarLayout();
		bump();
	};

	const startDrag = (id: string) => (e: React.PointerEvent) => {
		if (e.button !== 0) return;
		e.preventDefault();
		const doc = (e.currentTarget as HTMLElement).ownerDocument; // listen on the document: re-ordering moves the row's DOM node
		setDragging(id);
		const move = (ev: PointerEvent) => {
			const list = order.current;
			const from = list.indexOf(id);
			let to = from;
			for (let i = 0; i < list.length; i++) {
				const r = rowRefs.current.get(list[i])?.getBoundingClientRect();
				if (r && ev.clientY >= r.top && ev.clientY < r.bottom) to = i;
			}
			if (to === from) return;
			const next = list.slice();
			next.splice(to, 0, next.splice(from, 1)[0]);
			order.current = next;
			setLayout((l) => ({ ...l, order: next }));
		};
		const end = () => {
			doc.removeEventListener('pointermove', move);
			doc.removeEventListener('pointerup', end);
			doc.removeEventListener('pointercancel', end);
			off.current = null;
			setDragging(null);
			setPlaybarOrder(scope, order.current);
			applyPlaybarLayout();
			bump();
		};
		doc.addEventListener('pointermove', move);
		doc.addEventListener('pointerup', end);
		doc.addEventListener('pointercancel', end);
		off.current = end;
	};

	/** Arrow keys on the grip move the stat one place. */
	const keyMove = (id: string) => (e: React.KeyboardEvent) => {
		const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
		if (!d) return;
		e.preventDefault();
		const list = order.current.slice();
		const i = list.indexOf(id);
		const j = i + d;
		if (j < 0 || j >= list.length) return;
		[list[i], list[j]] = [list[j], list[i]];
		commit(list, layout.hidden);
		setLive(`${infoOf(id).label}: number ${j + 1} of ${list.length}`);
		requestAnimationFrame(() => grips.current.get(id)?.focus());
	};

	const isDefault = JSON.stringify(layout.order) === JSON.stringify(defaults(scope)) && layout.hidden.size === 0;

	return (
		<div className="gwp">
			<div className="gwp-h">
			<Seg
				cls="gwp-seg"
				label="Play bar for"
				opts={[
					{ v: 'steam', l: 'Steam' },
					{ v: 'nonsteam', l: 'Non-Steam' },
				]}
				value={scope}
				onChange={(v) => {
					scope = v as StatScope;
					setLayout(getPlaybarLayout(scope));
					bump();
				}}
			/>
				<button type="button" className="gwp-rst" disabled={isDefault} onClick={() => commit(defaults(scope), new Set())}>
					Reset order
				</button>
			</div>
			<div className="gw-sf">
				{layout.order.map((id) => {
					const it = infoOf(id);
					const on = !layout.hidden.has(id);
					return (
						<div
							key={id}
							data-r={`pb-${id}`}
							className={`gs-row gwp-row ${dragging === id ? 'drag' : ''}`}
							ref={(el) => {
								if (el) rowRefs.current.set(id, el);
								else rowRefs.current.delete(id);
							}}
						>
							<button
								type="button"
								className="gwl-grip"
								ref={(el) => {
									if (el) grips.current.set(id, el);
									else grips.current.delete(id);
								}}
								aria-label={`Move ${it.label}: drag, or press Up or Down`}
								title="Drag to re-order, or press Up / Down"
								onPointerDown={startDrag(id)}
								onKeyDown={keyMove(id)}
							>
								<svg viewBox="0 0 8 14" width="8" height="14" aria-hidden="true" fill="currentColor">
									<circle cx="2" cy="2" r="1.2" />
									<circle cx="6" cy="2" r="1.2" />
									<circle cx="2" cy="7" r="1.2" />
									<circle cx="6" cy="7" r="1.2" />
									<circle cx="2" cy="12" r="1.2" />
									<circle cx="6" cy="12" r="1.2" />
								</svg>
							</button>
							<div className="gs-lab">
								<div className="gs-lab-l">
									<span className="t">{it.label}</span>
									{it.native && (
										<span className="gs-badge" title="Drawn by Steam: you can move or hide it, not change it">
											Steam’s own
										</span>
									)}
								</div>
							</div>
							<div className="gs-ctl">
								<Sw
									label={`Show ${it.label}`}
									on={on}
									onChange={(v) => {
										const hidden = new Set(layout.hidden);
										if (v) hidden.delete(id);
										else hidden.add(id);
										commit(layout.order, hidden);
									}}
								/>
							</div>
						</div>
					);
				})}
			</div>
			<span className="gwl-live" aria-live="polite">
				{live}
			</span>
		</div>
	);
}

/** What the live page picture draws: the stats of the chosen list, in order (Steam or non-Steam as last picked here). */
export const usePlaybarTick = useBump;
export const playbarStats = (): { id: string; label: string }[] => {
	const layout = getPlaybarLayout(scope);
	return layout.order.filter((id) => !layout.hidden.has(id)).map((id) => ({ id, label: infoOf(id).label }));
};

