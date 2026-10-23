import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { hidePeek, showPeek } from './artPeek';
import { applyOfficial, candidateUrls, customArtUrl, getArtState, getIconUrls, isOurOfficial, SLOTS, type ArtSlot, type ArtState } from './artwork';
import { ensureStyles, getLibraryDocument } from './dom';
import { currentIconSrc } from './libraryList';
import { openInBrowser } from './openLink';
import { applySgdb, canAnimate, getSgdbKey, loadFilters, loadPictures, openPluginSettings, saveFilters, searchGames, SGDB_SPEC, sgdbGameUrl, sgdbPageUrl, type SgdbFilters, type SgdbGame, type SgdbItem, type SgdbTarget } from './sgdb';
import { Btn, Collapse, TextInput } from './ui';

/**
 * The SteamGridDB browser: community artwork for a game, one slot at a time (capsule, wide, hero, logo, icon), applied as the game's own custom
 * artwork. Opens over the game page like the emulator settings page as TWO windows side by side: the browser (top bar: name, slot tabs, search,
 * filters; the grid with each picture's style / size / votes; the bottom bar with the action) and, to its left, a companion PREVIEW window that
 * shows the picture the mouse is on (else the selected one) at the slot's real shape, with "applied now" and "Steam's own" under it. Holding the
 * mouse on a picture still flips it to what the slot holds now. Animated pictures (webp) are marked and play in both windows. Esc or the X
 * closes; nothing is applied without a click on Apply.
 */

const MARKER = 'data-gpe-sgdb';
let host: HTMLElement | null = null;
let root: Root | null = null;
let keys: ((e: KeyboardEvent) => void) | null = null;

export function closeSgdbBrowser() {
	const doc = getLibraryDocument();
	if (keys) doc.removeEventListener('keydown', keys, true);
	keys = null;
	hidePeek();
	const h = host;
	const r = root;
	host = null;
	root = null;
	if (h) {
		h.classList.add('leaving');
		setTimeout(() => {
			try {
				r?.unmount();
			} catch {
				/* already gone */
			}
			h.remove();
		}, 200);
	}
}

(globalThis as any).__gpeSgdb = { ...((globalThis as any).__gpeSgdb ?? {}), open: (o: SgdbOpen) => openSgdbBrowser(o), close: () => closeSgdbBrowser() };

export type SgdbOpen = { appid: number; real?: number; name: string; native: boolean; slot?: ArtSlot };

export function openSgdbBrowser(o: SgdbOpen) {
	const doc = getLibraryDocument();
	ensureStyles(doc);
	if (host) closeSgdbBrowser();
	const parent = doc.querySelector('.AppDetailsMain') ?? doc.body;
	const h = doc.createElement('div');
	h.setAttribute(MARKER, String(o.appid));
	h.className = 'gpe-emu-page-host';
	parent.appendChild(h);
	host = h;
	keys = (e) => {
		if (e.key === 'Escape' && !doc.querySelector('.gpe-select-list')) {
			e.stopPropagation();
			closeSgdbBrowser();
		}
	};
	doc.addEventListener('keydown', keys, true);
	root = createRoot(h);
	root.render(<Browser {...o} />);
}

// ---- helpers -----------------------------------------------------------------------------------------------------------------

const RATIO: Record<ArtSlot, string> = { capsule: '2 / 3', wide: '460 / 215', hero: '1920 / 620', logo: '16 / 9', icon: '1 / 1' };
const CELL: Record<ArtSlot, number> = { capsule: 124, wide: 200, hero: 280, logo: 190, icon: 96 };
const pretty = (s: string) => s.replace(/_/g, ' ');
const STYLE_NAMES: Record<string, string> = { alternate: 'Alternate', blurred: 'Blurred', white_logo: 'White logo', material: 'Material', no_logo: 'No logo', official: 'Official', white: 'White', black: 'Black', custom: 'Custom' };

