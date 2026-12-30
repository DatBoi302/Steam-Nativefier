import { picLoad, startAt } from './pics';
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getArtState } from './artwork';
import { getArtworkFor } from './autoArt';
import { asJson } from './bridge';
import { lacks, lastLook, letShortcutGo, lookForGames, setUpShortcut } from './consoleGames';
import { type GameKind, gameKind, KIND_NAMES } from './gameType';
import { consoleName } from './overlays';
import { importRecords, loadImportRecords, undoImport } from './importer';
import { getMissingShortcuts, onInstallStatus } from './libraryList';
import { SuggestionList, useLiveSearch } from './liveSearch';
import { PasteMatch } from './matchPanel';
import { getMatchInfo, getOverride, isExcluded, onMatchesChanged, refreshOverrideCache, type GuessCandidate } from './matchStore';
import { refreshCurrentPage } from './pageWatcher';
import { needsMatch } from './needsMatch';
import { usePrefTick } from './prefBus';
import * as P from './prefs';
import { breaks } from './diag/breaks';
import { pickAll, PickedCount, pickNext, PickedList } from './picking';
import { fitsSearch } from './gameSearch';
import { useArtStamp } from './gamePic';
import { useGlide, useHandover } from './glide';
import { hours } from './libraryCards';
import { Seg, Sel, Sw, useUi } from './settingsKit';
import { Glyph, KIND_COLOR } from './storeGlyphs';
import { resolveSteamId3 } from './steamUser';
import { matchByStoreId } from './storeOrigin';
import { Drop } from './motion';
import { useRowArt } from './rowArt';
import { Sym } from './symbols';
import { openGamePage } from './windowFront';
import { OverlayButton } from './overlayPicker';
import { Nothing } from './nothing';

/**
 * Settings > Non-Steam Games > Games: every non-Steam game, as covers or as a tight list that sorts, with the filters and the detail beside it.
 * Data comes from Steam's own app list (synchronous) and the plugin's match cache; a game's kind comes from gameType.ts only.
 * Covers are drawn in portions as the list is scrolled, each in a box of its final size, so nothing jumps.
 */

type Game = { appid: number; name: string };
const SHORTCUT = 1073741824;
const PORTION = 60;
/** The filters, as on Add Games. A console game is a standalone one to everything else (gameType.ts); here it has a place of its own. */
type Shelf = GameKind | 'console';
const SHELVES: Shelf[] = ['standalone', 'gog', 'itch', 'epic', 'xbox', 'console'];
const shelfName = (s: Shelf) => (s === 'console' ? 'Console' : KIND_NAMES[s]);
const SORT = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

const loopback = (file: string, stamp?: number) => `https://steamloopback.host/customimages/${file}${stamp ? '?t=' + stamp : ''}`;

function readGames(): Game[] {
	const store = (globalThis as any).appStore;
	const out: Game[] = [];
	try {
		for (const a of store?.allApps ?? []) if (a.app_type === SHORTCUT) out.push({ appid: a.appid >>> 0, name: String(a.display_name ?? a.appid) });
	} catch {
		/* the store is not ready: an empty list, read again on the next change */
	}
	return out.sort((a, b) => SORT.compare(a.name, b.name));
}

/** Stands in for artwork a game does not have: the mark of its store and its name on the theme's own panel, never an empty or black box. */
export const NoArt = ({ k, name, className = '' }: { k: string; name?: string; className?: string }) => (
	<i className={`gwy-none ${breaks.blackart ? 'black' : ''} ${className}`} style={{ ['--c' as string]: KIND_COLOR[k as GameKind] ?? 'var(--acc)' }}>
		<Glyph k={k} />
		{name && <span>{name}</span>}
	</i>
);

/** A picture of the game's own art: tries .png then .jpg of the grid name, else its stand-in. `row`: in a list. */
export function Pic({ appid, slot, className, alt = '', row }: { appid: number; slot: 'p' | '_hero' | '_logo'; className?: string; alt?: string; row?: boolean }) {
	const stamp = useArtStamp(appid);
	const at = (e: string) => loopback(`${appid}${slot}.${e}`, stamp);
	const first = () => (['png', 'jpg'] as const)[startAt([at('png'), at('jpg')])];
	const [ext, setExt] = useState<'png' | 'jpg' | null>(first);
	useEffect(() => setExt(first()), [appid, stamp]); // eslint-disable-line react-hooks/exhaustive-deps
	if (!ext) return <NoArt k={gameKind(appid)} name={alt} className={className} />;
	return <img className={className} alt={alt} {...picLoad(at(ext), row)} draggable={false} src={at(ext)} onError={() => setExt(ext === 'png' ? 'jpg' : null)} />;
}

