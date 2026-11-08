/**
 * The Stylizer window's big gestures, imperative on purpose (the same pattern as studioMagnet.ts): a fan stack on the Look tab flies its cards into the
 * workspace where they become the buttons (`openFly`), and the "All styles" stack opens a coverflow of every family (`openCar`). Plus one small popover
 * beside the settings column (`popShow` / `popHide`). Ported from the approved mock-up (Docs/mockups/stylizer-v2-b2.html); the timings, springs and
 * keyboard handling are the mock-up's. All positions are measured against the overlay host (`.gv2-ov`, which fills the window) in real pixels.
 */

export type FlyItem = { id: string; label: string; desc?: string; img?: string | null; any?: string[] };
export type FlySpec = {
	host: HTMLElement;
	/** The workspace (middle of the window) the cards fly into. */
	area: HTMLElement;
	/** The fan stack that was clicked (its cards are where the flight starts and ends). */
	stk: HTMLElement;
	title: string;
	sub: string;
	items: FlyItem[];
	cur: string | null;
	/** Rows of item indexes, in display order. Or `flow`: the cards in order, laid out in however many rows give them the most room. */
	rows: number[][];
	flow?: number[];
	/** "Any of these" is a button under the cards, not a card. */
	any?: { label: string; sub: string; on: boolean; onPick: () => void };
	/** Height of the caption under each card. */
	lab: number;
	/** Item ids in the order the stack shows them (front card first): each card starts from its own place in the stack. */
	stackOrder?: string[];
	onPick: (id: string) => void;
};
export type CarItem = { id: string; label: string; sub: string; g: string | null; img?: string | null; any?: string[] };
export type CarSpec = {
	/** "Any style" is a button under the coverflow, not a card in it. */
	any?: { label: string; sub: string; on: boolean };
	host: HTMLElement;
	area: HTMLElement;
	stk: HTMLElement;
	items: CarItem[];
	groups: Array<{ id: string; label: string }>;
	cur: number;
	title: string;
	sub: string;
	onPick: (id: string, g: string | null) => void;
	onAny?: () => void;
};

