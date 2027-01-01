import { useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ensureStyles, getLibraryDocument } from './dom';
import { fitOf, getHeroPos, MAX_ZOOM, moved, PLAIN, roomOf, setHeroPos, showHeroPos, zoomed, type HeroPos } from './heroPosition';
import { escFor, openLayer } from './layers';
import { closeLogoEditor } from './logoEditor';
import { onNavigate } from './pageWatcher';
import { steamSel } from './steamSelectors';
import { Btn, Icon, Slider } from './ui';

/**
 * Moves the header picture of a game right on its page, the sister of the logo editor: drag the picture, zoom with the wheel or the slider. The middle
 * holds it for a moment (Ctrl: freely). Arrow keys nudge (Shift: further), + and - zoom, Enter keeps, Esc cancels. The page itself is the preview.
 */
const SNAP = 8; // px around the middle

let host: HTMLElement | null = null;
let root: Root | null = null;
let keys: ((e: KeyboardEvent) => void) | null = null;
let editing = 0;
let watching = false;

const capsule = (): HTMLElement | undefined => [...getLibraryDocument().querySelectorAll<HTMLElement>(steamSel('topCap', 'TopCapsule'))].find((e) => e.offsetWidth);
/** The sharp picture of the open page's header (Steam puts a blurred small one under it while it loads). */
export const heroImage = (): HTMLImageElement | undefined =>
	[...(capsule()?.querySelectorAll<HTMLImageElement>(`img${steamSel('topCap', 'ImgSrc')}:not(${steamSel('topCap', 'ImgBlur')})`) ?? [])].find((i) => i.naturalWidth > 0 && i.offsetWidth > 0);

export function closeHeroEditor(keep = false): void {
	if (!host) return;
	if (keys) getLibraryDocument().removeEventListener('keydown', keys, true);
	keys = null;
	if (!keep) showHeroPos(getHeroPos(editing)); // what is saved; on another page pageFlags has set that one's already
	const r = root;
	host.remove();
	host = root = null;
	if (r) setTimeout(() => r.unmount(), 0);
}

export function openHeroEditor(appid: number): boolean {
	const doc = getLibraryDocument();
	ensureStyles(doc);
	closeHeroEditor();
	if (doc.querySelector('[data-gpe-logo-editor]')) closeLogoEditor();
	if (!heroImage()) return false;
	const h = doc.createElement('div');
	h.setAttribute('data-gpe-hero-editor', String(appid));
	doc.body.appendChild(h);
	openLayer(h, { page: true });
	host = h;
	editing = appid;
	if (!watching) {
		watching = true;
		onNavigate((id) => {
			if (host && id !== editing) closeHeroEditor(true);
		});
	}
	keys = (e) => {
		if (e.key !== 'Escape' || !escFor(h, e)) return;
		e.stopPropagation();
		closeHeroEditor();
	};
	doc.addEventListener('keydown', keys, true);
	root = createRoot(h);
	root.render(<HeroEditor appid={appid} />);
	return true;
}

