import { useEffect, useState } from 'react';
import { asJson } from './bridge';
import { getSectionClasses } from './dom';
import { Section } from './ui';
import { makeLinkHandlers } from './openLink';
import { getNewsBadge, getNewsSeen, setNewsSeen, type NewsMode } from './prefs';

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

type NewsItem = {
	gid: string;
	title: string;
	url: string;
	date: number;
	feed?: string;
	patchnotes?: boolean;
	text: string;
	thumb?: string;
};

type State =
	| { kind: 'loading' }
	| { kind: 'ok'; items: NewsItem[]; fallback: boolean }
	| { kind: 'error'; message: string };

function formatDate(epochSeconds: number): string {
	try {
		return new Date(epochSeconds * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
	} catch {
		return '';
	}
}

const muted = { opacity: 0.6 } as const;

const RECENT_DAYS = 14;

function NewsRow({ item, first }: { item: NewsItem; first: boolean }) {
	const c = getSectionClasses();
	// Plain httpUrl only (no steam:// form): the community announcement page loads fine in a Steam
	// browser tab, whereas the store's /news/.../view/ URL sat on "Loading..." forever there.
	const handlers = makeLinkHandlers({ label: item.title, httpUrl: item.url }, 'news');
	// Anchor/Link/Text are the native links-row classes, so hover/press/border come from the active skin.
	// The title keeps its weight on hover via `.gpe-news-title` (!important) -- the skin's hover rule reset it.
	return (
		<div className={`${c.Anchor} Panel gpe-news-item`} role="link" tabIndex={0} {...handlers} style={{ display: 'block', marginTop: first ? 0 : 8 }}>
			<div className={c.Link} style={{ textAlign: 'left', padding: 10, display: 'flex', gap: 12, alignItems: 'flex-start' }}>
				{item.thumb && (
					<img
						className="gpe-news-thumb"
						alt=""
						loading="lazy"
						src={item.thumb}
						onError={(e) => ((e.currentTarget as HTMLImageElement).style.display = 'none')}
					/>
				)}
				<div style={{ minWidth: 0, flex: 1 }}>
					<span
						className={c.Text}
						// inline !important: the skin's `.Anchor .Link:hover .Text { font-weight: 400 !important }` beats any stylesheet rule of ours, but not an inline !important
						ref={(el) => el?.style.setProperty('font-weight', '600', 'important')}
						style={{ display: 'block', whiteSpace: 'normal', fontSize: 15, lineHeight: 1.3, textAlign: 'left' }}
					>
						{item.title}
					</span>
					<div style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '5px 0 6px', fontSize: 11, letterSpacing: 0.4, textTransform: 'uppercase' }}>
						<span style={muted}>{formatDate(item.date)}</span>
						{item.patchnotes && (
							<span style={{ padding: '0 6px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.25)', fontSize: 10 }}>Patch notes</span>
						)}
					</div>
					{item.text && (
						<div
							style={{
								fontSize: 13,
								lineHeight: 1.45,
								display: '-webkit-box',
								WebkitLineClamp: 3,
								WebkitBoxOrient: 'vertical',
								overflow: 'hidden',
								...muted,
							}}
						>
							{item.text}
						</div>
					)}
				</div>
			</div>
		</div>
	);
}

let langPromise: Promise<string> | undefined;
/** Steam's UI language ("english", "russian" ...): news in a script the reader doesn't use is filtered out by the backend. */
const getUiLanguage = () =>
	(langPromise ??= Promise.resolve()
		.then(() => (globalThis as any).SteamClient?.Settings?.GetCurrentLanguage?.())
		.then((l) => (typeof l === 'string' && l ? l : 'english'))
		.catch(() => 'english'));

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
		getUiLanguage()
			.then((lang) => backend.get_app_news(appid, mode, count, lang))
			.then(asJson<{ ok: boolean; items?: NewsItem[]; fallback?: boolean; error?: string }>)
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
	const badge = getNewsBadge();
	// what was already seen when this page opened: the chip stays for the whole visit and is gone on the next one
	const [seen, setSeen] = useState(() => getNewsSeen(appid));
	const items = state.kind === 'ok' ? state.items : [];
	const newest = Math.max(0, ...items.map((i) => i.date));
	const recentCut = Date.now() / 1000 - RECENT_DAYS * 86400;
	const unseen = items.filter((i) => i.date > recentCut && i.date > seen).length;
	const showChip = badge === 'time' ? newest > recentCut : badge === 'off' ? false : unseen > 0;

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
			{baseTitle}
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
						background: 'var(--SystemAccentColor, #df600c)',
						color: '#fff',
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
		<Section title={title}>
			{state.kind === 'loading' && <div style={{ padding: '8px 4px', minHeight: 140, ...muted }}>Loading…</div>}
			{state.kind === 'error' && <div style={{ padding: '8px 4px', ...muted }}>Couldn't load news right now ({state.message}).</div>}
			{state.kind === 'ok' && state.items.length === 0 && <div style={{ padding: '8px 4px', ...muted }}>No posts found for this game.</div>}
			{state.kind === 'ok' && state.fallback && state.items.length > 0 && (
				<div style={{ padding: '4px 4px 8px', fontSize: 12, ...muted }}>
					No tagged patch notes for this game -- showing the latest announcements instead.
				</div>
			)}
			{state.kind === 'ok' && state.items.map((item, i) => <NewsRow key={item.gid} item={item} first={i === 0} />)}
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