/** The plugin runs in SharedJSContext but the window is drawn (and keys / clicks / frames happen) in the LIBRARY window: every listener, clock and frame request goes through it. */
let WIN: Window = window;
let DOC: Document = document;
const useRealm = (host: HTMLElement) => {
	DOC = host.ownerDocument;
	WIN = DOC.defaultView ?? window;
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const el = (h: string): HTMLElement => {
	const t = DOC.createElement('template');
	t.innerHTML = h.trim();
	return t.content.firstChild as HTMLElement;
};
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeBack = (t: number) => {
	const c1 = 1.4;
	const c3 = c1 + 1;
	return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
const reducedMotion = () => !!WIN.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const X_ICON = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const CHEV_L = '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>';
const CHEV_R = '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>';

/** The centre of a node and its (untransformed) width, relative to the host. */
function relRect(node: HTMLElement, host: HTMLElement) {
	const a = node.getBoundingClientRect();
	const w = host.getBoundingClientRect();
	return { cx: a.left + a.width / 2 - w.left, cy: a.top + a.height / 2 - w.top, w: node.offsetWidth || a.width };
}
const areaRect = (area: HTMLElement, host: HTMLElement) => {
	const a = area.getBoundingClientRect();
	const w = host.getBoundingClientRect();
	return { l: a.left - w.left, t: a.top - w.top, w: a.width, h: a.height };
};

// ---------------------------------------------------------------------------------------------------------------------------------
// the fly-out
// ---------------------------------------------------------------------------------------------------------------------------------

type FlyCard = { it: FlyItem; e: HTMLElement; inn: HTMLElement; lab: HTMLElement; cx: number; cy: number; from: { cx: number; cy: number; w: number; rot: number }; st: { rx: number; ry: number; sc: number; vrx: number; vry: number; vsc: number; t: { rx: number; ry: number; sc: number } } };
type Fly = {
	spec: FlySpec;
	scrim: HTMLElement;
	head: HTMLElement;
	xb: HTMLElement;
	wrap: HTMLElement;
	cards: FlyCard[];
	cw: number;
	lock: boolean;
	kf: number;
	order: number[];
	raf: number;
	closing?: boolean;
	onKey?: (e: KeyboardEvent) => void;
	onDown?: (e: PointerEvent) => void;
	timers: ReturnType<typeof setTimeout>[];
};
let FLY: Fly | null = null;
let CAR: Car | null = null;

export const flyActive = (): boolean => !!(FLY || CAR);

export function openFly(spec: FlySpec): void {
	if (FLY || CAR) return;
	const { host, stk } = spec;
	useRealm(host);
	const reduced = reducedMotion();
	const M = areaRect(spec.area, host);
	const scrim = el('<div class="fo-scrim"></div>');
	Object.assign(scrim.style, { left: M.l + 'px', top: M.t + 'px', width: M.w + 'px', height: M.h + 'px' });
	const head = el(`<div class="fo-head"><b>${esc(spec.title)}</b><span>${esc(spec.sub)}</span></div>`);
	Object.assign(head.style, { left: M.l + 'px', top: M.t + 22 + 'px', width: M.w + 'px' });
	const xb = el(`<button class="fo-x" aria-label="Close">${X_ICON}</button>`);
	Object.assign(xb.style, { left: M.l + M.w - 50 + 'px', top: M.t + 14 + 'px' });
	const wrap = el('<div class="fo-wrap"></div>');
	host.append(scrim, head, xb, wrap);

	// sizes: as big as the workspace allows (cards 2:3, a caption under each, rows centred); the layout with the biggest cards wins
	const gx = 26;
	const gy = 16;
	const anyH = spec.any ? 74 : 0;
	const top0 = M.t + 98;
	const availH = M.h - 98 - 26 - anyH;
	const fit = (rows: number, cols: number) => Math.min(250, ((availH - (rows - 1) * gy) / rows - spec.lab) / 1.5, (M.w - 70 - (cols - 1) * gx) / cols);
	let rowsSpec = spec.rows;
	if (spec.flow) {
		let best = { c: 0, v: -1 };
		for (let c = 1; c <= spec.flow.length; c++) {
			const v = fit(Math.ceil(spec.flow.length / c), c);
			if (v > best.v + 0.5) best = { c, v }; // fewer columns win a tie: the rows come out fuller
		}
		rowsSpec = [];
		for (let i = 0; i < spec.flow.length; i += best.c) rowsSpec.push(spec.flow.slice(i, i + best.c));
	}
	const R = rowsSpec.length;
	const maxCols = Math.max(...rowsSpec.map((r) => r.length));
	const cw = Math.max(60, Math.floor(fit(R, maxCols)));
	const ch = cw * 1.5;
	const rowH = ch + spec.lab;
	const totalH = R * rowH + (R - 1) * gy;
	const y0 = top0 + Math.max(0, (availH - totalH) / 2);
	const pos: Array<{ left: number; top: number }> = [];
	rowsSpec.forEach((row, r) => {
		const rowW = row.length * cw + (row.length - 1) * gx;
		row.forEach((idx, c) => {
			pos[idx] = { left: M.l + (M.w - rowW) / 2 + c * (cw + gx), top: y0 + r * (rowH + gy) };
		});
	});

	const cards: FlyCard[] = [];
	const shown: number[] = [];
	spec.items.forEach((it, i) => {
		if (!pos[i]) return; // an item with no place (the "any" one, which is a button) is not a card
		shown.push(i);
		const { left, top } = pos[i];
		const face = it.any
			? `<div class="anyfan">${it.any.map((src, j) => `<img src="${esc(src)}" style="transform:translateX(${(j - 1) * 34}%) rotate(${(j - 1) * 10}deg);z-index:${j === 1 ? 2 : 1}" alt="">`).join('')}<i>pick for me</i></div>`
			: `<img src="${esc(it.img ?? '')}" alt="">`;
		const e = el(
			`<div class="fo ${spec.cur === it.id ? 'cur' : ''}" data-id="${esc(it.id)}" style="left:${left}px;top:${top}px;width:${cw}px;height:${ch}px"><div class="fo-in"><div class="fo-face">${face}<div class="fo-glare"></div>${spec.cur === it.id ? '<span class="tag">CURRENT</span>' : ''}</div></div><div class="fo-lab"><b>${esc(it.label)}</b>${it.desc ? `<span>${esc(it.desc)}</span>` : ''}</div></div>`,
		);
		wrap.append(e);
		cards[i] = { it, e, inn: e.querySelector('.fo-in') as HTMLElement, lab: e.querySelector('.fo-lab') as HTMLElement, cx: left + cw / 2, cy: top + ch / 2, from: { cx: 0, cy: 0, w: 0, rot: 0 }, st: { rx: 0, ry: 0, sc: 1, vrx: 0, vry: 0, vsc: 0, t: { rx: 0, ry: 0, sc: 1 } } };
	});

	// where each card starts: its own place in the resting stack (Wear / Busy), else the front card of the stack it was opened from
	const stkCards = Array.from(stk.querySelectorAll<HTMLElement>('.c'));
	cards.forEach((c) => {
		let node = stkCards[0];
		let rot = 0;
		if (spec.stackOrder) {
			const d = Math.max(0, spec.stackOrder.indexOf(c.it.id));
			node = stkCards[d] || stkCards[0];
			const n = Math.ceil(d / 2);
			const s = d % 2 ? -1 : 1;
			rot = d ? s * n * 6 : 0;
		}
		c.from = { ...relRect(node, host), rot };
	});

	const F: Fly = { spec, scrim, head, xb, wrap, cards, cw, lock: true, kf: -1, order: rowsSpec.flat(), raf: 0, timers: [] };
	FLY = F;
	if (spec.any) {
		const a = spec.any;
		const b = el(`<button type="button" class="fo-any ${a.on ? 'cur' : ''}"><b>${esc(a.label)}</b><span>${esc(a.sub)}</span></button>`);
		Object.assign(b.style, { left: M.l + M.w / 2 + 'px', top: M.t + M.h - 26 - 56 + 'px' });
		b.addEventListener('click', () => {
			if (F.lock) return;
			F.lock = true;
			const stk = spec.stk;
			spec.any!.onPick();
			closeFly();
			landed(stk);
		});
		F.timers.push(setTimeout(() => b.classList.add('on'), 420 + F.order.length * 60));
		wrap.append(b);
	}
	WIN.requestAnimationFrame(() => {
		scrim.classList.add('on');
		head.classList.add('on');
		xb.classList.add('on');
	});
	const stagger = (i: number) => F.order.indexOf(i) * 60;
	cards.forEach((c, i) => {
		const f = c.from;
		const s = f.w / cw;
		const dx = f.cx - c.cx;
		const dy = f.cy - c.cy;
		if (reduced || !c.e.animate) {
			c.lab.classList.add('on');
			return;
		}
		c.e.animate(
			[
				{ transform: `translate(${dx}px,${dy}px) scale(${s}) rotate(${f.rot}deg)`, opacity: 0 },
				{ transform: `translate(${dx * 0.45}px,${dy * 0.45 - 46}px) scale(${s + (1 - s) * 0.5}) rotate(${f.rot * 0.4}deg)`, opacity: 1, offset: 0.42 },
				{ transform: 'none', opacity: 1 },
			],
			{ duration: 700, delay: stagger(i), easing: 'cubic-bezier(.3,.8,.3,1.12)', fill: 'backwards' },
		);
		F.timers.push(setTimeout(() => c.lab.classList.add('on'), 560 + stagger(i)));
	});
	F.timers.push(
		setTimeout(() => {
			if (FLY === F) F.lock = false;
		}, 700 + cards.length * 60),
	);
	wireFly(F);
}

function wireFly(F: Fly) {
	const loop = () => {
		let again = false;
		for (const c of F.cards) {
			const s = c.st;
			const t = s.t;
			const sp = (x: number, v: number, to: number, k: number, dm: number): [number, number] => {
				v += (to - x) * k;
				v *= dm;
				return [x + v, v];
			};
			[s.rx, s.vrx] = sp(s.rx, s.vrx, t.rx, 0.1, 0.82);
			[s.ry, s.vry] = sp(s.ry, s.vry, t.ry, 0.1, 0.82);
			[s.sc, s.vsc] = sp(s.sc, s.vsc, t.sc, 0.12, 0.78);
			c.inn.style.transform = `perspective(1000px) rotateX(${s.rx.toFixed(2)}deg) rotateY(${s.ry.toFixed(2)}deg) scale(${s.sc.toFixed(4)})`;
			c.inn.style.setProperty('--sx', (-s.ry * 1.4).toFixed(1) + 'px');
			c.inn.style.setProperty('--sy', (14 + s.rx * 1.2).toFixed(1) + 'px');
			if (Math.abs(s.rx - t.rx) > 0.02 || Math.abs(s.ry - t.ry) > 0.02 || Math.abs(s.sc - t.sc) > 0.0005 || Math.abs(s.vrx) > 0.01 || Math.abs(s.vry) > 0.01 || Math.abs(s.vsc) > 0.0005) again = true;
		}
		F.raf = again ? WIN.requestAnimationFrame(loop) : 0;
	};
	const kick = () => {
		if (!F.raf) F.raf = WIN.requestAnimationFrame(loop);
	};
	const relax = (c: FlyCard) => {
		const t = c.st.t;
		t.rx = t.ry = 0;
		t.sc = 1;
		c.inn.style.setProperty('--go', '0');
		kick();
	};
	const clearKf = () => {
		F.cards.forEach((c) => {
			c.e.classList.remove('kf');
			relax(c);
		});
		F.wrap.classList.remove('kb');
		F.kf = -1;
	};
	const setKf = (n: number) => {
		clearKf();
		F.kf = n;
		const c = F.cards[F.order[n]];
		c.e.classList.add('kf');
		F.wrap.classList.add('kb');
		c.st.t.sc = 1.07;
		c.inn.style.setProperty('--gx', '35%');
		c.inn.style.setProperty('--gy', '25%');
		c.inn.style.setProperty('--go', '.5');
		kick();
	};
	F.cards.forEach((c, i) => {
		const aim = (e: PointerEvent, down: boolean) => {
			const r = c.inn.getBoundingClientRect();
			const nx = ((e.clientX - r.left) / r.width - 0.5) * 2;
			const ny = ((e.clientY - r.top) / r.height - 0.5) * 2;
			const t = c.st.t;
			t.ry = Math.max(-1, Math.min(1, nx)) * 14;
			t.rx = -Math.max(-1, Math.min(1, ny)) * 14;
			t.sc = down ? 0.97 : 1.07;
			c.inn.style.setProperty('--gx', 50 + nx * 55 + '%');
			c.inn.style.setProperty('--gy', 50 + ny * 55 + '%');
			c.inn.style.setProperty('--go', down ? '.9' : '.6');
			kick();
		};
		c.e.addEventListener('pointermove', (e) => {
			if (F.kf >= 0) clearKf();
			aim(e, e.buttons === 1);
		});
		c.e.addEventListener('pointerdown', (e) => aim(e, true));
		c.e.addEventListener('pointerup', (e) => {
			aim(e, false);
			c.st.vsc += 0.012;
		});
		c.e.addEventListener('pointerleave', () => relax(c));
		c.e.addEventListener('click', () => {
			if (!F.lock) choose(i);
		});
	});
	F.onKey = (e) => {
		if (e.key === 'Escape') {
			e.stopPropagation();
			closeFly();
			return;
		}
		if (F.lock) return;
		if (F.spec.any && (e.key === 'a' || e.key === 'A') && !e.ctrlKey && !e.metaKey && !e.altKey) {
			e.preventDefault();
			e.stopPropagation();
			(F.wrap.querySelector('.fo-any') as HTMLElement | null)?.click();
			return;
		}
		const N = F.order.length;
		if (['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Tab'].includes(e.key)) {
			e.preventDefault();
			e.stopPropagation();
			const back = e.key === 'ArrowLeft' || e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey);
			setKf(F.kf < 0 ? (back ? N - 1 : 0) : (F.kf + (back ? -1 : 1) + N) % N);
		} else if ((e.key === 'Enter' || e.key === ' ') && F.kf >= 0) {
			e.preventDefault();
			e.stopPropagation();
			choose(F.order[F.kf]);
		}
	};
	F.onDown = (e) => {
		if (F.lock) return;
		if (!(e.target as HTMLElement).closest('.fo,.fo-x,.fo-any')) closeFly();
	};
	F.xb.addEventListener('click', () => {
		if (!F.lock) closeFly();
	});
	DOC.addEventListener('pointerdown', F.onDown, true);
	DOC.addEventListener('keydown', F.onKey, true);
}

export function endFly(): void {
	const F = FLY;
	if (!F) return;
	WIN.cancelAnimationFrame(F.raf);
	F.timers.forEach(clearTimeout);
	if (F.onKey) DOC.removeEventListener('keydown', F.onKey, true);
	if (F.onDown) DOC.removeEventListener('pointerdown', F.onDown, true);
	F.scrim.remove();
	F.head.remove();
	F.xb.remove();
	F.wrap.remove();
	FLY = null;
}

export function closeFly(): void {
	const F = FLY;
	if (!F || F.closing) return;
	const reduced = reducedMotion();
	F.closing = true;
	F.lock = true;
	F.scrim.classList.remove('on');
	F.head.classList.remove('on');
	F.xb.classList.remove('on');
	const cw = F.cw;
	const N = F.cards.length;
	F.wrap.querySelector('.fo-any')?.classList.remove('on');
	F.cards.forEach((c, i) => {
		c.lab.classList.remove('on');
		const f = c.from;
		const dx = f.cx - c.cx;
		const dy = f.cy - c.cy;
		const s = f.w / cw;
		if (reduced || !c.e.animate) {
			c.e.style.opacity = '0';
			return;
		}
		c.e.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${dx}px,${dy}px) scale(${s}) rotate(${f.rot}deg)`, opacity: 0 }], { duration: 380, delay: (N - 1 - F.order.indexOf(i)) * 35, easing: 'cubic-bezier(.5,0,.8,.4)', fill: 'forwards' });
	});
	setTimeout(endFly, 420 + N * 35);
}

function choose(i: number) {
	const F = FLY;
	const c = F && F.cards[i];
	if (!F || !c || F.lock) return;
	const reduced = reducedMotion();
	F.lock = true;
	F.closing = true;
	const cw = F.cw;
	const front = F.spec.stk.querySelector<HTMLElement>('.c.front') ?? F.spec.stk;
	const to = relRect(front, F.spec.host);
	const s = to.w / cw;
	F.wrap.querySelector('.fo-any')?.classList.remove('on');
	F.cards.forEach((o, j) => {
		o.lab.classList.remove('on');
		if (j === i || reduced || !o.e.animate) {
			if (reduced && j !== i) o.e.style.opacity = '0';
			return;
		}
		const f = o.from;
		o.e.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${f.cx - o.cx}px,${f.cy - o.cy}px) scale(${f.w / cw}) rotate(${f.rot}deg)`, opacity: 0 }], { duration: 360, delay: j * 30, easing: 'cubic-bezier(.5,0,.8,.4)', fill: 'forwards' });
	});
	c.inn.style.transition = 'transform .3s';
	c.inn.style.transform = 'none';
	c.e.classList.remove('cur', 'kf');
	c.e.style.zIndex = '50';
	c.e.style.opacity = '1';
	c.e.style.filter = 'none';
	F.wrap.classList.remove('kb');
	F.scrim.classList.remove('on');
	F.head.classList.remove('on');
	F.xb.classList.remove('on');
	let done = false;
	const fin = () => {
		if (done || FLY !== F) return;
		done = true;
		const id = c.it.id;
		const stk = F.spec.stk;
		const pick = F.spec.onPick;
		endFly();
		pick(id);
		landed(stk);
	};
	if (reduced || !c.e.animate) return fin();
	const a = c.e.animate([{ transform: 'none' }, { transform: `translate(${to.cx - c.cx}px,${to.cy - c.cy}px) scale(${s}) rotate(0deg)` }], { duration: 520, easing: 'cubic-bezier(.45,0,.2,1)', fill: 'forwards' });
	a.onfinish = fin;
	setTimeout(fin, 900);
}