/** What Steam's own list knows of a game. */
const playedOf = (appid: number): { min: number; last: number } => {
	const a = (globalThis as any).appStore?.GetAppOverviewByAppID?.(appid);
	return { min: Number(a?.minutes_playtime_forever) || 0, last: Number(a?.rt_last_time_played) || 0 };
};
const dayText = (t: number): string => {
	if (!t) return '';
	const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t * 1000).setHours(0, 0, 0, 0)) / 864e5);
	return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 7 ? `${days} days ago` : new Date(t * 1000).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
};
type SortBy = 'name' | 'store' | 'time' | 'last';
const COLUMNS: Array<[SortBy, string]> = [['name', 'Name'], ['store', 'Store'], ['time', 'Play Time'], ['last', 'Last Played']];
let lastSort: { by: SortBy; back: boolean } = { by: 'name', back: false }; // kept while Steam runs

type State = { need: boolean; label: string; missing: boolean; off: boolean };
function stateOf(g: Game, kind: GameKind): State {
	const missing = getMissingShortcuts().has(g.appid);
	const off = isExcluded(g.appid);
	const matched = !!getOverride(g.appid);
	if (matched) return { need: false, label: 'Steam page linked', missing, off };
	if (off) return { need: false, label: 'Marked not on Steam', missing, off };
	if (needsMatch(g.appid)) return { need: true, label: 'No Steam match', missing, off };
	return { need: false, label: `Uses its ${KIND_NAMES[kind]} page`, missing, off };
}

function useGames() {
	const [games, setGames] = useState<Game[]>(() => readGames());
	const [, tick] = useState(0);
	useEffect(() => {
		let dead = false;
		void loadImportRecords().then(() => !dead && tick((n) => n + 1));
		const again = () => !dead && (setGames(readGames()), tick((n) => n + 1));
		const off1 = onMatchesChanged(again);
		const off2 = onInstallStatus(() => !dead && tick((n) => n + 1));
		// Steam fills its app list a moment after start-up: read once more shortly after the first draw
		const t = setTimeout(again, 1500);
		return () => {
			dead = true;
			off1();
			off2();
			clearTimeout(t);
		};
	}, []);
	return games;
}

/** Looks the game up on Steam the way the match list does: a store id first, then by name. Resolves true when a match was applied. */
async function findOnSteam(g: Game, id3: string): Promise<boolean> {
	const byId = await matchByStoreId(g.appid, g.name).catch(() => null);
	if (byId) return true;
	const r = asJson<{ ok: boolean; applied?: boolean; results?: GuessCandidate[] }>(await backend.guess_appid_for_shortcut(g.appid, g.name, id3, true));
	return !!(r.ok && r.applied);
}

/** The artwork rules, beside the games they work on. The same settings as on the Artwork tab (prefs.ts holds them once). */
const RULES = [
	{ l: 'Fall back to the other source', get: () => !P.artNoFallback.get(), set: (v: boolean) => P.artNoFallback.set(!v) },
	{ l: 'Get artwork automatically', get: P.getArtOnMatch, set: P.setArtOnMatch },
	{ l: 'Replace official artwork', ...P.artReplaceOfficial },
	{ l: 'Replace custom artwork', ...P.artReplaceCustom },
	{ l: 'Replace stylized artwork', ...P.artReplaceStylized },
];
const FROM = [{ v: 'steam', l: 'Steam' }, { v: 'sgdb', l: 'SteamGridDB' }];
function ArtRules() {
	usePrefTick();
	const [, bump] = useState(0);
	const over = [P.artReplaceOfficial.get() && 'official', P.artReplaceCustom.get() && 'custom', P.artReplaceStylized.get() && 'stylized'].filter(Boolean);
	return (
		<Drop
			className="gwy-rules"
			head={
				<>
				Artwork Rules
				<small>
					{P.artPreferSgdb.get() ? 'SteamGridDB' : 'Steam'} · replaces {over.length === 3 ? 'everything' : over.length ? over.join(', ') : 'nothing'}
				</small>
				</>
			}
		>
			<div className="gwy-from">
				Preferred source
				<Seg opts={FROM} value={P.artPreferSgdb.get() ? 'sgdb' : 'steam'} onChange={(v) => (P.artPreferSgdb.set(v === 'sgdb'), bump((n) => n + 1))} label="Preferred source" cls="sm" />
			</div>
			{RULES.map((r) => (
				<label key={r.l}>
					{r.l}
					<Sw on={r.get()} onChange={(v) => (r.set(v), bump((n) => n + 1))} label={r.l} />
				</label>
			))}
			<p>Your own artwork is copied to a safe folder first, and a locked icon always stays.</p>
		</Drop>
	);
}

