import { useEffect, useMemo, useRef, useState } from 'react';
import { openInBrowser } from './openLink';
import { canAnimate, getSgdbKey, loadFilters, loadPictures, sgdbGameUrl, sgdbPageUrl, type SgdbGame, type SgdbItem, pickUp, standStill } from './sgdb';
import { Btn, TextInput } from './ui';
import { Chip, Ico, Seg, ZoomBtn } from './studioParts';
import { SavedGrid, SavedToggle, SaveBtn } from './studioSavedUi';
import { findInLibrary, NOT_IN_LIBRARY, pretty, sizeCell, useStudio, type SizeKey } from './studioState';
import { SLOTS, type ArtSlot } from './artwork';
import { CAPSULE_ONLY, NO_STEAM_PIC } from './tipText';

/** The SteamGridDB half of the studio: header (brand, game, search, filters, close), tabs row, the pictures, the footer with the actions. */

const STYLE_NAMES: Record<string, string> = { alternate: 'Alternate', blurred: 'Blurred', white_logo: 'White logo', material: 'Material', no_logo: 'No logo', official: 'Official', white: 'White', black: 'Black', custom: 'Custom' };
const isVideo = (u?: string | null) => !!u && /\.webm(\?|$)/i.test(u);
const SLOT_NAMES: Record<ArtSlot, string> = { capsule: 'Capsule', wide: 'Wide', hero: 'Hero', logo: 'Logo', icon: 'Icon' };

function Media({ url, playing, onError }: { url: string; playing?: boolean; onError?: () => void }) {
	const ref = useRef<HTMLVideoElement>(null);
	useEffect(() => {
		const v = ref.current;
		if (!v) return;
		if (playing) void v.play().catch(() => undefined);
		else {
			v.pause();
			standStill(v);
		}
	}, [playing, url]);
	// preload="metadata": a grid of animated pictures must not decode every clip at once (the big preview plays the chosen one)
	if (isVideo(url)) return <video key={url} ref={ref} src={url} muted loop playsInline autoPlay={playing} onLoadedData={(e) => !playing && standStill(e.currentTarget)} preload="metadata" onError={(e) => pickUp(e.currentTarget) || onError?.()} />;
	return <img src={url} alt="" loading="lazy" draggable={false} onError={onError} />;
}

function Tile({ item }: { item: SgdbItem }) {
	const s = useStudio();
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const held = useRef(false);
	const pressed = useRef(false);
	const box = useRef<HTMLDivElement>(null);
	const [ok, setOk] = useState(true);
	const [over, setOver] = useState(false);
	useEffect(() => () => clearTimeout(timer.current), []);
	const at = s.picks.findIndex((p) => p.id === item.id);
	const selected = s.ms ? at >= 0 : s.sel?.id === item.id && !s.ownSel;
	const flipped = s.hold === item.id;
	const end = (select: boolean, e?: React.PointerEvent) => {
		clearTimeout(timer.current);
		const wasPressed = pressed.current; // a click needs its press on this same tile
		pressed.current = false;
		if (held.current) {
			held.current = false;
			s.setHold(null);
		} else if (select && wasPressed) {
			if (s.ms || (e && (e.ctrlKey || e.metaKey || e.shiftKey))) s.togglePick(item, box.current?.querySelector('img,video'));
			else s.selectItem(item);
		}
	};
	return (
		<div
			ref={box}
			className={`gst-item ${selected ? 'sel' : ''} ${s.ms ? 'gst-ms' : ''} ${flipped ? 'flip' : ''} ${s.slot === 'logo' || s.slot === 'icon' ? 'checker' : ''}`}
			style={{ ['--ar' as any]: s.ar }}
			role="button"
			tabIndex={0}

			aria-label={`${pretty(item.style)} ${item.width} by ${item.height}`}
			onPointerDown={(e) => {
				if (e.button !== 0) return;
				pressed.current = true;
				held.current = false;
				// Held-press compare (flip the tile to what the slot shows now): retired, the magnetic card and the 3-way compare card replace it. Kept for later.
				// timer.current = setTimeout(() => {
				// 	held.current = true;
				// 	s.setHold(item.id);
				// }, 260);
			}}
			onPointerUp={(e) => end(true, e)}
			onPointerEnter={() => {
				setOver(true);
				if (!s.stackOn) s.setPoint(item);
			}}
			onPointerLeave={() => {
				setOver(false);
				s.setPoint(null);
				end(false);
			}}
			onPointerCancel={() => end(false)}
			onKeyDown={(e) => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), s.ms ? s.togglePick(item, box.current?.querySelector('img,video')) : s.selectItem(item))}
		>
			{flipped ? s.flipUrl ? <img src={s.flipUrl} alt="" draggable={false} /> : <span className="gpe-sgdb-none">Nothing set</span> : ok ? <Media url={item.thumb} playing={over} onError={() => setOk(false)} /> : <span className="gpe-sgdb-none">Could not load</span>}
			{item.animated && !flipped && <span className="gpe-sgdb-anim" style={{ left: 'auto', right: 5 }}>animated</span>}
			<button
				type="button"
				className={`gst-ckc ${at >= 0 ? 'on' : ''}`}
				aria-label={at >= 0 ? 'Remove from the selection' : 'Select several'}
				title={at >= 0 ? 'Remove from the selection' : 'Select several'}
				onPointerDown={(e) => e.stopPropagation()}
				onPointerUp={(e) => e.stopPropagation()}
				onClick={(e) => (e.stopPropagation(), s.togglePick(item, box.current?.querySelector('img,video')))}
			>
				{at >= 0 ? at + 1 : ''}
			</button>
			{!flipped && <SaveBtn on={s.isPicSaved(item)} onToggle={() => void s.toggleSavePic(item)} />}
				{!flipped && <ZoomBtn save={{ on: s.isPicSaved(item), toggle: () => void s.toggleSavePic(item) }} src={isVideo(item.url) ? item.thumb : item.url} fb={item.thumb} info={[`${pretty(item.style)} · ${item.width}×${item.height}`, item.author?.name ? `by ${item.author.name}` : '', `▲ ${item.upvotes} · ▼ ${item.downvotes}`].filter(Boolean)} />}
