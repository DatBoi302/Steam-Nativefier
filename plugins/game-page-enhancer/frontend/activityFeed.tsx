import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { asJson } from './bridge';
import { getSectionClasses } from './dom';
import { nat } from './nativeClasses';
import { makeLinkHandlers } from './openLink';

/**
 * Pieces of Steam's own Activity feed, shared by the News section of non-Steam pages (newsPanel.tsx) and the
 * "load more" extension of native pages (nativeActivity.tsx): day headings, event cards, the comments / likes bar,
 * and a load-more control whose new rows rise in one after another.
 *
 * A card opens Steam's own article popover (the one with the up / down arrows and the X): the library page shows it
 * when the router state carries `event_to_show: { appid, eventid }`, for any AppID -- also for the matched game of a
 * non-Steam page. Posts without an event id (plain news-feed items) open as a link instead.
 */

export type NewsItem = {
	gid: string;
	eid?: string; // partner-event id: what Steam's popover opens by
	title: string;
	url: string;
	date: number;
	feed?: string;
	patchnotes?: boolean;
	etype?: number; // Steam's partner-event type (12-14 updates, 28 news ...); absent for plain news-feed items
	comments?: number;
	likes?: number;
	text: string;
	thumb?: string;
};

const ACTIVITY = 'AppActivityDay'; // any key of the CSS module that holds Steam's Activity feed classes
const RATING = 'RatingBar'; // ... and of the one with the comments / likes bar

export const INITIAL_VISIBLE = 5;
export const LOAD_STEP = 5;

const COMMENT_PATH =
	'M109.9,96.2H302c16.3,0,29.6,13,29.6,29v101.4c0,16-13.2,29-29.6,29h-90.1l-57.6,57.9L138,255.6h-28.1c-16.3,0-29.6-13-29.6-29V125.2C80.4,109.2,93.6,96.2,109.9,96.2z';
const LIKE_PATH =
	'M225.1,328.8c-12.6,0-15.3-1.9-29.5-5.3c-18.7-4.8-35.3-6.3-51-5.3c-3.5,0.5-7.1,0.5-10.6,1l-7.6,1c-2.5,0.5-4.5-1-5.6-3.4c-12.6-36.2-16.6-74.7-11.6-117.6c0-2.4,2-3.9,4.5-4.3l4.5-0.5c3.5-0.5,6.6-1,10.1-1c5-0.5,9.6-2.9,13.1-7.2l0.5-1c0.5-0.5,1-1.4,1.5-2.4c9.1-14.5,22.2-25.6,36.8-37.6c7.6-6.3,14.1-12.5,20.2-18.3c6.6-7.2,10.1-16.4,10.6-27c0-9.6,5.6-15.4,16.1-16.4c13.6-1,22.7,3.9,27.8,15.9c7.6,16.4-4.4,33.3-13.9,50.6c-2,3.9-4.5,7.2-7.1,10.6c-1,1.4-2,2.9-3,4.3l-3.5,4.8c-1.5,1.9-3,3.9-4.5,6.3c4,0,7.6,0,11.6,0c11.1-0.5,34.6-0.5,46.7,1.4c7.6,1,13.6,4.8,17.7,10.1c3.5,4.8,4.5,11.1,3,17.8c-0.5,2.9-2,5.8-5,9.2c-1.5,1.9-14.4,3.9-16.5,5.3h10.9c2.5,1.9,5,3.9,7.1,6.3c4,4.3,5.6,9.2,5,14.9c-0.5,5.3-3,10.6-7.6,14c-2.5,1.9-16,3.9-18.5,5.3c5,5.3,18,12.1,16.5,19.3c-2,9.6-7.6,15.4-18.2,17.8c2.5,3.9,3,8.7,1.5,13.5c-0.5,2.4-1.5,4.3-2.5,6.3c-2.5,5.3-6.6,8.2-13.1,9.6C253.2,327.8,233.7,328.8,225.1,328.8z';

