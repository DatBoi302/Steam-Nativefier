import { useCallback, useEffect, useRef, useState } from 'react';
import { escFor, openLayer } from './layers';
import { createRoot, type Root } from 'react-dom/client';
import { ensureStyles, getLibraryDocument } from './dom';
import { getLogoBox, setLogoBox, showLogoBox, type LogoBox, type Rect } from './logoPosition';
import { onNavigate } from './pageWatcher';
import { steamSel } from './steamSelectors';
import { Btn, Icon } from './ui';

/**
 * The per-game logo editor: opens right on the game page's header. A dashed box marks the logo's visible art (the transparent margin that
 * most logo pictures carry is ignored, so "bottom left" really puts the ink in the corner); drag it anywhere, drag an edge or a corner to
 * resize it (shape kept, opposite side fixed; Shift: from the centre). Nine dots (corners, edge middles, centre) sit just inside the header: the box snaps to
 * them while dragging (hold Ctrl to move freely) and a click on a dot sends the logo there. Arrow keys nudge (Shift: ten
 * times as far), Enter keeps, Esc cancels. The page shows the result live (`logoPosition.ts`); Reset goes back to Steam's own position.
 */

const REGION = () => steamSel('topCap', 'BoxSizerValidRegion');
const MARGIN = 4; // % of the header between a snapped box and the edge
const SNAP_PX = 14;
const MIN_PCT = 4;
const NAMES = ['top left', 'top centre', 'top right', 'middle left', 'centre', 'middle right', 'bottom left', 'bottom centre', 'bottom right'];

let host: HTMLElement | null = null;
let root: Root | null = null;
let keys: ((e: KeyboardEvent) => void) | null = null;
let restore: LogoBox | null = null;
let editing = 0;
let watching = false;

export function closeLogoEditor(keep = false) {
	const doc = getLibraryDocument();
	if (keys) doc.removeEventListener('keydown', keys, true);
	keys = null;
	if (!keep) {
		showLogoBox(restore);
		window.dispatchEvent(new Event('gpe-logo-changed'));
	}
	const h = host;
	const r = root;
	host = null;
	root = null;
	if (r) setTimeout(() => r.unmount(), 0);
	h?.remove();
}

// ---- the visible art of the logo picture ---------------------------------------------------------------------------------------

type Ink = { nw: number; nh: number; x0: number; y0: number; x1: number; y1: number };
const inkCache = new Map<string, Ink>();

/** Bounding box of the picture's non-transparent pixels (the whole picture when it cannot be read). */
async function inkOf(img: HTMLImageElement): Promise<Ink> {
	const whole: Ink = { nw: img.naturalWidth, nh: img.naturalHeight, x0: 0, y0: 0, x1: img.naturalWidth - 1, y1: img.naturalHeight - 1 };
	const src = img.currentSrc || img.src;
	const hit = inkCache.get(src);
	if (hit) return hit;
	try {
		const im = new Image();
		im.crossOrigin = 'anonymous';
		await new Promise<void>((res, rej) => {
			im.onload = () => res();
			im.onerror = () => rej(new Error('load'));
			im.src = src;
		});
		const c = document.createElement('canvas');
		c.width = im.naturalWidth;
		c.height = im.naturalHeight;
		const g = c.getContext('2d');
		if (!g) return whole;
		g.drawImage(im, 0, 0);
		const px = g.getImageData(0, 0, c.width, c.height).data;
		let x0 = c.width;
		let y0 = c.height;
		let x1 = -1;
		let y1 = -1;
		for (let y = 0; y < c.height; y++) {
			for (let x = 0; x < c.width; x++) {
				if (px[(y * c.width + x) * 4 + 3] > 16) {
					if (x < x0) x0 = x;
					if (x > x1) x1 = x;
					if (y < y0) y0 = y;
					if (y > y1) y1 = y;
				}
			}
		}
		const ink = x1 < 0 ? whole : { nw: c.width, nh: c.height, x0, y0, x1, y1 };
		inkCache.set(src, ink);
		return ink;
	} catch {
		return whole; // a picture the page may not read: its whole area is the logo
	}
}