<span className="gpe-sgdb-info">{flipped ? (s.flipUrl ? 'Applied now' : 'Nothing set') : `${pretty(item.style)} · ${item.width}×${item.height} · ▲${item.upvotes}${item.author?.name ? ` · ${item.author.name}` : ''}`}</span>
		</div>
	);
}

/** Each search result's top capsule (null: SteamGridDB has none). Asked one game at a time (the plugin's web requests run one after another anyway),
 *  newest search first, and kept for the session. */
const thumbs = new Map<number, string | null>();
let thumbRun = 0;
function useResultThumbs(games: SgdbGame[] | null) {
	const [, bump] = useState(0);
	useEffect(() => {
		const run = ++thumbRun;
		void (async () => {
			for (const g of games ?? []) {
				if (run !== thumbRun) return; // typed on: the new results come first
				if (thumbs.has(g.id)) continue;
				const r = await loadPictures('capsule', { by: 'game', id: g.id }, loadFilters(), 0).catch(() => null);
				thumbs.set(g.id, r && !('error' in r) ? r.data.find((x: SgdbItem) => !x.nsfw)?.thumb ?? null : null);
				bump((n) => n + 1);
			}
		})();
	}, [games]);
}

function SearchPop() {
	const s = useStudio();
	useResultThumbs(s.searchOpen ? s.results : null);
	// one library scan per result list, not one per render (each thumbnail and keystroke renders again)
	const inLib = useMemo(() => new Set(s.free ? (s.results ?? []).filter((g) => findInLibrary(g.name)).map((g) => g.id) : []), [s.results, s.free]);
	const th = (g: SgdbGame) => {
		const u = thumbs.get(g.id);
		return u ? (
			<span className="th">
				<img src={u} alt="" loading="lazy" />
			</span>
		) : (
			<span className={`th ${thumbs.has(g.id) ? '' : 'wait'}`} style={{ background: `hsl(${(g.name.charCodeAt(0) * 53 + g.name.length * 17) % 360} 35% 28%)` }}>
				{g.name[0]}
			</span>
		);
	};
	const q = s.query.trim().toLowerCase();
	const on = s.searchOpen && (!!s.results || !!s.searchMsg);
	return (
		<div className={`gst-pop gst-popS ${on ? 'on' : ''}`} style={{ left: 'auto', right: 'calc(14px + 32px + 12px + 86px + 12px)' }}>
			{s.searchMsg && (
				<div className="gst-sh" style={{ textTransform: 'none', letterSpacing: 0, padding: 10 }}>
					{s.searchMsg}
				</div>
			)}
			{s.results && <div className="gst-sh">{s.results.length} games</div>}
			{s.results?.map((g, i) => {
				const at = q ? g.name.toLowerCase().indexOf(q) : -1;
				const year = (g as any).release_date ? new Date((g as any).release_date * 1000).getFullYear() : null;
				return (
					<button key={g.id} type="button" className={`gst-sr ${i === 0 ? 'hi' : ''}`} onClick={() => s.pickGame(g)}>
						{th(g)}
						<span className="nm">
							{at >= 0 ? (
								<>
									{g.name.slice(0, at)}
									<b>{g.name.slice(at, at + q.length)}</b>
									{g.name.slice(at + q.length)}
								</>
							) : (
								g.name
							)}
							{year ? <span className="gst-mut gst-tiny" style={{ display: 'block' }}>{year}</span> : null}
						</span>
						{inLib.has(g.id) ? <span className="gst-lib in">In library</span> : null}
						{g.verified ? (
							<span className="vf" title="Verified on SteamGridDB">
								<Ico n="verified" />
							</span>
						) : null}
					</button>
				);
			})}
			{on && (
				<div className="gst-shint">
					<span>
						<kbd>Esc</kbd> closes
					</span>
				</div>
			)}
		</div>
	);
}

