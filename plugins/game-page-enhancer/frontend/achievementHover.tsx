import { useLayoutEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { AchIcon, fmtCount, fmtDate, fmtPercent, isRare, isSecret } from './achievementParts';
import { ensureStyles, getLibraryDocument } from './dom';
import type { Achievement } from './matchStore';
import { nat, nc } from './nativeClasses';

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

const set = (next: HoverState) => {
	state = next;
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
		ensureHost();
		set({ a, rect: el.getBoundingClientRect() });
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
		let left = r.right + 10;
		if (left + w > vw - 8) left = r.left - 10 - w; // not enough room on the right: open to the left
		left = Math.max(8, Math.min(left, vw - w - 8));
		let top = r.top + r.height / 2 - h / 2;
		top = Math.max(8, Math.min(top, vh - h - 8));
		setPos({ left, top });
	}, [cur]);

	if (!cur) return null;
	const a = cur.a;
	const secret = isSecret(a);
	const rare = isRare(a);
	const date = a.earned && a.time ? fmtDate(a.time, true) : '';
	return (
		<div
			ref={ref}
			className={`${nc('ahover', 'AppDetailsHover')} ${nat('Hover', 'RightAchievementSection')} ${nat(a.earned ? 'Achieved' : 'NotAchieved', 'RightAchievementSection')} gpe-ach gpe-hovercard`}
			style={{ position: 'fixed', left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }}
		>
			<div className={nc('ahover', 'Background')}>
				<div className={nc('ahover', 'BlurContainer')}>{!secret && (a.earned ? a.icon : a.icongray || a.icon) && <img alt="" src={(a.earned ? a.icon : a.icongray || a.icon) as string} />}</div>
			</div>
			<div className={nat('TopSection', 'RightAchievementSection')}>
				<AchIcon a={a} className={`${nat('TopSectionAchievementIcon', 'RightAchievementSection')}`} />
				<div className={nat('TextSection', 'RightAchievementSection')}>
					<div className={nat('Name', 'RightAchievementSection')}>{secret ? 'Hidden Achievement' : a.name}</div>
					<div className={nat('Desc', 'RightAchievementSection')}>{secret ? 'Keep playing to discover this achievement.' : a.desc || ''}</div>
					{a.progress && !a.earned && (
						<div className={nat('SingleAchievementProgressContainer', 'RightAchievementSection')}>
							<div className={nat('ProgressLabel', 'RightAchievementSection')}>{`${fmtCount(a.progress.cur)} / ${fmtCount(a.progress.max)}`}</div>
							<div className={nat('SingleAchievementProgressBar', 'RightAchievementSection')}>
								<div className={nat('AchievementProgress', 'RightAchievementSection')} style={{ width: `${Math.min(100, (100 * a.progress.cur) / a.progress.max)}%` }} />
							</div>
						</div>
					)}
				</div>
			</div>
			{(date || (a.percent !== undefined && !secret)) && (
				<div className={nat('Unlocked', 'RightAchievementSection')}>
					{date && <div>Unlocked on {date}</div>}
					{a.percent !== undefined && !secret && <div className={rare ? nat('RareLabel', 'RightAchievementSection') : undefined}>{fmtPercent(a.percent)} of players have this achievement</div>}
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