/** Search for the right Steam page in place: suggestions while typing, or a pasted store link. */
function Picker({ g, onDone }: { g: Game; onDone: () => void }) {
	const [query, setQuery] = useState(g.name);
	const live = useLiveSearch(query, true);
	return (
		<div className="gwy-pick">
			<input className="gs-inp" value={query} placeholder="Search Steam by name" aria-label="Search Steam by name" onChange={(e) => setQuery(e.target.value)} />
			<div className="gwy-hits"><SuggestionList query={query} results={live.results} loading={live.loading} error={live.error} onPick={(c) => void backend.set_override(g.appid, c.appid, c.name).then(onDone)} /></div>
			<PasteMatch appid={g.appid} />
		</div>
	);
}

/** Which of these the plugin added to Steam itself. */
export const removable = (ids: number[]): number[] => ids.filter((id) => breaks.removeown || importRecords()[String(id >>> 0)]?.made);

export function YourGames() {
	const ui = useUi();
	const games = useGames();
	const [kind, setKind] = useState<'all' | Shelf>('all');
	const [more, setMore] = useState('');
	const [view, setView] = useState(P.getGamesView);
	const [sort, setSort] = useState(lastSort);
	const [q, setQ] = useState('');
	const [chosen, setPicked] = useState<number[]>([]);
	const [shown, setShown] = useState(PORTION);
	const [busy, setBusy] = useState('');
	const last = useRef<number | null>(null);
	const grid = useRef<HTMLDivElement>(null);
	const end = useRef<HTMLDivElement>(null);
	const page = useRef<HTMLDivElement>(null);
	useHandover(page, '.gwy-cov');
	const art = useRowArt(grid);

	const rows = games.map((g) => {
		const k = gameKind(g.appid);
		const sys = consoleName(g.appid);
		return { g, k, sys, on: (sys && !breaks.noconsole ? 'console' : k) as Shelf };
	});
	const picked = chosen.filter((id) => rows.some((r) => r.g.appid === id)); // one that left Steam meanwhile is not picked any more
	const states = new Map<number, State>();
	for (const r of rows) states.set(r.g.appid, stateOf(r.g, r.k));
	const counts: Record<string, number> = { all: rows.length };
	for (const k of SHELVES) counts[k] = rows.filter((r) => r.on === k).length;
	const has = (f: (s: State) => boolean) => rows.filter((r) => f(states.get(r.g.appid)!)).length;

	const text = q.trim().toLowerCase();
	const list = rows.filter((r) => {
		const s = states.get(r.g.appid)!;
		if (kind !== 'all' && r.on !== kind) return false;
		if (more === 'need' && !s.need) return false;
		if (more === 'missing' && !s.missing) return false;
		if (more === 'off' && !s.off) return false;
		return !text || fitsSearch(text, r.g.name, KIND_NAMES[r.k], r.sys);
	});

	const asList = view === 'list';
	if (asList && sort.by !== 'name' && !breaks.gamesort) {
		const val = new Map(list.map((r) => [r.g.appid, sort.by === 'store' ? SHELVES.indexOf(r.on) : playedOf(r.g.appid)[sort.by === 'time' ? 'min' : 'last']]));
		list.sort((a, b) => val.get(a.g.appid)! - val.get(b.g.appid)!); // equal ones stay sorted by name
		if (sort.by !== 'store') list.sort((a, b) => val.get(b.g.appid)! - val.get(a.g.appid)!);
	}
	if (asList && sort.back) list.reverse();

	// the filter changed: back to the first portion, scrolled to the top
	useEffect(() => setShown(PORTION), [kind, more, text, sort]);
	useLayoutEffect(() => void (grid.current && (grid.current.scrollTop = 0)), [kind, more, text, sort]);
	useLayoutEffect(() => {
		// the other view: the picked game stays in sight
		const on = picked.length ? grid.current?.querySelector('.on') : null;
		if (on) on.scrollIntoView({ block: 'nearest' });
		else if (grid.current) grid.current.scrollTop = 0;
	}, [view]); // eslint-disable-line react-hooks/exhaustive-deps
	const shot = useGlide(grid, [view, kind, more, text, sort.by, sort.back].join('|'));
	const sortBy = (by: SortBy) => {
		shot();
		setSort((lastSort = { by, back: sort.by === by && !sort.back }));
	};
	// the next portion appears when the end of the list comes near
	useEffect(() => {
		const el = end.current;
		if (!el || typeof IntersectionObserver === 'undefined') return undefined;
		const io = new IntersectionObserver(
			(e) => {
				if (e[0]?.isIntersecting) setShown((n) => n + PORTION);
			},
			{ root: grid.current, rootMargin: '400px' },
		);
		io.observe(el);
		return () => io.disconnect();
	}, [list.length, shown]);

	const shownIds = list.map((r) => r.g.appid);
	const click = (id: number, e: React.MouseEvent) => {
		const from = last.current;
		setPicked((p) => pickNext(p, shownIds, id, from, { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey }));
		last.current = id;
	};

	const selId = picked.length === 1 ? picked[0] : picked.length === 0 ? list[0]?.g.appid : undefined;
	const sel = selId === undefined ? undefined : rows.find((r) => r.g.appid === selId);
	const changed = useCallback(() => refreshOverrideCache().then(refreshCurrentPage), []);

	const matchThem = async (targets: Game[]) => {
		const id3 = (await resolveSteamId3()) ?? '';
		let ok = 0;
		let i = 0;
		for (const g of targets) {
			setBusy(`Looking on Steam… ${++i} of ${targets.length}`);
			// one marked "Not on Steam" may be looked for again; it keeps the mark when nothing is found
			const off = isExcluded(g.appid);
			if (off) await backend.set_excluded(JSON.stringify([g.appid]), false);
			if (await findOnSteam(g, id3).catch(() => false)) ok++;
			else if (off) await backend.set_excluded(JSON.stringify([g.appid]), true);
		}
		await changed();
		setBusy(`${ok} of ${targets.length} matched`);
		setTimeout(() => setBusy(''), 3500);
	};
	const artFor = async (ids: number[]) => {
		setBusy('Getting artwork…');
		const r = await getArtworkFor(ids, (i, of) => setBusy(`Getting artwork… ${i} of ${of}`)).catch((): null => null);
		const skipped = r?.unmatched ? `, ${r.unmatched} without a Steam match skipped` : '';
		setBusy(!r ? 'That did not work.' : r.pictures ? `${r.pictures} pictures set for ${r.games} ${r.games === 1 ? 'game' : 'games'}${skipped}` : `Nothing to change${skipped}`);
		setTimeout(() => setBusy(''), 5000);
	};
	const markOff = async (ids: number[]) => {
		await backend.set_excluded(JSON.stringify(ids), true);
		await changed();
		setPicked([]);
	};

	// only what the plugin added: a shortcut of the user's own is never taken away in bulk
	const ours = removable(picked);
	const takeOut = async () => {
		const n = ours.length;
		const rest = picked.length - n;
		const text = `${n === 1 ? 'It leaves' : 'They leave'} your Steam library. The ${n === 1 ? 'game itself and its' : 'games themselves and their'} saves stay.${rest ? ` ${rest === 1 ? 'The other one was' : `The other ${rest} were`} not added by the plugin and ${rest === 1 ? 'stays' : 'stay'}.` : ''}`;
		if (!(await ui.ask({ title: `Remove ${n} ${n === 1 ? 'game' : 'games'} from Steam?`, text, ok: `Remove ${n}`, danger: true }))) return;
		let done = 0;
		for (const id of ours) {
			setBusy(`Removing… ${done + 1} of ${n}`);
			await undoImport([id]).then(() => done++).catch((e) => console.warn('[GamePageEnhancer] remove: ' + String(e)));
		}
		setPicked([]);
		setBusy(done === n ? `${n} ${n === 1 ? 'game is' : 'games are'} no longer in Steam.` : `${done} of ${n} removed.`);
		setTimeout(() => setBusy(''), 5000);
	};

	const needList = rows.filter((r) => states.get(r.g.appid)!.need).map((r) => r.g);

	return (
		<div
			className="gwy"
			ref={page}
			tabIndex={-1}
			onKeyDown={(e) => {
				if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'a' || (e.target as Element).closest('input, textarea')) return;
				e.preventDefault();
				setPicked((p) => pickAll(p, shownIds));
			}}
		>
			<div className="gwy-bar">
				<Seg view cls="gwy-seg" label="Store" value={kind} onChange={(v) => (shot(), setKind(v as 'all' | Shelf))} opts={(['all', ...SHELVES] as const).map((k) => ({ v: k, l: k === 'all' ? 'All' : shelfName(k), n: String(counts[k]) }))} />
				<span className="gwy-more">
					<Sel
						label="Show"
						value={more}
						onChange={(v) => (shot(), setMore(String(v)))}
						opts={[
							{ v: '', l: `All (${rows.length})` },
							{ v: 'need', l: `Needs a match (${has((s) => s.need)})` },
							{ v: 'missing', l: `Not Installed (${has((s) => s.missing)})` },
							{ v: 'off', l: `Not on Steam (${has((s) => s.off)})` },
						]}
					/>
				</span>
				{more === 'need' && needList.length > 0 && (
					<button type="button" className="gs-btn" aria-busy={!!busy || undefined} onClick={() => matchThem(needList)}>
						Match All
					</button>
				)}
				<span className="gwy-sp" />
				<input className="gs-inp gwy-q" placeholder="Search" data-tip="Name, store or console" aria-label="Search games by name, store or console" value={q} onChange={(e) => (shot(), setQ(e.target.value))} />
				<Seg view cls="gwy-view" label="View" value={view} onChange={(v) => (shot(), P.setGamesView(v as 'covers' | 'list'), setView(v as 'covers' | 'list'))} opts={[{ v: 'covers', l: 'Covers', tip: 'Covers', sym: 'grid' }, { v: 'list', l: 'List', tip: 'List', sym: 'rows' }]} />
			</div>
			<div className="gwy-split">
				<div className="gwy-l">
				{asList && (
					<div className="gwy-head">
						<div>
							{COLUMNS.map(([by, name]) => (
								<button key={by} type="button" className={sort.by === by ? `on ${sort.back ? 'back' : ''}` : ''} aria-pressed={sort.by === by} onClick={() => sortBy(by)}>
									{name}
									<Sym name="fold" size={12} />
								</button>
							))}
						</div>
					</div>
				)}
				<div className={`gwy-cov ${asList ? 'list' : ''}`} ref={grid} {...art}>
					{list.slice(0, shown).map(({ g, k }) => {
						const s = states.get(g.appid)!;
						const p = asList ? playedOf(g.appid) : null;
						return (
							<button key={g.appid} data-k={g.appid} data-app={g.appid} data-art={asList ? g.appid : undefined} type="button" className={`${(picked.includes(g.appid) || (picked.length === 0 && g.appid === selId)) ? 'on' : ''} ${s.missing ? 'gone' : ''}`} title={g.name} aria-pressed={picked.includes(g.appid)} onClick={(e) => click(g.appid, e)}>
								<span className="gwy-img">
									<Pic row appid={g.appid} slot="p" alt={asList ? '' : g.name} />
								</span>
								<b>{g.name}</b>
								{s.need ? (
									<span className="gwy-st need">No Steam match</span>
								) : (
									<span className="gwy-st gwg-st" style={{ ['--c' as string]: KIND_COLOR[k] }}>
										<Glyph k={k} size={13} />
										{s.missing ? 'Not installed' : consoleName(g.appid) || KIND_NAMES[k]}
									</span>
								)}
								{p && <span className="gwy-num">{p.min ? hours(p.min) : ''}</span>}
								{p && <span className="gwy-num">{dayText(p.last)}</span>}
							</button>
						);
					})}
					{list.length === 0 && <div className="gwy-empty">{games.length ? <Nothing>{q.trim() ? 'No game fits this search.' : 'No game fits these filters.'}</Nothing> : <p>Reading your library…</p>}</div>}
					<div ref={end} className="gwy-end" />
				</div>
				</div>
				<div className="gwy-det-w">
					{picked.length > 1 ? (
						<div className="gwy-det">
							<div className="gwy-in many">
								<div className="gwy-fan">
									{picked.slice(0, 5).map((id) => (
										<Pic key={id} appid={id} slot="p" />
									))}
								</div>
								<PickedCount ids={picked} shown={shownIds} />
								<div className="gwy-act">
									<button type="button" className="gs-btn pri" disabled={!!busy} onClick={() => matchThem(rows.filter((r) => picked.includes(r.g.appid) && !r.sys).map((r) => r.g))}>
										Find On Steam
									</button>
									<button type="button" className="gs-btn" disabled={!!busy} title="Fills empty places. What else it may replace is set under Artwork." onClick={() => void artFor(picked)}>
										Get Artwork
									</button>
									<OverlayButton ids={picked} className="gs-btn" />
									{!picked.every(isExcluded) && (
										<button type="button" className="gs-btn" disabled={!!busy} title="Stops the search for these games" onClick={() => markOff(picked)}>
											Not On Steam
										</button>
									)}
									{!(breaks.pickhide && !ours.length) && (
										<button type="button" className="gs-btn" data-do="remove" disabled={!!busy || !ours.length} title="Only games the plugin added. The games and their saves stay." onClick={() => void takeOut()}>
											Remove {ours.length || ''} From Steam
										</button>
									)}
									<button type="button" className="gs-btn gh" onClick={() => setPicked([])}>
										Clear
									</button>
								</div>
								<p className="gwy-why">{ours.length === picked.length ? '' : ours.length ? `The plugin added ${ours.length} of these ${picked.length}. The rest were in Steam before and stay.` : 'All of these were in Steam before the plugin. Remove them in Steam itself.'}</p>
								<PickedList
									rows={picked.map((id) => {
										const r = rows.find((x) => x.g.appid === id)!;
										return { id, name: r.g.name, note: r.sys || KIND_NAMES[r.k], pic: <Pic row appid={id} slot="p" />, away: !shownIds.includes(id) };
									})}
									onDrop={(id: number) => setPicked((p) => p.filter((x) => x !== id))}
								/>
							</div>
						</div>
					) : sel ? (
						<Detail key={sel.g.appid} g={sel.g} k={sel.k} s={states.get(sel.g.appid)!} busy={!!busy} onFind={() => matchThem([sel.g])} onOff={() => markOff([sel.g.appid])} onArt={() => artFor([sel.g.appid])} onChanged={changed} />
					) : (
						<div className="gwy-det gwy-hint">Pick a game to see its details.</div>
					)}
					<ArtRules />
				</div>
			</div>
			<p className="gwy-tip" aria-live="polite">
				{busy || 'Hold Ctrl or Shift to pick several games, Ctrl+A picks all shown.'}
			</p>
		</div>
	);
}

