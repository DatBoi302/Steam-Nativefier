import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ensureStyles, getLibraryDocument } from './dom';
import { getLogoBox, setLogoBox, showLogoBox, type LogoBox } from './logoPosition';
import { Btn } from './ui';

/**
 * The per-game logo editor: opens right on the game page's header. A dashed box marks the logo's area; drag it anywhere, drag a side
 * to stretch that side only, drag a corner to scale it proportionally. Nine dots (corners, edge middles, centre) sit just inside the header:
 * the box snaps to them while dragging (hold Shift, Ctrl or Alt to move freely) and a click on a dot sends the logo there. The page shows the
 * result live (`logoPosition.ts`); Done keeps it, Cancel puts back what was there, Reset goes back to Steam's own position.
 */

const REGION = '.BoxSizerValidRegion';
const MARGIN = 4; // % of the header between a snapped box and the edge
const SNAP_PX = 14;
const MIN_PCT = 4;
const NAMES = ['top left', 'top centre', 'top right', 'middle left', 'centre', 'middle right', 'bottom left', 'bottom centre', 'bottom right'];

let host: HTMLElement | null = null;
let root: Root | null = null;
let keys: ((e: KeyboardEvent) => void) | null = null;
let restore: LogoBox | null = null;

export function closeLogoEditor(keep = false) {
	const doc = getLibraryDocument();
	if (keys) doc.removeEventListener('keydown', keys, true);
	keys = null;
	if (!keep) showLogoBox(restore);
	const h = host;
	const r = root;
	host = null;
	root = null;
	if (r) setTimeout(() => r.unmount(), 0);
	h?.remove();
}

/** The logo's current area on the page, as percent of the header (the visible picture, not Steam's larger box around it). */
function currentBox(doc: Document, appid: number): LogoBox | null {
	const saved = getLogoBox(appid);
	if (saved) return saved;
	const region = doc.querySelector(REGION) as HTMLElement | null;
	const sizer = region?.querySelector('.BoxSizer') as HTMLElement | null;
	const img = sizer?.querySelector('img') as HTMLImageElement | null;
	if (!region || !sizer) return null;
	const rr = region.getBoundingClientRect();
	const sr = sizer.getBoundingClientRect();
	let x = sr.left;
	let y = sr.top;
	let w = sr.width;
	let h = sr.height;
	if (img?.naturalWidth && img.naturalHeight) {
		// object-fit: contain, aligned by object-position: the picture is smaller than Steam's box when the aspect ratios differ
		const s = Math.min(sr.width / img.naturalWidth, sr.height / img.naturalHeight);
		const lw = img.naturalWidth * s;
		const lh = img.naturalHeight * s;
		const pos = (doc.defaultView?.getComputedStyle(img).objectPosition ?? '50% 50%').split(' ').map((p) => parseFloat(p) / 100);
		x = sr.left + (sr.width - lw) * (isFinite(pos[0]) ? pos[0] : 0.5);
		y = sr.top + (sr.height - lh) * (isFinite(pos[1]) ? pos[1] : 0.5);
		w = lw;
		h = lh;
	}
	return { l: ((x - rr.left) / rr.width) * 100, t: ((y - rr.top) / rr.height) * 100, w: (w / rr.width) * 100, h: (h / rr.height) * 100 };
}

export function openLogoEditor(appid: number): boolean {
	const doc = getLibraryDocument();
	ensureStyles(doc);
	if (host) closeLogoEditor();
	const initial = currentBox(doc, appid);
	if (!initial || !doc.querySelector(REGION)) return false;
	restore = getLogoBox(appid);
	const h = doc.createElement('div');
	h.setAttribute('data-gpe-logo-editor', String(appid));
	doc.body.appendChild(h);
	host = h;
	keys = (e) => {
		if (e.key === 'Escape') {
			e.stopPropagation();
			closeLogoEditor();
		}
	};
	doc.addEventListener('keydown', keys, true);
	root = createRoot(h);
	root.render(<LogoEditor appid={appid} initial={initial} />);
	return true;
}

// ---- the editor ----------------------------------------------------------------------------------------------------------------

type Handle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const targetOf = (i: number) => ({ x: MARGIN + (i % 3) * 0.5 * (100 - 2 * MARGIN), y: MARGIN + Math.floor(i / 3) * 0.5 * (100 - 2 * MARGIN) });

