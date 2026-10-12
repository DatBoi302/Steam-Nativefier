import { useEffect, useState } from 'react';
import { asJson } from './bridge';
import { getSectionClasses } from './dom';
import { nat } from './nativeClasses';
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
	etype?: number; // Steam's partner-event type (12-14 updates, 28 news ...); absent for plain news-feed items
	text: string;
	thumb?: string;
};

type State =
	| { kind: 'loading' }
	| { kind: 'ok'; items: NewsItem[]; fallback: boolean }
	| { kind: 'error'; message: string };

const muted = { opacity: 0.6 } as const;

const RECENT_DAYS = 14;
const INITIAL_VISIBLE = 5; // each post is a tall card; the rest sit behind "Show more"

const ACTIVITY = 'AppActivityDay'; // any key of the CSS module that holds Steam's Activity feed classes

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

/** One post, in the markup of a native Activity entry (`PartnerEventMediumImage`), so the skin styles it like Steam's own. */
function NewsRow({ item }: { item: NewsItem }) {
	const [imageOk, setImageOk] = useState(true);
	const n = (name: string) => nat(name, ACTIVITY);
	// Plain httpUrl only (no steam:// form): the community announcement page loads fine in a Steam
	// browser tab, whereas the store's /news/.../view/ URL sat on "Loading..." forever there.
	const handlers = makeLinkHandlers({ label: item.title, httpUrl: item.url }, 'news');
	const card = [n('PartnerEventMediumImage'), n('PartnerEvent'), item.patchnotes && n('PartnerEventUpdate'), n('Event')].filter(Boolean).join(' ');
	return (
		<div className="Panel">
			<div className={`${n('Event')} Panel`}>
				<div className="Panel">
					<div className={card}>
						<div className={`${n('PartnerEventMediumImage_Container')} Panel`} tabIndex={0} role="button" {...handlers}>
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

/** Posts grouped by the day they were published, each day under Steam's own date heading with its rule line. */
function ActivityList({ items }: { items: NewsItem[] }) {
	const c = getSectionClasses();
	const n = (name: string) => nat(name, ACTIVITY);
	const days: Array<{ label: string; items: NewsItem[] }> = [];
	for (const item of items) {
		const label = dayLabel(item.date);
		const last = days[days.length - 1];
		if (last && last.label === label) last.items.push(item);
		else days.push({ label, items: [item] });
	}
	return (
		<div className="Panel">
			{days.map((day) => (
				<div key={day.label + day.items[0].gid} className={n('AppActivityDay')} role="region">
					<h4 className={`${c.Reset} ${n('AppActivityDate')}`}>
						{day.label}
						<div className={n('Rule')} />
					</h4>
					<div>
						{day.items.map((item) => (
							<NewsRow key={item.gid} item={item} />
						))}
					</div>
				</div>
			))}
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
	const [expanded, setExpanded] = useState(false);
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
			{state.kind === 'ok' && state.items.length > 0 && <ActivityList items={expanded ? state.items : state.items.slice(0, INITIAL_VISIBLE)} />}
			{state.kind === 'ok' && state.items.length > INITIAL_VISIBLE && (
				<div role="button" tabIndex={0} onClick={() => setExpanded((v) => !v)} onKeyDown={(e) => e.key === 'Enter' && setExpanded((v) => !v)} style={{ padding: '10px 4px 0', cursor: 'pointer', fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.4, ...muted }}>
					{expanded ? 'Show less' : `Show ${state.items.length - INITIAL_VISIBLE} more`}
				</div>
			)}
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
