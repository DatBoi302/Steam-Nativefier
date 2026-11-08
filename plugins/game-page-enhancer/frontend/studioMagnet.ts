/**
 * The magnetic card: a large copy of a picture that hangs at a FIXED place (the middle of the art studio window, the game list not counted, so it never
 * sits near an edge and always appears the same way) and leans away from the mouse like a trading card: the side the pointer is on sinks, a light
 * follows the pointer, the shadow moves the other way. Charm: a click pushes the card in at that point and sends a ripple from it (it springs back with
 * a little overshoot), a double click turns it over (the back says what the picture is).
 *
 * Opened from the small expand icon on a picture (`ZoomBtn`): a quick click keeps it open until it is closed (the floating x beside it, Esc, any click
 * outside it, another game picked in the library, leaving the studio); holding the icon keeps it open only while the button is down.
 * The tilt is a small spring simulation, not a CSS transition, so it can overshoot and settle.
 */

export type MagnetOpts = { src: string; fb?: string; info?: string[]; from: DOMRect; root: HTMLElement; /** the picture can be saved: the card shows a bookmark under its x */ save?: { on: boolean; toggle: () => void } };

const MAX_TILT = 15; // degrees
const HOLD_MS = 320; // a press on the icon longer than this is "hold": the card closes when the button is let go

class Magnet {
	doc: Document;
	win: Window;
	stage: DOMRect;
	scrim: HTMLDivElement;
	wrap: HTMLDivElement;
	card: HTMLDivElement;
	img: HTMLImageElement;
	xbtn: HTMLButtonElement;
	svbtn: HTMLButtonElement | null = null;
	pinned = false;
	closed = false;
	w = 0;
	h = 0;
	left = 0;
	top = 0;
	// spring state
	rx = 0;
	ry = 0;
	flip = 0;
	sc = 0.96;
	vrx = 0;
	vry = 0;
	vflip = 0;
	vsc = 0;
	tgt = { rx: 0, ry: 0, flip: 0, sc: 1 };
	pointer = { x: 0, y: 0, in: false };
	pressed = false;
	raf = 0;
	last = 0;
	off: Array<() => void> = [];
	reduce: boolean;

	constructor(readonly o: MagnetOpts) {
		this.doc = o.root.ownerDocument;
		this.win = this.doc.defaultView!;
		this.stage = o.root.getBoundingClientRect();
		this.reduce = !!this.win.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
		const d = this.doc;
		this.scrim = d.createElement('div');
		this.scrim.className = 'gst-mscrim';
		this.wrap = d.createElement('div');
		this.wrap.className = 'gst-mag';
		this.card = d.createElement('div');
		this.card.className = 'gst-mag-card';
		const front = d.createElement('div');
		front.className = 'gst-mag-face front';
		this.img = d.createElement('img');
		this.img.draggable = false;
		this.img.alt = '';
		const glare = d.createElement('div');
		glare.className = 'gst-mag-glare';
		front.append(this.img, glare);
		const back = d.createElement('div');
		back.className = 'gst-mag-face back';
		const inner = d.createElement('div');
		inner.className = 'gst-mag-info';
		for (const [i, line] of (o.info?.length ? o.info : ['Double-click to turn it back']).entries()) {
			const p = d.createElement(i === 0 ? 'b' : 'span');
			p.textContent = line;
			inner.appendChild(p);
		}
		back.appendChild(inner);
		this.card.append(front, back);
		this.wrap.appendChild(this.card);
		this.xbtn = d.createElement('button');
		this.xbtn.type = 'button';
		this.xbtn.className = 'gst-mag-x';
		this.xbtn.setAttribute('aria-label', 'Close the preview');
		this.xbtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
		this.xbtn.addEventListener('click', () => this.close());
		d.body.append(this.scrim, this.wrap, this.xbtn);
		if (o.save) {
			const sv = d.createElement('button');
			sv.type = 'button';
			sv.className = 'gst-mag-x gst-mag-sv' + (o.save.on ? ' sv-on' : '');
			sv.setAttribute('aria-label', 'Save for later');
			sv.title = 'Save for later';
			sv.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.5h10a1 1 0 0 1 1 1V21l-6-4.2L6 21V4.5a1 1 0 0 1 1-1z"/></svg>';
			sv.addEventListener('click', () => {
				o.save!.toggle();
				sv.classList.toggle('sv-on');
			});
			d.body.appendChild(sv);
			this.svbtn = sv;
		}
		this.size(o.from.width / Math.max(1, o.from.height));
		this.img.onload = () => {
			if (this.img.naturalWidth) {
				this.size(this.img.naturalWidth / this.img.naturalHeight);
				this.layout();
			}
		};
		this.img.onerror = () => {
			if (o.fb && this.img.src !== o.fb) this.img.src = o.fb;
		};
		this.img.src = o.src;
		this.layout();
		this.spawn();
		this.listen();
		this.kick();
	}

