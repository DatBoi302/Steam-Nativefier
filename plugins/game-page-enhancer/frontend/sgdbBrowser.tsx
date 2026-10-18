import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { hidePeek, showPeek } from './artPeek';
import { candidateUrls, customArtUrl, getArtState, getIconUrls, isOurOfficial, SLOTS, type ArtSlot, type ArtState } from './artwork';
import { ensureStyles, getLibraryDocument } from './dom';
import { currentIconSrc } from './libraryList';
import { openInBrowser } from './openLink';
import { applySgdb, getSgdbKey, loadFilters, loadPictures, openPluginSettings, saveFilters, searchGames, SGDB_SPEC, sgdbPageUrl, type SgdbFilters, type SgdbGame, type SgdbItem, type SgdbTarget } from './sgdb';
import { Btn, Collapse, Icon, TextInput } from './ui';

/**
 * The SteamGridDB browser: community artwork for a game, one slot at a time (capsule, wide, hero, logo, icon), applied as the game's own custom
 * artwork. Opens over the game page like the emulator settings page. Top bar: name, slot tabs, search, filters. The grid shows each picture
 * with its style / size / votes along the bottom; holding the mouse on a picture flips it to what the slot holds now (or Steam's own picture)
 * so the two can be compared in place. The right column keeps "applied now", "selected" and "Steam's own" side by side; the bottom bar has the
 * action. Esc or Cancel closes; nothing is applied without a click on Apply.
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

function Thumb({ item, slot, selected, flipped, flipUrl, onSelect, onHold }: { item: SgdbItem; slot: ArtSlot; selected: boolean; flipped: boolean; flipUrl: string | null; onSelect: (i: SgdbItem) => void; onHold: (id: number | null) => void }) {
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const held = useRef(false);
	const [ok, setOk] = useState(true);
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
			onPointerLeave={() => end(false)}
			onPointerCancel={() => end(false)}
			onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onSelect(item))}
		>
			{flipped ? flipUrl ? <img src={flipUrl} alt="" draggable={false} /> : <span className="gpe-sgdb-none">Nothing set</span> : ok ? <img src={item.thumb} alt="" loading="lazy" draggable={false} onError={() => setOk(false)} /> : <span className="gpe-sgdb-none">Could not load</span>}
			<span className="gpe-sgdb-info">{flipped ? (flipUrl ? 'Applied now' : 'Nothing set') : `${pretty(item.style)} · ${item.width}×${item.height} · ▲${item.upvotes}`}</span>
		</div>
	);
}

function Frame({ label, url, slot, empty }: { label: string; url: string | null; slot: ArtSlot; empty: string }) {
	const [ok, setOk] = useState(true);
	useEffect(() => setOk(true), [url]);
	return (
		<div className="gpe-sgdb-frame">
			<div className="gpe-sgdb-flabel">{label}</div>
			<div className={`gpe-sgdb-fimg ${slot === 'logo' || slot === 'icon' ? 'checker' : ''}`} style={{ aspectRatio: RATIO[slot] }}>
				{url && ok ? <img src={url} alt="" draggable={false} onError={() => setOk(false)} /> : <span>{empty}</span>}
			</div>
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

function Browser({ appid, real, name, native, slot: slot0 }: SgdbOpen) {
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
	const [art, setArt] = useState<ArtState | null>(null);
	const [stamp, setStamp] = useState(() => Date.now());
	const [own, setOwn] = useState<string | null>(null);
	const [query, setQuery] = useState('');
	const [results, setResults] = useState<SgdbGame[] | null>(null);
	const [searchMsg, setSearchMsg] = useState('');
	const [status, setStatus] = useState<{ text: string; tone?: 'ok' | 'bad' } | null>(null);
	const [busy, setBusy] = useState(false);
	const [armed, setArmed] = useState(false);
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
	const changed = (f.styles[slot] && f.styles[slot].length < spec.styles.length) || (spec.dims.length > 0 && f.dims[slot] && f.dims[slot].length < spec.dims.length) || f.nsfw || !f.humor || f.epilepsy;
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
		setStatus(r === 'applied' ? { text: `Applied as the ${info.label.toLowerCase()}`, tone: 'ok' } : r === 'locked' ? { text: 'The icon is locked: unlock it to replace it', tone: 'bad' } : { text: 'Could not apply that picture. Try another or try again', tone: 'bad' });
		await refreshArt();
	};

	const peek = (el: HTMLElement | null) => {
		if (!el || !sel) return;
		showPeek(el, {
			title: info.label,
			fit: info.peek,
			cards: [
				{ label: 'Current', kind: 'current', url: current, empty: native ? 'Nothing set' : 'Nothing set: Steam shows its own' },
				{ label: 'Selected', kind: 'official', url: sel.url, empty: 'Nothing selected' },
			],
		});
	};

	return (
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
					<div className="gpe-sgdb-frow">
						<span>Show</span>
						<Chip on={f.nsfw} onClick={() => setF({ ...f, nsfw: !f.nsfw })}>Adult content</Chip>
						<Chip on={f.humor} onClick={() => setF({ ...f, humor: !f.humor })}>Humor</Chip>
						<Chip on={f.epilepsy} onClick={() => setF({ ...f, epilepsy: !f.epilepsy })} title="Pictures flagged as flashing">
							Flashing
						</Chip>
						<span className="gpe-sgdb-fnote">Static png / jpg only: Steam does not take animated pictures here.</span>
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
									<Thumb key={it.id} item={it} slot={slot} selected={sel?.id === it.id} flipped={hold === it.id} flipUrl={flipUrl} onSelect={(i) => (setSel(i), setStatus(null), setArmed(false))} onHold={setHold} />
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
				<div className="gpe-sgdb-side">
					<div className="gpe-sgdb-sidehead">Compare</div>
					<Frame label="Applied now" url={current} slot={slot} empty={slot === 'icon' ? 'From the exe' : 'Nothing set'} />
					<Frame label="Selected" url={sel ? sel.thumb : null} slot={slot} empty="Click a picture" />
					<Frame label="Steam’s own" url={own} slot={slot} empty={real ? 'Steam has none' : 'No Steam match'} />
					<div className="gpe-sgdb-hint">Hold the mouse on a picture to flip it to what is applied now.</div>
				</div>
			</div>
			<div className="gpe-sgdb-bottom">
				<span className="gpe-sgdb-mini" onMouseEnter={(e) => peek(e.currentTarget)} onMouseLeave={(e) => hidePeek(e.currentTarget)} style={{ aspectRatio: RATIO[slot] }}>
					{current ? <img src={current} alt="" draggable={false} /> : <i>none</i>}
				</span>
				<Icon name="chevron" size={16} />
				<span className="gpe-sgdb-mini" onMouseEnter={(e) => peek(e.currentTarget)} onMouseLeave={(e) => hidePeek(e.currentTarget)} style={{ aspectRatio: RATIO[slot] }}>
					{sel ? <img src={sel.thumb} alt="" draggable={false} /> : <i>none</i>}
				</span>
				<div className="gpe-sgdb-selinfo">
					{sel ? (
						<>
							<div>{`${pretty(sel.style)} · ${sel.width}×${sel.height}${sel.author?.name ? ` · by ${sel.author.name}` : ''}`}</div>
							<div className="gpe-sgdb-selvotes">▲ {sel.upvotes} · ▼ {sel.downvotes}</div>
						</>
					) : (
						<div className="gpe-sgdb-selvotes">Select a picture</div>
					)}
				</div>
				<span style={{ flex: 1 }} />
				{status && <span className={`gpe-sgdb-status ${status.tone ?? ''}`}>{status.text}</span>}
				<Btn disabled={!sel} onClick={(e: React.MouseEvent) => sel && openInBrowser(e, sgdbPageUrl(slot, sel))} title="Open this picture on steamgriddb.com">
					Open on SteamGridDB
				</Btn>
				<Btn variant="primary" tone="accent" disabled={!sel || busy} onClick={() => void apply()}>
					{armed ? `Replace the ${info.label.toLowerCase()}?` : busy ? 'Applying…' : `Apply ${info.slot === 'capsule' ? 'capsule' : info.slot === 'wide' ? 'wide capsule' : info.slot}`}
				</Btn>
				<Btn onClick={closeSgdbBrowser}>Cancel</Btn>
			</div>
		</div>
	);
}
