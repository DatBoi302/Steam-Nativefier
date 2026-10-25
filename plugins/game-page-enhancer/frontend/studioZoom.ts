/**
 * Hold the RIGHT mouse button on any picture of the art studio (before or after moving onto it) and a large copy of it hangs by the pointer: it follows with
 * a little give (it trails and leans into the move), changes to the picture under the mouse, and goes when the button is let go. Pictures opt in with
 * `data-zoom="<url>"` (and `data-zoom-fb="<smaller url>"` for when the large one cannot be shown).
 */
export function attachZoom(root: HTMLElement): () => void {
	const doc = root.ownerDocument;
	const win = doc.defaultView!;
	let held = false;
	let shown = false;
	let src = '';
	let el: HTMLDivElement | null = null;
	let img: HTMLImageElement | null = null;
	let raf = 0;
	let px = 0;
	let py = 0;
	let x = 0;
	let y = 0;
	let tx = 0;
	let ty = 0;

	const ensure = () => {
		if (el) return;
		el = doc.createElement('div');
		el.className = 'gst-zoom';
		img = doc.createElement('img');
		img.draggable = false;
		img.onload = () => {
			place();
			kick();
		};
		el.appendChild(img);
		doc.body.appendChild(el);
	};
	const place = () => {
		if (!el) return;
		const w = el.offsetWidth;
		const h = el.offsetHeight;
		let left = px + 36;
		if (left + w > win.innerWidth - 12) left = px - 36 - w;
		tx = Math.max(12, left);
		ty = Math.max(12, Math.min(win.innerHeight - h - 12, py - h / 2));
	};
	const tick = () => {
		raf = 0;
		if (!el || !shown) return;
		place();
		const vx = tx - x;
		x += vx * 0.2;
		y += (ty - y) * 0.2;
		const lean = Math.max(-6, Math.min(6, vx * 0.1));
		el.style.transform = `translate(${x}px, ${y}px) rotate(${lean}deg)`;
		if (Math.abs(tx - x) > 0.3 || Math.abs(ty - y) > 0.3 || Math.abs(lean) > 0.2) raf = win.requestAnimationFrame(tick);
	};
	const kick = () => {
		if (!raf) raf = win.requestAnimationFrame(tick);
	};
	const hide = () => {
		shown = false;
		el?.classList.remove('on');
	};
	const update = (target: EventTarget | null) => {
		const t = (target as Element | null)?.closest?.<HTMLElement>('[data-zoom]');
		if (!t || !t.dataset.zoom) return hide();
		ensure();
		const url = t.dataset.zoom;
		const fb = t.dataset.zoomFb;
		if (url !== src) {
			src = url;
			img!.onerror = () => {
				if (fb && img!.src !== fb) img!.src = fb;
			};
			img!.src = url;
		}
		if (!shown) {
			shown = true;
			place();
			x = tx;
			y = ty;
			el!.style.transform = `translate(${x}px, ${y}px)`;
			el!.classList.add('on');
		}
		kick();
	};

	const down = (e: PointerEvent) => {
		if (e.button !== 2 || !root.contains(e.target as Node)) return;
		held = true;
		px = e.clientX;
		py = e.clientY;
		update(e.target);
	};
	const move = (e: PointerEvent) => {
		if (!held) return;
		px = e.clientX;
		py = e.clientY;
		if (e.buttons & 2) update(e.target);
		else stop();
		kick();
	};
	const stop = () => {
		held = false;
		hide();
	};
	const up = (e: PointerEvent) => {
		if (e.button === 2) stop();
	};
	const menu = (e: Event) => {
		if (root.contains(e.target as Node)) e.preventDefault(); // no context menu over the art studio: the button is for this
	};
	doc.addEventListener('pointerdown', down, true);
	doc.addEventListener('pointermove', move, true);
	doc.addEventListener('pointerup', up, true);
	doc.addEventListener('pointercancel', stop, true);
	doc.addEventListener('contextmenu', menu, true);
	win.addEventListener('blur', stop);
	return () => {
		doc.removeEventListener('pointerdown', down, true);
		doc.removeEventListener('pointermove', move, true);
		doc.removeEventListener('pointerup', up, true);
		doc.removeEventListener('pointercancel', stop, true);
		doc.removeEventListener('contextmenu', menu, true);
		win.removeEventListener('blur', stop);
		win.cancelAnimationFrame(raf);
		el?.remove();
	};
}
