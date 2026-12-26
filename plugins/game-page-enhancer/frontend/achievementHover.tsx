import { useLayoutEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { AchIcon, fmtCount, fmtDate, fmtPercent, isRare, isSecret } from './achievementParts';
import { breaks } from './diag/breaks';
import { ensureStyles, getLibraryDocument } from './dom';
import { getCurrentPath } from './pageWatcher';
import type { Achievement } from './matchStore';

/**
 * The hover card Steam shows over an achievement icon: blurred copy of the art
 * behind a big icon, name, description, a progress bar for achievements that
 * track one, and "Unlocked on ..." plus "x% of players have this achievement"
 * (gold for rare ones). Opens to the right of the icon and flips to the left /
 * slides up or down when there isn't room. Native classes throughout, so the
 * user's skin applies. Pure display: it never takes the mouse.
 */

type HoverState = { a: Achievement; rect: DOMRect } | null;

let state: HoverState = null;
const listeners = new Set<() => void>();
let root: Root | undefined;
let host: HTMLElement | undefined;
let showTimer: ReturnType<typeof setTimeout> | undefined;
let hideTimer: ReturnType<typeof setTimeout> | undefined;
let watch: ReturnType<typeof setInterval> | undefined;

const set = (next: HoverState) => {
	state = next;
	if (!next) clearInterval(watch);
	listeners.forEach((l) => l());
};

function ensureHost() {
	const doc = getLibraryDocument();
	if (host?.isConnected && host.ownerDocument === doc) return;
	ensureStyles(doc);
	root?.unmount();
	host = doc.createElement('div');
	host.setAttribute('data-gpe-achhover', 'true');
	host.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;z-index:10000;pointer-events:none;';
	doc.body.appendChild(host);
	root = createRoot(host);
	root.render(<HoverCard />);
}

export function showAchievementHover(a: Achievement, el: Element) {
	clearTimeout(hideTimer);
	clearTimeout(showTimer);
	const delay = state ? 0 : 260; // moving between icons switches instantly
	showTimer = setTimeout(() => {
		if (!el.isConnected) return set(null);
		ensureHost();
		set({ a, rect: el.getBoundingClientRect() });
		// a page that is left with the mouse on the icon never says "the mouse left"
		clearInterval(watch);
		const path = getCurrentPath();
		watch = setInterval(() => !breaks.peek && !(el.isConnected && el.getClientRects().length && getCurrentPath() === path) && set(null), 200);
	}, delay);
}

export function hideAchievementHover() {
	clearTimeout(showTimer);
	clearTimeout(hideTimer);
	hideTimer = setTimeout(() => set(null), 70);
}

/** Handlers to spread on the element that triggers the card. */
export const achievementHoverProps = (a: Achievement) => ({
	onMouseEnter: (e: React.MouseEvent) => showAchievementHover(a, e.currentTarget),
	onMouseLeave: () => hideAchievementHover(),
});

function HoverCard() {
	const [, tick] = useState(0);
	useLayoutEffectSubscribe(tick);
	const ref = useRef<HTMLDivElement | null>(null);
	const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
	const cur = state;

	useLayoutEffect(() => {
		const el = ref.current;
		if (!cur || !el) {
			setPos(null);
			return;
		}
		const view = el.ownerDocument.defaultView;
		const vw = view?.innerWidth ?? 1920;
		const vh = view?.innerHeight ?? 1080;
		const w = el.offsetWidth;
		const h = el.offsetHeight;
		const r = cur.rect;
		// Steam's own tooltip (2026-11 client): centred under the icon, above it when there is no room below
		let top = r.bottom + 6;
		if (top + h > vh - 8) top = Math.max(8, r.top - 6 - h);
		const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, vw - w - 8));
		setPos({ left, top });
	}, [cur]);

	if (!cur) return null;
	const a = cur.a;
	const secret = isSecret(a);
	const rare = isRare(a);
	const date = a.earned && a.time ? fmtDate(a.time, true) : '';
	const pic = !secret ? ((a.earned ? a.icon : a.icongray || a.icon) as string | undefined) : undefined;
	// own markup that copies Steam's 2026-11 AchievementTooltip (its utility classes are not stable enough to borrow)
	return (
		<div ref={ref} className={`gpe-ach gpe-hovercard gpe-achtip ${a.earned ? 'got' : 'locked'}`} style={{ position: 'fixed', left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }}>
			<div className="gpe-achtip-bg" aria-hidden="true">
				{pic && <img alt="" src={pic} className={a.earned ? undefined : 'gpe-greyed'} />}
			</div>
			<div className="gpe-achtip-top">
				<AchIcon a={a} className="gpe-achtip-icon" />
				<div className="gpe-achtip-text">
					<span className="gpe-achtip-name">{secret ? 'Hidden Achievement' : a.name}</span>
					<span className="gpe-achtip-desc">{secret ? 'Keep playing to discover this achievement.' : a.desc || ''}</span>
					{a.progress && !a.earned && (
						<span className="gpe-achtip-prog">
							<span className="gpe-achtip-bar">
								<i style={{ width: `${Math.min(100, (100 * a.progress.cur) / a.progress.max)}%` }} />
							</span>
							<span>{`${fmtCount(a.progress.cur)} / ${fmtCount(a.progress.max)}`}</span>
						</span>
					)}
				</div>
			</div>
			{(date || (a.percent !== undefined && !secret)) && (
				<div className="gpe-achtip-info">
					{date && <span className="gpe-achtip-when">Unlocked on {date}</span>}
					{a.percent !== undefined && !secret && <span className={rare ? 'gpe-achtip-rare' : undefined}>{fmtPercent(a.percent)} of players have this achievement</span>}
				</div>
			)}
		</div>
	);
}

/** Re-render this component whenever the hover state changes. */
function useLayoutEffectSubscribe(tick: (fn: (n: number) => number) => void) {
	useLayoutEffect(() => {
		const l = () => tick((n) => n + 1);
		listeners.add(l);
		return () => {
			listeners.delete(l);
		};
	}, [tick]);
}