/** Animated thumbnails on SteamGridDB are `.webm` videos: shown paused on their first frame, playing while the mouse is on them or they are selected. */
const isVideo = (u?: string | null) => !!u && /\.webm(\?|$)/i.test(u);

function Media({ url, playing, onError, loading }: { url: string; playing?: boolean; onError?: () => void; loading?: 'lazy' }) {
	const ref = useRef<HTMLVideoElement>(null);
	useEffect(() => {
		const v = ref.current;
		if (!v) return;
		if (playing) void v.play().catch(() => undefined);
		else {
			v.pause();
			v.currentTime = 0;
		}
	}, [playing, url]);
	if (isVideo(url)) return <video key={url} ref={ref} src={url} muted loop playsInline autoPlay={playing} preload="auto" onError={onError} />;
	return <img src={url} alt="" loading={loading} draggable={false} onError={onError} />;
}

function Thumb({ item, slot, selected, flipped, flipUrl, onSelect, onHold, onPoint }: { item: SgdbItem; slot: ArtSlot; selected: boolean; flipped: boolean; flipUrl: string | null; onSelect: (i: SgdbItem) => void; onHold: (id: number | null) => void; onPoint: (i: SgdbItem | null) => void }) {
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const held = useRef(false);
	const [ok, setOk] = useState(true);
	const [over, setOver] = useState(false);
	useEffect(() => () => clearTimeout(timer.current), []);
	const end = (select: boolean) => {
		clearTimeout(timer.current);
		if (held.current) {
			held.current = false;
			onHold(null);
		} else if (select) onSelect(item);
	};
	return (
		<div
			className={`gpe-sgdb-item ${selected ? 'sel' : ''} ${flipped ? 'flip' : ''} ${slot === 'logo' || slot === 'icon' ? 'checker' : ''}`}
			style={{ aspectRatio: RATIO[slot] }}
			role="button"
			tabIndex={0}
			aria-label={`${pretty(item.style)} ${item.width} by ${item.height}`}
			title="Click to select. Hold to compare with what the slot shows now."
			onPointerDown={(e) => {
				if (e.button !== 0) return;
				held.current = false;
				timer.current = setTimeout(() => {
					held.current = true;
					onHold(item.id);
				}, 260);
			}}
				onPointerUp={() => end(true)}
				onPointerEnter={() => {
					setOver(true);
					onPoint(item);
				}}
				onPointerLeave={() => {
					setOver(false);
					onPoint(null);
					end(false);
				}}
			onPointerCancel={() => end(false)}
			onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onSelect(item))}
		>
			{flipped ? flipUrl ? <img src={flipUrl} alt="" draggable={false} /> : <span className="gpe-sgdb-none">Nothing set</span> : ok ? <Media url={item.thumb} playing={over || selected} loading="lazy" onError={() => setOk(false)} /> : <span className="gpe-sgdb-none">Could not load</span>}
				{item.animated && !flipped && <span className="gpe-sgdb-anim">animated</span>}
				<span className="gpe-sgdb-info">{flipped ? (flipUrl ? 'Applied now' : 'Nothing set') : `${pretty(item.style)} · ${item.width}×${item.height} · ▲${item.upvotes}`}</span>
		</div>
	);
}

function Frame({ label, url, slot, empty, onHover }: { label: string; url: string | null; slot: ArtSlot; empty: string; onHover?: (el: HTMLElement | null) => void }) {
	const [ok, setOk] = useState(true);
	useEffect(() => setOk(true), [url]);
	return (
		<div className="gpe-sgdb-frame">
			<div className="gpe-sgdb-flabel">{label}</div>
			<div
				className={`gpe-sgdb-fimg ${onHover ? 'gpe-sgdb-hoverable' : ''} ${slot === 'logo' || slot === 'icon' ? 'checker' : ''}`}
				style={{ aspectRatio: RATIO[slot] }}
				onPointerEnter={(e) => onHover?.(e.currentTarget)}
				onPointerLeave={() => onHover?.(null)}
			>
				{url && ok ? <img src={url} alt="" draggable={false} onError={() => setOk(false)} /> : <span>{empty}</span>}
			</div>
		</div>
	);
}