/** The picture's area (Steam's box minus the contain-fit margin) on the page, in percent of the header. */
function drawnRect(doc: Document, region: HTMLElement, img: HTMLImageElement): Rect {
	const rr = region.getBoundingClientRect();
	// the <img> element itself (not Steam's box around it): on some games it is smaller than the box and sits in its corner, so measuring the
	// box put the editor's frame beside the logo and the logo jumped there
	const sr = img.getBoundingClientRect();
	const s = Math.min(sr.width / img.naturalWidth, sr.height / img.naturalHeight);
	const lw = img.naturalWidth * s;
	const lh = img.naturalHeight * s;
	const pos = (doc.defaultView?.getComputedStyle(img).objectPosition ?? '50% 50%').split(' ').map((p) => parseFloat(p) / 100);
	const x = sr.left + (sr.width - lw) * (isFinite(pos[0]) ? pos[0] : 0.5);
	const y = sr.top + (sr.height - lh) * (isFinite(pos[1]) ? pos[1] : 0.5);
	return { l: ((x - rr.left) / rr.width) * 100, t: ((y - rr.top) / rr.height) * 100, w: (lw / rr.width) * 100, h: (lh / rr.height) * 100 };
}

/**
 * Where Steam's box has to go so the logo's visible art fills `v` (percent of the header): the picture is scaled to fit the art into `v`
 * (never distorted), centred in it, and the picture's own transparent margin hangs over the edges.
 */
export function boxFor(v: Rect, ink: Ink, region: { w: number; h: number }): LogoBox {
	const bw = (v.w / 100) * region.w;
	const bh = (v.h / 100) * region.h;
	const visW = ink.x1 - ink.x0 + 1;
	const visH = ink.y1 - ink.y0 + 1;
	const k = Math.min(bw / visW, bh / visH);
	const left = (v.l / 100) * region.w + (bw - visW * k) / 2 - ink.x0 * k;
	const top = (v.t / 100) * region.h + (bh - visH * k) / 2 - ink.y0 * k;
	return { l: (left / region.w) * 100, t: (top / region.h) * 100, w: ((ink.nw * k) / region.w) * 100, h: ((ink.nh * k) / region.h) * 100, v };
}

export async function openLogoEditor(appid: number): Promise<boolean> {
	const doc = getLibraryDocument();
	ensureStyles(doc);
	if (host) closeLogoEditor();
	const region = doc.querySelector(REGION()) as HTMLElement | null;
	const img = region?.querySelector(`${steamSel('topCap', 'BoxSizer')} img`) as HTMLImageElement | null;
	if (!region || !img || !img.naturalWidth) return false;
	const ink = await inkOf(img);
	if (!region.isConnected) return false; // the page changed while the picture was measured
	if (host) closeLogoEditor(); // a second click while the first was still measuring
	restore = getLogoBox(appid);
	let initial: Rect;
	if (restore?.v) initial = restore.v;
	else {
		// the visible art inside the picture's drawn area
		const d = drawnRect(doc, region, img);
		initial = { l: d.l + (ink.x0 / ink.nw) * d.w, t: d.t + (ink.y0 / ink.nh) * d.h, w: ((ink.x1 - ink.x0 + 1) / ink.nw) * d.w, h: ((ink.y1 - ink.y0 + 1) / ink.nh) * d.h };
	}
	const h = doc.createElement('div');
	h.setAttribute('data-gpe-logo-editor', String(appid));
	doc.body.appendChild(h);
	openLayer(h, { page: true });
	host = h;
	editing = appid;
	// it floats over the window, not inside the page: leaving the game's page must take it away, or it would edit the next game's header
	if (!watching) {
		watching = true;
		onNavigate((id) => {
			if (host && id !== editing) closeLogoEditor();
		});
	}
	keys = (e) => {
		if (e.key === 'Escape' && escFor(h, e)) {
			e.stopPropagation();
			closeLogoEditor();
		}
	};
	doc.addEventListener('keydown', keys, true);
	root = createRoot(h);
	root.render(<LogoEditor appid={appid} initial={initial} ink={ink} />);
	return true;
}

// ---- the editor ----------------------------------------------------------------------------------------------------------------

type Handle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const targetOf = (i: number) => ({ x: MARGIN + (i % 3) * 0.5 * (100 - 2 * MARGIN), y: MARGIN + Math.floor(i / 3) * 0.5 * (100 - 2 * MARGIN) });

