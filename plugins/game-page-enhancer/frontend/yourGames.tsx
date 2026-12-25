import { picLoad, startAt } from './pics';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getArtState } from './artwork';
import { getArtworkFor } from './autoArt';
import { asJson } from './bridge';
import { type GameKind, gameKind, KIND_NAMES } from './gameType';
import { consoleName } from './overlays';
import { loadImportRecords } from './importer';
import { getMissingShortcuts, onInstallStatus } from './libraryList';
import { SuggestionList, useLiveSearch } from './liveSearch';
import { PasteMatch } from './matchPanel';
import { getMatchInfo, getOverride, isExcluded, onMatchesChanged, refreshOverrideCache, type GuessCandidate } from './matchStore';
import { refreshCurrentPage } from './pageWatcher';
import { needsMatch } from './needsMatch';
import { usePrefTick } from './prefBus';
import * as P from './prefs';
import { matchCard } from './settingsCards';
import { Seg, Sel, Sw } from './settingsKit';
import { Glyph, KIND_COLOR } from './storeGlyphs';
import { resolveSteamId3 } from './steamUser';
import { matchByStoreId } from './storeOrigin';
import { Drop } from './motion';
import { Fold } from './ui';
import { openGamePage } from './windowFront';
import { OverlayButton } from './overlayPicker';

/**
 * Settings -> Library & artwork -> Your games: every non-Steam game as a cover, with the filters and the detail beside it.
 * Data comes from Steam's own app list (synchronous) and the plugin's match cache; a game's kind comes from gameType.ts only.
 * Covers are drawn in portions as the list is scrolled, each in a box of its final size, so nothing jumps.
 */

type Game = { appid: number; name: string };
const SHORTCUT = 1073741824;
const PORTION = 60;
const KINDS: GameKind[] = ['standalone', 'gog', 'itch', 'epic', 'xbox'];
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

const stampOf = (appid: number): number => {
	try {
		return (globalThis as any).appStore?.GetAppOverviewByAppID?.(appid)?.rt_custom_image_mtime ?? 0;
	} catch {
		return 0;
	}
};

/** A picture of the game's own art: tries .png then .jpg of the grid name, else leaves a flat box. */
function Pic({ appid, slot, className, alt = '' }: { appid: number; slot: 'p' | '_hero' | '_logo'; className?: string; alt?: string }) {
	const at = (e: string) => loopback(`${appid}${slot}.${e}`, stampOf(appid));
	const first = () => (['png', 'jpg'] as const)[startAt([at('png'), at('jpg')])];
	const [ext, setExt] = useState<'png' | 'jpg' | null>(first);
	useEffect(() => setExt(first()), [appid]); // eslint-disable-line react-hooks/exhaustive-deps
	if (!ext) return <i className={`gwy-none ${className ?? ''}`}>{alt}</i>;
	return <img className={className} alt={alt} {...picLoad(at(ext))} draggable={false} src={at(ext)} onError={() => setExt(ext === 'png' ? 'jpg' : null)} />;
}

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

const Tools = matchCard.custom;

/** The artwork rules, beside the games they work on. The same settings as on the Artwork tab (prefs.ts holds them once). */
const RULES = [
	{ l: 'Get artwork when a game is matched', get: P.getArtOnMatch, set: P.setArtOnMatch },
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
				Take artwork from
				<Seg opts={FROM} value={P.artPreferSgdb.get() ? 'sgdb' : 'steam'} onChange={(v) => (P.artPreferSgdb.set(v === 'sgdb'), bump((n) => n + 1))} label="Take artwork from" cls="sm" />
			</div>
			{RULES.map((r) => (
				<label key={r.l}>
					{r.l}
					<Sw on={r.get()} onChange={(v) => (r.set(v), bump((n) => n + 1))} label={r.l} />
				</label>
			))}
			<p>Empty places are always filled. Your own artwork is copied to a safe folder first, and a locked icon always stays.</p>
		</Drop>
	);
}