function localized(token: string, fallback: string): string {
	try {
		const t = (globalThis as any).LocalizationManager?.LocalizeString?.(token);
		return typeof t === 'string' && t && !t.startsWith('#') ? t : fallback;
	} catch {
		return fallback;
	}
}

function kindLabel(item: NewsItem): string {
	if (item.etype) return localized(`#PartnerEvent_${item.etype}`, item.patchnotes ? 'Update' : 'News');
	return item.patchnotes ? 'Patch Notes' : item.feed || 'News';
}

/** Opens Steam's article popover for one post, on the page that is showing right now. */
export function openEventPopover(appid: number, eventid: string): boolean {
	try {
		const manager = (globalThis as any).MainWindowBrowserManager;
		const pathname: string | undefined = manager?.m_lastLocation?.pathname;
		if (!pathname || typeof manager?.m_history?.push !== 'function') return false;
		manager.m_history.push({ pathname, state: { event_to_show: { appid, eventid } } });
		return true;
	} catch (e) {
		console.warn('[GamePageEnhancer] could not open the article popover: ' + String(e));
		return false;
	}
}

const fmtCount = (n: number) => n.toLocaleString();

function RatingIcon({ path }: { path: string }) {
	return (
		<svg version="1.1" xmlns="http://www.w3.org/2000/svg" className={nat('RatingIcon', RATING)} x="0px" y="0px" width="256px" height="256px" viewBox="0 0 409.6 409.6">
			<path d={path} />
		</svg>
	);
}

/** Comments and likes of a post, in the markup of Steam's own rating bar (it shows while the post is hovered). */
function RatingBar({ item, visible, onOpen }: { item: NewsItem; visible: boolean; onOpen: () => void }) {
	const r = (name: string) => nat(name, RATING);
	const open = (e: React.MouseEvent) => {
		e.stopPropagation();
		onOpen();
	};
	return (
		<div className={`${r('RatingBar')} ${visible ? r('IsVisible') : ''}`}>
			<div className={r('RatingDetails')} />
			<div className={r('ButtonSpacer')} />
			<div className={`${r('CommentButton')} ${r('CanClick')}`} onClick={open} title="Read the comments">
				<div className={r('CommentCount')}>{fmtCount(item.comments ?? 0)}</div>
				<div className={r('CommentIcon')}>
					<RatingIcon path={COMMENT_PATH} />
				</div>
			</div>
			<div className={r('ButtonSpacer')} />
			<div className={`${r('LikeButton')} ${r('CanClick')}`} onClick={open} title="Open the post to rate it">
				<div className={r('LikeCount')}>{fmtCount(item.likes ?? 0)}</div>
				<div className={r('BackgroundEffects')} />
				<div className={r('LikeIcon')}>
					<RatingIcon path={LIKE_PATH} />
				</div>
			</div>
		</div>
	);
}