	/** Final size: as large as the middle of the window allows, never touching its edges. */
	size(aspect: number) {
		const s = this.stage;
		const h = Math.min(s.height * 0.86, (s.width * 0.6) / aspect);
		this.h = h;
		this.w = h * aspect;
		this.left = s.left + (s.width - this.w) / 2;
		this.top = s.top + (s.height - this.h) / 2;
	}
	layout() {
		const st = this.wrap.style;
		st.left = `${this.left}px`;
		st.top = `${this.top}px`;
		st.width = `${this.w}px`;
		st.height = `${this.h}px`;
		const x = this.xbtn.style;
		const room = this.stage.right - (this.left + this.w);
		x.left = `${Math.min(this.left + this.w + Math.min(16, Math.max(6, room / 2 - 17)), this.stage.right - 40)}px`;
		x.top = `${Math.max(this.stage.top + 8, this.top)}px`;
		if (this.svbtn) {
			this.svbtn.style.left = x.left;
			this.svbtn.style.top = `${Math.max(this.stage.top + 8, this.top) + 44}px`;
		}
		const sc = this.scrim.style;
		sc.left = `${this.stage.left}px`;
		sc.top = `${this.stage.top}px`;
		sc.width = `${this.stage.width}px`;
		sc.height = `${this.stage.height}px`;
	}

	/** Grows out of the picture it was opened from into the fixed place. */
	spawn() {
		const f = this.o.from;
		requestAnimationFrame(() => this.scrim.classList.add('on'));
		if (this.reduce || typeof this.wrap.animate !== 'function') return;
		const dx = f.left + f.width / 2 - (this.left + this.w / 2);
		const dy = f.top + f.height / 2 - (this.top + this.h / 2);
		this.wrap.animate(
			[
				{ transform: `translate(${dx}px, ${dy}px) scale(${f.width / this.w}, ${f.height / this.h})`, opacity: 0.2 },
				{ opacity: 1, offset: 0.25 },
				{ transform: 'none', opacity: 1 },
			],
			{ duration: 560, easing: 'cubic-bezier(.2,.9,.22,1)' },
		);
	}

	pin() {
		if (this.closed) return;
		this.pinned = true;
		this.xbtn.classList.add('on');
		this.svbtn?.classList.add('on');
	}

	listen() {
		const d = this.doc;
		const on = (t: EventTarget, ev: string, fn: (e: any) => void, cap = false) => {
			t.addEventListener(ev, fn, cap);
			this.off.push(() => t.removeEventListener(ev, fn, cap));
		};
		on(d, 'pointermove', (e: PointerEvent) => {
			this.pointer = { x: e.clientX, y: e.clientY, in: true };
			this.aim();
			this.kick();
		}, true);
		on(this.card, 'pointerdown', (e: PointerEvent) => {
			if (e.button !== 0) return;
			this.pressed = true;
			this.pointer = { x: e.clientX, y: e.clientY, in: true };
			this.aim();
			this.ripple(e.clientX, e.clientY);
			this.kick();
		});
		const release = () => {
			if (!this.pressed) return;
			this.pressed = false;
			// the corner that was pushed in springs back past flat
			this.vrx += -this.rx * 0.5;
			this.vry += -this.ry * 0.5;
			this.vsc += 0.012;
			this.aim();
			this.kick();
		};
		on(d, 'pointerup', release, true);
		on(d, 'pointercancel', release, true);
		on(this.card, 'dblclick', () => {
			this.tgt.flip = this.tgt.flip === 0 ? 180 : 0;
			this.vflip += this.tgt.flip ? 14 : -14;
			this.kick();
		});
		// clicks outside close it (once it is pinned); inside the studio such a click only closes, it does not also select something under it
		let swallow = false;
		on(d, 'pointerdown', (e: PointerEvent) => {
			if (!this.pinned || this.closed) return;
			const t = e.target as Element | null;
			if (t && (this.wrap.contains(t) || this.xbtn.contains(t) || this.svbtn?.contains(t) || t.closest?.('.gst-zb'))) return;
			if (t && this.o.root.contains(t)) {
				swallow = true;
				e.stopPropagation();
				e.preventDefault();
			}
			this.close();
		}, true);
		for (const ev of ['pointerup', 'click', 'mouseup', 'mousedown']) {
			on(d, ev, (e: Event) => {
				if (!swallow) return;
				e.stopPropagation();
				if (ev === 'click') swallow = false;
			}, true);
		}
		on(d, 'keydown', (e: KeyboardEvent) => {
			if (e.key !== 'Escape') return;
			e.stopPropagation();
			e.preventDefault();
			this.close();
		}, true);
		on(this.win, 'blur', () => !this.pinned && this.close());
		on(this.win, 'resize', () => this.close(true));
		// another game picked in the library list (the studio follows it): this one is no longer what is being looked at
		on(window, 'gpe-studio-follow', () => this.close());
	}