/** The chosen stack pulses once where the card landed. */
export function landed(stk: HTMLElement | null): void {
	if (!stk) return;
	// the stack may be redrawn by the choice: find it again by its identity next tick
	const key = stk.dataset.k;
	const gid = stk.dataset.g;
	setTimeout(() => {
		const n = stk.isConnected ? stk : (DOC.querySelector(gid ? `.gv2 .stk[data-g="${gid}"]` : `.gv2 .stk[data-k="${key}"]`) as HTMLElement | null);
		if (!n) return;
		n.classList.add('landed');
		setTimeout(() => n.classList.remove('landed'), 900);
	}, 30);
}

// ---------------------------------------------------------------------------------------------------------------------------------
// the coverflow: every family, one card each
// ---------------------------------------------------------------------------------------------------------------------------------

type CarEl = CarItem & { el: HTMLElement; tick: HTMLElement; delay: number; cur: boolean };
type Car = {
	spec: CarSpec;
	bx: number;
	by: number;
	scrim: HTMLElement;
	head: HTMLElement;
	xb: HTMLElement;
	stage: HTMLElement;
	cap: HTMLElement;
	gb: HTMLElement;
	tk: HTMLElement;
	bl: HTMLElement;
	br: HTMLElement;
	any: HTMLElement | null;
	items: CarEl[];
	cw: number;
	pos: number;
	tgt: number;
	v: number;
	t0: number;
	from: { cx: number; cy: number; w: number };
	lock: boolean;
	closing: boolean;
	closeAt: number;
	raf: number;
	drag: { x: number; p: number; moved: boolean; lx: number; lt: number; vx: number } | null;
	wheel: number;
	last?: number;
	cleanup?: () => void;
	timers: ReturnType<typeof setTimeout>[];
};

