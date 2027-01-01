import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getAccounts, onAccounts, type StoreId } from './accounts';
import { addConsoleGame, consoleName, type ConsoleGame, isDressing, lacks, lastLook, letShortcutGo, lookForGames, madeByUs, onConsoleGames, removeConsoleGame, setUpShortcut, shortcutLike, takeShortcut, titleOf } from './consoleGames';
import { breaks } from './diag/breaks';
import { addFound, foundNow, pickProgram, useSteamHits } from './addByName';
import { PickedCount, pickNext, PickedList } from './picking';
import { KIND_NAMES } from './gameType';
import { fitsSearch } from './gameSearch';
import { useGlide, useHandover } from './glide';
import { addGame, checkSteam, copiesOf, extraKind, hiddenKey, importRecords, type ImportGame, type ImportScan, lastImportScan, linkStore, nameKey, onImportChange, scanImport, STORE_NAMES, syncOwned, undoImport, unlinkStore } from './importer';
import { canPause, cancelDownload, downloadOf, downloadText, downloadWhy, onDownloads, pauseDownload, resumeDownload } from './itchInstall';
import { picLoad } from './pics';
import { usePrefTick } from './prefBus';
import { getGamesView, getImportCollections, getImportHidden, getImportWithout, setGamesView, setImportHidden } from './prefs';
import { hasRetroAccount } from './retro';
import { IcBtn, Seg, Sel, Sw, useNav, useUi } from './settingsKit';
import type { Card, Row } from './settingsModel';
import { Glyph, KIND_COLOR } from './storeGlyphs';
import { gameStorePage, openStorefront } from './storefront';
import { Sym } from './symbols';
import { openGamePage } from './windowFront';
import { useRowArt } from './rowArt';
import { NoArt, Pic } from './yourGames';
import { Nothing } from './nothing';

/**
 * Settings > Non-Steam Games > Add Games: every game found on this PC, in the library of a signed-in store or in an emulator's folders, as one list with the same
 * filters, columns and side panel as the Games tab. A game of a store (importer.ts) and a console game (consoleGames.ts) are one kind of line here: `Item`.
 * Adding makes a Steam shortcut that is matched to its Steam page at once. What was added here can be taken out again here.
 */

type Where = 'add' | 'notinst' | 'in' | 'hidden';
/** 'here' = installed. Games that were added are on the Games tab, so there is no filter for them; one that is in the library in another way has a badge. */
type Show = '' | 'here' | 'notinst' | 'hidden';
type SortBy = 'name' | 'store' | 'state';
type Item = {
	k: string;
	title: string;
	/** as in STORE_NAMES; a game found in a folder is 'folder' */
	store: string;
	where: Where;
	/** what its line says; `warn` = something is left to do or to decide */
	state: string;
	warn?: boolean;
	/** in the library already: owned on Steam, or a shortcut of the same name */
	has?: string;
	/** a shortcut of the same name that may be this game */
	like?: number;
	x?: ImportGame;
	g?: ConsoleGame;
	/** found on Steam by the search: its program is still to be picked */
	found?: boolean;
};

const STORES = ['folder', 'gog', 'itch', 'epic', 'xbox', 'console'];
const NAMES: Record<string, string> = { ...KIND_NAMES, folder: KIND_NAMES.standalone, console: 'Console' }; // not STORE_NAMES: importer.ts is not ready yet when this file loads
const COLOR: Record<string, string> = { ...KIND_COLOR, folder: KIND_COLOR.standalone, console: KIND_COLOR.standalone };
const glyph = (store: string) => (store === 'folder' || store === 'console' ? 'standalone' : store);
const WHERES: Where[] = ['add', 'notinst', 'in', 'hidden'];
const SHOWS: Array<[Show, string]> = [['', 'All'], ['here', 'Installed'], ['notinst', 'Not Installed'], ['hidden', 'Hidden']];
const open = (i: Item) => i.where !== 'in' && i.where !== 'hidden';
const fits = (i: Item, show: Show) => (show === 'here' ? i.where === 'add' : show ? i.where === show : open(i));
const COLUMNS: Array<[SortBy, string]> = [['name', 'Name'], ['store', 'Store'], ['state', 'Status']];
const PORTION = 60;
const dirOf = (file: string) => file.replace(/[\\/][^\\/]*$/, '');