function Detail({ g, k, s, busy, onFind, onOff, onArt, onChanged }: { g: Game; k: GameKind; s: State; busy: boolean; onFind: () => void; onOff: () => void; onArt: () => Promise<void>; onChanged: () => Promise<unknown> }) {
	const [picking, setPicking] = useState(false);
	const [art, setArt] = useState<number | null>(null);
	const [look, setLook] = useState(0);
	useEffect(() => {
		let dead = false;
		void getArtState(g.appid).then((a) => !dead && setArt(a ? Object.values(a).filter(Boolean).length : null));
		return () => {
			dead = true;
		};
	}, [g.appid, look]);
	// a console game: its setup is finished or undone here, once it is in Steam
	const isConsole = !!consoleName(g.appid);
	const cg = isConsole ? lastLook()?.games.find((c) => c.shortcut && c.shortcut >>> 0 === g.appid) : undefined;
	useEffect(() => {
		if (isConsole && !lastLook()) void lookForGames().then(() => setLook((n) => n + 1), () => undefined);
	}, [isConsole]);
	const [note, setNote] = useState('');
	const setup = cg && (lacks(cg) ? { l: 'Finish Setup', tip: 'Closes the emulator with the game and adds its achievements', run: () => setUpShortcut(cg.shortcut!, cg) } : cg.linked ? { l: 'Unlink', tip: 'The shortcut stays, without these achievements', run: () => letShortcutGo(cg) } : undefined);
	const done = () => {
		setPicking(false);
		void onChanged();
	};
	const info = getMatchInfo(g.appid);
	const played = playedOf(g.appid);
	const matched = !!getOverride(g.appid);
	const from = matched ? 'Steam' : s.need ? 'Nothing yet' : KIND_NAMES[k];
	const search = picking || s.need;
	// the same lines for every game, so nothing moves from one to the next
	const facts: Array<[string, string]> = [
		['Page details from', from],
		['Matched by', matched ? (info?.source === 'store id' ? 'Store id' : info?.source === 'manual' ? 'You' : 'Name') : ''],
		['Artwork set', art === null ? '' : `${art} of 5`],
		['Play time', played.min ? hours(played.min) : ''],
		['Last played', dayText(played.last)],
		['Installed', s.missing ? 'No' : 'Yes'],
	];
	return (
		<div className="gwy-det">
			<div className="gwy-hi">
				<Pic appid={g.appid} slot="_hero" />
			</div>
			<div className="gwy-in tl">
				<span className="gwy-cv">
					<Pic appid={g.appid} slot="p" />
				</span>
				<div className="gwy-ti">
					<h2 title={g.name}>{g.name}</h2>
					<p className="gwy-mark gwy-st gwg-st" style={{ ['--c' as string]: KIND_COLOR[k] }}>
						<Glyph k={k} />
						{consoleName(g.appid) || KIND_NAMES[k]}
					</p>
				</div>
				<dl className="gwy-kv">
					{(breaks.panelhop ? facts.filter((f) => f[1]) : facts).map(([name, value]) => (
						<Fragment key={name}>
							<dt>{name}</dt>
							<dd className={value ? '' : 'no'}>{value || '–'}</dd>
						</Fragment>
					))}
				</dl>
				<div className="gwy-act">
					{picking ? (
						<>
							<button type="button" className="gs-btn" onClick={() => setPicking(false)}>
								Cancel
							</button>
							<button type="button" className="gs-btn gh" onClick={() => void backend.set_override(g.appid, null as unknown as number, '').then(done)}>
								Remove Match
							</button>
						</>
					) : matched ? (
						<>
							<button type="button" className="gs-btn" onClick={() => openGamePage(g.appid)}>
								Open Page
							</button>
							<button type="button" className="gs-btn" disabled={busy} onClick={() => void onArt().then(() => setLook((n) => n + 1))}>
								Get Artwork
							</button>
							<button type="button" className="gs-btn gh" onClick={() => setPicking(true)}>
								Change Match
							</button>
						</>
					) : s.need ? (
						<>
							<button type="button" className="gs-btn" disabled={busy} title="Takes the best fitting Steam page by itself" onClick={onFind}>
								Match For Me
							</button>
							<button type="button" className="gs-btn gh" title="Stops the search for this game" onClick={onOff}>
								Not On Steam
							</button>
						</>
					) : (
						<>
							<button type="button" className="gs-btn" onClick={() => openGamePage(g.appid)}>
								Open Page
							</button>
							{setup ? (
								<button type="button" className="gs-btn" disabled={busy} data-tip={note || setup.tip} onClick={() => void Promise.resolve(setup.run()).then((ok) => (setNote(ok === false ? 'Steam did not take the start options' : ''), lookForGames()), (e: unknown) => setNote('That did not work: ' + String(e))).then(() => setLook((n) => n + 1))}>
									{note ? 'Try Again' : setup.l}
								</button>
							) : (
								!isConsole && (
									<button type="button" className="gs-btn gh" disabled={busy} title="Looks for its Steam page by name" onClick={onFind}>
										Find On Steam
									</button>
								)
							)}
						</>
					)}
				</div>
				{search && <Picker g={g} onDone={done} />}
			</div>
		</div>
	);
}