export function openCar(spec: CarSpec): void {
	if (FLY || CAR) return;
	const { host, stk } = spec;
	useRealm(host);
	const M = areaRect(spec.area, host);
	const from = relRect(stk.querySelector<HTMLElement>('.c.front') ?? stk, host);
	const scrim = el('<div class="fo-scrim"></div>');
	Object.assign(scrim.style, { left: M.l + 'px', top: M.t + 'px', width: M.w + 'px', height: M.h + 'px' });
	const head = el(`<div class="fo-head"><b>${esc(spec.title)}</b><span>${esc(spec.sub)}</span></div>`);
	Object.assign(head.style, { left: M.l + 'px', top: M.t + 22 + 'px', width: M.w + 'px' });
	const xb = el(`<button class="fo-x" aria-label="Close">${X_ICON}</button>`);
	Object.assign(xb.style, { left: M.l + M.w - 50 + 'px', top: M.t + 14 + 'px' });
	const anyRoom = spec.any ? 56 : 0;
	const cw = Math.max(90, Math.min(270, Math.floor((M.h - 330 - anyRoom) / 1.5)));
	const stageTop = M.t + 112;
	const stage = el(`<div class="cf" style="left:${M.l}px;top:${stageTop}px;width:${M.w}px;height:${cw * 1.5}px;--w:${cw}px"></div>`);
	const items: CarEl[] = spec.items.map((it) => {
		const e = el(
			`<div class="cc"><div class="fo-in"><div class="fo-face">${it.any ? `<div class="any">${it.any.map((src, j) => `<img src="${esc(src)}" style="transform:translateX(${(j - 1) * 40}%) rotate(${(j - 1) * 11}deg);z-index:${j === 1 ? 2 : 1}" alt="">`).join('')}<i>ANY STYLE</i></div>` : `<img src="${esc(it.img ?? '')}" alt="" draggable="false">`}<div class="fo-glare"></div></div></div><div class="shade"></div></div>`,
		);
		stage.append(e);
		return { ...it, el: e, tick: null as unknown as HTMLElement, delay: 0, cur: false };
	});
	const cap = el('<div class="cfcap"><b></b><span></span></div>');
	Object.assign(cap.style, { left: M.l + 'px', top: stageTop + cw * 1.5 + 34 + 'px', width: M.w + 'px' });
	const gb = el('<div class="cfgrp"></div>');
	Object.assign(gb.style, { left: M.l + 'px', top: stageTop + cw * 1.5 + 88 + 'px', width: M.w + 'px' });
	const tk = el('<div class="cfticks"></div>');
	Object.assign(tk.style, { left: M.l + 'px', top: stageTop + cw * 1.5 + 126 + 'px', width: M.w + 'px' });
	const anyBtn = spec.any ? el(`<button type="button" class="fo-any cfany ${spec.any.on ? 'cur' : ''}"><b>${esc(spec.any.label)}</b><span>${esc(spec.any.sub)}</span></button>`) : null;
	if (anyBtn) {
		Object.assign(anyBtn.style, { left: M.l + M.w / 2 + 'px', top: stageTop + cw * 1.5 + 166 + 'px' });
		anyBtn.addEventListener('click', () => {
			if (!CAR || CAR.lock || CAR.closing) return;
			const stk = spec.stk;
			spec.onAny?.();
			carClose();
			landed(stk);
		});
	}
	const gIndex = (g: string | null) => spec.groups.findIndex((x) => x.id === g);
	items.forEach((it, i) => {
		const t = el(`<i class="${it.g && gIndex(it.g) % 2 ? 'g1' : ''}"></i>`);
		t.addEventListener('click', () => goto(i));
		tk.append(t);
		it.tick = t;
	});
	spec.groups.forEach(({ id, label }) => {
		const b = el(`<button type="button" data-g="${esc(id)}">${esc(label)}</button>`);
		b.addEventListener('click', () => goto(items.findIndex((x) => x.g === id)));
		gb.append(b);
	});
	const nav = (dir: number) => {
		const b = el(`<button class="cfnav" aria-label="${dir < 0 ? 'Previous' : 'Next'}">${dir < 0 ? CHEV_L : CHEV_R}</button>`);
		Object.assign(b.style, { left: (dir < 0 ? M.l + 26 : M.l + M.w - 64) + 'px', top: stageTop + cw * 0.75 - 19 + 'px' });
		b.addEventListener('click', () => goto(Math.round(C.tgt) + dir));
		return b;
	};
	const bl = nav(-1);
	const br = nav(1);
	host.append(scrim, head, xb, stage, cap, gb, tk, bl, br);
	if (anyBtn) host.append(anyBtn);
	const C: Car = { any: anyBtn, spec, bx: M.l + M.w / 2, by: stageTop + cw * 0.75, scrim, head, xb, stage, cap, gb, tk, bl, br, items, cw, pos: spec.cur, tgt: spec.cur, v: 0, t0: WIN.performance.now(), from, lock: true, closing: false, closeAt: 0, raf: 0, drag: null, wheel: 0, timers: [] };
	CAR = C;
	if (anyBtn) C.timers.push(setTimeout(() => anyBtn.classList.add('on'), 520));
	items.forEach((it, i) => {
		it.delay = Math.abs(i - C.pos) * 22;
		it.cur = i === Math.round(C.pos);
	});
	WIN.requestAnimationFrame(() => {
		scrim.classList.add('on');
		head.classList.add('on');
		xb.classList.add('on');
	});
	C.timers.push(
		setTimeout(() => {
			if (CAR === C) C.lock = false;
		}, 650),
	);
	carWire(C);
	carFrame(C);
}

