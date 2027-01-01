import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { ArtSlot } from './artwork';
import { closeMagnet, magnetSrc, openMagnet, pinMagnet, releaseMagnet } from './studioMagnet';

/** Small shared pieces of the art studio window (icons, chips, the fanned stack of selected pictures, the "fly to the stack" effect). */

const P: Record<string, string> = {
	wand: 'M5 19L16 8M14 6l1-3 1 3 3 1-3 1-1 3-1-3-3-1zM19 14l.6 1.6L21 16l-1.4.4L19 18l-.6-1.6L17 16l1.4-.4z',
	dice: 'M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM9 9h.01M15 9h.01M9 15h.01M15 15h.01',
	lock: 'M8 11V8a4 4 0 0 1 8 0v3M7 11h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2z',
	x: 'M6 6l12 12M18 6 6 18',
	chev: 'M9 6l6 6-6 6',
	back: 'M15 6l-6 6 6 6',
	check: 'M5 12.5l4.5 4.5L19 7.5',
	plus: 'M12 5v14M5 12h14',
	refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
	down: 'M12 4v11M7 11l5 5 5-5M5 20h14',
	folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
	undo: 'M9 7 4 12l5 5M4 12h10a6 6 0 0 1 0 8',
	search: 'M11 4.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM16 16l4.5 4.5',
	filter: 'M4 6h16M7 12h10M10 18h4',
	link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
	grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
	bookmark: 'M7 4h10a1 1 0 0 1 1 1v15l-6-4.2L6 20V5a1 1 0 0 1 1-1z',
	compare: 'M3 7h5v10H3zM9.5 4.5h5v15h-5zM16 7h5v10h-5z',
	expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
};

export function Ico({ n, fill }: { n: keyof typeof P | 'verified' | 'dice' | 'select'; fill?: boolean }) {
	if (n === 'dice')
		return (
			<svg className="gst-i" viewBox="0 0 24 24" aria-hidden="true">
				<rect x="3.5" y="3.5" width="17" height="17" rx="4" />
				{[[8.3, 8.3], [15.7, 8.3], [12, 12], [8.3, 15.7], [15.7, 15.7]].map(([x, y]) => (
					<circle key={`${x}${y}`} cx={x} cy={y} r="1.9" fill="currentColor" stroke="none" />
				))}
			</svg>
		);
	if (n === 'select')
		return (
			<svg className="gst-i" viewBox="0 0 24 24" aria-hidden="true">
				<circle cx="12" cy="12" r="8.6" />
				<path d="M8.4 12.3l2.5 2.5 4.8-5.2" />
			</svg>
		);
	if (n === 'verified')
		return (
			<svg className="gst-i f" viewBox="0 0 24 24" aria-hidden="true">
				<path d="M12 2l2.4 1.8 3-.1.9 2.9 2.4 1.8-.9 2.9.9 2.9-2.4 1.8-.9 2.9-3-.1L12 22l-2.4-1.8-3 .1-.9-2.9-2.4-1.8.9-2.9-.9-2.9 2.4-1.8.9-2.9 3 .1z" />
				<path d="M8.5 12.2l2.5 2.5 4.6-4.8" fill="none" stroke="#10151b" strokeWidth="2" />
			</svg>
		);
	return (
		<svg className={`gst-i ${fill ? 'f' : ''}`} viewBox="0 0 24 24" aria-hidden="true">
			<path d={P[n]} />
		</svg>
	);
}

export function Chip({ on, rnd, onClick, children, title, className }: { on?: boolean; rnd?: boolean; onClick?: () => void; children: ReactNode; title?: string; className?: string }) {
	return (
		<button type="button" className={`gst-chip ${on ? 'on' : ''} ${rnd ? 'rnd' : ''} ${className ?? ''}`} aria-pressed={on} title={title} onClick={onClick}>
			{children}
		</button>
	);
}

export function Seg<T extends string | number>({ value, items, onChange }: { value: T; items: Array<{ v: T; label: ReactNode; disabled?: boolean; title?: string }>; onChange: (v: T) => void }) {
	return (
		<span className="gst-seg">
			{items.map((it) => (
				<button key={String(it.v)} type="button" className={it.v === value ? 'on' : ''} disabled={it.disabled} title={it.title} onClick={() => onChange(it.v)}>
					{it.label}
				</button>
			))}
		</span>
	);
}

/** CSS `padding-top` percentage (height / width) of a slot's picture. */
export const AR: Record<ArtSlot, string> = { capsule: '150%', wide: '46.7%', hero: '32.3%', logo: '56.25%', icon: '100%' };
export const PREV_W: Record<ArtSlot, number> = { capsule: 300, wide: 380, hero: 440, logo: 340, icon: 300 };