/** Search for the right Steam page in place: suggestions while typing, or a pasted store link. */
function Picker({ g, onDone, onCancel }: { g: Game; onDone: () => void; onCancel?: () => void }) {
	const [query, setQuery] = useState(g.name);
	const live = useLiveSearch(query, true);
	return (
		<div className="gwy-pick">
			<input className="gs-inp" value={query} placeholder="Search Steam by name" aria-label="Search Steam by name" onChange={(e) => setQuery(e.target.value)} />
			<SuggestionList query={query} results={live.results} loading={live.loading} error={live.error} onPick={(c) => void backend.set_override(g.appid, c.appid, c.name).then(onDone)} />
			<PasteMatch appid={g.appid} />
			{onCancel && (
				<button type="button" className="gs-btn gh" onClick={onCancel}>
					Cancel
				</button>
			)}
		</div>
	);
}

export function YourGames() {
	const games = useGames();
	const [kind, setKind] = useState<'all' | GameKind>('all');
	const [need, setNeed] = useState(false);
	const [more, setMore] = useState('');
	const [q, setQ] = useState('');
	const [picked, setPicked] = useState<number[]>([]);
	const [shown, setShown] = useState(PORTION);
	const [busy, setBusy] = useState('');
	const [tools, setTools] = useState(false);
	const last = useRef<number | null>(null);
	const grid = useRef<HTMLDivElement>(null);
	const end = useRef<HTMLDivElement>(null);

	const rows = games.map((g) => ({ g, k: gameKind(g.appid) }));
	const states = new Map<number, State>();
	for (const r of rows) states.set(r.g.appid, stateOf(r.g, r.k));
	const counts: Record<string, number> = { all: rows.length };
	for (const k of KINDS) counts[k] = rows.filter((r) => r.k === k).length;
	const needN = rows.filter((r) => states.get(r.g.appid)!.need).length;

	const text = q.trim().toLowerCase();
	const list = rows.filter((r) => {
		const s = states.get(r.g.appid)!;
		if (need ? !s.need : kind !== 'all' && r.k !== kind) return false;
		if (more === 'missing' && !s.missing) return false;
		if (more === 'off' && !s.off) return false;
		return !text || r.g.name.toLowerCase().includes(text);
	});

	// the filter changed: back to the first portion, scrolled to the top
	useEffect(() => {
		setShown(PORTION);
		grid.current?.scrollTo?.({ top: 0 });
	}, [kind, need, more, text]);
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

	const click = (id: number, e: React.MouseEvent) => {
		const ids = list.map((r) => r.g.appid);
		if (e.shiftKey && last.current !== null && ids.includes(last.current)) {
			const a = ids.indexOf(last.current);
			const b = ids.indexOf(id);
			setPicked(ids.slice(Math.min(a, b), Math.max(a, b) + 1));
		} else if (e.ctrlKey || e.metaKey) setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
		else setPicked([id]);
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
			if (await findOnSteam(g, id3).catch(() => false)) ok++;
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

	const needList = rows.filter((r) => states.get(r.g.appid)!.need).map((r) => r.g);

	return (
		<div className="gwy">
			<div className="gwy-bar">
				<Seg cls="gwy-seg" label="Kind of game" value={need ? '' : kind} onChange={(v) => (setNeed(false), setKind(v as 'all' | GameKind))} opts={(['all', ...KINDS] as const).map((k) => ({ v: k, l: `${k === 'all' ? 'All' : KIND_NAMES[k]} ${counts[k]}` }))} />
				<button type="button" className={`gwy-chip ${need ? 'on' : ''}`} aria-pressed={need} onClick={() => setNeed(!need)}>
					<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
						<path d="M3 8.5l3.2 3L13 4.5" />
					</svg>
					Needs A Match {needN}
				</button>
				<span className="gwy-more">
					<Sel label="More filters" value={more} onChange={(v) => setMore(String(v))} opts={[{ v: '', l: 'More filters' }, { v: 'missing', l: 'Not installed' }, { v: 'off', l: 'Marked not on Steam' }]} />
				</span>
				{need && needList.length > 0 && (
					<button type="button" className="gs-btn" aria-busy={!!busy || undefined} onClick={() => matchThem(needList)}>
						Match All
					</button>
				)}
				<span className="gwy-sp" />
				<button type="button" className="gs-btn gh" aria-pressed={tools} onClick={() => setTools(!tools)}>
					{tools ? 'Back To Covers' : 'Match Tools'}
				</button>
				<input className="gs-inp gwy-q" placeholder="Search" aria-label="Search games" value={q} onChange={(e) => setQ(e.target.value)} />
			</div>
			{tools ? (
				<div className="gwy-tools">{Tools && <Tools card={matchCard} />}</div>
			) : (
			<div className="gwy-split">
				<div className="gwy-cov" ref={grid}>
					{list.slice(0, shown).map(({ g, k }) => {
						const s = states.get(g.appid)!;
						return (
							<button key={g.appid} data-app={g.appid} type="button" className={`${(picked.includes(g.appid) || (picked.length === 0 && g.appid === selId)) ? 'on' : ''} ${s.missing ? 'gone' : ''}`} title={g.name} aria-pressed={picked.includes(g.appid)} onClick={(e) => click(g.appid, e)}>
								<span className="gwy-img">
									<Pic appid={g.appid} slot="p" alt={g.name} />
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
							</button>
						);
					})}
					{list.length === 0 && <p className="gwy-empty">{games.length ? 'No game fits these filters.' : 'Reading your library…'}</p>}
					<div ref={end} className="gwy-end" />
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
								<h2>{picked.length} games picked</h2>
								<div className="gwy-act">
									<button type="button" className="gs-btn pri" onClick={() => matchThem(rows.filter((r) => picked.includes(r.g.appid)).map((r) => r.g))}>
										Find On Steam
									</button>
									<button type="button" className="gs-btn" title="Fills empty places. What else it may replace is set under Artwork." onClick={() => void artFor(picked)}>
										Get Artwork
									</button>
									<OverlayButton ids={picked} className="gs-btn" />
									<button type="button" className="gs-btn" onClick={() => markOff(picked)}>
										Not On Steam
									</button>
									<button type="button" className="gs-btn gh" onClick={() => setPicked([])}>
										Clear
									</button>
								</div>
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
			)}
			<p className="gwy-tip" aria-live="polite">
				{busy || 'Hold Ctrl or Shift to pick several games.'}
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
	const done = () => {
		setPicking(false);
		void onChanged();
	};
	const info = getMatchInfo(g.appid);
	const matched = !!getOverride(g.appid);
	const from = matched ? 'Steam' : s.need ? 'Nothing yet' : KIND_NAMES[k];
	const search = picking || s.need;
	return (
		<div className={`gwy-det ${search ? 'pk' : ''}`}>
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
					<dt>Page details from</dt>
					<dd>{from}</dd>
					{matched && (
						<>
							<dt>Matched by</dt>
							<dd>{info?.source === 'store id' ? 'Store id' : info?.source === 'manual' ? 'You' : 'Name'}</dd>
						</>
					)}
					{art !== null && (
						<>
							<dt>Artwork set</dt>
							<dd>{art} of 5</dd>
						</>
					)}
					{s.missing && (
						<>
							<dt>Installed</dt>
							<dd>No</dd>
						</>
					)}
				</dl>
				<div className="gwy-act">
					{picking ? null : matched ? (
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
							<button type="button" className="gs-btn gh" onClick={onFind}>
								Find On Steam
							</button>
						</>
					)}
				</div>
				{s.need && !picking ? <Picker g={g} onDone={done} /> : <Fold>{picking && <Picker g={g} onDone={done} onCancel={() => setPicking(false)} />}</Fold>}
			</div>
		</div>
	);
}
