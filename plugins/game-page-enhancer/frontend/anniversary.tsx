import { useEffect, useRef } from 'react';
import { GamePic, picSources } from './gamePic';
import { hours, opening, type App, type Library } from './libraryCards';
import { anniversarySeen } from './prefs';

/**
 * A small surprise: on the day the first game came to the account, the box of the Overview tells how it began, for that day only. With confetti the first time.
 * Steam holds that date itself (rt_purchased_time), so nobody is asked for anything. It is a surprise: no setting, tip or release note tells of it.
 * To look at it on any day: `python Docs/tools/dev.py party`.
 */
export type Anniversary = { years: number; since: Date; first: App; most: App; preview: boolean };

/** Pure. A day that this year does not have (29 February) is kept on the one after. */
export function anniversaryOf(l: Library, now: Date, preview: boolean): Anniversary | null {
	const mine = l.apps.filter((a) => a.store === 'steam');
	const first = mine.filter((a) => a.bought).sort((a, b) => a.bought - b.bought)[0];
	if (!first) return null;
	const since = new Date(first.bought * 1000);
	const day = new Date(now.getFullYear(), since.getMonth(), since.getDate());
	const today = day.toDateString() === now.toDateString();
	const years = now.getFullYear() - since.getFullYear() - (now < day ? 1 : 0);
	if (!preview && (!today || years < 1)) return null;
	return { years: Math.max(1, years), since, first, most: [...mine].sort((a, b) => b.min - a.min)[0], preview };
}

/** Not kept: gone with the next reload. */
export const peek = { on: false };
(globalThis as any).__gpePeek = peek;
let done = -1; // the opening in which something else was asked for
export const endAnniversary = (): void => void (done = opening());
/** The one the box shows now. */
export const anniversaryToday = (l: Library): Anniversary | null => (done === opening() ? null : anniversaryOf(l, new Date(), peek.on));

let thrown = -1;
/** Confetti: the first time on the day; as a preview, each time the settings window opens. */
export function confettiDue(a: Anniversary): boolean {
	if (thrown === opening()) return false;
	return a.preview || anniversarySeen.get() !== String(new Date().getFullYear());
}

const between = (a: number, b: number): number => a + Math.random() * (b - a);
type Bit = { x: number; y: number; vx: number; vy: number; w: number; h: number; c: string; pic?: HTMLImageElement; tape: number; r: number; vr: number; f: number; vf: number; sway: number; from: number };

/**
 * Two cannons in the lower corners of the window, twice, one more from below in the middle, then it rains for a while: paper, streamers and small covers of the most played
 * games. Drawn on one canvas over the whole window that is gone after some ten seconds; nothing under it is touched.
 */