function LogoEditor({ appid, initial }: { appid: number; initial: LogoBox }) {
	const [box, setBox] = useState<LogoBox>(initial);
	const boxRef = useRef(box);
	boxRef.current = box;
	const [rect, setRect] = useState<{ l: number; t: number; w: number; h: number } | null>(null);
	const rectRef = useRef(rect);
	rectRef.current = rect;
	const [dragging, setDragging] = useState(false);
	const [anim, setAnim] = useState(false);

	// follow the header while the page scrolls / the window resizes
	useEffect(() => {
		let raf = 0;
		const tick = () => {
			const r = getLibraryDocument().querySelector(REGION)?.getBoundingClientRect();
			if (r) {
				const cur = rectRef.current;
				if (!cur || Math.abs(cur.l - r.left) > 0.5 || Math.abs(cur.t - r.top) > 0.5 || Math.abs(cur.w - r.width) > 0.5 || Math.abs(cur.h - r.height) > 0.5) setRect({ l: r.left, t: r.top, w: r.width, h: r.height });
			}
			raf = requestAnimationFrame(tick);
		};
		raf = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(raf);
	}, []);

	useEffect(() => showLogoBox(box), [box]);

	const near = useCallback(
		(b: LogoBox) => {
			const r = rectRef.current;
			if (!r) return -1;
			for (let i = 0; i < 9; i++) {
				const tg = targetOf(i);
				const ax = b.l + (i % 3) * 0.5 * b.w;
				const ay = b.t + Math.floor(i / 3) * 0.5 * b.h;
				if (Math.abs(ax - tg.x) * r.w / 100 < 3 && Math.abs(ay - tg.y) * r.h / 100 < 3) return i;
			}
			return -1;
		},
		[],
	);

	const begin = (mode: Handle) => (e: React.PointerEvent) => {
		const r = rectRef.current;
		if (e.button !== 0 || !r) return;
		e.preventDefault();
		e.stopPropagation();
		const doc = (e.currentTarget as HTMLElement).ownerDocument;
		const sx = e.clientX;
		const sy = e.clientY;
		const s0 = { ...boxRef.current };
		setDragging(true);
		const move = (ev: PointerEvent) => {
			const dx = ((ev.clientX - sx) / r.w) * 100;
			const dy = ((ev.clientY - sy) / r.h) * 100;
			const b = { ...s0 };
			if (mode === 'move') {
				b.l = clamp(s0.l + dx, 0, 100 - s0.w);
				b.t = clamp(s0.t + dy, 0, 100 - s0.h);
				if (!(ev.shiftKey || ev.ctrlKey || ev.altKey)) {
					// snap each axis to the nearest dot line within a few pixels (both axes at a dot = a snapped corner / middle)
					const tx = (SNAP_PX / r.w) * 100;
					const ty = (SNAP_PX / r.h) * 100;
					let bestX = tx;
					let bestY = ty;
					let nl = b.l;
					let nt = b.t;
					for (let c = 0; c < 3; c++) {
						const target = MARGIN + c * 0.5 * (100 - 2 * MARGIN);
						const d = Math.abs(b.l + c * 0.5 * b.w - target);
						if (d < bestX) {
							bestX = d;
							nl = target - c * 0.5 * b.w;
						}
					}
					for (let rr = 0; rr < 3; rr++) {
						const target = MARGIN + rr * 0.5 * (100 - 2 * MARGIN);
						const d = Math.abs(b.t + rr * 0.5 * b.h - target);
						if (d < bestY) {
							bestY = d;
							nt = target - rr * 0.5 * b.h;
						}
					}
					b.l = nl;
					b.t = nt;
				}
			} else {
				const west = mode.includes('w');
				const east = mode.includes('e');
				const north = mode.includes('n');
				const south = mode.includes('s');
				let l = s0.l;
				let t = s0.t;
				let rgt = s0.l + s0.w;
				let bot = s0.t + s0.h;
				if (west) l = clamp(s0.l + dx, 0, rgt - MIN_PCT);
				if (east) rgt = clamp(rgt + dx, l + MIN_PCT, 100);
				if (north) t = clamp(s0.t + dy, 0, bot - MIN_PCT);
				if (south) bot = clamp(bot + dy, t + MIN_PCT, 100);
				if (mode.length === 2) {
					// a corner scales the logo proportionally: the box keeps its shape, the pointer decides the size
					const ratio = (s0.w * r.w) / (s0.h * r.h);
					const wantW = (rgt - l) * r.w;
					const wantH = (bot - t) * r.h;
					const k = Math.max(wantW / (s0.w * r.w), wantH / (s0.h * r.h));
					const nw = clamp(s0.w * k, MIN_PCT, 100);
					const nh = (nw * r.w) / ratio / r.h;
					if (west) l = rgt - nw;
					else rgt = l + nw;
					if (north) t = bot - nh;
					else bot = t + nh;
					if (l < 0 || t < 0 || rgt > 100 || bot > 100 || nh > 100) return; // would leave the header: keep the last good size
				}
				b.l = l;
				b.t = t;
				b.w = rgt - l;
				b.h = bot - t;
			}
			setBox(b);
		};
		const end = () => {
			doc.removeEventListener('pointermove', move);
			doc.removeEventListener('pointerup', end);
			doc.removeEventListener('pointercancel', end);
			setDragging(false);
		};
		doc.addEventListener('pointermove', move);
		doc.addEventListener('pointerup', end);
		doc.addEventListener('pointercancel', end);
	};

	const snapTo = (i: number) => {
		const tg = targetOf(i);
		const b = boxRef.current;
		setAnim(true);
		setBox({ ...b, l: clamp(tg.x - (i % 3) * 0.5 * b.w, 0, 100 - b.w), t: clamp(tg.y - Math.floor(i / 3) * 0.5 * b.h, 0, 100 - b.h) });
		setTimeout(() => setAnim(false), 260);
	};

	if (!rect) return null;
	const px = (v: number, of: number) => `${(v / 100) * of}px`;
	const dot = near(box);
	const handles: Array<{ h: Handle; style: React.CSSProperties }> = [
		{ h: 'n', style: { left: 0, right: 0, top: -5, height: 10, cursor: 'ns-resize' } },
		{ h: 's', style: { left: 0, right: 0, bottom: -5, height: 10, cursor: 'ns-resize' } },
		{ h: 'w', style: { top: 0, bottom: 0, left: -5, width: 10, cursor: 'ew-resize' } },
		{ h: 'e', style: { top: 0, bottom: 0, right: -5, width: 10, cursor: 'ew-resize' } },
		{ h: 'nw', style: { left: -6, top: -6, cursor: 'nwse-resize' } },
		{ h: 'ne', style: { right: -6, top: -6, cursor: 'nesw-resize' } },
		{ h: 'sw', style: { left: -6, bottom: -6, cursor: 'nesw-resize' } },
		{ h: 'se', style: { right: -6, bottom: -6, cursor: 'nwse-resize' } },
	];

	return (
		<div className="gpe-logoed" style={{ left: rect.l, top: rect.t, width: rect.w, height: rect.h }} role="dialog" aria-label="Logo position">
			{Array.from({ length: 9 }, (_, i) => {
				const tg = targetOf(i);
				return <button key={i} type="button" className={`gpe-logoed-dot ${dot === i ? 'on' : ''}`} style={{ left: px(tg.x, rect.w), top: px(tg.y, rect.h) }} title={`Snap to ${NAMES[i]}`} aria-label={`Snap to ${NAMES[i]}`} onClick={() => snapTo(i)} />;
			})}
			<div className={`gpe-logoed-box ${dragging ? 'drag' : ''} ${anim ? 'anim' : ''}`} style={{ left: px(box.l, rect.w), top: px(box.t, rect.h), width: px(box.w, rect.w), height: px(box.h, rect.h) }} onPointerDown={begin('move')} title="Drag to move. Hold Shift, Ctrl or Alt to move without snapping.">
				{handles.map((x) => (
					<span key={x.h} className={`gpe-logoed-h ${x.h.length === 2 ? 'corner' : 'side'}`} style={x.style} onPointerDown={begin(x.h)} />
				))}
			</div>
			<div className="gpe-logoed-bar" onPointerDown={(e) => e.stopPropagation()}>
				<span className="gpe-logoed-status">{dot >= 0 ? `Snapped: ${NAMES[dot]}` : 'Free position'} · {Math.round(box.w)}% wide</span>
				<Btn
					onClick={() => {
						setLogoBox(appid, null);
						closeLogoEditor(true);
					}}
					title="Back to Steam's own position"
				>
					Reset
				</Btn>
				<Btn onClick={() => closeLogoEditor()}>Cancel</Btn>
				<Btn
					variant="primary"
					onClick={() => {
						setLogoBox(appid, box);
						closeLogoEditor(true);
					}}
				>
					Done
				</Btn>
			</div>
		</div>
	);
}