function LogoEditor({ appid, initial, ink }: { appid: number; initial: Rect; ink: Ink }) {
	const [box, setBox] = useState<Rect>(initial);
	const boxRef = useRef(box);
	boxRef.current = box;
	const [rect, setRect] = useState<{ l: number; t: number; w: number; h: number } | null>(null);
	const rectRef = useRef(rect);
	rectRef.current = rect;
	const [dragging, setDragging] = useState(false);
	const [anim, setAnim] = useState(false);
	const [alt, setAlt] = useState(false); // Alt held: the editor lets clicks through to the page (its own buttons under the dots)

	// follow the header while the page scrolls / the window resizes
	useEffect(() => {
		let raf = 0;
		const tick = () => {
			const r = getLibraryDocument().querySelector(REGION())?.getBoundingClientRect();
			if (r) {
				const cur = rectRef.current;
				if (!cur || Math.abs(cur.l - r.left) > 0.5 || Math.abs(cur.t - r.top) > 0.5 || Math.abs(cur.w - r.width) > 0.5 || Math.abs(cur.h - r.height) > 0.5) setRect({ l: r.left, t: r.top, w: r.width, h: r.height });
			}
			raf = requestAnimationFrame(tick);
		};
		raf = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(raf);
	}, []);

	// the page shows the result live
	useEffect(() => {
		// Steam's own placement stays untouched until the box is moved (re-placing it from the measured art made it jump on some games)
		if (rect && (box !== initial || !!getLogoBox(appid)?.v)) showLogoBox(boxFor(box, ink, { w: rect.w, h: rect.h }));
	}, [box, ink, rect, initial, appid]);

	const lines = useCallback(
		(b: Rect) => {
			const r = rectRef.current;
			const out = { cols: [] as number[], rows: [] as number[], dot: -1 };
			if (!r) return out;
			for (let c = 0; c < 3; c++) {
				const t = MARGIN + c * 0.5 * (100 - 2 * MARGIN);
				if (Math.abs(b.l + c * 0.5 * b.w - t) * (r.w / 100) < 3) out.cols.push(c);
			}
			for (let q = 0; q < 3; q++) {
				const t = MARGIN + q * 0.5 * (100 - 2 * MARGIN);
				if (Math.abs(b.t + q * 0.5 * b.h - t) * (r.h / 100) < 3) out.rows.push(q);
			}
			if (out.cols.length && out.rows.length) out.dot = out.rows[0] * 3 + out.cols[0];
			return out;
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
				if (!ev.ctrlKey) {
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
					for (let q = 0; q < 3; q++) {
						const target = MARGIN + q * 0.5 * (100 - 2 * MARGIN);
						const d = Math.abs(b.t + q * 0.5 * b.h - target);
						if (d < bestY) {
							bestY = d;
							nt = target - q * 0.5 * b.h;
						}
					}
					b.l = nl;
					b.t = nt;
				}
			} else {
				// Photoshop-style: every handle keeps the logo's shape and grows toward the side being pulled (the opposite side / corner stays put);
				// Shift grows it the same amount in every direction (the centre stays put)
				const west = mode.includes('w');
				const east = mode.includes('e');
				const north = mode.includes('n');
				const south = mode.includes('s');
				const sym = ev.shiftKey;
				const f = sym ? 2 : 1;
				const kx = west ? (s0.w - f * dx) / s0.w : east ? (s0.w + f * dx) / s0.w : null;
				const ky = north ? (s0.h - f * dy) / s0.h : south ? (s0.h + f * dy) / s0.h : null;
				let k = kx !== null && ky !== null ? Math.max(kx, ky) : (kx ?? ky ?? 1);
				k = Math.max(k, MIN_PCT / s0.w, MIN_PCT / s0.h);
				const nw = s0.w * k;
				const nh = s0.h * k;
				const cx = s0.l + s0.w / 2;
				const cy = s0.t + s0.h / 2;
				const l = sym || (!west && !east) ? cx - nw / 2 : west ? s0.l + s0.w - nw : s0.l;
				const t = sym || (!north && !south) ? cy - nh / 2 : north ? s0.t + s0.h - nh : s0.t;
				if (l < -0.01 || t < -0.01 || l + nw > 100.01 || t + nh > 100.01) return; // would leave the header: keep the last good size
				b.l = Math.max(0, l);
				b.t = Math.max(0, t);
				b.w = nw;
				b.h = nh;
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

	const done = () => {
		const r = rectRef.current;
		if (r) setLogoBox(appid, boxFor(boxRef.current, ink, { w: r.w, h: r.h }));
		closeLogoEditor(true);
	};

	// arrow keys nudge (Shift: ten times as far), Enter keeps
	useEffect(() => {
		const doc = getLibraryDocument();
		const on = (e: KeyboardEvent) => {
			const r = rectRef.current;
			if (!r) return;
			if (e.key === 'Enter' && !(e.target as HTMLElement)?.closest?.('button')) {
				e.preventDefault();
				e.stopPropagation();
				return done();
			}
			const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
			if (!dir) return;
			e.preventDefault();
			e.stopPropagation();
			const step = e.shiftKey ? 10 : 1;
			const b = boxRef.current;
			setBox({ ...b, l: clamp(b.l + ((dir[0] * step) / r.w) * 100, 0, 100 - b.w), t: clamp(b.t + ((dir[1] * step) / r.h) * 100, 0, 100 - b.h) });
		};
		const altOn = (e: KeyboardEvent) => e.key === 'Alt' && setAlt(e.type === 'keydown');
		const altOff = () => setAlt(false);
		doc.addEventListener('keydown', on, true);
		doc.addEventListener('keydown', altOn, true);
		doc.addEventListener('keyup', altOn, true);
		doc.defaultView?.addEventListener('blur', altOff);
		return () => {
			doc.removeEventListener('keydown', on, true);
			doc.removeEventListener('keydown', altOn, true);
			doc.removeEventListener('keyup', altOn, true);
			doc.defaultView?.removeEventListener('blur', altOff);
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	if (!rect) return null;
	const px = (v: number, of: number) => `${(v / 100) * of}px`;
	const ln = lines(box);
	const dot = ln.dot;
	const handles: Array<{ h: Handle; style: React.CSSProperties }> = [
		{ h: 'n', style: { left: 12, right: 12, top: -5, height: 10, cursor: 'ns-resize' } },
		{ h: 's', style: { left: 12, right: 12, bottom: -5, height: 10, cursor: 'ns-resize' } },
		{ h: 'w', style: { top: 12, bottom: 12, left: -5, width: 10, cursor: 'ew-resize' } },
		{ h: 'e', style: { top: 12, bottom: 12, right: -5, width: 10, cursor: 'ew-resize' } },
		{ h: 'nw', style: { left: -6, top: -6, cursor: 'nwse-resize' } },
		{ h: 'ne', style: { right: -6, top: -6, cursor: 'nesw-resize' } },
		{ h: 'sw', style: { left: -6, bottom: -6, cursor: 'nesw-resize' } },
		{ h: 'se', style: { right: -6, bottom: -6, cursor: 'nwse-resize' } },
	];

	return (
		<div className={`gpe-logoed ${alt ? 'through' : ''}`} style={{ left: rect.l, top: rect.t, width: rect.w, height: rect.h }} role="dialog" aria-label="Logo position">
			{dragging &&
				ln.cols.map((c) => <i key={'c' + c} className="gpe-logoed-guide v" style={{ left: px(targetOf(c).x, rect.w) }} />)}
			{dragging &&
				ln.rows.map((q) => <i key={'r' + q} className="gpe-logoed-guide h" style={{ top: px(targetOf(q * 3).y, rect.h) }} />)}
			{Array.from({ length: 9 }, (_, i) => {
				const tg = targetOf(i);
				return <button key={i} type="button" className={`gpe-logoed-dot ${dot === i ? 'on' : ''}`} style={{ left: px(tg.x, rect.w), top: px(tg.y, rect.h) }} title={`Snap to ${NAMES[i]}`} aria-label={`Snap to ${NAMES[i]}`} onClick={() => snapTo(i)} />;
			})}
			<div className={`gpe-logoed-box ${dragging ? 'drag' : ''} ${anim ? 'anim' : ''}`} style={{ left: px(box.l, rect.w), top: px(box.t, rect.h), width: px(box.w, rect.w), height: px(box.h, rect.h) }} onPointerDown={begin('move')} title="Drag to move. Hold Ctrl to move without snapping.">
				{handles.map((x) => (
					<span key={x.h} className={`gpe-logoed-h ${x.h.length === 2 ? 'corner' : 'side ' + (x.h === 'n' || x.h === 's' ? 'horiz' : 'vert')}`} style={x.style} onPointerDown={begin(x.h)} />
				))}
			</div>
			<div className="gpe-logoed-bar" onPointerDown={(e) => e.stopPropagation()}>
				<span className="gpe-logoed-status">{dot >= 0 ? `Snapped: ${NAMES[dot]}` : 'Free position'} · {Math.round(box.w)}% wide</span>
				<Btn
					className="gpe-emu-ib sm"
					aria-label="Reset"
					onClick={() => {
						setLogoBox(appid, null);
						closeLogoEditor(true);
					}}
					title="Back to Steam’s own position"
				>
					<Icon name="undo" />
				</Btn>
				<Btn className="gpe-emu-ib sm" aria-label="Cancel" onClick={() => closeLogoEditor()} title="Cancel (Esc)">
					<Icon name="x" />
				</Btn>
				<Btn className="gpe-emu-ib sm" variant="primary" aria-label="Done" onClick={done} title="Keep (Enter)">
					<Icon name="check" />
				</Btn>
			</div>
			<div className="gpe-logoed-hint">Drag to move. Drag an edge or corner to resize (the logo keeps its shape); hold Shift to resize from the centre. Ctrl: no snap. Alt: click through. Arrows nudge (Shift for bigger steps).</div>
		</div>
	);
}

(globalThis as any).__gpeLogo = { open: (appid: number) => openLogoEditor(appid), close: (keep = false) => closeLogoEditor(keep) };