function FiltersPop() {
	const s = useStudio();
	const { filters: f, spec, slot } = s;
	return (
		<div className={`gst-pop gst-popF ${s.filtersOpen ? 'on' : ''}`}>
			<div className="gst-frow">
				<span className="fl">Style</span>
				{spec.styles.map((st) => (
					<Chip key={st} on={s.styleList.includes(st)} onClick={() => s.setF({ ...f, styles: { ...f.styles, [slot]: s.toggleIn(s.styleList, spec.styles, st) } })}>
						{STYLE_NAMES[st] ?? pretty(st)}
					</Chip>
				))}
			</div>
			{spec.dims.length > 0 && (
				<div className="gst-frow">
					<span className="fl">Size</span>
					{spec.dims.map((d) => (
						<Chip key={d} on={s.dimList.includes(d)} onClick={() => s.setF({ ...f, dims: { ...f.dims, [slot]: s.toggleIn(s.dimList, spec.dims, d) } })}>
							{d}
						</Chip>
					))}
				</div>
			)}
			{canAnimate(slot) && (
				<div className="gst-frow">
					<span className="fl">Type</span>
					<Chip on={f.staticArt} onClick={() => s.setF(f.staticArt && !f.animatedArt ? f : { ...f, staticArt: !f.staticArt })}>
						Static
					</Chip>
					<Chip on={f.animatedArt} onClick={() => s.setF(f.animatedArt && !f.staticArt ? f : { ...f, animatedArt: !f.animatedArt })}>
						Animated
					</Chip>
				</div>
			)}
			<div className="gst-frow">
				<span className="fl">Show</span>
				<Chip on={f.nsfw} onClick={() => s.setF({ ...f, nsfw: !f.nsfw })}>
					Adult content
				</Chip>
				<Chip on={f.humor} onClick={() => s.setF({ ...f, humor: !f.humor })}>
					Humor
				</Chip>
				<Chip on={f.epilepsy} onClick={() => s.setF({ ...f, epilepsy: !f.epilepsy })} title="Pictures flagged as flashing">
					Flashing
				</Chip>
			</div>
			<div style={{ paddingTop: 8, borderTop: '1px solid var(--st-line)' }} className="gst-mut gst-tiny">
				Opens over the pictures: nothing below it moves.
			</div>
		</div>
	);
}

