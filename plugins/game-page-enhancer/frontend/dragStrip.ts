import { useEffect, type RefObject } from 'react';

/**
 * A row of pictures without a scroll bar: it moves with the wheel, the arrow keys and by dragging it with the mouse (with a little run-out after a flick).
 * Every listener sits on the row itself: the plugin runs in another window than the one Steam shows, so a listener on `window` never hears the mouse.
 */
export function dragStrip(el: HTMLElement): () => void {
	const view = el.ownerDocument.defaultView!;
	let id = -1;
	let x0 = 0;
	let left0 = 0;
	let moved = false;
	let v = 0;
	let lastX = 0;
	let lastT = 0;
	let raf = 0;
	const stop = () => (view.cancelAnimationFrame(raf), (raf = 0));
	const down = (e: PointerEvent) => {
		if (e.button !== 0 || e.pointerType === 'touch') return;
		stop();
		id = e.pointerId;
		x0 = lastX = e.clientX;
		lastT = e.timeStamp;
		left0 = el.scrollLeft;
		moved = false;
		v = 0;
	};
	const move = (e: PointerEvent) => {
		if (e.pointerId !== id) return;
		if (!(e.buttons & 1)) return up(e);
		if (!moved) {
			if (Math.abs(e.clientX - x0) < 5) return; // still a click
			moved = true;
			el.classList.add('dragging');
			try {
				el.setPointerCapture(id); // the drag goes on when the pointer leaves the row
			} catch {
				/* the pointer is already gone */
			}
		}
		el.scrollLeft = left0 - (e.clientX - x0);
		const dt = e.timeStamp - lastT;
		if (dt > 0) v = 0.6 * ((lastX - e.clientX) / dt) + 0.4 * v;
		lastX = e.clientX;
		lastT = e.timeStamp;
	};
	const up = (e: PointerEvent) => {
		if (e.pointerId !== id) return;
		id = -1;
		el.classList.remove('dragging');
		if (!moved) return;
		view.setTimeout(() => (moved = false), 0); // the click that ends a drag comes right after this; later ones are real
		if (e.timeStamp - lastT > 60 || view.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		let t = view.performance.now();
		const run = (now: number) => {
			const dt = Math.min(40, now - t);
			t = now;
			el.scrollLeft += v * dt;
			v *= Math.exp(-dt / 180);
			raf = Math.abs(v) > 0.03 ? view.requestAnimationFrame(run) : 0;
		};
		raf = view.requestAnimationFrame(run);
	};
	const click = (e: MouseEvent) => {
		if (!moved) return;
		moved = false;
		e.stopPropagation();
		e.preventDefault();
	};
	const wheel = (e: WheelEvent) => {
		if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth <= el.clientWidth) return;
		stop();
		el.scrollLeft += e.deltaY;
		e.preventDefault();
	};
	const key = (e: KeyboardEvent) => {
		if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
		stop();
		el.scrollLeft += (e.key === 'ArrowRight' ? 1 : -1) * 160;
		e.preventDefault();
	};
	el.addEventListener('pointerdown', down);
	el.addEventListener('pointermove', move);
	el.addEventListener('pointerup', up);
	el.addEventListener('pointercancel', up);
	el.addEventListener('click', click, true);
	el.addEventListener('wheel', wheel, { passive: false });
	el.addEventListener('keydown', key);
	return () => {
		stop();
		el.removeEventListener('pointerdown', down);
		el.removeEventListener('pointermove', move);
		el.removeEventListener('pointerup', up);
		el.removeEventListener('pointercancel', up);
		el.removeEventListener('click', click, true);
		el.removeEventListener('wheel', wheel);
		el.removeEventListener('keydown', key);
	};
}

/** `on`: whether the row is drawn now (a row that appears later is picked up then). */
export function useDragStrip(ref: RefObject<HTMLElement | null>, on = true): void {
	useEffect(() => (ref.current ? dragStrip(ref.current) : undefined), [on]); // eslint-disable-line react-hooks/exhaustive-deps
}