function goto(i: number) {
	const C = CAR;
	if (!C || C.lock || C.closing) return;
	C.tgt = clamp(i, 0, C.items.length - 1);
	carKick(C);
}
function carKick(C: Car) {
	if (!C.raf) C.raf = WIN.requestAnimationFrame((t) => carFrame(C, t));
}

function carFrame(C: Car, now?: number) {
	if (CAR !== C) return;
	C.raf = 0;
	now = now || WIN.performance.now();
	// spring toward the target
	if (!C.drag) {
		C.v += (C.tgt - C.pos) * 0.11;
		C.v *= 0.76;
		C.pos += C.v;
	}
	let busy = Math.abs(C.tgt - C.pos) > 0.002 || Math.abs(C.v) > 0.002 || !!C.drag;
	const fx = C.from.cx - C.bx;
	const fy = C.from.cy - C.by;
	C.items.forEach((it, i) => {
		let a = clamp((now! - C.t0 - it.delay) / 560, 0, 1);
		if (C.closing) a = clamp(1 - (now! - C.closeAt) / 380, 0, 1);
		if (a < 1) busy = true;
		const ea = easeBack(a);
		const d = i - C.pos;
		const ad = Math.abs(d);
		const sg = Math.sign(d) || 1;
		const x = sg * (Math.min(ad, 1) * C.cw * 0.88 + Math.max(0, ad - 1) * C.cw * 0.3);
		const rot = -sg * Math.min(ad, 1) * 52;
		const s = ad < 1 ? 1.08 - ad * 0.26 : 0.82 - (Math.min(ad, 5) - 1) * 0.085; // the card in front is the biggest, every step away is smaller
		const z = -Math.min(ad, 1) * 90 - Math.max(0, ad - 1) * 18;
		const op = clamp(1 - (ad - 4.2) * 0.6, 0, 1) * clamp(a * 2, 0, 1);
		const sh = clamp(ad * 0.22, 0, 0.7);
		const X = lerp(fx, x, ea);
		const Y = lerp(fy, 0, ea);
		const S2 = lerp(0.22, s, ea);
		it.el.style.transform = `translate3d(${X}px,${Y}px,${z}px) rotateY(${rot * ea}deg) scale(${S2})`;
		it.el.style.opacity = String(op);
		it.el.style.zIndex = String(100 - Math.round(ad * 2));
		it.el.style.pointerEvents = op < 0.1 ? 'none' : 'auto';
		(it.el.querySelector('.shade') as HTMLElement).style.opacity = String(sh);
		const c0 = Math.abs(d) < 0.5;
		if (c0 !== it.cur) {
			it.cur = c0;
			it.el.classList.toggle('c0', c0);
			if (c0) (it.el.querySelector('.fo-in') as HTMLElement).style.transform = '';
		}
	});
	// caption, group chips and ticks follow the nearest card
	const n = clamp(Math.round(C.pos), 0, C.items.length - 1);
	const it = C.items[n];
	if (C.last !== n) {
		C.last = n;
		(C.cap.querySelector('b') as HTMLElement).textContent = it.label;
		(C.cap.querySelector('span') as HTMLElement).textContent = it.sub;
		C.gb.querySelectorAll('button').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.g === it.g));
		C.items.forEach((x, i) => x.tick.classList.toggle('on', i === n));
	}
	if (busy) C.raf = WIN.requestAnimationFrame((t) => carFrame(C, t));
}

