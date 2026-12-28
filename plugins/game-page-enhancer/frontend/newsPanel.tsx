import { steamWord } from './steamWords';
import { useEffect, useState } from 'react';
import { ActivityList, INITIAL_VISIBLE, LOAD_STEP, LoadMoreBar, loadNews, useLoadMore, type NewsItem } from './activityFeed';
import { Section } from './ui';
import { makeLinkHandlers } from './openLink';
import { usePrefTick } from './prefBus';
import { getNewsSeen, newsBadgeOn, setNewsSeen, type NewsMode } from './prefs';

/**
 * "Updates" / "News" section for non-Steam games -- what a real Steam game's
 * page shows below its links row. Content comes from the matched Steam game
 * (the resolved AppID override), fetched by the Lua backend
 * (`get_app_news`, see backend/news.lua) from ISteamNews so CORS never
 * applies. Rendered as plain text only -- post bodies are BBCode/HTML and are
 * stripped to text backend-side, never injected as markup.
 *
 * Markup copies the native titled section (confirmed from the non-Steam DOM
 * dump: `h2.SectionHeader > div.Label > div.LabelText` above
 * `div.AppDetailsSectionContainer.AppDetailsSectionHasLabel > div.Body`) so
 * it picks up the same Steam/theme styling as Notes / Screenshots beside it.
 */

type State =
	| { kind: 'loading' }
	| { kind: 'ok'; items: NewsItem[]; fallback: boolean }
	| { kind: 'error'; message: string };

const muted = { opacity: 0.6 } as const;

const RECENT_DAYS = 14;

/** Posts already fetched this session: revisiting a game shows them at once (and re-fetches only when they're older than 30 min). */
const newsCache = new Map<string, { at: number; items: NewsItem[]; fallback: boolean }>();
const NEWS_FRESH_MS = 30 * 60 * 1000;

export function NewsPanel({ appid, mode, count }: { appid: number; mode: NewsMode; count: number }) {
	const cacheKey = `${appid}|${mode}|${count}`;
	const [state, setState] = useState<State>(() => {
		const hit = newsCache.get(cacheKey);
		return hit ? { kind: 'ok', items: hit.items, fallback: hit.fallback } : { kind: 'loading' };
	});

	useEffect(() => {
		let cancelled = false;
		const hit = newsCache.get(cacheKey);
		if (hit) {
			setState({ kind: 'ok', items: hit.items, fallback: hit.fallback });
			if (Date.now() - hit.at < NEWS_FRESH_MS) return undefined;
		} else {
			setState({ kind: 'loading' });
		}
		loadNews(appid, mode, count)
			.then((result) => {
				if (cancelled) return;
				if (!result.ok) {
					setState({ kind: 'error', message: result.error ?? 'could not load' });
					return;
				}
				const items = Array.isArray(result.items) ? result.items : [];
				newsCache.set(cacheKey, { at: Date.now(), items, fallback: !!result.fallback });
				setState({ kind: 'ok', items, fallback: !!result.fallback });
			})
			.catch((e: unknown) => !cancelled && setState({ kind: 'error', message: String(e) }));
		return () => {
			cancelled = true;
		};
	}, [appid, mode, count, cacheKey]);

	const baseTitle = mode === 'updates' && !(state.kind === 'ok' && state.fallback) ? 'Updates' : 'News';
	usePrefTick();
	const badge = newsBadgeOn(true); // this panel stands on non-Steam pages only
	// what was already seen when this page opened: the chip stays for the whole visit and is gone on the next one
	const more = useLoadMore(state.kind === 'ok' ? state.items.length : 0, INITIAL_VISIBLE, LOAD_STEP, `news|${appid}|${mode}`);
	const [seen, setSeen] = useState(() => getNewsSeen(appid));
	const items = state.kind === 'ok' ? state.items : [];
	const newest = Math.max(0, ...items.map((i) => i.date));
	const recentCut = Date.now() / 1000 - RECENT_DAYS * 86400;
	const unseen = items.filter((i) => i.date > recentCut && i.date > seen).length;
	const showChip = badge === 'time' ? newest > recentCut : !!badge && unseen > 0;

	useEffect(() => {
		setSeen(getNewsSeen(appid));
	}, [appid]);
	useEffect(() => {
		if (badge !== 'viewed' || !unseen || !newest) return undefined;
		const t = setTimeout(() => setNewsSeen(appid, newest), 4000); // viewed for a few seconds = read; the chip itself stays until the next visit
		return () => clearTimeout(t);
	}, [appid, badge, unseen, newest]);

	const title = (
		<>
			{steamWord(baseTitle)}
			{showChip && (
				<span
					className="gpe-news-chip"
					role={badge === 'time' ? undefined : 'button'}
					data-gpe-tip={badge === 'time' ? undefined : 'Mark as read'}
					onClick={
						badge === 'time'
							? undefined
							: (e) => {
									e.stopPropagation();
									setNewsSeen(appid, newest);
									setSeen(newest);
								}
					}
					style={{
						marginInlineStart: 8,
						padding: '1px 6px',
						borderRadius: 3,
						fontSize: 10,
						letterSpacing: 0.5,
						background: 'var(--gpe-accent, #1a9fff)',
						color: 'var(--gpe-on-acc, #fff)',
						cursor: badge === 'time' ? undefined : 'pointer',
					}}
				>
					{badge !== 'time' && unseen > 1 ? `${unseen} NEW` : 'NEW'}
				</span>
			)}
		</>
	);
	const allNews = makeLinkHandlers({
		label: 'All news',
		httpUrl: `https://steamcommunity.com/games/${appid}/announcements/`,
	}, 'news');

	return (
		<Section title={title} feed>
			{state.kind === 'loading' && <div style={{ padding: '8px 4px', minHeight: 140, ...muted }}>Loading…</div>}
			{state.kind === 'error' && <div style={{ padding: '8px 4px', ...muted }}>Couldn't load news right now ({state.message}).</div>}
			{state.kind === 'ok' && state.items.length === 0 && <div style={{ padding: '8px 4px', ...muted }}>No posts found for this game.</div>}
			{state.kind === 'ok' && state.fallback && state.items.length > 0 && (
				<div style={{ padding: '4px 4px 8px', fontSize: 12, ...muted }}>
					No tagged patch notes for this game -- showing the latest announcements instead.
				</div>
			)}
			{state.kind === 'ok' && state.items.length > 0 && <ActivityList items={state.items.slice(0, more.visible)} appid={appid} riseFrom={more.riseFrom} leaveFrom={more.leaveFrom} />}
			{state.kind === 'ok' && <LoadMoreBar remaining={more.remaining} step={LOAD_STEP} expanded={more.visible > INITIAL_VISIBLE} onMore={more.more} onLess={more.less} />}
			{state.kind === 'ok' && state.items.length > 0 && (
				<div
					role="link"
					tabIndex={0}
					{...allNews}
					style={{ padding: '10px 4px 4px', cursor: 'pointer', fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.4, ...muted }}
				>
					All news ›
				</div>
			)}
		</Section>
	);
}
