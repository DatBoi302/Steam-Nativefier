import { useEffect, useRef, useState } from 'react';
import { applyPlaybarLayout, getPlaybarLayout, PLAYBAR_ITEMS, type StatScope } from './playbarHost';
import { setPlaybarHidden, setPlaybarOrder } from './prefs';
import { Btn, Segmented, Switch } from './ui';

/**
 * Settings -> Game Page -> "Play Bar": which stats the bar in line with the Play button shows and in what order, separately for Steam games
 * and non-Steam games (never per game). A live preview strip on top, a drag list below (the same grip + switch look as the Links list).
 * Steam's own boxes (Cloud status, Last played, Play time) are ordered / hidden too; they are never removed, only moved or hidden.
 */

const SCOPES: Array<{ data: StatScope; label: string }> = [
	{ data: 'steam', label: 'Steam Games' },
	{ data: 'nonsteam', label: 'Non-Steam Games' },
];

const SAMPLE: Record<string, string> = {
	cloud: 'Up to date',
	lastplayed: 'Jun 11, 2023',
	playtime: '5.1 hours',
	achievements: '2/51',
	version: 'Build 4710954',
	size: '287 MB',
	players: '910',
};

/** Simple outline icons (24 px grid) for the preview and the list. */
const ICONS: Record<string, string> = {
	cloud: 'M7 18a4 4 0 0 1-.5-8A5.5 5.5 0 0 1 17 8.5a4.5 4.5 0 0 1 0 9.5zM9 13l2 2 4-4',
	lastplayed: 'M5 5h14v14H5zM5 9h14M9 3v4M15 3v4',
	playtime: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2',
	achievements: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H5v2a3 3 0 0 0 3 3M16 6h3v2a3 3 0 0 1-3 3M12 13v4M9 20h6',
	version: 'M12 3 4 7v10l8 4 8-4V7zM4 7l8 4 8-4M12 11v10',
	size: 'M3 14h18v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM5.5 14 7 5.5A1.5 1.5 0 0 1 8.5 4h7A1.5 1.5 0 0 1 17 5.5L18.5 14',
	players: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 19c0-3 2.7-5 6-5s6 2 6 5M17 10a2.4 2.4 0 1 0 0-4.8M18 14c2 .3 3.2 1.9 3.2 4',
};

function Icon({ id, size = 18 }: { id: string; size?: number }) {
	return (
		<svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
			<path d={ICONS[id] ?? ICONS.size} />
		</svg>
	);
}

const muted = { fontSize: 12, opacity: 0.6, lineHeight: 1.4 } as const;

export function PlaybarCard() {
	const [scope, setScope] = useState<StatScope>('steam');
	const [layout, setLayout] = useState(() => getPlaybarLayout('steam'));
	const [dragging, setDragging] = useState<string | null>(null);
	const rowRefs = useRef(new Map<string, HTMLDivElement>());
	const order = useRef<string[]>(layout.order);
	order.current = layout.order;

	useEffect(() => setLayout(getPlaybarLayout(scope)), [scope]);

	const commit = (nextOrder: string[], nextHidden: Set<string>) => {
		setPlaybarOrder(scope, nextOrder);
		setPlaybarHidden(scope, [...nextHidden]);
		setLayout({ order: nextOrder, hidden: nextHidden });
		applyPlaybarLayout();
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
			setDragging(null);
			setPlaybarOrder(scope, order.current);
			applyPlaybarLayout();
		};
		doc.addEventListener('pointermove', move);
		doc.addEventListener('pointerup', end);
		doc.addEventListener('pointercancel', end);
	};

	const info = (id: string) => PLAYBAR_ITEMS.find((i) => i.id === id)!;
	const shown = layout.order.filter((id) => !layout.hidden.has(id));
	const isDefault = JSON.stringify(layout.order) === JSON.stringify(PLAYBAR_ITEMS.filter((i) => i.scopes.includes(scope)).map((i) => i.id)) && layout.hidden.size === 0;

	return (
		<div style={{ padding: '4px 4px 8px' }}>
			<div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10 }}>
				<Segmented options={SCOPES} value={scope} onChange={(v) => setScope(v as StatScope)} label="Play bar for" />
				<span style={{ flex: 1 }} />
				<Btn disabled={isDefault} onClick={() => commit(PLAYBAR_ITEMS.filter((i) => i.scopes.includes(scope)).map((i) => i.id), new Set())} title="Default order, everything shown">
					Reset
				</Btn>
			</div>
			<div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 20px', background: 'rgba(0,0,0,0.28)', borderRadius: 6, padding: '10px 14px', marginBottom: 8, minHeight: 40, alignItems: 'center' }} aria-label="Preview of the play bar">
				{shown.length === 0 && <span style={muted}>Everything is hidden.</span>}
				{shown.map((id) => (
					<div key={id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
						<span style={{ opacity: 0.6, display: 'inline-flex' }}>
							<Icon id={id} />
						</span>
						<div style={{ lineHeight: 1.2 }}>
							<div style={{ fontSize: 10, letterSpacing: 0.5, textTransform: 'uppercase', opacity: 0.55 }}>{info(id).label}</div>
							<div style={{ fontSize: 12 }}>{SAMPLE[id]}</div>
						</div>
					</div>
				))}
			</div>
			{layout.order.map((id) => {
				const it = info(id);
				const on = !layout.hidden.has(id);
				return (
					<div
						key={id}
						ref={(el) => {
							if (el) rowRefs.current.set(id, el);
							else rowRefs.current.delete(id);
						}}
						style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 4px', borderBottom: '1px solid rgba(255,255,255,0.07)', background: dragging === id ? 'rgba(255,255,255,0.08)' : undefined }}
					>
						<span
							role="button"
							aria-label={`Drag to move ${it.label}`}
							title="Drag to re-order"
							onPointerDown={startDrag(id)}
							style={{ cursor: dragging ? 'grabbing' : 'grab', opacity: 0.55, padding: '0 4px', userSelect: 'none', touchAction: 'none', letterSpacing: -2, fontSize: 16, lineHeight: 1 }}
						>
							⋮⋮
						</span>
						<span style={{ opacity: on ? 0.75 : 0.3, display: 'inline-flex' }}>
							<Icon id={id} />
						</span>
						<div style={{ flex: 1, minWidth: 0, opacity: on ? 1 : 0.5, fontWeight: 600 }}>{it.label}</div>
						{it.native && (
							<span title="Steam draws this one itself: it is only moved or hidden, never changed" style={{ fontSize: 11, letterSpacing: 0.4, textTransform: 'uppercase', padding: '2px 8px', borderRadius: 10, background: 'rgba(120,160,230,0.22)', whiteSpace: 'nowrap' }}>
								Steam’s own
							</span>
						)}
						<Switch
							label={`Show ${it.label}`}
							checked={on}
							onChange={(v) => {
								const hidden = new Set(layout.hidden);
								if (v) hidden.delete(id);
								else hidden.add(id);
								commit(layout.order, hidden);
							}}
						/>
					</div>
				);
			})}
		</div>
	);
}