let lastShow: Show | undefined; // what the user chose, while Steam runs
let lastSort: { by: SortBy; back: boolean } = { by: 'state', back: false }; // while Steam runs

const whereOf = (x: ImportGame, hidden: Set<string>): Where => (x.shortcut ? 'in' : hidden.has(hiddenKey(x)) ? 'hidden' : x.installed ? 'add' : 'notinst');
const recordOf = (x?: ImportGame) => (x?.shortcut ? importRecords()[String(x.shortcut >>> 0)] : undefined);

/** For the checks: the next opening starts like a first one, on every game. */
export const resetAddShow = (): void => void (lastShow = undefined);

/** The first of these pictures that loads. */
function Shot({ srcs, store, name, row }: { srcs: string[]; store: string; name?: string; row?: boolean }) {
	const [failed, setFailed] = useState<string[]>([]);
	const src = srcs.find((s) => s && !failed.includes(s));
	return src ? <img alt="" key={src} {...picLoad(src, row)} draggable={false} src={src} onError={() => setFailed((f) => [...f, src])} /> : <NoArt k={glyph(store)} name={name} />;
}
/** Its picture: the game's own artwork once it is in Steam, before that Steam's or the store's. */
function Art({ i, big, name, row }: { i: Item; big?: boolean; /** what a cover without a picture says */ name?: boolean; row?: boolean }) {
	const id = i.x?.shortcut ?? i.g?.shortcut;
	if (id && !i.found) return <Pic appid={id >>> 0} slot={big ? '_hero' : 'p'} alt={name ? i.title : ''} row={row} />;
	const cdn = (f: string) => (i.x?.steam ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${i.x.steam}/${f}.jpg` : '');
	return <Shot store={i.store} name={name ? i.title : undefined} row={row} srcs={[...(big ? [cdn('library_hero'), cdn('header')] : [cdn('library_600x900'), cdn('header')]), i.x?.cover ?? '', i.g?.known?.icon ?? '']} />;
}

const artOf = (i: Item): string | undefined => (i.x?.shortcut ?? i.g?.shortcut ? String((i.x?.shortcut ?? i.g!.shortcut!) >>> 0) : i.x?.steam ? `0:${i.x.steam}` : undefined);

/** Everything that can be listed: the stores' games and the console games, each with where it stands. */
function useItems(hiddenList: string[], say: (s: string) => void, before: () => void) {
	const [scan, setScan] = useState<ImportScan | null>(lastImportScan());
	const [loading, setLoading] = useState(false);
	const [reading, setReading] = useState(false);
	const [, tick] = useState(0);
	const bump = () => tick((n) => n + 1);

	const refresh = async () => {
		setLoading(true);
		try {
			const [r] = await Promise.all([scanImport(), lookForGames().catch((e: unknown) => say('Could not look for console games: ' + String(e)))]);
			before();
			setScan(r);
			setLoading(false);
			await checkSteam(r.games, bump);
		} finally {
			setLoading(false);
		}
	};
	// the libraries of the signed-in stores: read when the page opens, and again when a store is signed in or out
	const readOwned = async (force: boolean, always = false) => {
		setReading(true);
		try {
			if ((await syncOwned(force)) || always) await refresh();
		} catch (e) {
			console.warn('[GamePageEnhancer] owned games: ' + String(e));
		} finally {
			setReading(false);
		}
	};
	useEffect(() => {
		const signedIn = () => Object.entries(getAccounts() ?? {}).filter(([, a]: [string, any]) => a?.signedIn).map(([id]) => id).join();
		let was = signedIn();
		void refresh();
		void readOwned(false);
		const offs = [
			onAccounts(() => {
				const now = signedIn();
				if (now === was) return;
				was = now;
				void readOwned(false, true);
			}),
			onDownloads(bump),
			onConsoleGames(bump),
			// a scan started elsewhere (a folder that was added, the watcher) shows here too
			onImportChange(() => {
				const l = lastImportScan();
				if (l) {
					setScan((cur) => {
						if (cur !== l) void checkSteam(l.games, bump); // a new scan: its games were not checked yet
						return l;
					});
				}
				bump();
			}),
		];
		return () => offs.forEach((off) => off());
	}, []);

	// shortcuts are never taken for a game by their name alone: the user is asked, and a second one is not made in bulk
	const names = useMemo(() => new Map<string, number>(((globalThis as any).appStore?.allApps ?? []).filter((a: any) => a.app_type === 1073741824).map((a: any) => [nameKey(String(a.display_name)), a.appid >>> 0])), [scan]);
	const hidden = new Set(hiddenList);
	const without = getImportWithout();
	const items: Item[] = [];
	for (const x of scan?.games ?? []) {
		// a GOG game that a shortcut of its own already starts (a copy from elsewhere) is not a GOG game of ours
		if (x.store === 'gog' && x.shortcut && !recordOf(x)) continue;
		if (!x.shortcut && without.includes(extraKind(x.title))) continue;
		const where = whereOf(x, hidden);
		const same = x.shortcut ? undefined : names.get(nameKey(x.title));
		const like = same && !importRecords()[String(same)] ? same : undefined;
		const job = downloadOf(x.shortcut);
		const state = job ? downloadText(job) : where === 'in' ? 'In Steam' : x.installed ? 'Installed' : 'Not installed';
		items.push({ k: hiddenKey(x), title: x.title, store: x.store, where, state, has: where === 'in' ? undefined : x.ownedOnSteam ? 'You own it on Steam' : like ? 'A game with this name is in your library' : undefined, like, x });
	}
	for (const g of lastLook()?.games ?? []) {
		const like = shortcutLike(g)?.id;
		const todo = lacks(g);
		const k = 'console:' + g.id;
		items.push({ k, title: titleOf(g), store: 'console', where: g.shortcut ? 'in' : hidden.has(k) ? 'hidden' : 'add', state: g.shortcut ? (todo ? 'Setup not finished' : isDressing(g) ? 'Getting artwork…' : 'In Steam') : 'Installed', warn: !!g.shortcut && todo, has: !g.shortcut && like ? 'A game with this name is in your library' : undefined, like, g });
	}
	items.sort((a, b) => a.title.localeCompare(b.title));
	return { items, scan, loading, reading, bump, look: () => refresh().then(() => readOwned(true)) };
}

/** The page's settings, under the panel. */
function Options({ rows }: { rows: Row[] }) {
	const ui = useUi();
	const { flash } = useNav();
	usePrefTick();
	return (
		<div className="gwy-rules">
			{rows.map((r) => r.t === 'sw' && (
				<label key={r.id} className={flash === r.id ? 'gs-flash' : ''} data-r={r.id}>
					{r.label}
					<Sw on={!!r.bind.get('ns')} label={r.label} onChange={(v) => (r.bind.set(v, 'ns'), ui.saved())} />
				</label>
			))}
		</div>
	);
}

type Work = 'add' | 'fix' | 'use' | 'drop' | 'remove';
type Do = { busy: boolean; run: (i: Item, what: Work) => void; hide: (list: Item[], on: boolean) => void };

/** One game: the same lines for every game, a dash for what is not known, so nothing moves from one to the next. */
function Detail({ i, act }: { i: Item; act: Do }) {
	const { x, g } = i;
	const rec = recordOf(x);
	const id = x?.shortcut ?? g?.shortcut;
	const job = downloadOf(x?.shortcut);
	const made = g ? madeByUs(g) : !!rec?.made;
	const linked = g ? !!g.linked : !!rec?.linked;
	const page = x && gameStorePage(x.store, x.title, x.page);
	const folder = g ? dirOf(g.file) : (x?.installed && x.folder) || '';
	const goes = getImportCollections() && i.store !== 'folder' ? STORE_NAMES[i.store] : '';
	const facts: Array<[string, string]> = [
		['Status', id && !job && !i.warn ? (made ? 'Added here' : linked ? 'Your shortcut, linked' : 'Your own shortcut') : i.state],
		['Folder', folder],
		...(g
			? ([['Console', consoleName(g)], ['Achievements', g.known?.n ? String(g.known.n) : g.known ? 'None yet' : '']] as Array<[string, string]>)
			: ([['Steam page', x!.steam ? 'Found' : x!.steam === undefined ? 'Checking…' : 'Not found'], ['Owned on Steam', x!.steam === undefined ? '' : x!.ownedOnSteam ? 'Yes' : 'No']] as Array<[string, string]>)),
		['Collection', id ? '' : goes],
	];
	const Btn = ({ l, what, pri, tip }: { l: string; what: Work; pri?: boolean; tip?: string }) => (
		<button type="button" className={`gs-btn ${pri ? 'pri' : ''}`} disabled={act.busy} data-tip={tip} onClick={() => act.run(i, what)}>
			{l}
		</button>
	);
	const useMine = !!i.like && i.store !== 'folder';
	const hint = i.found && i.where !== 'in'
		? `${i.has ? `${i.has}. ` : ''}Pick the program that starts it. Its name, artwork and Steam page come by themselves.`
		: job
		? downloadWhy(job)
		: i.where === 'in'
			? g && lacks(g) ? 'Finish Setup closes the emulator together with the game and adds its achievements.' : ''
			: i.like
				? useMine ? `A game with this name is already in your library. If that is this ${g ? 'game' : 'copy'}, use it: it keeps its name, artwork and the way it starts.` : 'A game with this name is already in your library.'
				: x?.ownedOnSteam
					? 'You own this game on Steam too. Added, it stands in your library twice.'
					: g?.known?.unlike ? 'This copy may not unlock its achievements.' : '';
	return (
		<div className="gwy-det">
			<div className={`gwy-hi ${id || x?.steam ? '' : 'gwj-soft'}`}>
				<Art i={i} big />
			</div>
			<div className="gwy-in tl">
				<span className="gwy-cv">
					<Art i={i} name />
				</span>
				<div className="gwy-ti">
					<h2 title={i.title}>{i.title}</h2>
					<p className="gwy-mark gwy-st gwg-st" style={{ ['--c' as string]: COLOR[i.store] }}>
						<Glyph k={glyph(i.store)} />
						{NAMES[i.store]}
					</p>
				</div>
				<dl className="gwy-kv">
					{(breaks.addhop ? facts.filter((f) => f[1]) : facts).map(([name, value]) => (
						<Fragment key={name}>
							<dt>{name}</dt>
							<dd className={value ? '' : 'no'} title={name === 'Folder' ? value : undefined}>{value || '–'}</dd>
						</Fragment>
					))}
				</dl>
				<div className="gwy-act">
					{job ? (
						<>
							{job.state === 'paused' || job.state === 'queued' ? (
								<button type="button" className="gs-btn" onClick={() => void resumeDownload(id!)}>
									{job.state === 'queued' ? 'Download Now' : 'Resume'}
								</button>
							) : (
								canPause(job) && (
									<button type="button" className="gs-btn" onClick={() => void pauseDownload(id!)}>
										Pause
									</button>
								)
							)}
							{job.state !== 'installing' && job.state !== 'removing' && (
								<button type="button" className="gs-btn" onClick={() => void cancelDownload(id!)}>
									Cancel
								</button>
							)}
						</>
					) : i.where === 'in' ? (
						<>
							{g && lacks(g) && <Btn l="Finish Setup" what="fix" pri />}
							<button type="button" className="gs-btn" onClick={() => openGamePage(id!)}>
								Open Page
							</button>
							{made ? (
								<Btn l="Remove" what="remove" />
							) : linked ? (
								<Btn l="Unlink" what="drop" tip={g ? 'The shortcut stays, without these achievements.' : 'Back to a standalone game. The shortcut stays.'} />
							) : (
								x && x.store !== 'folder' && <Btn l="Link" what="use" tip={`Play time and achievements then come from ${STORE_NAMES[x.store]}.`} />
							)}
						</>
					) : i.where === 'hidden' ? (
						<button type="button" className="gs-btn" onClick={() => act.hide([i], false)}>
							Show Again
						</button>
					) : (
						<>
							{useMine && <Btn l="Use The One I Have" what="use" pri tip={x ? `Play time and achievements then come from ${STORE_NAMES[x.store]}. It keeps starting what it starts now${x.installed ? '' : '; to install the game from here, add a new one'}.` : undefined} />}
							<Btn l={i.found ? 'Choose Program' : i.like ? 'Add A New One' : 'Add To Steam'} what="add" pri={!useMine} />
							{page && (
								<button type="button" className="gs-btn" onClick={() => ((globalThis as any).__gpeSettings?.close?.(), void openStorefront(x!.store as StoreId, page))}>
									Store Page
								</button>
							)}
							{!i.found && (
								<button type="button" className="gs-btn" onClick={() => act.hide([i], true)}>
									Hide
								</button>
							)}
						</>
					)}
				</div>
				{hint && <p className="gwj-hint">{hint}</p>}
			</div>
		</div>
	);
}

export function AddGames({ card }: { card: Card }) {
	const ui = useUi();
	const nav = useNav();
	usePrefTick();
	const [note, setNote] = useState('');
	const [busy, setBusy] = useState(false);
	const [hiddenList, setHiddenList] = useState(getImportHidden);
	const rise = useRef(() => {});
	const { items, scan, loading, reading, bump, look } = useItems(hiddenList, setNote, () => rise.current());
	const [store, setStore] = useState('all');
	const [show, setShow] = useState<Show>(lastShow ?? (breaks.addempty ? 'here' : ''));
	const [view, setView] = useState(getGamesView);
	const asList = view === 'list';
	const [sort, setSort] = useState(lastSort);
	const [q, setQ] = useState('');
	const [picked, setPicked] = useState<string[]>([]);
	const [shown, setShown] = useState(PORTION);
	const last = useRef('');
	const program = useRef('');
	const grid = useRef<HTMLDivElement>(null);
	const end = useRef<HTMLDivElement>(null);
	const page = useRef<HTMLDivElement>(null);
	useHandover(page, '.gwy-cov');
	const art = useRowArt(grid);
	useEffect(() => {
		if (nav.flash === 'console') setStore('console'), setShow('');
	}, [nav.flash]);

	const text = q.trim().toLowerCase();
	const ofStore = (s: string) => items.filter((i) => s === 'all' || i.store === s);
	const list = (breaks.addstore ? items : ofStore(store)).filter((i) => fits(i, show) && (!text || fitsSearch(text, i.title, NAMES[i.store], i.g && consoleName(i.g))));
	if (sort.by !== 'name') {
		const val = (i: Item) => (sort.by === 'store' ? STORES.indexOf(i.store) : WHERES.indexOf(i.where) * 2 + Number(!!i.warn));
		list.sort((a, b) => val(a) - val(b)); // equal ones stay sorted by name
	}
	if (sort.back) list.reverse();

	// what the search finds on Steam stands after the games that are here
	const ask = text.length > 1 && (store === 'all' || store === 'folder') && show !== 'hidden' && show !== 'here';
	const steam = useSteamHits(q, ask);
	const extra: Item[] = ask && !loading ? foundNow(steam.hits, items.map((i) => ({ title: i.title, steam: i.x?.steam })), nameKey).map(({ x, has }) => ({ k: hiddenKey(x), title: x.title, store: 'folder', where: x.shortcut ? 'in' : 'add', state: x.shortcut ? 'In Steam' : 'On Steam', has: x.shortcut ? undefined : has, x, found: true })) : [];
	const rows = shown >= list.length ? [...list, ...extra] : list;

	useEffect(() => setShown(PORTION), [store, show, text, sort]);
	useLayoutEffect(() => void (grid.current && (grid.current.scrollTop = 0)), [store, show, text, sort]);
	const shot = useGlide(grid, [view, store, show, text, sort.by, sort.back, items.filter((i) => fits(i, show)).length].join('|'));
	rise.current = shot;
	useLayoutEffect(() => {
		// the other view: the picked game stays in sight
		const on = picked.length ? grid.current?.querySelector('.on') : null;
		if (on) on.scrollIntoView({ block: 'nearest' });
		else if (grid.current) grid.current.scrollTop = 0;
	}, [view]); // eslint-disable-line react-hooks/exhaustive-deps
	const sortBy = (by: SortBy) => {
		shot();
		setSort((lastSort = { by, back: sort.by === by && !sort.back }));
	};
	// the next portion appears when the end of the list comes near
	useEffect(() => {
		const el = end.current;
		if (!el || typeof IntersectionObserver === 'undefined') return undefined;
		const io = new IntersectionObserver((e) => e[0]?.isIntersecting && setShown((n) => n + PORTION), { root: grid.current, rootMargin: '400px' });
		io.observe(el);
		return () => io.disconnect();
	}, [list.length, shown]);

	const shownKeys = rows.map((i) => i.k);
	const click = (k: string, e: React.MouseEvent) => {
		const from = last.current;
		setPicked((p) => pickNext(p, shownKeys, k, from, { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey }));
		last.current = k;
	};
	// the game in the panel stays there when it leaves the list (added, hidden)
	const sel = picked.length > 1 ? undefined : ([...items, ...extra].find((i) => i.k === picked[0]) ?? rows[0]);
	const many = picked.length > 1 ? items.filter((i) => picked.includes(i.k)) : [];

	const one = async (i: Item, what: Work): Promise<void> => {
		const { x, g } = i;
		if (g) {
			if (what === 'add') await addConsoleGame(g);
			else if (what === 'remove') await removeConsoleGame(g);
			else if (what === 'use') await takeShortcut(g, shortcutLike(g)!);
			else if (what === 'drop') await letShortcutGo(g);
			else if (!(await setUpShortcut(g.shortcut!, g))) throw new Error('Steam did not take the start options');
		} else if (x) {
			const id = x.shortcut ?? i.like;
			if (what === 'add') await (i.found ? addFound(x, program.current) : addGame(x));
			else if (what === 'remove') await undoImport([x.shortcut!]);
			else if (id) {
				await (what === 'use' ? linkStore(id, x) : unlinkStore(id));
				if (!!importRecords()[String(id >>> 0)]?.linked !== (what === 'use')) throw new Error('not saved');
			}
		}
	};
	const work = async (all: Item[], what: Work) => {
		setBusy(true);
		const failed: string[] = [];
		let n = 0;
		for (const i of all) {
			if (all.length > 1) setNote(`Adding… ${n + failed.length + 1} of ${all.length}`);
			try {
				await one(i, what);
				n++;
			} catch (e) {
				failed.push(i.title);
				console.warn('[GamePageEnhancer] add games: ' + String(e));
			}
			shot();
			bump();
		}
		setBusy(false);
		const t = all[0].title;
		const done = { add: n === 1 ? `${t} is in your library.` : `${n} games are in your library.`, remove: `${t} is no longer in Steam. The game itself stays.`, use: `${t} is linked.`, drop: `${t} is no longer linked. Your shortcut stays.`, fix: `${t} is ready.` }[what];
		setNote(failed.length ? `${n ? done + ' ' : ''}That did not work for ${failed.slice(0, 3).join(', ')}${failed.length > 3 ? ` and ${failed.length - 3} more` : ''}.` : done);
	};
	const run = async (i: Item, what: Work) => {
		if (busy) return;
		if (what === 'remove') {
			const n = i.x ? copiesOf(i.x).length : 1;
			if (!(await ui.ask({ title: 'Remove from Steam?', text: `${i.title} leaves your Steam library${n > 1 ? ` (it is there ${n} times)` : ''}. The game itself and its saves stay.`, ok: 'Remove', danger: true }))) return;
		}
		setPicked([i.k]);
		if (i.found && what === 'add') {
			program.current = await pickProgram(i.title);
			if (!program.current) return;
		}
		await work([i], what);
	};
	const hide = (which: Item[], on: boolean) => {
		const ks = which.map((i) => i.k);
		const next = [...hiddenList.filter((k) => !ks.includes(k)), ...(on ? ks : [])];
		shot();
		setHiddenList(next);
		setImportHidden(next);
		setNote(on ? `${ks.length === 1 ? `${which[0].title} is` : `${ks.length} games are`} hidden. The Hidden filter keeps ${ks.length === 1 ? 'it' : 'them'}.` : '');
	};
	// In bulk only what is certain: checked against Steam, and no shortcut of the same name
	const ready = list.filter((i) => (i.where === 'add' || i.where === 'notinst') && !i.has && (i.g || i.x!.steam !== undefined));
	const addAll = async () => {
		const later = ready.filter((i) => i.where === 'notinst').length;
		const here = ready.length - later;
		const what = !later ? 'All of them are installed.' : !here ? 'None is installed yet: they install from their page in Steam.' : `${here} ${here === 1 ? 'is' : 'are'} installed. The other ${later} install from their page in Steam.`;
		if (await ui.ask({ title: ready.length === 1 ? `Add ${ready[0].title}?` : `Add ${ready.length} games?`, text: `${what} You can remove them here again.`, ok: `Add ${ready.length}` })) await work(ready, 'add');
	};
	const canAdd = many.filter((i) => i.where !== 'in');

	const epic = scan?.stores?.epic;
	const checking = items.some((i) => i.x && i.where !== 'in' && i.x.steam === undefined) && !loading;
	const said = note || (loading || !scan ? 'Looking for your games…' : reading ? 'Reading your store libraries…' : store === 'xbox' && scan.stores?.xbox?.none ? 'Open the Microsoft Store app once: Windows then knows which games you own.' : !scan.ok ? (scan.error ?? 'The games of other stores could not be read.') : epic && !epic.ok ? (epic.reason ?? 'Epic’s library could not be read.') : checking ? 'Checking which games you own on Steam…' : store === 'console' && list.length && !hasRetroAccount() ? 'A free RetroAchievements account gives them official names and achievements.' : 'Hold Ctrl or Shift to pick several games.');
	const none = loading || !scan ? 'Looking for your games…' : text ? (steam.loading ? 'Looking on Steam…' : 'No game fits this search.') : show === 'hidden' ? 'Nothing hidden.' : store === 'console' ? 'No console games left to add.' : 'No games left to add.';
	const help: [string, string] | null = loading || text || show === 'hidden' ? null : store === 'console' || store === 'folder' ? ['Choose Folders', 'inst.inst'] : ['Sign In To A Store', 'stores.acc'];

	return (
		<div className={`gwy gwj ${breaks.addicons ? 'gwx' : ''}`} ref={page} data-gpe-add={loading || reading ? 'busy' : 'ready'}>
			<div className="gwy-bar">
				<Seg view cls="gwy-seg" label="Store" value={store} onChange={(v) => (shot(), setNote(''), setStore(String(v)))} opts={['all', ...STORES].map((s) => ({ v: s, l: s === 'all' ? 'All' : NAMES[s], n: String(ofStore(s).filter((i) => fits(i, show)).length) }))} />
				<span className="gwy-more">
					<Sel label="Show" value={show} onChange={(v) => (shot(), setNote(''), setShow((lastShow = v as Show)))} opts={SHOWS.map(([v, l]) => ({ v, l: `${l} (${ofStore(store).filter((i) => fits(i, v)).length})` }))} />
				</span>
				<span className="gwy-sp" />
				<IcBtn cls="" icon="refresh" label="Look again" disabled={loading || reading || busy} onClick={() => (setNote(''), void look())} />
				<input className="gs-inp gwy-q" placeholder="Search" data-tip="Name, store or console. Steam is searched too: add any game by its name or AppID" aria-label="Search games by name, store or console, or any game on Steam" value={q} onChange={(e) => (shot(), setQ(e.target.value))} />
				<Seg view cls="gwy-view" label="View" value={view} onChange={(v) => (shot(), setGamesView(v as 'covers' | 'list'), setView(v as 'covers' | 'list'))} opts={[{ v: 'covers', l: 'Covers', tip: 'Covers', sym: 'grid' }, { v: 'list', l: 'List', tip: 'List', sym: 'rows' }]} />
			</div>
			<div className="gwy-split">
				<div className="gwy-l">
					<div className={`gwy-head ${asList ? '' : 'loose'}`}>
						<div>
							{COLUMNS.map(([by, name]) => (
								<button key={by} type="button" className={sort.by === by ? `on ${sort.back ? 'back' : ''}` : ''} aria-pressed={sort.by === by} onClick={() => sortBy(by)}>
									{name}
									<Sym name="fold" size={12} />
								</button>
							))}
							<span className="gwj-all">
								<button type="button" className="gs-btn sm" disabled={busy || !ready.length} data-tip="Leaves out the ones already in Steam" onClick={() => void addAll()}>
									Add All
								</button>
							</span>
						</div>
					</div>
					<div className={`gwy-cov ${asList ? 'list' : 'tiles'}`} ref={grid} {...art}>
						{rows.slice(0, Math.max(shown, list.length ? 0 : PORTION) + extra.length).map((i) => (
							<div key={i.k} data-k={i.k} data-art={asList ? artOf(i) : undefined} data-store={i.store} className={`gwj-row ${picked.includes(i.k) || (!picked.length && i === sel) ? 'on' : ''} ${i.where === 'notinst' || i.where === 'hidden' ? 'gone' : ''}`}>
								<button type="button" className="gwj-pick" title={i.title} aria-pressed={picked.includes(i.k)} onClick={(e) => click(i.k, e)}>
									<span className="gwy-img">
										<Art i={i} row name={!asList} />
									</span>
									<span className="gwj-ti">
										<b>{i.title}</b>
										{i.has && <i className="gs-badge gwj-has" data-tip={i.has}>In Steam</i>}
									</span>
									<span className="gwy-st gwg-st" style={{ ['--c' as string]: COLOR[i.store] }}>
										<Glyph k={i.found ? 'steam' : glyph(i.store)} size={13} />
										<em>{i.g ? consoleName(i.g) : NAMES[i.store]}</em>
									</span>
									<span className={i.warn ? 'gwy-st need' : 'gwj-st'}>{i.state}</span>
								</button>
								{i.where !== 'in' && !i.found && !breaks.addnohide && <IcBtn cls="sm gwj-hide" icon={i.where === 'hidden' ? 'eye' : 'eyeoff'} label={i.where === 'hidden' ? 'Show again' : 'Hide'} onClick={() => hide([i], i.where !== 'hidden')} />}
								{open(i) && (
									<button type="button" className={`gs-btn ${asList ? 'sm' : 'pri'} ${breaks.addtop ? '' : 'gwj-add'}`} aria-label={`Add ${i.title}`} disabled={busy} onClick={() => void run(i, 'add')}>
										Add
									</button>
								)}
							</div>
						))}
						{!rows.length && (
							<div className="gwy-empty" data-k={`none ${store} ${show}`}>
								{loading || !scan ? <p>{none}</p> : <Nothing>{none}</Nothing>}
								{help && (
									<button type="button" className="gs-btn" onClick={() => nav.go(help[1])}>
										{help[0]}
									</button>
								)}
							</div>
						)}
						<div ref={end} className="gwy-end" />
					</div>
				</div>
				<div className="gwy-det-w">
					{many.length > 1 ? (
						<div className="gwy-det">
							<div className="gwy-in many">
								<div className="gwy-fan">
									{many.slice(0, 5).map((i) => (
										<Art key={i.k} i={i} />
									))}
								</div>
								<PickedCount ids={many.map((i) => i.k)} shown={shownKeys} />
								<div className="gwy-act">
									<button type="button" className="gs-btn pri" disabled={busy || !canAdd.length} onClick={() => void work(canAdd, 'add').then(() => setPicked([]))}>
										Add {canAdd.length || ''} To Steam
									</button>
									<button type="button" className="gs-btn" disabled={busy || !canAdd.length} onClick={() => (hide(canAdd, true), setPicked([]))}>
										Hide
									</button>
									<button type="button" className="gs-btn" onClick={() => setPicked([])}>
										Clear
									</button>
								</div>
								<PickedList rows={many.map((i) => ({ id: i.k, name: i.title, note: i.where === 'in' ? 'In Steam already' : NAMES[i.store], pic: <Art i={i} />, away: !shownKeys.includes(i.k) }))} onDrop={(k: string) => setPicked((p) => p.filter((x) => x !== k))} />
							</div>
						</div>
					) : sel ? (
						<Detail key={sel.k} i={sel} act={{ busy, run: (i, what) => void run(i, what), hide }} />
					) : (
						<div className="gwy-det gwy-hint">Pick a game to see its details.</div>
					)}
					<Options rows={card.rows ?? []} />
				</div>
			</div>
			<p className="gwy-tip" aria-live="polite">
				{said}
			</p>
		</div>
	);
}