function HeroEditor({ appid }: { appid: number }) {
	const [pos, setPos] = useState<HeroPos>(() => getHeroPos(appid) ?? PLAIN);
	const now = useRef(pos);
	now.current = pos;
	const [rect, setRect] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
	const [held, setHeld] = useState(false);
	const area = useRef<HTMLDivElement>(null);
	const put = (p: HeroPos) => {
		now.current = p;
		setPos(p);
		showHeroPos(p);
	};
	const done = () => (setHeroPos(appid, now.current), closeHeroEditor(true));

	// follows the header while the page scrolls or the window changes
	useEffect(() => {
		let raf = 0;
		let last = '';
		const tick = () => {
			const r = capsule()?.getBoundingClientRect();
			const s = r ? [r.left, r.top, r.width, r.height].map(Math.round).join() : '';
			if (r && s !== last) setRect({ left: r.left, top: r.top, width: r.width, height: r.height });
			last = s;
			raf = requestAnimationFrame(tick);
		};
		tick();
		return () => cancelAnimationFrame(raf);
	}, []);

	useEffect(() => {
		const doc = getLibraryDocument();
		const on = (e: KeyboardEvent) => {
			const img = heroImage();
			if (!img || e.ctrlKey || e.altKey) return;
			const inBar = (e.target as HTMLElement)?.closest?.('.gpe-logoed-bar button, .gpe-logoed-bar input');
			const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
			const step = e.shiftKey ? 10 : 1;
			if (e.key === 'Enter' && !inBar) done();
			else if (dir && !inBar) put(moved(now.current, fitOf(img), dir[0] * step, dir[1] * step));
			else if (e.key === '+' || e.key === '=') put(zoomed(now.current, fitOf(img), now.current.z + 0.05));
			else if (e.key === '-') put(zoomed(now.current, fitOf(img), now.current.z - 0.05));
			else return;
			e.preventDefault();
			e.stopPropagation();
		};
		doc.addEventListener('keydown', on, true);
		return () => doc.removeEventListener('keydown', on, true);
	}, []);

	// not React's onWheel: that one cannot keep the page from scrolling
	const there = !!rect;
	useEffect(() => {
		const el = area.current;
		if (!el) return undefined;
		const wheel = (e: WheelEvent) => {
			const img = heroImage();
			if (!img) return;
			e.preventDefault();
			e.stopPropagation();
			const r = img.getBoundingClientRect();
			put(zoomed(now.current, fitOf(img), now.current.z * Math.exp(-e.deltaY / 1200), e.clientX - r.left, e.clientY - r.top));
		};
		el.addEventListener('wheel', wheel, { passive: false });
		return () => el.removeEventListener('wheel', wheel);
	}, [there]);

	const grab = (e: React.PointerEvent<HTMLElement>) => {
		const img = heroImage();
		if (e.button !== 0 || !img) return;
		e.preventDefault();
		const el = e.currentTarget;
		const f = fitOf(img);
		const from = now.current;
		const room = roomOf(f, from.z);
		el.setPointerCapture(e.pointerId);
		setHeld(true);
		const move = (ev: PointerEvent) => {
			const p = moved(from, f, ev.clientX - e.clientX, ev.clientY - e.clientY);
			if (!ev.ctrlKey) {
				if (Math.abs(p.x - 50) * room.x < SNAP * 100) p.x = 50;
				if (Math.abs(p.y - 50) * room.y < SNAP * 100) p.y = 50;
			}
			put(p);
		};
		const end = () => {
			el.removeEventListener('pointermove', move);
			el.removeEventListener('pointerup', end);
			el.removeEventListener('pointercancel', end);
			setHeld(false);
		};
		el.addEventListener('pointermove', move);
		el.addEventListener('pointerup', end);
		el.addEventListener('pointercancel', end);
	};

	if (!rect) return null;
	const img = heroImage();
	const room = img ? roomOf(fitOf(img), pos.z) : { x: 1, y: 1 };
	const stuck = room.x < 1 && room.y < 1 ? 'Zoom in to move it' : room.y < 1 ? 'Zoom in to move it up or down' : room.x < 1 ? 'Zoom in to move it sideways' : '';
	return (
		<div className="gpe-logoed gpe-heroed" style={rect} role="dialog" aria-label="Header position">
			<div ref={area} className={`gpe-heroed-area ${held ? 'drag' : ''}`} onPointerDown={grab} />
			{held && room.x >= 1 && pos.x === 50 && <i className="gpe-logoed-guide v" style={{ left: '50%' }} />}
			{held && room.y >= 1 && pos.y === 50 && <i className="gpe-logoed-guide h" style={{ top: '50%' }} />}
			<div className="gpe-logoed-bar">
				<Slider label="Zoom" value={Math.round(pos.z * 100)} min={100} max={MAX_ZOOM * 100} step={1} format={(v) => `${v} %`} onChange={(v) => img && put(zoomed(now.current, fitOf(img), v / 100))} />
				<Btn
					className="gpe-emu-ib sm"
					aria-label="Reset"
					title="Back to Steam’s own position"
					onClick={() => {
						setHeroPos(appid, null);
						closeHeroEditor(true);
					}}
				>
					<Icon name="undo" />
				</Btn>
				<Btn className="gpe-emu-ib sm" aria-label="Cancel" onClick={() => closeHeroEditor()} title="Cancel (Esc)">
					<Icon name="x" />
				</Btn>
				<Btn className="gpe-emu-ib sm" variant="primary" aria-label="Done" onClick={done} title="Keep (Enter)">
					<Icon name="check" />
				</Btn>
			</div>
			<div className="gpe-logoed-hint">{stuck || 'Drag to move, wheel to zoom. Ctrl: no snap. Arrows nudge, with Shift further.'}</div>
		</div>
	);
}

(globalThis as any).__gpeHero = { open: openHeroEditor, close: closeHeroEditor };
