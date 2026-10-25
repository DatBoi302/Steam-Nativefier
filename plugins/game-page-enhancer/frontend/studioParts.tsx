import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { ArtSlot } from './artwork';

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
};

export function Ico({ n, fill }: { n: keyof typeof P | 'verified'; fill?: boolean }) {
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

export type StackItem = { id: string; src: string; css?: CSSProperties };

/**
 * The selected pictures as a fan of cards (newest on top, at most five). The card under the mouse lifts and the ones beside it step aside, so more
 * of it shows; its small x takes it out of the selection.
 */
export function Stack({ items, ar, onRemove }: { items: StackItem[]; ar: string; onRemove?: (id: string) => void }) {
	const shown = items.slice(-5);
	const [hot, setHot] = useState<string | null>(null);
	const [gone, setGone] = useState<StackItem[]>([]);
	const prev = useRef<StackItem[]>(shown);
	const [fresh, setFresh] = useState<Set<string>>(new Set());
	useEffect(() => {
		const ids = new Set(shown.map((s) => s.id));
		const left = prev.current.filter((p) => !ids.has(p.id));
		const added = shown.filter((s) => !prev.current.some((p) => p.id === s.id)).map((s) => s.id);
		prev.current = shown;
		let a = 0;
		let b = 0;
		let t: ReturnType<typeof setTimeout> | undefined;
		if (left.length) {
			setGone((g) => [...g, ...left]);
			t = setTimeout(() => setGone((g) => g.filter((x) => !left.includes(x))), 300);
		}
		if (added.length) {
			setFresh(new Set(added));
			a = requestAnimationFrame(() => (b = requestAnimationFrame(() => setFresh(new Set()))));
		}
		return () => {
			clearTimeout(t);
			cancelAnimationFrame(a);
			cancelAnimationFrame(b);
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [shown.map((s) => s.id).join('|')]);
	const hotAt = hot ? shown.findIndex((s) => s.id === hot) : -1;
	const mid = (shown.length - 1) / 2;
	const style = (k: number, isHot: boolean): CSSProperties => {
		const t = k - mid;
		const push = hotAt >= 0 && k !== hotAt ? (k < hotAt ? -14 : 14) : 0;
		return { ['--dx' as any]: `${t * 20 + push}px`, ['--dy' as any]: `${Math.abs(t) * 6}px`, ['--r' as any]: `${t * 6}deg`, ['--ar' as any]: ar, zIndex: isHot ? 50 : k + 1 };
	};
	return (
		<div className="gst-stack" onPointerLeave={() => setHot(null)}>
			{gone.map((g) => (
				<div key={'g' + g.id} className="gst-card gone" style={{ ['--dx' as any]: '0px', ['--dy' as any]: '0px', ['--r' as any]: '0deg', ['--ar' as any]: ar }}>
					<img src={g.src} style={g.css} alt="" />
				</div>
			))}
			{shown.map((it, k) => (
				<div key={it.id} className={`gst-card ${hot === it.id ? 'hot' : ''} ${fresh.has(it.id) ? 'enter' : ''}`} style={style(k, hot === it.id)} onPointerEnter={() => setHot(it.id)}>
					<img src={it.src} style={it.css} alt="" draggable={false} />
					{onRemove && (
						<button type="button" className="gst-cx" aria-label="Remove from the selection" title="Remove from the selection" onClick={(e) => (e.stopPropagation(), onRemove(it.id))}>
							<Ico n="x" />
						</button>
					)}
				</div>
			))}
		</div>
	);
}

/** A copy of `src` that flies from `from` to the middle of `to` and fades into it (appended to the body: the window's own layers have filters, which would make `fixed` relative to them). */
export function flyTo(from: Element | null, to: Element | null, src: string, css?: CSSProperties) {
	if (!from || !to) return;
	const doc = from.ownerDocument;
	const a = from.getBoundingClientRect();
	const b = to.getBoundingClientRect();
	if (!a.width || !b.width) return;
	const el = doc.createElement('img');
	el.className = 'gst-fly';
	el.src = src;
	Object.assign(el.style, css ?? {});
	Object.assign(el.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px`, transition: 'transform .52s cubic-bezier(.5,0,.2,1), opacity .52s ease-in' } as CSSStyleDeclaration);
	doc.body.appendChild(el);
	const k = Math.min(1, (b.width * 0.5) / a.width);
	const dx = b.left + b.width / 2 - (a.left + (a.width * k) / 2);
	const dy = b.top + b.height * 0.42 - (a.top + (a.height * k) / 2);
	doc.defaultView?.requestAnimationFrame(() =>
		doc.defaultView?.requestAnimationFrame(() => {
			el.style.transform = `translate(${dx}px, ${dy}px) scale(${k}) rotate(${((a.left + a.top) % 9) - 4}deg)`;
			el.style.opacity = '.2';
		}),
	);
	setTimeout(() => el.remove(), 620);
}
