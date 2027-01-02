import { escFor, openLayer } from '../../layers';
import { SYMBOLS } from '../../symbols';
import { PICTURE } from './figure';
import { type Figure, makeFigure } from './letters';

/** The black room the figure hangs in, over everything of ours. Esc or the cross closes it. */
const CSS = `
.gpe-keep{inset:0;background:#000;opacity:1;transition:opacity .45s ease;overflow:hidden;outline:none;-webkit-app-region:no-drag}
@starting-style{.gpe-keep{opacity:0}}
.gpe-keep.leaving{opacity:0;pointer-events:none}
.gpe-keep canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none}
.gpe-keep img{position:absolute;inset:4%;width:92%;height:92%;object-fit:contain}
.gpe-keep button{all:unset;box-sizing:border-box;position:absolute;right:22px;width:40px;height:40px;display:grid;place-items:center;border-radius:50%;color:#e9f4f7;opacity:.3;cursor:pointer;transition:opacity .3s}
.gpe-keep button:hover,.gpe-keep button:focus-visible{opacity:1}
.gpe-keep button:focus-visible{outline:2px solid #e9f4f7;outline-offset:2px}
.gpe-keep button svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.gpe-keep .x{top:44px}.gpe-keep .re{bottom:22px}
.gpe-keep .re.off{opacity:0;pointer-events:none}
@media (prefers-reduced-motion:reduce){.gpe-keep,.gpe-keep button{transition:none}}`;

const NS = 'http://www.w3.org/2000/svg';
let shut: (() => void) | null = null;
export const closeKeep = () => shut?.();

export async function openKeep(opener: HTMLElement): Promise<void> {
	if (shut) return;
	const doc = opener.ownerDocument, win = doc.defaultView!;
	const calm = win.matchMedia('(prefers-reduced-motion: reduce)').matches;
	const h = doc.createElement('div');
	h.className = 'gpe-keep';
	h.tabIndex = -1;
	h.setAttribute('role', 'dialog');
	h.setAttribute('aria-modal', 'true');
	h.setAttribute('aria-label', opener.textContent ?? '');
	h.innerHTML = `<style>${CSS}</style><canvas aria-hidden="true"></canvas>`;
	const button = (cls: string, label: string, d: string) => {
		const b = doc.createElement('button'), svg = doc.createElementNS(NS, 'svg'), path = doc.createElementNS(NS, 'path');
		b.type = 'button';
		b.className = cls;
		b.setAttribute('aria-label', label);
		svg.setAttribute('viewBox', '0 0 24 24');
		path.setAttribute('d', d);
		svg.append(path);
		b.append(svg);
		h.append(b);
		return b;
	};
	const again = button('re off', 'Again', SYMBOLS.refresh);
	again.tabIndex = -1;
	button('x gpe-x', 'Close', SYMBOLS.x).onclick = () => closeKeep();
	const cv = h.querySelector('canvas')!;
	let fig: Figure | null = null, frame = 0;
	const fit = () => fig?.size(h.clientWidth, h.clientHeight, win.devicePixelRatio || 1);
	const key = (e: KeyboardEvent) => {
		if (e.key === 'Escape' && escFor(h, e)) {
			e.preventDefault();
			e.stopPropagation();
			closeKeep();
		} else if (e.key === 'Enter' && doc.activeElement === h) fig?.openAll(); // without a mouse
		else if (e.key === 'Tab') {
			// the page under it is not reachable
			const b = [...h.querySelectorAll<HTMLElement>('button:not(.off)')], i = b.indexOf(doc.activeElement as HTMLElement);
			e.preventDefault();
			e.stopPropagation();
			b[(i + (e.shiftKey ? b.length - 1 : 1) + (i < 0 && e.shiftKey ? 1 : 0)) % b.length]?.focus();
		}
	};
	const see = new (win as any).ResizeObserver(fit);
	shut = () => {
		shut = null;
		win.cancelAnimationFrame(frame);
		see.disconnect();
		doc.removeEventListener('keydown', key, true);
		h.classList.add('leaving');
		setTimeout(() => (fig?.end(), h.remove()), calm ? 0 : 450);
		if (opener.isConnected) opener.focus({ preventScroll: true });
	};
	doc.addEventListener('keydown', key, true);
	openLayer(h);
	h.focus({ preventScroll: true });
	try {
		fig = await makeFigure(cv, calm);
	} catch (e) {
		console.warn('[gpe] the figure cannot be drawn', e);
	}
	if (!h.isConnected || h.classList.contains('leaving')) return void fig?.end();
	if (!fig) {
		const im = doc.createElement('img');
		im.src = PICTURE;
		im.alt = opener.textContent ?? '';
		return cv.replaceWith(im);
	}
	const f = fig;
	(h as any).figure = f;
	fit();
	see.observe(h);
	const move = (e: PointerEvent) => f.move(e.clientX, e.clientY);
	h.addEventListener('pointermove', move);
	h.addEventListener('pointerdown', move);
	h.addEventListener('pointerleave', f.leave);
	const start = () => {
		f.press();
		again.classList.add('off');
		again.tabIndex = -1;
	};
	again.onclick = () => (start(), h.focus({ preventScroll: true }));
	start();
	let was = 0;
	const loop = (t: number) => {
		if (was) f.step(Math.min(0.05, (t - was) / 1000));
		was = t;
		// once he is there in full it can be seen again
		if (again.tabIndex < 0 && f.opened()) again.classList.remove('off'), (again.tabIndex = 0);
		frame = win.requestAnimationFrame(loop);
	};
	frame = win.requestAnimationFrame(loop);
}