export function BrowseLayer() {
	const s = useStudio();
	const { slot } = s;
	const ms = s.ms && !s.savedShown; // a picture picked under Saved is one picture, whatever is picked in the grid
	const n = s.picks.length;
	const one = s.oneSel;
	const armed = !!s.armed && s.armed === (s.ownSel ? 'own' : String(one?.id));
	const capsule = slot === 'capsule';
	const searchBox = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!s.searchOpen && !s.filtersOpen) return undefined;
		const doc = searchBox.current?.ownerDocument;
		const on = (e: MouseEvent) => {
			const t = e.target as Element | null;
			if (!t?.closest('.gst-popF, .gst-popS, .gst-search, .gst-fbtn')) {
				s.setFiltersOpen(false);
				s.setSearchOpen(false);
			}
		};
		doc?.addEventListener('mousedown', on, true);
		return () => doc?.removeEventListener('mousedown', on, true);
	}, [s.searchOpen, s.filtersOpen]); // eslint-disable-line react-hooks/exhaustive-deps
	const cell = sizeCell(slot, s.size);
	const dis = (c: boolean) => (c ? ' dis' : '');
	// opened from "Browse SteamGridDB": the search box is where it starts
	useEffect(() => {
		if (!s.free || s.game) return undefined;
		const t = setTimeout(() => searchBox.current?.querySelector('input')?.focus(), 350);
		return () => clearTimeout(t);
	}, []); // eslint-disable-line react-hooks/exhaustive-deps
	return (
		<>
			<div className="gst-hd">
				<span className="gst-brand">
					<Ico n="grid" />
					SteamGridDB
				</span>
				{s.free && (s.game || !s.unbound) && (
					<span className={`gst-lib ${s.unbound ? '' : 'in'}`} title={s.unbound ? NOT_IN_LIBRARY : `Apply and Stylize act on ${s.name}`}>
						{s.unbound ? 'Not in your library' : 'In your library'}
					</span>
				)}
				{s.game && !s.free && (
					<button type="button" className="gst-back" onClick={s.unGame} title="Back to the matched game">
						<Ico n="back" />
						{s.real ? 'back to ' + s.name : 'clear'}
					</button>
				)}
				<span className="gst-gap" />
				<div className="gst-search" ref={searchBox}>
					<TextInput
						value={s.query}
						onChange={(e) => (s.setQuery(e.target.value), s.setSearchOpen(true), s.setFiltersOpen(false))}
						onFocus={() => (s.setSearchOpen(true), s.setFiltersOpen(false))}
						onClear={() => (s.setQuery(''), s.setResults(null))}
						placeholder={s.free ? 'Search any game' : 'Search another game'}
					/>
				</div>
				<button type="button" className={`gpe-btn gst-fbtn ${s.filtersOpen ? 'tone-accent' : ''}`} aria-expanded={s.filtersOpen} onClick={() => (s.setFiltersOpen(!s.filtersOpen), s.setSearchOpen(false))}>
					<span className="gst-btni">
						<Ico n="filter" />
						Filters
					</span>
					{s.changed ? <i className="gst-dot" title="Filters are on" /> : null}
				</button>
				<button type="button" className="gst-x gpe-x" aria-label="Close (Esc)" title="Close (Esc)" onClick={s.close}>
					<Ico n="x" />
				</button>
			</div>
			<div className="gst-hd2">
				<span className="l">
					{ms ? (
						<>
							<b style={{ color: 'inherit' }}>{n}</b> selected
							{n > 0 && (
								<>
									{' · '}
									<button type="button" className="gst-back" onClick={s.clearPicks}>
										Clear
									</button>
								</>
							)}
						</>
					) : (
						`${s.items.length ? s.items.length + (s.more ? '+' : '') + ' ' : ''}${slot === 'capsule' ? 'capsules' : slot + 's'}`
					)}
				</span>
				<div className="gst-tabs" role="tablist">
					{SLOTS.map((x) => (
						<button key={x.slot} type="button" role="tab" aria-selected={x.slot === slot} className={`gst-tab ${x.slot === slot ? 'on' : ''}`} onClick={() => s.setSlot(x.slot)}>
							{SLOT_NAMES[x.slot]}
						</button>
					))}
				</div>
				<span className="r">
					<SavedToggle />
					<Btn tone={ms ? 'accent' : undefined} className="sm" onClick={s.toggleMs}>
						<span className="gst-btni">
							<Ico n="select" />
							Select several
						</span>
					</Btn>
					<span style={{ marginLeft: 6 }}>Size</span>
					<Seg<SizeKey> value={s.size} items={[{ v: 'S', label: 'S' }, { v: 'M', label: 'M' }, { v: 'L', label: 'L' }]} onChange={s.setSize} />
				</span>
			</div>
			<div className="gst-gwrap">
				{s.savedOpen ? (
						<SavedGrid half="browse" />
					) : s.error ? (
					<div className="gpe-sgdb-msg">
						<div>{s.error.text}</div>
						{!s.error.noKey && <Btn variant="primary" onClick={() => void s.fetchPage(0)}>Try again</Btn>}
						{(s.error.noKey || !getSgdbKey()) && (
							<Btn variant={s.error.noKey ? 'primary' : undefined} onClick={() => (s.close(), void import('./sgdb').then((m) => m.openPluginSettings()))}>
								{s.error.noKey ? 'Open the plugin settings' : 'Add an API key (optional)'}
							</Btn>
						)}
					</div>
				) : !s.target && s.free ? (
					<div className="gpe-sgdb-msg">
						<div>Search SteamGridDB for any game above.</div>
						<div className="gst-mut gst-tiny">A game in your library can be applied and stylized. Any other can be saved and bookmarked; its bookmarks move to it when you add it.</div>
					</div>
				) : !s.target ? (
					<div className="gpe-sgdb-msg">SteamGridDB found no game by this name. Search for it above (try a shorter or the original name).</div>
				) : (
					<>
						<div className="gst-grid" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${cell}px, 1fr))` }}>
							{s.items.map((it) => (
								<Tile key={it.id} item={it} />
							))}
						</div>
						{s.loading && <div className="gpe-sgdb-note">Loading…</div>}
						{!s.loading && s.items.length === 0 && <div className="gpe-sgdb-note">SteamGridDB has nothing for this slot with these filters.{s.changed ? ' Try the Filters.' : ''}</div>}
						{s.more && !s.loading && (
							<div style={{ textAlign: 'center', padding: 10 }}>
								<Btn onClick={() => void s.fetchPage(s.page + 1)}>Load more</Btn>
							</div>
						)}
					</>
				)}
			</div>
			<div className="gst-foot">
				{ms ? (
					<>
						<div className="gst-sel1">
							<b>{n ? `${n} picture${n > 1 ? 's' : ''} selected` : 'Nothing selected'}</b>
							<br />
							<span className="gst-mut gst-tiny">Apply needs exactly one</span>
						</div>
						{n > 0 && (
							<div className="gst-picks">
								<span className="gst-stk">
									{s.picks.slice(-5).map((p) => (
										<img key={p.id} src={p.thumb} alt="" />
									))}
								</span>
								<Btn className="sm ico" onClick={s.clearPicks} title="Clear the selection">
									<Ico n="x" />
								</Btn>
							</div>
						)}
					</>
				) : (
					<div className="gst-sel1" title={one ? `${pretty(one.style)} · ${one.width}×${one.height}${one.author?.name ? ` · by ${one.author.name}` : ''}` : undefined}>
						{one ? (
							<>
								<b>{`${pretty(one.style)} · ${one.width}×${one.height}${one.animated ? ' · animated' : ''}${one.author?.name ? ` · by ${one.author.name}` : ''}`}</b>
								<br />
								<span className="gst-mut gst-tiny">▲ {one.upvotes} · ▼ {one.downvotes}</span>
							</>
						) : (
							<span className="gst-mut gst-tiny">{s.ownSel ? 'Steam’s own picture (official art)' : 'Select a picture'}</span>
						)}
					</div>
				)}
				<span className="gst-gap" />
				{s.status && <span className={`gst-status ${s.status.tone ?? ''}`} title={s.status.text}>{s.status.text}</span>}
				<span className="gst-openon" style={ms ? { opacity: 0.38 } : undefined}>
					Open on SteamGridDB
					<Btn className={`sm${dis(ms || !s.target)}`} onClick={(e: React.MouseEvent) => s.target && openInBrowser(e, sgdbGameUrl(s.target))} title="Open game on SteamGridDB">
						Game
					</Btn>
					<Btn className={`sm${dis(ms || !one)}`} onClick={(e: React.MouseEvent) => one && openInBrowser(e, sgdbPageUrl(slot, one))} title={one ? 'Open picture on SteamGridDB' : 'Select a picture first'}>
						Artwork
					</Btn>
				</span>
				<Btn className={dis(s.ms || !s.real || (!s.own && slot !== 'icon') || s.busy)} onClick={s.selectOwn} title={!s.real ? 'No Steam match' : !s.own && slot !== 'icon' ? NO_STEAM_PIC : `Steam’s Official ${s.info.label} Artwork`}>
					{s.ownSel ? 'Default ✓' : 'Select Default'}
				</Btn>
				<Btn className={dis(ms ? n === 0 : !one)} onClick={() => void s.savePictures()} title={ms && n > 1 ? `Save ${n} pictures as a zip` : 'Save this picture'}>
					<span className="gst-btni">
						<Ico n="down" />
						{ms && n > 1 ? `Save ${n}…` : 'Save…'}
					</span>
				</Btn>
				<Btn tone="accent" className={dis(!capsule || (ms ? n === 0 : !one && !s.ownSel && !s.real))} onClick={s.goStyle} title={capsule ? undefined : CAPSULE_ONLY}>
					<span className="gst-btni">
						<Ico n="wand" />
						Stylize
						{ms && n > 0 && <span className="gst-cnt">{n}</span>}
					</span>
				</Btn>
				<Btn variant="primary" tone="accent" className={dis(s.unbound || s.busy || (ms ? n !== 1 : !one && !s.ownSel))} onClick={() => void s.apply()} style={{ minWidth: 104 }} title={s.unbound ? NOT_IN_LIBRARY : ms && n !== 1 ? 'Select one picture to apply' : armed ? 'Click again to replace current' : `Apply the selected picture as the ${s.info.label.toLowerCase()}`}>
					{armed ? 'Replace?' : s.busy ? 'Applying…' : 'Apply'}
				</Btn>
			</div>
			<SearchPop />
			<FiltersPop />
		</>
	);
}