	/** Where the springs want to be for the pointer's place over the card. */
	aim() {
		const cx = this.left + this.w / 2;
		const cy = this.top + this.h / 2;
		const nx = (this.pointer.x - cx) / (this.w / 2);
		const ny = (this.pointer.y - cy) / (this.h / 2);
		// distance (px) of the pointer outside the card: on it the full tilt, fading out over the next 28 px, beyond that the card rests
		const dx = Math.max(0, this.left - this.pointer.x, this.pointer.x - (this.left + this.w));
		const dy = Math.max(0, this.top - this.pointer.y, this.pointer.y - (this.top + this.h));
		const k = this.reduce ? 0 : Math.max(0, 1 - Math.hypot(dx, dy) / 28);
		const push = this.pressed ? 1.7 : 1;
		this.tgt.rx = -Math.max(-1, Math.min(1, ny)) * MAX_TILT * k * push;
		this.tgt.ry = Math.max(-1, Math.min(1, nx)) * MAX_TILT * k * push;
		this.tgt.sc = this.pressed ? 0.975 : 1;
		const st = this.card.style;
		st.setProperty('--gx', `${50 + Math.max(-1, Math.min(1, nx)) * 55}%`);
		st.setProperty('--gy', `${50 + Math.max(-1, Math.min(1, ny)) * 55}%`);
		st.setProperty('--go', String(k * (this.pressed ? 0.9 : 0.6)));
	}

	ripple(x: number, y: number) {
		const face = this.card.querySelector('.front') as HTMLElement;
		const r = face.getBoundingClientRect();
		const w = Math.round(this.w);
		const h = Math.round(this.h);
		const cv = this.doc.createElement('canvas');
		cv.className = 'gst-rip';
		cv.width = w;
		cv.height = h;
		face.appendChild(cv);
		const g = cv.getContext('2d');
		if (!g) return cv.remove();
		// the click point in the card's own (untilted) coordinates
		const ox = ((x - r.left) / Math.max(1, r.width)) * w;
		const oy = ((y - r.top) / Math.max(1, r.height)) * h;
		const CELL = 11;
		const far = Math.max(Math.hypot(ox, oy), Math.hypot(w - ox, oy), Math.hypot(ox, h - oy), Math.hypot(w - ox, h - oy)) + 60;
		const rings = [{ delay: 0, amp: 1 }, { delay: 130, amp: 0.55 }];
		const T = 1350;
		const t0 = this.win.performance.now(); // the library window's clock: its animation frames use it, not this script's
		const hash = (i: number, j: number) => {
			const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
			return n - Math.floor(n);
		};
		const frame = (now: number) => {
			if (this.closed || !cv.isConnected) return;
			const el = now - t0;
			g.clearRect(0, 0, w, h);
			let alive = false;
			for (const ring of rings) {
				const t = (el - ring.delay) / T;
				if (t <= 0 || t >= 1) {
					if (t <= 0) alive = true;
					continue;
				}
				alive = true;
				const R = (1 - Math.pow(1 - t, 2)) * far; // fast out, slow at the end
				const band = 30 + 40 * t;
				const fade = Math.pow(1 - t, 1.4) * ring.amp;
				const i0 = Math.max(0, Math.floor((ox - R - band) / CELL));
				const i1 = Math.min(Math.floor(w / CELL), Math.ceil((ox + R + band) / CELL));
				const j0 = Math.max(0, Math.floor((oy - R - band) / CELL));
				const j1 = Math.min(Math.floor(h / CELL), Math.ceil((oy + R + band) / CELL));
				for (let i = i0; i <= i1; i++) {
					for (let j = j0; j <= j1; j++) {
						const cx = i * CELL + CELL / 2;
						const cy = j * CELL + CELL / 2;
						const d = Math.abs(Math.hypot(cx - ox, cy - oy) - R);
						if (d > band) continue;
						const hs = hash(i, j);
						if (hs < 0.16) continue; // a few blocks drop out: it reads as pixels, not as a smooth ring
						const a = Math.min(1, Math.pow(1 - d / band, 1.3) * fade * (0.8 + hs * 0.6) * 1.35);
						if (a < 0.05) continue;
						const size = CELL - 2 - (hs > 0.8 ? 3 : 0); // some blocks are a little smaller
						g.fillStyle = hs > 0.9 ? `rgba(160,230,255,${a.toFixed(3)})` : `rgba(255,255,255,${a.toFixed(3)})`;
						g.fillRect(i * CELL + (CELL - size) / 2, j * CELL + (CELL - size) / 2, size, size);
					}
				}
			}
			if (alive) this.win.requestAnimationFrame(frame);
			else cv.remove();
		};
		this.win.requestAnimationFrame(frame);
	}