/** The big picture of the preview window: the full picture when it can be had, else the thumbnail; the shape is the slot's own. */
function PreviewImg({ url, fallback, slot, empty, onHover }: { url: string | null; fallback?: string | null; slot: ArtSlot; empty: string; onHover?: (el: HTMLElement | null) => void }) {
	const [src, setSrc] = useState(url);
	useEffect(() => setSrc(url), [url]);
	return (
		<div
			className={`gpe-sgdb-bigimg ${onHover ? 'gpe-sgdb-hoverable' : ''} ${slot === 'logo' || slot === 'icon' ? 'checker' : ''}`}
			style={{ aspectRatio: RATIO[slot] }}
			onPointerEnter={(e) => onHover?.(e.currentTarget)}
			onPointerLeave={() => onHover?.(null)}
		>
			{src ? <Media url={src} playing onError={() => (fallback && src !== fallback ? setSrc(fallback) : setSrc(null))} /> : <span>{empty}</span>}
		</div>
	);
}

function Chip({ on, children, onClick, title }: { on: boolean; children: React.ReactNode; onClick: () => void; title?: string }) {
	return (
		<button type="button" className={`gpe-sgdb-chip ${on ? 'on' : ''}`} aria-pressed={on} title={title} onClick={onClick}>
			{children}
		</button>
	);
}

// ---- the window ---------------------------------------------------------------------------------------------------------------