function carWire(C: Car) {
	const down = (e: PointerEvent) => {
		if (C.lock || C.closing) return;
		C.drag = { x: e.clientX, p: C.pos, moved: false, lx: e.clientX, lt: WIN.performance.now(), vx: 0 };
		C.stage.classList.add('drag');
	};
	const move = (e: PointerEvent) => {
		const d = C.drag;
		if (!d) return tiltMove(C, e);
		const dx = e.clientX - d.x;
		if (Math.abs(dx) > 5) d.moved = true;
		C.pos = clamp(d.p - dx / (C.cw * 0.55), 0, C.items.length - 1);
		C.v = 0;
		const now = WIN.performance.now();
		d.vx = (e.clientX - d.lx) / Math.max(1, now - d.lt);
		d.lx = e.clientX;
		d.lt = now;
		carKick(C);
	};
	const up = (e: PointerEvent) => {
		const d = C.drag;
		if (!d) return;
		C.drag = null;
		C.stage.classList.remove('drag');
		if (!d.moved) {
			const cc = (e.target as HTMLElement).closest('.cc');
			if (cc) {
				const i = C.items.findIndex((x) => x.el === cc);
				if (i === Math.round(C.pos)) carChoose();
				else if (i >= 0) goto(i);
			}
		} else C.tgt = clamp(Math.round(C.pos - d.vx * 3), 0, C.items.length - 1);
		carKick(C);
	};
	C.stage.addEventListener('pointerdown', down);
	WIN.addEventListener('pointermove', move);
	WIN.addEventListener('pointerup', up);
	const onWheel = (e: WheelEvent) => {
		if (!(e.target as HTMLElement).closest('.cf,.fo-scrim,.cfcap,.cfgrp,.cfticks,.cfany')) return;
		e.preventDefault();
		if (C.lock || C.closing) return;
		C.wheel += e.deltaY + e.deltaX;
		if (Math.abs(C.wheel) >= 50) {
			goto(Math.round(C.tgt) + Math.sign(C.wheel) * (Math.abs(C.wheel) > 260 ? 3 : 1));
			C.wheel = 0;
		}
	};
	DOC.addEventListener('wheel', onWheel, { passive: false, capture: true });
	const onKey = (e: KeyboardEvent) => {
		if (e.key === 'Escape') {
			e.stopPropagation();
			carClose();
			return;
		}
		if (C.lock || C.closing) return;
		const eat = () => {
			e.preventDefault();
			e.stopPropagation();
		};
		if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
			eat();
			goto(Math.round(C.tgt) + 1);
		} else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
			eat();
			goto(Math.round(C.tgt) - 1);
		} else if (e.key === 'PageDown') {
			eat();
			goto(Math.round(C.tgt) + 5);
		} else if (e.key === 'PageUp') {
			eat();
			goto(Math.round(C.tgt) - 5);
		} else if (e.key === 'Home') goto(0);
		else if (e.key === 'End') goto(C.items.length - 1);
		else if (e.key === 'Enter' || e.key === ' ') {
			eat();
			carChoose();
		}
	};
	DOC.addEventListener('keydown', onKey, true);
	const onDown = (e: PointerEvent) => {
		if (C.lock || C.closing) return;
		if (!(e.target as HTMLElement).closest('.cf,.fo-x,.cfgrp,.cfticks,.cfnav,.cfcap,.cfany')) carClose();
	};
	DOC.addEventListener('pointerdown', onDown, true);
	C.xb.addEventListener('click', () => {
		if (!C.lock) carClose();
	});
	C.cleanup = () => {
		WIN.removeEventListener('pointermove', move);
		WIN.removeEventListener('pointerup', up);
		DOC.removeEventListener('wheel', onWheel, true);
		DOC.removeEventListener('keydown', onKey, true);
		DOC.removeEventListener('pointerdown', onDown, true);
	};
}

