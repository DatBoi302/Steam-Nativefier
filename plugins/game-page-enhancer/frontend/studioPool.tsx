import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { BaseRef } from './stylizer';
import { Ico, ZoomBtn } from './studioParts';
import { useStudio } from './studioState';
import { SaveBtn } from './studioSavedUi';

/**
 * The two lists of pictures in the left column of the Stylize window. The GENERATION POOL (top) is what the next run is made from; the BASE PICTURES
 * (below) are the ones that are available but not used. A picture moves by a click, or by dragging it up / down / into another place; the others slide
 * out of the way (FLIP). Nothing is made until Generate is pressed.
 */

type Zone = 'pool' | 'spare';

/** Slides every tile from where it was to where it is now, whenever `key` changes. */
function useFlip(root: RefObject<HTMLElement | null>, key: string) {
	const prev = useRef(new Map<string, DOMRect>());
	useLayoutEffect(() => {
		const el = root.current;
		if (!el) return;
		const now = new Map<string, DOMRect>();
		if (el.dataset.noflip) {
			delete el.dataset.noflip;
			el.querySelectorAll<HTMLElement>('[data-pid]').forEach((t) => now.set(t.dataset.pid!, t.getBoundingClientRect()));
			prev.current = now;
			return;
		}
		el.querySelectorAll<HTMLElement>('[data-pid]').forEach((t) => {
			const id = t.dataset.pid!;
			const r = t.getBoundingClientRect();
			now.set(id, r);
			const was = prev.current.get(id);
			if (was && (Math.abs(was.left - r.left) > 1 || Math.abs(was.top - r.top) > 1) && typeof t.animate === 'function') {
				t.animate([{ transform: `translate(${was.left - r.left}px, ${was.top - r.top}px)` }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.22,1,.36,1)' });
			}
		});
		prev.current = now;
	}, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}

type Drag = { id: string; from: Zone; x0: number; y0: number; on: boolean; ghost: HTMLElement | null; zone: Zone | null; before: string | null };

export function PictureLists() {
	const s = useStudio();
	const root = useRef<HTMLDivElement>(null);
	const drag = useRef<Drag | null>(null);
	const [mark, setMark] = useState<{ id: string; zone: Zone | null; before: string | null } | null>(null);
	const poolIds = s.pool.map((b) => b.id);
	useFlip(root, poolIds.join('|') + '#' + s.spare.map((b) => b.id).join('|'));
	const flying = useRef(false);
	const ghosts = useRef<HTMLElement[]>([]);
	const [xfer, setXfer] = useState(false);
	useEffect(() => () => ghosts.current.forEach((g) => g.remove()), []);

	/** Each card travels from its own slot to the slot it will land in, starting a beat after the one before it. */
	const flyAll = (intoPool: boolean) => {
		const host = root.current;
		const from: Zone = intoPool ? 'spare' : 'pool';
		const to: Zone = intoPool ? 'pool' : 'spare';
		const tiles = [...(host?.querySelectorAll<HTMLElement>(`[data-zone="${from}"] [data-pid]`) ?? [])];
		if (!host || !tiles.length || flying.current) return;
		const doc = host.ownerDocument;
		const reduce = !!doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
		const dest = host.querySelector<HTMLElement>(`[data-zone="${to}"] .gst-tiles`);
		if (reduce || !dest) return s.moveAll(intoPool);
		flying.current = true;
		setXfer(true);
		const gap = 9;
		const already = intoPool ? s.pool.length : s.spare.length;
		const sized = dest.querySelector<HTMLElement>('.gst-pt') ?? tiles[0];
		const cw = sized.getBoundingClientRect().width;
		const ch = sized.getBoundingClientRect().height;
		const origin = dest.getBoundingClientRect();
		const accent = 'var(--gpe-accent, #1a9fff)';
		const made = tiles.map((t, i) => {
			const r = t.getBoundingClientRect();
			const k = already + i;
			const x = origin.left + (k % 4) * (cw + gap);
			const y = origin.top + Math.floor(k / 4) * (ch + gap);
			const dx = x - r.left;
			const dy = y - r.top;
			const len = Math.hypot(dx, dy) || 1;
			const arc = 16;
			return { t, r, dx, dy, ox: (-dy / len) * arc, oy: (dx / len) * arc };
		});
		const step = 78;
		const dur = 460;
		void Promise.all(
			made.map(
				(f, i) =>
					new Promise<void>((resolve) => {
						setTimeout(() => {
							const g = doc.createElement('div');
							g.className = 'gst-flight';
							const img = f.t.querySelector('img');
							g.style.backgroundImage = img?.getAttribute('src') ? `url("${img.getAttribute('src')}")` : 'none';
							g.style.backgroundColor = img ? '#000' : '#1a2027';
							g.style.left = `${f.r.left}px`;
							g.style.top = `${f.r.top}px`;
							g.style.width = `${f.r.width}px`;
							g.style.height = `${f.r.height}px`;
							g.style.borderColor = intoPool ? 'transparent' : accent;
							doc.body.appendChild(g);
							ghosts.current.push(g);
							f.t.classList.add('gone');
							const anim = g.animate(
								[
									{ transform: 'translate(0px, 0px) scale(1)', boxShadow: '0 4px 10px rgba(0,0,0,.35)', borderColor: intoPool ? 'transparent' : accent },
									{ transform: `translate(${f.dx * 0.5 + f.ox}px, ${f.dy * 0.5 + f.oy}px) scale(1.035)`, boxShadow: '0 18px 32px rgba(0,0,0,.5)', offset: 0.45 },
									{ transform: `translate(${f.dx}px, ${f.dy}px) scale(1)`, boxShadow: '0 2px 6px rgba(0,0,0,.35)', borderColor: intoPool ? accent : 'transparent' },
								],
								{ duration: dur, easing: 'cubic-bezier(.22, .9, .28, 1)', fill: 'forwards' },
							);
							anim.onfinish = () => resolve();
							anim.oncancel = () => resolve();
						}, i * step);
					}),
			),
		).then(() => {
			if (root.current) root.current.dataset.noflip = '1';
			s.moveAll(intoPool);
			const drop = () => {
				made.forEach((f) => f.t.classList.remove('gone'));
				ghosts.current.forEach((g) => g.remove());
				ghosts.current = [];
				flying.current = false;
				setXfer(false);
			};
			doc.defaultView?.requestAnimationFrame(() => doc.defaultView?.requestAnimationFrame(drop));
		});
	};

	const zoneAt = (x: number, y: number): Zone | null => {
		const doc = root.current?.ownerDocument;
		const z = doc?.elementFromPoint(x, y)?.closest<HTMLElement>('[data-zone]');
		return z && root.current?.contains(z) ? (z.dataset.zone as Zone) : null;
	};
	/** The tile of `zone` the picture would be put before (null = at the end), judged by where the pointer is among the tiles. */
	const beforeAt = (zone: Zone, id: string, x: number, y: number): string | null => {
		const tiles = [...(root.current?.querySelectorAll<HTMLElement>(`[data-zone="${zone}"] [data-pid]`) ?? [])].filter((t) => t.dataset.pid !== id);
		for (const t of tiles) {
			const r = t.getBoundingClientRect();
			if (y < r.top || (y <= r.bottom && x < r.left + r.width / 2)) return t.dataset.pid!;
		}
		return null;
	};

	const down = (b: BaseRef, from: Zone, e: React.PointerEvent<HTMLElement>) => {
		if (e.button !== 0) return;
		drag.current = { id: b.id, from, x0: e.clientX, y0: e.clientY, on: false, ghost: null, zone: null, before: null };
		e.currentTarget.setPointerCapture(e.pointerId);
	};
	const move = (b: BaseRef, e: React.PointerEvent<HTMLElement>) => {
		const d = drag.current;
		if (!d || d.id !== b.id) return;
		if (!d.on) {
			if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 6) return;
			d.on = true;
			const doc = e.currentTarget.ownerDocument;
			const r = e.currentTarget.getBoundingClientRect();
			const g = doc.createElement('div');
			g.className = 'gst-ghost';
			g.style.width = `${r.width}px`;
			g.style.height = `${r.height}px`;
			const img = e.currentTarget.querySelector('img');
			if (img) g.style.backgroundImage = `url("${img.getAttribute('src')}")`;
			doc.body.appendChild(g);
			d.ghost = g;
		}
		if (d.ghost) d.ghost.style.transform = `translate(${e.clientX - d.ghost.offsetWidth / 2}px, ${e.clientY - d.ghost.offsetHeight * 0.4}px) rotate(5deg) scale(1.06)`;
		const zone = zoneAt(e.clientX, e.clientY);
		const before = zone ? beforeAt(zone, d.id, e.clientX, e.clientY) : null;
		if (zone !== d.zone || before !== d.before) {
			d.zone = zone;
			d.before = before;
			setMark({ id: d.id, zone, before });
		}
	};
	const end = (b: BaseRef, e: React.PointerEvent<HTMLElement>, cancel?: boolean) => {
		const d = drag.current;
		if (!d || d.id !== b.id) return;
		drag.current = null;
		d.ghost?.remove();
		setMark(null);
		try {
			e.currentTarget.releasePointerCapture(e.pointerId);
		} catch {
			/* already released */
		}
		if (cancel) return;
		if (!d.on) return s.movePic(b.id, d.from === 'spare'); // a click: to the other list
		if (d.zone === 'spare') return s.movePic(b.id, false);
		if (d.zone === 'pool') {
			const rest = poolIds.filter((x) => x !== b.id);
			s.movePic(b.id, true, d.before ? rest.indexOf(d.before) : rest.length);
		}
	};

	// a function that returns the tile (not a component defined here): the tiles keep their elements while the pointer is captured on one of them
	const tile = (b: BaseRef, zone: Zone, k: number) => {
		const dragging = mark?.id === b.id;
		const last = zone === 'pool' ? s.pool.length - 1 : s.spare.length - 1;
		return (
			<button
				key={b.id}
				type="button"
				data-pid={b.id}

				className={`gst-pt ${zone === 'pool' ? 'in' : ''} ${dragging ? 'dragging' : ''} ${mark && mark.zone === zone && mark.before === b.id ? 'ins-b' : ''} ${mark && mark.zone === zone && mark.before === null && k === last ? 'ins-a' : ''}`}
				aria-label={`${b.label}: ${zone === 'pool' ? 'in the generation pool' : 'a base picture'}`}
				onPointerDown={(e) => {
					s.setHoverBase(null);
					down(b, zone, e);
				}}
				onPointerEnter={() => !drag.current && s.setHoverBase(b)}
				onPointerLeave={() => s.setHoverBase(null)}
				onPointerMove={(e) => move(b, e)}
				onPointerUp={(e) => end(b, e)}
				onPointerCancel={(e) => end(b, e, true)}
				onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), s.movePic(b.id, zone === 'spare'))}
			>
				{b.thumb ? <img src={b.thumb} alt="" draggable={false} /> : <span className="gst-pt-none" />}
				<span className="lb">{b.label}</span>
				{zone === 'pool' && s.pool.length > 1 && <span className="no">{k + 1}</span>}
				{(b.url ?? b.thumb) && <ZoomBtn className="sm" src={(b.url ?? b.thumb)!} fb={b.thumb} info={[b.label]} />}
				{(b.item || b.kind === 'cur') && <SaveBtn className="sm" on={s.isBaseSaved(b)} onToggle={() => void s.toggleSaveBase(b)} />}
				{b.kind === 'sgdb' && (
					<span
						className="rm"
						role="button"
						aria-label="Remove this picture"
						onPointerDown={(e) => e.stopPropagation()}
						onPointerUp={(e) => e.stopPropagation()}
						onClick={(e) => (e.stopPropagation(), s.dropPicture(b.id))}
					>
						<Ico n="x" />
					</span>
				)}
			</button>
		);
	};

	const over = (z: Zone) => !!mark && mark.zone === z;
	// a long list does not grow the column: from nine pictures on the tiles overlap in one flat row (a fan laid on its side) and the one under the mouse comes forward
	const DENSE = 8;
	const denseStyle = (n: number) => ({ ['--n' as any]: n }) as React.CSSProperties;
	const addBtn = (
		<button type="button" className="gst-pt add" onClick={s.addMore} aria-label="Add pictures from SteamGridDB">
			<Ico n="plus" />
			<span>Add from SteamGridDB</span>
		</button>
	);
	const poolDense = s.pool.length > DENSE;
	const spareDense = s.spare.length > DENSE;
	return (
		<div className="gst-lists" ref={root}>
			<div className={`gst-sec pool ${over('pool') ? 'over' : ''}`} data-zone="pool">
				<div className="gst-sech">
					<b>Generation pool</b>
					<span>{s.pool.length ? `${s.pool.length} used for the next covers` : 'empty'}</span>
				</div>
				<div className={`gst-tiles ${poolDense ? 'dense' : ''}`} style={poolDense ? denseStyle(s.pool.length) : undefined}>
					{s.pool.map((b, k) => tile(b, 'pool', k))}
					{!s.pool.length && <div className="gst-empty">Nothing chosen yet. Click the pictures below (or drag them up here) to choose which ones the covers are made from.</div>}
				</div>
			</div>
			<div className="gst-xfer">
				<button type="button" className="dn" disabled={xfer || !s.pool.length} title="Move all into Base pictures" aria-label="Move all into Base pictures" onClick={() => flyAll(false)}>
					<Ico n="chev" />
				</button>
				<button type="button" className="up" disabled={xfer || !s.spare.length} title="Move all into the generation pool" aria-label="Move all into the generation pool" onClick={() => flyAll(true)}>
					<Ico n="chev" />
				</button>
			</div>
			<div className={`gst-sec spare ${over('spare') ? 'over' : ''}`} data-zone="spare">
				<div className="gst-sech">
					<b>Base pictures</b>
					<span>{s.spare.length ? `${s.spare.length} not used` : 'none waiting'}</span>
				</div>
				<div className={`gst-tiles ${spareDense ? 'dense' : ''}`} style={spareDense ? denseStyle(s.spare.length) : undefined}>
					{s.spare.map((b, k) => tile(b, 'spare', k))}
					{!spareDense && addBtn}
				</div>
				{spareDense && <div className="gst-addrow">{addBtn}</div>}
			</div>
		</div>
	);
}