function Browser({ appid, real, name, slot: slot0 }: SgdbOpen) {
	const [slot, setSlot] = useState<ArtSlot>(slot0 ?? 'capsule');
	const [game, setGame] = useState<SgdbGame | null>(null);
	const [filters, setFilters] = useState<SgdbFilters>(loadFilters);
	const [filtersOpen, setFiltersOpen] = useState(false);
	const [items, setItems] = useState<SgdbItem[]>([]);
	const [page, setPage] = useState(0);
	const [more, setMore] = useState(false);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<{ text: string; noKey?: boolean } | null>(null);
	const [sel, setSel] = useState<SgdbItem | null>(null);
	const [hold, setHold] = useState<number | null>(null);
	const [point, setPoint] = useState<SgdbItem | null>(null);
	const [art, setArt] = useState<ArtState | null>(null);
	const [stamp, setStamp] = useState(() => Date.now());
	const [own, setOwn] = useState<string | null>(null);
	const [query, setQuery] = useState('');
	const [results, setResults] = useState<SgdbGame[] | null>(null);
	const [searchMsg, setSearchMsg] = useState('');
	const [status, setStatus] = useState<{ text: string; tone?: 'ok' | 'bad' } | null>(null);
	const [busy, setBusy] = useState(false);
	const [armed, setArmed] = useState(false);
	const [armedOwn, setArmedOwn] = useState(false);
	const armTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const token = useRef(0);
	const info = SLOTS.find((s) => s.slot === slot)!;
	const spec = SGDB_SPEC[slot];
	const target: SgdbTarget | null = game ? { by: 'game', id: game.id } : real ? { by: 'steam', id: real } : null;
	const targetKey = target ? `${target.by}:${target.id}` : '';

	const refreshArt = useCallback(async () => {
		setArt(await getArtState(appid));
		setStamp(Date.now());
	}, [appid]);
	useEffect(() => void refreshArt(), [refreshArt]);
	useEffect(() => {
		const on = (): void => void refreshArt();
		window.addEventListener('gpe-art-changed', on);
		return () => window.removeEventListener('gpe-art-changed', on);
	}, [refreshArt]);

	// Steam's own picture of the slot, for the comparison
	useEffect(() => {
		let dead = false;
		setOwn(null);
		if (!real) return undefined;
		void (async () => {
			const u = slot === 'icon' ? (await getIconUrls(real))?.show ?? null : (await candidateUrls(info, real))[0] ?? null;
			if (!dead) setOwn(u);
		})();
		return () => {
			dead = true;
		};
	}, [slot, real, info]);

	const fetchPage = useCallback(
		async (p: number) => {
			if (!target) return;
			const mine = ++token.current;
			setLoading(true);
			if (p === 0) setError(null);
			const r = await loadPictures(slot, target, filters, p);
			if (mine !== token.current) return;
			setLoading(false);
			if ('error' in r) return setError({ text: r.error, noKey: r.noKey });
			setItems((cur) => (p === 0 ? r.data : [...cur, ...r.data]));
			setPage(p);
			setMore(r.data.length >= 50);
		},
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[slot, targetKey, filters],
	);
	useEffect(() => {
		setItems([]);
		setSel(null);
		setPoint(null);
		setMore(false);
		setStatus(null);
		void fetchPage(0);
	}, [fetchPage]);

	// the name search: results appear a moment after typing stops
	useEffect(() => {
		const q = query.trim();
		if (q.length < 2) {
			setResults(null);
			setSearchMsg('');
			return undefined;
		}
		const t = setTimeout(async () => {
			const r = await searchGames(q);
			if ('error' in r) {
				setResults(null);
				return setSearchMsg(r.error);
			}
			setResults(r.data.slice(0, 8));
			setSearchMsg(r.data.length ? '' : 'No game by that name.');
		}, 420);
		return () => clearTimeout(t);
	}, [query]);

	const hasFile = !!art?.[slot];
	const custom = slot === 'icon' ? false : hasFile && !isOurOfficial(appid, slot, art?.[slot]);
	const current = slot === 'icon' ? currentIconSrc(appid) ?? null : customArtUrl(art?.[slot], stamp);
	const flipUrl = current ?? own;
	const f = filters;
	const styleList = f.styles[slot] ?? spec.styles;
	const dimList = f.dims[slot] ?? spec.dims;
	const changed = (f.styles[slot] && f.styles[slot].length < spec.styles.length) || (spec.dims.length > 0 && f.dims[slot] && f.dims[slot].length < spec.dims.length) || f.nsfw || !f.humor || f.epilepsy || (canAnimate(slot) && (!f.staticArt || !f.animatedArt));
	const setF = (next: SgdbFilters) => {
		setFilters(next);
		saveFilters(next);
	};
	const toggleIn = (list: string[], all: string[], v: string) => {
		const next = list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
		return next.length === 0 || next.length === all.length ? all : next;
	};

	const apply = async () => {
		if (!sel) return;
		if (custom && !armed) {
			setArmed(true);
			clearTimeout(armTimer.current);
			armTimer.current = setTimeout(() => setArmed(false), 3500);
			return;
		}
		setArmed(false);
		setBusy(true);
		setStatus({ text: 'Downloading and applying…' });
		const r = await applySgdb(info, appid, sel, hasFile);
		setBusy(false);
		setStatus(r === 'applied' ? { text: `Applied as the ${info.label.toLowerCase()}`, tone: 'ok' } : r === 'locked' ? { text: 'The icon is locked: unlock it to replace it', tone: 'bad' } : { text: 'Could not apply that picture (the download failed, or it is over 40 MB). Try another or try again', tone: 'bad' });
		await refreshArt();
	};

	/** Steam's own picture of the slot as the artwork (counts as official, not custom, so it can be refreshed later without a question). */
	const useOwn = async () => {
		if (!real) return;
		if (custom && !armedOwn) {
			setArmedOwn(true);
			setTimeout(() => setArmedOwn(false), 3500);
			return;
		}
		setArmedOwn(false);
		setBusy(true);
		setStatus({ text: 'Applying Steam’s own…' });
		const r = await applyOfficial(info, appid, real, hasFile);
		setBusy(false);
		setStatus(r === 'applied' ? { text: `Steam’s own is now the ${info.label.toLowerCase()}`, tone: 'ok' } : r === 'locked' ? { text: 'The icon is locked: unlock it to replace it', tone: 'bad' } : r === 'missing' ? { text: 'Steam has no picture for this slot', tone: 'bad' } : { text: 'Could not apply Steam’s own picture', tone: 'bad' });
		await refreshArt();
	};

	// the preview window: what the mouse is on, else what is selected, else what the slot shows now
	const big = point ? { url: point.thumb, fallback: null, caption: 'Under the mouse', item: point } : sel ? { url: sel.url, fallback: sel.thumb, caption: 'Selected', item: sel } : flipUrl ? { url: flipUrl, fallback: null, caption: current ? 'Applied now' : 'Steam’s own', item: null } : null;

	// the comparison card: hovering the big picture, "Applied now" or "Steam's own" in the left window shows all three large over the grid window
	const peekAnchor = useRef<HTMLElement | null>(null);
	const hoverCompare = (el: HTMLElement | null) => {
		if (!el) {
			hidePeek(peekAnchor.current ?? undefined);
			peekAnchor.current = null;
			return;
		}
		peekAnchor.current = el;
		const [rw, rh] = RATIO[slot].split('/').map((n) => Number(n.trim()));
		const ratio = rw / rh;
		showPeek(el, {
			title: `Compare · ${info.label}`,
			fit: { ratio, maxW: 1400 },
			stack: ratio >= 2 ? 'column' : 'row',
			area: () => el.closest('.gpe-sgdb-stage')?.querySelector('.gpe-sgdb')?.getBoundingClientRect(),
			cards: [
				{ label: sel ? 'Selected' : 'Selected (none yet)', url: sel ? sel.url : null, empty: 'Click a picture to select it' },
				{ label: 'Applied now', url: current, kind: 'current', empty: slot === 'icon' ? 'From the exe' : 'Nothing set' },
				{ label: 'Steam’s own', url: own, kind: 'official', empty: real ? 'Steam has none' : 'No Steam match' },
			],
		});
	};
	useEffect(() => () => hidePeek(), []);

	return (
		<div className="gpe-sgdb-stage" data-slot={slot}>
			<aside className="gpe-emu-page gpe-sgdb-prev" aria-label="Preview">
				<div className="gpe-sgdb-prevhead">
					<span>Preview</span>
					<span className="gpe-sgdb-prevcap">{big ? big.caption : ''}</span>
				</div>
				<div className="gpe-sgdb-prevbody">
					<PreviewImg url={big?.url ?? null} fallback={big?.fallback} slot={slot} empty="Point at a picture to see it here" onHover={big ? hoverCompare : undefined} />
					{big?.item && (
						<div className="gpe-sgdb-prevmeta">
							<div>{`${pretty(big.item.style)} · ${big.item.width}×${big.item.height}${big.item.animated ? ' · animated' : ''}`}</div>
							<div className="gpe-sgdb-selvotes">{`▲ ${big.item.upvotes} · ▼ ${big.item.downvotes}${big.item.author?.name ? ` · by ${big.item.author.name}` : ''}`}</div>
						</div>
					)}
					<div className="gpe-sgdb-prevsmall">
						<Frame label="Applied now" url={current} slot={slot} empty={slot === 'icon' ? 'From the exe' : 'Nothing set'} onHover={hoverCompare} />
						<Frame label="Steam’s own" url={own} slot={slot} empty={real ? 'Steam has none' : 'No Steam match'} onHover={hoverCompare} />
					</div>
					<div className="gpe-sgdb-hint">Click a picture to select it. Hold the mouse on one to flip it to what is applied now. Point at the big picture, “Applied now” or “Steam’s own” to compare all three large.</div>
				</div>
			</aside>
		<div className="gpe-emu-page gpe-sgdb" role="dialog" aria-label="SteamGridDB">
			<div className="gpe-sgdb-top">
				<span className="gpe-sgdb-brand">SteamGridDB</span>
				<span className="gpe-sgdb-dot">·</span>
				<span className="gpe-sgdb-game" title={game ? `Showing ${game.name} (not the matched game)` : name}>
					{game ? game.name : name}
				</span>
				{game && (
					<button type="button" className="gpe-sgdb-back" onClick={() => setGame(null)} title="Back to the matched game">
						{real ? 'back to ' + name : 'clear'}
					</button>
				)}
				<span className="gpe-sgdb-dot">·</span>
				<div className="gpe-sgdb-tabs" role="tablist">
					{SLOTS.map((s) => (
						<button key={s.slot} type="button" role="tab" aria-selected={s.slot === slot} className={`gpe-emu-cat ${s.slot === slot ? 'on' : ''}`} onClick={() => setSlot(s.slot)}>
							{s.slot === 'capsule' ? 'Capsule' : s.slot === 'wide' ? 'Wide' : s.slot === 'hero' ? 'Hero' : s.slot === 'logo' ? 'Logo' : 'Icon'}
						</button>
					))}
				</div>
				<span style={{ flex: 1 }} />
				<div className="gpe-sgdb-search">
					<TextInput value={query} onChange={(e) => setQuery(e.target.value)} onClear={() => (setQuery(''), setResults(null))} placeholder="Search another game" />
					{(results || searchMsg) && (
						<div className="gpe-sgdb-results">
							{searchMsg && <div className="gpe-sgdb-rmsg">{searchMsg}</div>}
							{results?.map((g) => (
								<button key={g.id} type="button" onClick={() => (setGame(g), setQuery(''), setResults(null))}>
									{g.name}
									{g.verified ? <span title="Verified on SteamGridDB"> ✓</span> : null}
								</button>
							))}
						</div>
					)}
				</div>
				<button type="button" className={`gpe-sgdb-filterbtn ${filtersOpen ? 'open' : ''}`} aria-expanded={filtersOpen} onClick={() => setFiltersOpen((o) => !o)}>
					Filters{changed ? <i className="gpe-sgdb-changed" title="Filters are on" /> : null}
				</button>
				<button type="button" className="gpe-emu-page-x" aria-label="Close (Esc)" title="Close (Esc)" onClick={closeSgdbBrowser}>
					<span />
					<span />
				</button>
			</div>
			<Collapse open={filtersOpen}>
					<div className="gpe-sgdb-filters">
						<div className="gpe-sgdb-frow">
							<span>Style</span>
						{spec.styles.map((s) => (
							<Chip key={s} on={styleList.includes(s)} onClick={() => setF({ ...f, styles: { ...f.styles, [slot]: toggleIn(styleList, spec.styles, s) } })}>
								{STYLE_NAMES[s] ?? pretty(s)}
							</Chip>
						))}
					</div>
					{spec.dims.length > 0 && (
						<div className="gpe-sgdb-frow">
							<span>Size</span>
							{spec.dims.map((d) => (
								<Chip key={d} on={dimList.includes(d)} onClick={() => setF({ ...f, dims: { ...f.dims, [slot]: toggleIn(dimList, spec.dims, d) } })}>
									{d}
								</Chip>
							))}
						</div>
					)}
						{canAnimate(slot) && (
							<div className="gpe-sgdb-frow">
								<span>Type</span>
								<Chip on={f.staticArt} onClick={() => setF(f.staticArt && !f.animatedArt ? f : { ...f, staticArt: !f.staticArt })}>
									Static
								</Chip>
								<Chip on={f.animatedArt} onClick={() => setF(f.animatedArt && !f.staticArt ? f : { ...f, animatedArt: !f.animatedArt })} title="Animated pictures (webp). They play in your library; ones over 10 MB cannot be applied.">
									Animated
								</Chip>
							</div>
						)}
						<div className="gpe-sgdb-frow">
							<span>Show</span>
						<Chip on={f.nsfw} onClick={() => setF({ ...f, nsfw: !f.nsfw })}>Adult content</Chip>
						<Chip on={f.humor} onClick={() => setF({ ...f, humor: !f.humor })}>Humor</Chip>
						<Chip on={f.epilepsy} onClick={() => setF({ ...f, epilepsy: !f.epilepsy })} title="Pictures flagged as flashing">
							Flashing
						</Chip>
</div>
				</div>
			</Collapse>
			<div className="gpe-sgdb-body">
				<div className="gpe-sgdb-gridwrap">
					{error ? (
						<div className="gpe-sgdb-msg">
							<div>{error.text}</div>
							{(error.noKey || !getSgdbKey()) && (
								<Btn variant="primary" onClick={() => (closeSgdbBrowser(), openPluginSettings())}>
									Open the plugin settings
								</Btn>
							)}
							{!error.noKey && <Btn onClick={() => void fetchPage(0)}>Try again</Btn>}
						</div>
					) : !target ? (
						<div className="gpe-sgdb-msg">This game is not matched to a Steam game yet. Search for it by name above.</div>
					) : (
						<>
							<div className="gpe-sgdb-grid" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${CELL[slot]}px, 1fr))` }}>
								{items.map((it) => (
									<Thumb key={it.id} item={it} slot={slot} selected={sel?.id === it.id} flipped={hold === it.id} flipUrl={flipUrl} onSelect={(i) => (setSel(i), setStatus(null), setArmed(false))} onHold={setHold} onPoint={setPoint} />
								))}
							</div>
							{loading && <div className="gpe-sgdb-note">Loading…</div>}
							{!loading && items.length === 0 && <div className="gpe-sgdb-note">SteamGridDB has nothing for this slot with these filters.{changed ? ' Try the Filters.' : ''}</div>}
							{more && !loading && (
								<div style={{ textAlign: 'center', padding: 10 }}>
									<Btn onClick={() => void fetchPage(page + 1)}>Load more</Btn>
								</div>
							)}
						</>
					)}
				</div>
			</div>
				<div className="gpe-sgdb-bottom">
					<div className="gpe-sgdb-selinfo">
						{sel ? (
							<>
								<div>{`${pretty(sel.style)} · ${sel.width}×${sel.height}${sel.animated ? ' · animated' : ''}${sel.author?.name ? ` · by ${sel.author.name}` : ''}`}</div>
								<div className="gpe-sgdb-selvotes">▲ {sel.upvotes} · ▼ {sel.downvotes}</div>
							</>
						) : (
							<div className="gpe-sgdb-selvotes">Select a picture</div>
						)}
					</div>
					<span style={{ flex: 1 }} />
					{status && <span className={`gpe-sgdb-status ${status.tone ?? ''}`}>{status.text}</span>}
					<span className="gpe-sgdb-open">
						<span>Open on SteamGridDB</span>
						<Btn disabled={!target} onClick={(e: React.MouseEvent) => target && openInBrowser(e, sgdbGameUrl(target))} title="This game's page on steamgriddb.com">
							Game
						</Btn>
						<Btn disabled={!sel} onClick={(e: React.MouseEvent) => sel && openInBrowser(e, sgdbPageUrl(slot, sel))} title={sel ? 'The selected picture on steamgriddb.com' : 'Select a picture first'}>
							Artwork
						</Btn>
					</span>
					<Btn disabled={!real || (!own && slot !== 'icon') || busy} onClick={() => void useOwn()} title={!real ? 'No Steam match' : !own && slot !== 'icon' ? 'Steam has no picture for this slot' : armedOwn ? 'Click again to replace what is applied now' : `Use Steam’s own ${info.label.toLowerCase()} (counts as the official one)`}>
						{armedOwn ? 'Replace?' : 'Use Steam’s own'}
					</Btn>
					<Btn variant="primary" tone="accent" disabled={!sel || busy} onClick={() => void apply()} style={{ minWidth: 120 }} title={armed ? 'Click again to replace what is applied now' : `Apply the selected picture as the ${info.label.toLowerCase()}`}>
							{armed ? 'Replace?' : busy ? 'Applying…' : 'Apply'}
						</Btn>
				</div>
		</div>
		</div>
	);
}