function tiltMove(C: Car, e: PointerEvent) {
	if (C.closing) return;
	const it = C.items[clamp(Math.round(C.pos), 0, C.items.length - 1)];
	const inn = it.el.querySelector('.fo-in') as HTMLElement;
	const r = inn.getBoundingClientRect();
	const over = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
	if (!over) {
		inn.style.transform = '';
		inn.style.setProperty('--go', '0');
		return;
	}
	const nx = ((e.clientX - r.left) / r.width - 0.5) * 2;
	const ny = ((e.clientY - r.top) / r.height - 0.5) * 2;
	inn.style.transition = 'transform .12s';
	inn.style.transform = `perspective(900px) rotateX(${(-ny * 9).toFixed(1)}deg) rotateY(${(nx * 9).toFixed(1)}deg) scale(1.04)`;
	inn.style.setProperty('--gx', 50 + nx * 55 + '%');
	inn.style.setProperty('--gy', 50 + ny * 55 + '%');
	inn.style.setProperty('--go', '.55');
}

export function carEnd(): void {
	const C = CAR;
	if (!C) return;
	WIN.cancelAnimationFrame(C.raf);
	C.timers.forEach(clearTimeout);
	C.cleanup?.();
	[C.scrim, C.head, C.xb, C.stage, C.cap, C.gb, C.tk, C.bl, C.br, C.any].forEach((x) => x?.remove());
	CAR = null;
}