/** A message that appears for a moment at the bottom of the window. */
export function useToast(): [string, (t: string) => void] {
	const [text, setText] = useState('');
	const t = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const show = (s: string) => {
		setText(s);
		clearTimeout(t.current);
		t.current = setTimeout(() => setText(''), 2600);
	};
	useEffect(() => () => clearTimeout(t.current), []);
	return [text, show];
}

export type StackItem = { id: string; src: string; css?: CSSProperties; label?: string };

/**
 * The selected pictures as a fan of cards (newest on top, at most five). Which card is "under the mouse" is decided by where the mouse is across the
 * fan (the fan is split into one band per card, so sweeping over it reveals every card in turn, not just the ones on top); the strip just above the fan
 * keeps the lifted card, so its small x can be reached. That card lifts and straightens, the others step aside the less the further they are.
 */
export function Stack({ items, ar, onRemove, onHot }: { items: StackItem[]; ar: string; onRemove?: (id: string) => void; onHot?: (it: StackItem | null) => void }) {
	const FAN = 5;
	// the fan shows five cards; the mouse wheel over it slides the window through the whole selection (0 = the newest five)
	const [back, setBack] = useState(0);
	const maxBack = Math.max(0, items.length - FAN);
	const at = Math.min(back, maxBack);
	const shown = items.slice(Math.max(0, items.length - FAN - at), items.length - at);
	const box = useRef<HTMLDivElement>(null);
	const lastLen = useRef(items.length);
	useEffect(() => {
		// a card added or removed: back to the newest cards (what was just picked is what the user wants to see)
		if (lastLen.current !== items.length) setBack(0);
		lastLen.current = items.length;
	}, [items.length]);
	const [hot, setHotRaw] = useState<string | null>(null);
	const [gone, setGone] = useState<StackItem[]>([]);
	const prev = useRef<StackItem[]>(shown);
	const [entered, setEntered] = useState<Set<string>>(new Set()); // cards that finished arriving: a new one waits a moment (the flying copy is on its way) and then settles in
	const setHot = (id: string | null) => {
		setHotRaw(id);
		onHot?.(id ? shown.find((x) => x.id === id) ?? null : null);
	};
	useEffect(() => {
		const ids = new Set(shown.map((s) => s.id));
		const left = prev.current.filter((p) => !ids.has(p.id));
		prev.current = shown;
		if (left.length) {
			setGone((g) => [...g, ...left]);
			setTimeout(() => setGone((g) => g.filter((x) => !left.includes(x))), 340); // not cleared with the effect: the cards must leave even when the picks change again meanwhile
			if (hot && left.some((l) => l.id === hot)) setHot(null);
		}
		const pending = shown.filter((s) => !entered.has(s.id)).map((s) => s.id);
		const t2 = setTimeout(() => {
			setEntered((cur) => {
				const next = new Set(cur);
				pending.forEach((id) => next.add(id));
				left.forEach((l) => next.delete(l.id));
				return next;
			});
		}, pending.length ? 470 : 0); // the flying copy lands at ~600 ms and fades into it: the card must not show up in the stack before it
		return () => clearTimeout(t2);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [shown.map((s) => s.id).join('|')]);
	const wheel = useRef({ acc: 0, at: 0, max: maxBack, cur: at, ids: items.map((i) => i.id) });
	wheel.current.max = maxBack;
	wheel.current.cur = at;
	wheel.current.ids = items.map((i) => i.id);
	useEffect(() => {
		const el = box.current;
		if (!el || maxBack === 0) return undefined;
		const on = (e: WheelEvent) => {
			e.preventDefault();
			e.stopPropagation();
			const w = wheel.current;
			w.acc += e.deltaY;
			if (Math.abs(w.acc) < 30 || Date.now() - w.at < 110) return;
			const dir = w.acc < 0 ? 1 : -1; // wheel up: towards the oldest cards
			w.acc = 0;
			w.at = Date.now();
			const next = Math.max(0, Math.min(w.max, w.cur + dir));
			if (next === w.cur) return;
			const ids = w.ids.slice(Math.max(0, w.ids.length - FAN - next), w.ids.length - next);
			setEntered((cur) => new Set([...cur, ...ids])); // cards sliding in do not wait for a flying copy
			setHot(null);
			setBack(next);
		};
		el.addEventListener('wheel', on, { passive: false });
		return () => el.removeEventListener('wheel', on);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [maxBack]);
	const hotAt = hot ? shown.findIndex((s) => s.id === hot) : -1;
	const mid = (shown.length - 1) / 2;
	const track = (e: React.PointerEvent<HTMLDivElement>) => {
		const doc = e.currentTarget.ownerDocument;
		const under: string[] = []; // the cards under the mouse, topmost first: each counts both where it rests and where it is drawn now
		for (const el of doc.elementsFromPoint(e.clientX, e.clientY)) {
			const slot = (el as HTMLElement).closest?.<HTMLElement>('.gst-slot');
			const id = slot && box.current?.contains(slot) ? slot.dataset.sid : undefined;
			if (id && !under.includes(id)) under.push(id);
		}
		if (hot && under.includes(hot)) {
			// a "V": the whole width of the lifted card holds the mouse in its upper part, the lower the mouse is the narrower the part that holds it
			const card = [...(box.current?.querySelectorAll<HTMLElement>('.gst-slot') ?? [])].find((s) => s.dataset.sid === hot)?.querySelector('.gst-card');
			if (card) {
				const r = card.getBoundingClientRect();
				const f = (e.clientY - r.top) / Math.max(1, r.height);
				const half = (r.width / 2) * (f <= 0.5 ? 1 : Math.max(0.45, 1 - ((f - 0.5) / 0.5) * 0.55));
				if (Math.abs(e.clientX - (r.left + r.width / 2)) <= half + 4) return;
			}
			// outside the held part: the card on the side the mouse left towards (left: the cards behind, right: the ones in front), else any other under it
			const at = (id: string) => shown.findIndex((x) => x.id === id);
			const mine = at(hot);
			const leftward = card ? e.clientX < card.getBoundingClientRect().left + card.getBoundingClientRect().width / 2 : true;
			const others = under.filter((id) => id !== hot);
			const side = others.filter((id) => (at(id) < mine) === leftward).sort((a, b) => (leftward ? at(b) - at(a) : at(a) - at(b))); // the neighbour on that side, not the topmost card
		const other = side[0] ?? others[0];
			if (other) setHot(other);
			return;
		}
		const from = hot ? shown.findIndex((x) => x.id === hot) : -1; // the mouse left the lifted card: the card nearest to it in the fan takes over
		const next = (from >= 0 ? [...under].sort((a, b) => Math.abs(shown.findIndex((x) => x.id === a) - from) - Math.abs(shown.findIndex((x) => x.id === b) - from))[0] : under[0]) ?? null;
		if (next !== hot) setHot(next);
	};
	const slotStyle = (k: number): CSSProperties => {
		const t = k - mid;
		return { ['--dx' as any]: `${t * 18}px`, ['--dy' as any]: `${Math.abs(t) * 6}px`, ['--r' as any]: `${t * 6}deg`, ['--ar' as any]: ar, zIndex: k === hotAt ? 50 : k + 1 };
	};
	const cardStyle = (k: number): CSSProperties => {
		if (hotAt < 0 || k === hotAt) return {};
		const d = k - hotAt;
		const fall = 1 / Math.pow(Math.abs(d), 0.75);
		return { ['--push' as any]: `${Math.sign(d) * 26 * fall}px`, ['--pr' as any]: `${Math.sign(d) * 3.5 * fall}deg` };
	};
	return (
		<div ref={box} className="gst-stack" onPointerMove={track} onPointerLeave={() => setHot(null)}>
			{maxBack > 0 && (
				<span className="gst-stackpos" aria-hidden="true">
					<span className="gst-whl">
						<i />
					</span>
					<span className="gst-stackpos-t">
						{items.length - at - shown.length + 1}–{items.length - at} of {items.length}
					</span>
				</span>
			)}
			{gone.map((g) => (
				<div key={'g' + g.id} className="gst-slot gone" style={{ ['--dx' as any]: '0px', ['--dy' as any]: '0px', ['--r' as any]: '0deg', ['--ar' as any]: ar }}>
					<div className="gst-card">
						<img src={g.src} style={g.css} alt="" />
					</div>
				</div>
			))}
			{shown.map((it, k) => (
				<div key={it.id} className={`gst-slot ${hot === it.id ? 'hot' : ''} ${entered.has(it.id) ? '' : 'enter'}`} data-sid={it.id} style={slotStyle(k)}>
					<div className="gst-card" style={cardStyle(k)}>
						<img src={it.src} style={it.css} alt="" draggable={false} />
						{hot === it.id && <ZoomBtn className="tl" src={it.src} info={it.label ? [it.label] : undefined} />}
						{onRemove && (
							<button type="button" className="gst-cx" aria-label="Remove from the selection" onClick={(e) => (e.stopPropagation(), onRemove(it.id))}>
								<Ico n="x" />
							</button>
						)}
					</div>
				</div>
			))}
		</div>
	);
}

/** A copy of `src` that flies from `from` along a small arc to the middle of `to` and settles into it (appended to the body: the window's own layers have filters, which would make `fixed` relative to them). */
export function flyTo(from: Element | null, to: Element | null, src: string, css?: CSSProperties): void {
	if (!from || !to) return;
	const doc = from.ownerDocument;
	const a = from.getBoundingClientRect();
	const b = to.getBoundingClientRect();
	if (!a.width || !b.width) return;
	const shot = /\.webm(\?|$)/i.test(src) ? (from as Partial<HTMLCanvasElement>).getContext && (from as HTMLCanvasElement) : null; // an animated one: its still frame flies
	const el = doc.createElement(shot ? 'canvas' : 'img');
	el.className = 'gst-fly';
	if (shot) {
		Object.assign(el, { width: shot.width, height: shot.height });
		(el as HTMLCanvasElement).getContext('2d')?.drawImage(shot, 0, 0);
	} else (el as HTMLImageElement).src = src;
	Object.assign(el.style, css ?? {});
	Object.assign(el.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px` } as CSSStyleDeclaration);
	doc.body.appendChild(el);
	const k = Math.min(1, (b.width * 0.5) / a.width);
	const dx = b.left + b.width / 2 - (a.left + (a.width * k) / 2);
	const dy = b.top + b.height * 0.42 - (a.top + (a.height * k) / 2);
	const rot = ((a.left + a.top) % 9) - 4;
	const lift = Math.min(90, 28 + Math.abs(dy) * 0.22);
	const done = () => el.remove();
	if (typeof el.animate !== 'function') {
		setTimeout(done, 50);
		return;
	}
	const anim = el.animate(
		[
			{ transform: 'translate(0px, 0px) scale(1) rotate(0deg)', opacity: 1 },
			{ transform: `translate(${dx * 0.5}px, ${dy * 0.5 - lift}px) scale(${(1 + k) / 2 + 0.06}) rotate(${rot / 2}deg)`, opacity: 0.97, offset: 0.5 },
			{ transform: `translate(${dx}px, ${dy}px) scale(${k}) rotate(${rot}deg)`, opacity: 0.1 },
		],
		{ duration: 600, easing: 'cubic-bezier(.45,.05,.25,1)', fill: 'forwards' },
	);
	anim.onfinish = done;
	anim.oncancel = done;
	setTimeout(done, 900);
}

/**
 * The small icon that opens the magnetic card (studioMagnet.ts) for the picture it sits on: a quick click keeps the card open, holding the button keeps
 * it open only while it is down. It is a span, not a button: it lives inside tiles that are buttons themselves.
 */
export function ZoomBtn({ src, fb, info, className, save, anchor }: { src: string; fb?: string | null; info?: string[]; className?: string; save?: { on: boolean; toggle: () => void }; anchor?: string }) {
	const t0 = useRef(0);
	const opened = useRef(false);
	const open = (el: HTMLElement) => {
		const root = el.closest<HTMLElement>('.gpe-st');
		// the card grows out of the picture: its parent, or `anchor` (a selector inside the window) when the button sits in a toolbar
		const host = anchor ? root.querySelector<HTMLElement>(anchor) : el.parentElement;
		if (!root || !host) return false;
		if (magnetSrc() === src) {
			closeMagnet();
			return false;
		}
		openMagnet({ src, fb: fb ?? undefined, info, from: host.getBoundingClientRect(), root, save });
		return true;
	};
	return (
		<span
			className={`gst-zb ${className ?? ''}`}
			role="button"
			tabIndex={0}
			aria-label="Large preview"
			title={anchor ? 'Enlarge (hold to peek)' : undefined}
			onPointerDown={(e) => {
				e.stopPropagation();
				if (e.button !== 0) return;
				e.preventDefault();
				t0.current = Date.now();
				opened.current = open(e.currentTarget);
				if (opened.current) e.currentTarget.setPointerCapture(e.pointerId);
			}}
			onPointerUp={(e) => {
				e.stopPropagation();
				if (!opened.current) return;
				opened.current = false;
				try {
					e.currentTarget.releasePointerCapture(e.pointerId);
				} catch {
					/* already released */
				}
				releaseMagnet(Date.now() - t0.current);
			}}
			onPointerCancel={() => {
				if (opened.current) closeMagnet();
				opened.current = false;
			}}
			onClick={(e) => e.stopPropagation()}
			onKeyDown={(e) => {
				if (e.key !== 'Enter' && e.key !== ' ') return;
				e.preventDefault();
				e.stopPropagation();
				if (open(e.currentTarget)) pinMagnet();
			}}
		>
			<Ico n="expand" />
		</span>
	);
}
