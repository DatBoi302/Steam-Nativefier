import { getSpotlight } from './prefs';

/**
 * Pointer effects for the settings windows, delegated on the window's host element (so React re-renders never lose them).
 *
 * Magnetic hover (the Stylizer's cards, studioMagnet.ts / studioFly.ts): the thing under the pointer leans toward it like a trading card.
 *   full = the pictures and marks: the avatar, the brand mark (leans and a soft light follows the pointer)
 *   icon = small icon buttons (Always replace, close, the ? and i dots): a bigger lean and lift, no light
 *   soft = the one button that sits beside a picture (Edit profile)
 * Not on cards, the nav or the tab bar: those only get the spotlight.
 *
 * Spotlight: a soft light under the pointer on the window's acrylic surface (the settings window and the profile window).
 * Pure CSS variables + one transform per move; reduced motion switches both off.
 */

type Kind = 'full' | 'icon' | 'soft';

const TARGETS: Array<[string, Kind]> = [
	['.gs-logo', 'full'],
	['.gs-av', 'full'],
	['.ep-lock', 'icon'],
	['.ep-help-b', 'icon'],
	['.gs-info', 'icon'],
	['.gs-prof .gs-btn.pri', 'soft'],
];
const SEL = TARGETS.map((t) => t[0]).join(',');
const kindOf = (el: Element): Kind => TARGETS.find(([s]) => el.matches(s))?.[1] ?? 'soft';

const TILT: Record<Kind, number> = { full: 13, icon: 10, soft: 2.6 };
const LIFT: Record<Kind, number> = { full: 1.07, icon: 1.16, soft: 1.012 };
const GLARE: Record<Kind, string> = { full: '.55', icon: '0', soft: '0' };

/** Attach the magnetic hover to a window host (an element that holds the whole settings UI). */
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
		const ky = r.width > r.height * 2.2 && r.height < 60 ? k * 0.45 : k;
		t.classList.add('mag-on');
		t.style.transition = 'transform .12s ease-out';
		t.style.transform = `perspective(600px) rotateX(${(-ny * ky).toFixed(2)}deg) rotateY(${(nx * k).toFixed(2)}deg) scale(${LIFT[kind]})`;
		t.style.setProperty('--mg-x', `${(50 + nx * 50).toFixed(1)}%`);
		t.style.setProperty('--mg-y', `${(50 + ny * 50).toFixed(1)}%`);
		t.style.setProperty('--mg-o', GLARE[kind]);
	});
	host.addEventListener('pointerleave', () => {
		if (cur) rest(cur);
		cur = null;
	});
}

/** A soft light under the pointer on the acrylic of the settings window and of the profile window. */
export function attachSpotlight(host: HTMLElement): void {
	const win = host.ownerDocument.defaultView;
	if (!win || win.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
	let raf = 0;
	let ev: PointerEvent | null = null;
	let cur: HTMLElement | null = null;
	// the light is moved on the ::before alone, by an animation: a variable on the window itself restyles everything in it on every move
	let light: Animation | undefined;
	const paint = () => {
		raf = 0;
		if (!ev) return;
		if (!getSpotlight()) {
			cur?.classList.remove('lit');
			cur = null;
			return;
		}
		const surf = (ev.target as Element | null)?.closest?.('.ep, .gs') as HTMLElement | null;
		if (cur !== surf) {
			cur?.classList.remove('lit');
			light?.cancel();
			light = undefined;
		}
		cur = surf;
		if (!surf) return;
		const r = surf.getBoundingClientRect();
		const to = [{ '--sp-x': `${(ev.clientX - r.left).toFixed(0)}px`, '--sp-y': `${(ev.clientY - r.top).toFixed(0)}px` }] as unknown as Keyframe[];
		if (light) (light.effect as KeyframeEffect).setKeyframes(to);
		else light = surf.animate(to, { duration: 0, fill: 'forwards', pseudoElement: '::before' });
		surf.classList.add('lit');
	};
	host.addEventListener('pointermove', (e) => {
		ev = e;
		if (!raf) raf = win.requestAnimationFrame(paint);
	});
	host.addEventListener('pointerleave', () => {
		cur?.classList.remove('lit');
		cur = null;
		ev = null;
	});
}
