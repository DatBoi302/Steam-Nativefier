/**
 * The magnetic hover of the Stylizer's cards (studioMagnet.ts / studioFly.ts), for the settings windows: the thing under the pointer leans toward it
 * like a trading card and a soft light follows the pointer. Delegated on the window's host element, so React re-renders never lose it.
 *   full  = big surfaces that carry the page (the brand block, the profile summary cards)
 *   soft  = small controls and bars (nav items, the tab bar, the Edit profile button): a fraction of the lean, no light
 * Pure CSS variables + one transform per move; reduced motion switches it off.
 */

type Kind = 'full' | 'soft';

const TARGETS: Array<[string, Kind]> = [
	['.gs-brand', 'full'],
	['.gs-prof', 'full'],
	['.ep-card', 'full'],
	['.gs-head-card', 'full'],
	['.gs-nav-i', 'soft'],
	['.ep-ni', 'soft'],
	['.ep-top .gs-seg', 'soft'],
	['.gs-prof .gs-btn.pri', 'soft'],
];
const SEL = TARGETS.map((t) => t[0]).join(',');
const kindOf = (el: Element): Kind => TARGETS.find(([s]) => el.matches(s))?.[1] ?? 'soft';

const TILT: Record<Kind, number> = { full: 7, soft: 2.6 };
const LIFT: Record<Kind, number> = { full: 1.025, soft: 1.012 };

/** Attach the effect to a window host (an element that holds the whole settings UI). */
export function attachMagnet(host: HTMLElement): void {
	const win = host.ownerDocument.defaultView;
	if (!win || win.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
	let cur: HTMLElement | null = null;

	const rest = (el: HTMLElement) => {
		el.style.transition = 'transform .38s cubic-bezier(.2,.9,.25,1.2)';
		el.style.transform = '';
		el.style.setProperty('--mg-o', '0');
		el.classList.remove('mag-on');
	};

	host.addEventListener('pointermove', (e) => {
		const t = (e.target as Element | null)?.closest?.(SEL) as HTMLElement | null;
		if (cur && cur !== t) rest(cur);
		cur = t;
		if (!t || (t as HTMLButtonElement).disabled) return;
		const kind = kindOf(t);
		const r = t.getBoundingClientRect();
		const nx = ((e.clientX - r.left) / r.width - 0.5) * 2;
		const ny = ((e.clientY - r.top) / r.height - 0.5) * 2;
		// a wide, short bar leans less up and down than a card does
		const k = TILT[kind];
		const ky = r.height < 60 ? k * 0.45 : k;
		t.classList.add('mag-on');
		t.style.transition = 'transform .12s ease-out';
		t.style.transform = `perspective(900px) rotateX(${(-ny * ky).toFixed(2)}deg) rotateY(${(nx * k).toFixed(2)}deg) scale(${LIFT[kind]})`;
		t.style.setProperty('--mg-x', `${(50 + nx * 50).toFixed(1)}%`);
		t.style.setProperty('--mg-y', `${(50 + ny * 50).toFixed(1)}%`);
		t.style.setProperty('--mg-o', kind === 'full' ? '.5' : '0');
	});
	host.addEventListener('pointerleave', () => {
		if (cur) rest(cur);
		cur = null;
	});
}