export function Confetti({ colors, games }: { colors: string[]; games: number[] }) {
	const at = useRef<HTMLSpanElement>(null);
	useEffect(() => {
		thrown = opening();
		const host = at.current?.closest<HTMLElement>('.gs.gw');
		const doc = host?.ownerDocument;
		const win = doc?.defaultView;
		if (!host || !doc || !win || win.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
		const canvas = doc.createElement('canvas');
		canvas.className = 'gwa-fly';
		canvas.setAttribute('aria-hidden', 'true');
		host.appendChild(canvas);
		const W = host.clientWidth;
		const H = host.clientHeight;
		const k = win.devicePixelRatio || 1;
		canvas.width = W * k;
		canvas.height = H * k;
		const g = canvas.getContext('2d')!;
		const ink = colors.map((c) => {
			canvas.style.color = c;
			return win.getComputedStyle(canvas).color;
		});
		const pics = games.map((id) => {
			const i = new Image();
			i.src = picSources(0, id, 'cover')[0];
			return i;
		});
		const any = <T,>(l: T[]): T => l[Math.floor(Math.random() * l.length)];
		const bit = (x: number, y: number, vx: number, vy: number, from: number): Bit => {
			const kind = Math.random();
			const pic = kind < 0.09 && pics.length ? any(pics) : undefined;
			const size = between(7, 14);
			return { x, y, vx, vy, w: pic ? 30 : size, h: pic ? 45 : size * between(0.45, 1), c: any(ink), pic, tape: !pic && kind > 0.88 ? between(50, 110) : 0, r: between(0, 6.3), vr: between(-5, 5), f: between(0, 6.3), vf: between(4, 13), sway: between(20, 70), from };
		};
		const bits: Bit[] = [];
		const shoot = (n: number, x: number, angle: number, wide: number, from: number): void => {
			for (let i = 0; i < n; i++) {
				const v = between(0.45, 1.12) * 2500 * Math.sqrt(H / 900);
				const d = ((angle + between(-wide, wide)) * Math.PI) / 180;
				bits.push(bit(x, H + 10, Math.cos(d) * v, -Math.sin(d) * v, from + between(0, 0.16)));
			}
		};
		shoot(110, 0, 62, 17, 0.35);
		shoot(110, W, 118, 17, 0.35);
		shoot(80, 0, 55, 20, 1.35);
		shoot(80, W, 125, 20, 1.35);
		shoot(130, W / 2, 90, 34, 2.3);
		for (let i = 0; i < 130; i++) bits.push(bit(between(0, W), -30, between(-40, 40), between(60, 200), between(2.6, 6)));

		let frame = 0;
		let last = 0;
		let t = 0;
		const draw = (now: number): void => {
			const dt = Math.min(0.034, last ? (now - last) / 1000 : 0);
			last = now;
			t += dt;
			g.setTransform(k, 0, 0, k, 0, 0);
			g.clearRect(0, 0, W, H);
			g.globalAlpha = Math.min(1, Math.max(0, (10.5 - t) / 1.2));
			let left = 0;
			for (const b of bits) {
				if (b.y > H + 130 && b.vy > 0) continue;
				left++;
				if (t < b.from) continue;
				const drag = Math.exp(-1.6 * dt);
				b.vx *= drag;
				b.vy = b.vy * drag + 560 * dt;
				b.f += b.vf * dt;
				b.r += b.vr * dt;
				b.x += (b.vx + Math.sin(b.f * 0.4) * b.sway) * dt;
				b.y += b.vy * dt;
				g.save();
				g.translate(b.x, b.y);
				if (b.tape) {
					// a streamer: a wave that hangs behind where it flies
					g.rotate(Math.atan2(b.vy, b.vx + Math.sin(b.f * 0.4) * b.sway));
					g.strokeStyle = b.c;
					g.lineWidth = 3.5;
					g.lineCap = 'round';
					g.beginPath();
					for (let i = 0; i <= 14; i++) g.lineTo((-i / 14) * b.tape, Math.sin(b.f + i * 0.8) * (2 + i * 0.45));
					g.stroke();
				} else {
					const turn = Math.cos(b.f * (b.pic ? 0.45 : 1));
					g.rotate(b.r * (b.pic ? 0.35 : 1));
					g.scale(1, Math.abs(turn) < 0.08 ? 0.08 : turn);
					if (b.pic?.naturalWidth) {
						g.scale(1, Math.sign(turn) || 1); // never upside down
						g.drawImage(b.pic, -b.w / 2, -b.h / 2, b.w, b.h);
					} else {
						g.fillStyle = b.c;
						g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
						if (turn < 0) (g.fillStyle = 'rgba(0,0,0,.24)'), g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); // the back of the paper
					}
				}
				g.restore();
			}
			if (left && t < 10.5) frame = win.requestAnimationFrame(draw);
			else canvas.remove();
		};
		frame = win.requestAnimationFrame(draw);
		return () => {
			win.cancelAnimationFrame(frame);
			canvas.remove();
		};
	}, []); // eslint-disable-line react-hooks/exhaustive-deps
	return <span ref={at} hidden />;
}

const Game = ({ a, l, s }: { a: App; l: string; s: string }) => (
	<div>
		<i>
			<GamePic appid={0} real={a.id} kind="cover" />
		</i>
		<span>
			<small>{l}</small>
			<b>{a.name}</b>
			<small>{s}</small>
		</span>
	</div>
);

export const anniversaryTitle = (a: Anniversary): string => `${a.years} ${a.years === 1 ? 'Year' : 'Years'} On Steam`;
export function AnniversaryCard({ a, l }: { a: Anniversary; l: Library }) {
	useEffect(() => void (!a.preview && anniversarySeen.set(String(new Date().getFullYear()))), []); // eslint-disable-line react-hooks/exhaustive-deps
	const s = l.by.steam;
	return (
		<div className="gwa">
			<p>Since {a.since.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}</p>
			<div className="gwa-two">
				<Game a={a.first} l="It began with" s={a.first.min ? hours(a.first.min) : 'Never played'} />
				{a.most.min > 0 && <Game a={a.most} l="Most played" s={hours(a.most.min)} />}
			</div>
			<p>
				{s.n.toLocaleString()} {s.n === 1 ? 'game' : 'games'} and {hours(s.min)} later
			</p>
		</div>
	);
}