/** One post, in the markup of a native Activity entry (`PartnerEventMediumImage`), so the skin styles it like Steam's own. */
export function NewsRow({ item, appid, index, leaving }: { item: NewsItem; appid: number; index?: number; leaving?: number }) {
	const [imageOk, setImageOk] = useState(true);
	const [hover, setHover] = useState(false);
	const n = (name: string) => nat(name, ACTIVITY);
	// Plain httpUrl only (no steam:// form): the community announcement page loads fine in a Steam
	// browser tab, whereas the store's /news/.../view/ URL sat on "Loading..." forever there.
	const link = makeLinkHandlers({ label: item.title, httpUrl: item.url }, 'news');
	const open = () => {
		if (item.eid && openEventPopover(appid, item.eid)) return;
		link.onClick({ preventDefault() {} } as React.MouseEvent);
	};
	const card = [n('PartnerEventMediumImage'), n('PartnerEvent'), item.patchnotes && n('PartnerEventUpdate'), n('Event')].filter(Boolean).join(' ');
	const hasRating = item.comments !== undefined || item.likes !== undefined;
	return (
		<div
			className={`Panel ${leaving !== undefined ? 'gpe-fall' : index !== undefined ? 'gpe-rise' : ''}`}
			style={leaving !== undefined || index !== undefined ? ({ ['--gpe-i' as string]: leaving ?? index } as React.CSSProperties) : undefined}
			onMouseEnter={() => setHover(true)}
			onMouseLeave={() => setHover(false)}
		>
			<div className={`${n('Event')} Panel`}>
				<div className="Panel">
					<div className={card}>
						<div
							className={`${n('PartnerEventMediumImage_Container')} Panel`}
							tabIndex={0}
							role="button"
							onClick={open}
							onContextMenu={link.onContextMenu}
							onKeyDown={(e) => {
								if (e.key === 'Enter' || e.key === ' ') {
									e.preventDefault();
									open();
								}
							}}
						>
							<div className={n('PartnerEventMediumImage_Contents')}>
								{item.thumb && imageOk && (
									<div className={n('MediumImageContainer')}>
										<img className={n('PartnerEventMediumImage_Image')} alt="" loading="lazy" src={item.thumb} onError={() => setImageOk(false)} />
									</div>
								)}
								<div className={n('PartnerEventMediumImage_TextColumn')}>
									<div className={n('PartnerEventType')}>
										<div>{kindLabel(item)}</div>
									</div>
									<div className={n('PartnerEventMediumImage_Title')}>{item.title}</div>
									{item.text && <div className={n('PartnerEventMediumImage_Summary')}>{item.text}</div>}
								</div>
							</div>
						</div>
					</div>
				</div>
				{hasRating && item.eid && <RatingBar item={item} visible={hover} onOpen={open} />}
			</div>
		</div>
	);
}

function dayLabel(epochSeconds: number): string {
	try {
		const d = new Date(epochSeconds * 1000);
		const sameYear = d.getFullYear() === new Date().getFullYear();
		return d.toLocaleDateString(undefined, sameYear ? { month: 'long', day: 'numeric' } : { month: 'long', day: 'numeric', year: 'numeric' });
	} catch {
		return '';
	}
}

/**
 * Posts grouped by the day they were published, each day under Steam's own date heading with its rule line.
 * Rows from index `riseFrom` on fade / slide in one after another (a freshly loaded batch).
 */