export function carClose(): void {
	const C = CAR;
	if (!C || C.closing) return;
	C.closing = true;
	C.lock = true;
	C.closeAt = WIN.performance.now();
	C.scrim.classList.remove('on');
	C.head.classList.remove('on');
	C.xb.classList.remove('on');
	[C.cap, C.gb, C.tk, C.bl, C.br, C.any].forEach((x) => {
		if (!x) return;
		x.style.transition = 'opacity .25s';
		x.style.opacity = '0';
	});
	carKick(C);
	setTimeout(carEnd, 430);
}

function carChoose() {
	const C = CAR;
	if (!C || C.lock || C.closing) return;
	const i = clamp(Math.round(C.pos), 0, C.items.length - 1);
	const it = C.items[i];
	C.pos = C.tgt = i;
	C.v = 0;
	C.lock = true;
	C.closing = true;
	const front = C.spec.stk.querySelector<HTMLElement>('.c.front') ?? C.spec.stk;
	const to = relRect(front, C.spec.host);
	const s = to.w / C.cw;
	C.scrim.classList.remove('on');
	C.head.classList.remove('on');
	C.xb.classList.remove('on');
	[C.cap, C.gb, C.tk, C.bl, C.br, C.any].forEach((x) => {
		if (!x) return;
		x.style.transition = 'opacity .25s';
		x.style.opacity = '0';
	});
	// the others fall away, the chosen card travels to its stack
	WIN.cancelAnimationFrame(C.raf);
	C.raf = 0;
	C.items.forEach((o, j) => {
		if (j === i) return;
		o.el.animate([{ opacity: Number(o.el.style.opacity) || 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' });
	});
	it.el.style.zIndex = '200';
	(it.el.querySelector('.fo-in') as HTMLElement).style.transform = '';
	let done = false;
	const fin = () => {
		if (done || CAR !== C) return;
		done = true;
		const stk = C.spec.stk;
		const pick = C.spec.onPick;
		const id = it.id;
		const g = it.g;
		carEnd();
		pick(id, g);
		landed(stk);
	};
	const a = it.el.animate([{ transform: it.el.style.transform }, { transform: `translate3d(${to.cx - C.bx}px,${to.cy - C.by}px,0) scale(${s}) rotateY(0deg)` }], { duration: 540, easing: 'cubic-bezier(.45,0,.2,1)', fill: 'forwards' });
	a.onfinish = fin;
	setTimeout(fin, 900);
}

/** Ends every open gesture at once (the window changed pane, resized, or closed). */
export function closeFlyNow(): void {
	endFly();
	carEnd();
	popHide(true);
}

// ---------------------------------------------------------------------------------------------------------------------------------
// the popover beside the settings column (a setting's hint, an option's preview picture)
// ---------------------------------------------------------------------------------------------------------------------------------

let POP: HTMLElement | null = null;
let POP_ANCHOR: HTMLElement | null = null;
let popTimer: ReturnType<typeof setTimeout> | undefined;
let popOff: (() => void) | null = null;
const fading = new Set<HTMLElement>();
export function popHide(now = false): void {
	popOff?.();
	popOff = null;
	POP_ANCHOR = null;
	if (now) {
		clearTimeout(popTimer);
		fading.forEach((x) => x.remove());
		fading.clear();
	}
	if (!POP) return;
	const p = POP;
	POP = null;
	p.classList.remove('on');
	if (now) p.remove();
	else {
		fading.add(p);
		popTimer = setTimeout(() => {
			p.remove();
			fading.delete(p);
		}, 180);
	}
}
export function popShow(host: HTMLElement, column: HTMLElement, anchor: HTMLElement, o: { title: string; sub?: string; img?: string | null; body?: string }): void {
	useRealm(host);
	popHide(true); // one at a time: the one on screen (and any still fading) goes at once
	const wr = host.getBoundingClientRect();
	const ar = anchor.getBoundingClientRect();
	const rr = column.getBoundingClientRect();
	const p = el(`<div class="sidepop ${o.img ? 'img' : ''}">${o.img ? `<img src="${esc(o.img)}" alt="">` : ''}<b>${esc(o.title)}</b>${o.sub ? `<span class="sub">${esc(o.sub)}</span>` : ''}${o.body ? `<div class="bd">${esc(o.body)}</div>` : ''}</div>`);
	host.append(p);
	const w = p.offsetWidth;
	const h = p.offsetHeight;
	const left = rr.left - wr.left - w - 14;
	const top = Math.max(12, Math.min(wr.height - h - 12, ar.top - wr.top + ar.height / 2 - h / 2));
	p.style.left = left + 'px';
	p.style.top = top + 'px';
	WIN.requestAnimationFrame(() => p.classList.add('on'));
	POP = p;
	POP_ANCHOR = anchor;
	// the pointer leaving is not always reported (the dot is redrawn under the pointer, or the pointer is gone before the event): any move that is not over the
	// anchor takes the popover away, and so does the anchor leaving the page
	const check = (e: Event) => {
		if (!POP_ANCHOR || !POP_ANCHOR.isConnected || !POP_ANCHOR.contains(e.target as Node)) popHide(true);
	};
	DOC.addEventListener('pointermove', check, true);
	DOC.addEventListener('pointerdown', check, true);
	DOC.addEventListener('wheel', check, { capture: true, passive: true });
	popOff = () => {
		DOC.removeEventListener('pointermove', check, true);
		DOC.removeEventListener('pointerdown', check, true);
		DOC.removeEventListener('wheel', check, true);
	};
}