	kick() {
		if (!this.raf && !this.closed) {
			this.last = 0;
			this.raf = this.win.requestAnimationFrame((t) => this.tick(t));
		}
	}
	tick(t: number) {
		this.raf = 0;
		if (this.closed) return;
		const dt = this.last ? Math.min(2.5, (t - this.last) / 16.7) : 1;
		this.last = t;
		const spring = (x: number, v: number, to: number, k: number, damp: number): [number, number] => {
			v += (to - x) * k * dt;
			v *= Math.pow(damp, dt);
			return [x + v * dt, v];
		};
		[this.rx, this.vrx] = spring(this.rx, this.vrx, this.tgt.rx, 0.1, 0.82);
		[this.ry, this.vry] = spring(this.ry, this.vry, this.tgt.ry, 0.1, 0.82);
		[this.flip, this.vflip] = spring(this.flip, this.vflip, this.tgt.flip, 0.07, 0.8);
		[this.sc, this.vsc] = spring(this.sc, this.vsc, this.tgt.sc, 0.12, 0.78);
		const c = this.card.style;
		c.transform = `perspective(1300px) rotateX(${this.rx.toFixed(2)}deg) rotateY(${(this.ry + this.flip).toFixed(2)}deg) scale(${this.sc.toFixed(4)})`;
		this.wrap.style.setProperty('--sx', `${(-this.ry * 1.6).toFixed(1)}px`);
		this.wrap.style.setProperty('--sy', `${(26 + this.rx * 1.4).toFixed(1)}px`);
		// the picture is shown whole: it used to be nudged and zoomed 4 % for depth, which cut the detail off at the edges
		const still = [this.rx - this.tgt.rx, this.ry - this.tgt.ry, this.flip - this.tgt.flip, this.sc - this.tgt.sc].every((n) => Math.abs(n) < 0.02) && [this.vrx, this.vry, this.vflip, this.vsc].every((n) => Math.abs(n) < 0.01);
		if (!still) this.raf = this.win.requestAnimationFrame((tt) => this.tick(tt));
	}

	close(instant = false) {
		if (this.closed) return;
		this.closed = true;
		this.win.cancelAnimationFrame(this.raf);
		this.off.forEach((f) => f());
		this.off = [];
		if (cur === this) cur = null;
		this.scrim.classList.remove('on');
		this.xbtn.classList.remove('on');
		this.svbtn?.classList.remove('on');
		const done = () => {
			this.scrim.remove();
			this.wrap.remove();
			this.xbtn.remove();
			this.svbtn?.remove();
		};
		const f = this.o.from;
		if (instant || this.reduce || typeof this.wrap.animate !== 'function') return done();
		const dx = f.left + f.width / 2 - (this.left + this.w / 2);
		const dy = f.top + f.height / 2 - (this.top + this.h / 2);
		const a = this.wrap.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${dx}px, ${dy}px) scale(${f.width / this.w}, ${f.height / this.h})`, opacity: 0 }], { duration: 260, easing: 'cubic-bezier(.5,0,.8,.4)', fill: 'forwards' });
		a.onfinish = done;
		setTimeout(done, 400);
	}
}

let cur: Magnet | null = null;

export const magnetOpen = (): boolean => !!cur;
export const magnetSrc = (): string | null => cur?.o.src ?? null;
export function closeMagnet(instant = false) {
	cur?.close(instant);
}
/** Opens the card (not pinned yet: `releaseMagnet` decides between "stay" and "only while held"). */
export function openMagnet(o: MagnetOpts) {
	cur?.close(true);
	cur = new Magnet(o);
}
/** The button of the icon was let go after `heldMs`: a quick click keeps the card open, a long hold closes it. */
export function releaseMagnet(heldMs: number) {
	if (!cur) return;
	if (heldMs > HOLD_MS) cur.close();
	else cur.pin();
}
export function pinMagnet() {
	cur?.pin();
}