export function ActivityList({ items, appid, riseFrom, leaveFrom }: { items: NewsItem[]; appid: number; riseFrom?: number; leaveFrom?: number }) {
	const c = getSectionClasses();
	const n = (name: string) => nat(name, ACTIVITY);
	const root = useRef<HTMLDivElement | null>(null);
	const lastHeight = useRef<number | null>(null);
	// the list grows / shrinks smoothly instead of jumping when posts are added or removed
	useLayoutEffect(() => {
		const el = root.current;
		if (!el) return;
		const next = el.offsetHeight;
		const prev = lastHeight.current;
		lastHeight.current = next;
		if (prev === null || Math.abs(prev - next) < 4 || typeof el.animate !== 'function' || el.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
		el.style.overflow = 'hidden';
		const anim = el.animate([{ height: `${prev}px` }, { height: `${next}px` }], { duration: 380, easing: 'cubic-bezier(.45,.05,.2,1)' });
		const done = () => {
			el.style.overflow = '';
		};
		anim.onfinish = done;
		anim.oncancel = done;
	}, [items.length]);
	const days: Array<{ label: string; items: Array<{ item: NewsItem; at: number }> }> = [];
	items.forEach((item, at) => {
		const label = dayLabel(item.date);
		const last = days[days.length - 1];
		if (last && last.label === label) last.items.push({ item, at });
		else days.push({ label, items: [{ item, at }] });
	});
	return (
		<div className="Panel" ref={root}>
			{days.map((day) => (
				<div key={day.label + day.items[0].item.gid} className={n('AppActivityDay')} role="region">
					<h4 className={`${c.Reset} ${n('AppActivityDate')}`}>
						{day.label}
						<div className={n('Rule')} />
					</h4>
					<div>
						{day.items.map(({ item, at }) => (
							<NewsRow
								key={item.gid}
								item={item}
								appid={appid}
								index={riseFrom !== undefined && at >= riseFrom ? at - riseFrom : undefined}
								leaving={leaveFrom !== undefined && at >= leaveFrom ? items.length - 1 - at : undefined}
							/>
						))}
					</div>
				</div>
			))}
		</div>
	);
}

/** "Load more" for a list that is revealed in steps; `riseFrom` marks the rows of the batch that just appeared. */
/**
 * How far a list was opened, per list key: leaving a page (an article, the community hub) and coming back finds the list as it
 * was left, so the scroll position Steam restores still lines up. Forgotten after a while or when the list is closed again.
 */
const openMemory = new Map<string, { shown: number; at: number }>();
const MEMORY_MS = 45 * 60 * 1000;

function remembered(key: string | undefined, initial: number): number {
	const hit = key ? openMemory.get(key) : undefined;
	return hit && Date.now() - hit.at < MEMORY_MS ? Math.max(initial, hit.shown) : initial;
}

export function useLoadMore(total: number, initial = INITIAL_VISIBLE, step = LOAD_STEP, memoryKey?: string) {
	const [shown, setShown] = useState(() => remembered(memoryKey, initial));
	const [riseFrom, setRiseFrom] = useState<number | undefined>(undefined);
	const [leaveFrom, setLeaveFrom] = useState<number | undefined>(undefined);
	const visible = Math.min(shown, total);
	const remember = (n: number) => {
		if (!memoryKey) return;
		if (n <= initial) openMemory.delete(memoryKey);
		else openMemory.set(memoryKey, { shown: n, at: Date.now() });
	};
	// another game's list: start from what that list had (nothing, usually)
	useEffect(() => {
		setShown(remembered(memoryKey, initial));
		setRiseFrom(undefined);
		setLeaveFrom(undefined);
	}, [memoryKey]); // eslint-disable-line react-hooks/exhaustive-deps
	return {
		visible,
		riseFrom,
		leaveFrom,
		remaining: Math.max(0, total - visible),
		more: () => {
			setRiseFrom(visible);
			setLeaveFrom(undefined);
			setShown(visible + step);
			remember(visible + step);
		},
		/** Rows past the first `initial` slide away (last one first), then drop out and the list shrinks. */
		less: () => {
			setRiseFrom(undefined);
			if (visible <= initial) return;
			setLeaveFrom(initial);
			remember(initial);
			setTimeout(() => {
				setShown(initial);
				setLeaveFrom(undefined);
			}, 260 + Math.min(visible - initial, 8) * 40);
		},
		reset: () => {
			setRiseFrom(undefined);
			setLeaveFrom(undefined);
			setShown(initial);
			remember(initial);
		},
	};
}

export function LoadMoreBar({ remaining, step = LOAD_STEP, expanded, onMore, onLess }: { remaining: number; step?: number; expanded: boolean; onMore: () => void; onLess: () => void }) {
	if (!remaining && !expanded) return null;
	return (
		<div className="gpe-loadmore">
			{remaining > 0 && (
				<button type="button" className="gpe-btn gpe-loadmore-btn" onClick={onMore}>
					Load {Math.min(step, remaining)} more <span className="gpe-loadmore-left">({remaining} left)</span>
				</button>
			)}
			{expanded && (
				<button type="button" className="gpe-btn ghost gpe-loadmore-btn" onClick={onLess}>
					Show less
				</button>
			)}
		</div>
	);
}

let langPromise: Promise<string> | undefined;
/** Steam's UI language ("english", "russian" ...): news in a script the reader doesn't use is filtered out by the backend. */
export const getUiLanguage = () =>
	(langPromise ??= Promise.resolve()
		.then(() => (globalThis as any).SteamClient?.Settings?.GetCurrentLanguage?.())
		.then((l) => (typeof l === 'string' && l ? l : 'english'))
		.catch(() => 'english'));

export type NewsResult = { ok: boolean; items?: NewsItem[]; fallback?: boolean; error?: string };

export async function loadNews(appid: number, mode: string, count: number): Promise<NewsResult> {
	const lang = await getUiLanguage();
	return asJson<NewsResult>(await backend.get_app_news(appid, mode, count, lang));
}
