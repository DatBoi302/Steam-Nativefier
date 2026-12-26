import { picLoad } from './pics';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getAccounts, onAccounts, type StoreId } from './accounts';
import { addGame, checkSteam, copiesOf, extraKind, hiddenKey, importRecords, linkStore, nameKey, unlinkStore, lastImportScan, onImportChange, scanImport, STORE_NAMES, syncOwned, undoImport, type ImportGame, type ImportScan } from './importer';
import { getImportHidden, getImportWithout, setImportHidden, setImportWithout } from './prefs';
import { Seg, Sel, useUi } from './settingsKit';
import { Glyph } from './storeGlyphs';
import { canPause, cancelDownload, downloadOf, downloadText, downloadWhy, onDownloads, pauseDownload, resumeDownload } from './itchInstall';
import { gameStorePage, openStorefront } from './storefront';
import { Fold } from './ui';
import { openGamePage } from './windowFront';
import { SYMBOLS } from './symbols';

/**
 * Settings > Add games: every game from another store found on this PC (GOG, Epic), in the Epic launcher's library or owned by a
 * signed-in store account, sorted into ready to add / owned but not installed / also owned on Steam / already in Steam. Adding one makes a Steam shortcut that is matched to its
 * Steam game at once (so it looks native) and goes into the store's collection. Games the importer added can be removed again here.
 */

type Tab = 'add' | 'notinst' | 'steam' | 'in' | 'hidden';
const tabOf = (x: ImportGame, hidden: Set<string>): Tab => (x.shortcut ? 'in' : hidden.has(hiddenKey(x)) ? 'hidden' : x.ownedOnSteam ? 'steam' : x.installed ? 'add' : 'notinst');
const capsule = (id: number) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/capsule_184x69.jpg`;

const heroOf = (x: ImportGame) => (x.steam ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${x.steam}/library_hero.jpg` : '');

/** The game's picture: Steam's capsule or hero first, the store's own picture when there is none. */
function Pic({ x, big }: { x: ImportGame; big?: boolean }) {
	const srcs = (big ? [heroOf(x), x.steam ? capsule(x.steam) : '', x.cover ?? ''] : [x.steam ? capsule(x.steam) : '', x.cover ?? '']).filter(Boolean);
	const [failed, setFailed] = useState<string[]>([]);
	const src = srcs.find((s) => !failed.includes(s));
	return <div className={big ? 'gwd-hero' : 'gwd-pic'}>{src && <img alt="" key={src} {...picLoad(src)} src={src} onError={() => setFailed((f) => [...f, src])} />}</div>;
}

function Row({ x, t, twin, busy, open, onToggle, onLink, onAdd, onRemove, onHide }: { x: ImportGame; t: Tab; twin: boolean; busy: boolean; open: boolean; onToggle: () => void; onLink: (x: ImportGame, on: boolean) => void; onAdd: (x: ImportGame) => void; onRemove: (x: ImportGame) => void; onHide: (x: ImportGame, hide: boolean) => void }) {
	const folderGame = x.store === 'folder' || x.store === 'itch';
	const made = !!x.shortcut && !!importRecords()[String(x.shortcut)]?.made;
	const linked = !!x.shortcut && !!importRecords()[String(x.shortcut)]?.linked;
	const page = gameStorePage(x.store, x.title, x.page);
	const job = downloadOf(x.shortcut);
	const sub = job
		? [downloadText(job), downloadWhy(job)].filter(Boolean).join(' · ')
		: twin
			? 'A shortcut with this name is already in your library'
			: t === 'in'
				? x.shortcut_name && x.shortcut_name !== x.title
					? `In Steam as “${x.shortcut_name}”`
					: made
						? 'Added by Steam Nativefier'
						: linked
							? 'Your own shortcut, linked'
							: 'Your own shortcut, not linked to the store'
				: t === 'steam'
					? 'You own this game on Steam too'
					: t === 'notinst' || !x.installed
						? x.owned
							? x.store === 'xbox' ? 'Played with your Xbox account' : `In your ${STORE_NAMES[x.store]} library`
							: 'In your library, not installed'
						: folderGame && x.exe
							? x.exe
							: x.copy
								? `${x.folder ?? ''} · a GOG copy`
								: x.folder ?? '';
	const steamPage = x.steam ? (x.ownedOnSteam ? 'Found, you own it on Steam too' : 'Found, will be linked') : x.steam === undefined ? 'Checking…' : 'Not found on Steam';
	return (
		<div className={`gw-sf gwd-row ${open ? 'open' : ''}`}>
			<div className="gwd-head">
				<button type="button" className="gwd-tog" aria-expanded={open} onClick={onToggle}>
					<Pic x={x} />
					<span className="gwd-tx">
						<b>{x.title}</b>
						<small>
							<Glyph k={x.store === 'folder' ? 'standalone' : x.store} size={13} />
							{STORE_NAMES[x.store] ?? x.store}
							{t !== 'notinst' && <em>{sub}</em>}
						</small>
					</span>
					<svg className="gwd-chev" viewBox="0 0 24 24" aria-hidden="true">
						<path d={SYMBOLS.fold} />
					</svg>
				</button>
				{job ? (
					<>
						{job.state === 'paused' || job.state === 'queued' ? (
							<button type="button" className="gs-btn" onClick={() => void resumeDownload(x.shortcut!)}>
								{job.state === 'queued' ? 'Download Now' : 'Resume'}
							</button>
						) : (
							canPause(job) && (
								<button type="button" className="gs-btn" onClick={() => void pauseDownload(x.shortcut!)}>
									Pause
								</button>
							)
						)}
						{job.state !== 'installing' && job.state !== 'removing' && (
							<button type="button" className="gs-btn" onClick={() => void cancelDownload(x.shortcut!)}>
								Cancel
							</button>
						)}
					</>
				) : t === 'in' ? (
					made ? (
						<button type="button" className="gs-btn" disabled={busy} onClick={() => onRemove(x)}>
							Remove
						</button>
					) : (
						<>
							{x.store !== 'folder' && (
								<button type="button" className="gs-btn gh" disabled={busy} data-tip={linked ? 'Back to a standalone game. The shortcut stays.' : `Your shortcut counts as your ${STORE_NAMES[x.store]} game then: play time and achievements come from there. How it starts stays as it is.`} onClick={() => onLink(x, !linked)}>
									{linked ? 'Unlink' : 'Link'}
								</button>
							)}
							<button type="button" className="gs-btn" onClick={() => openGamePage(x.shortcut!)}>
								Open
							</button>
						</>
					)
				) : t === 'hidden' ? (
					<button type="button" className="gs-btn" disabled={busy} onClick={() => onHide(x, false)}>
						Show Again
					</button>
				) : (
					<>
						{twin && x.store !== 'folder' && (
							<button type="button" className="gs-btn gh" disabled={busy} data-tip={`Only if your shortcut is your ${STORE_NAMES[x.store]} copy: play time and achievements then come from there. How it starts stays as it is.`} onClick={() => onLink(x, true)}>
								Use The One I Have
							</button>
						)}
						<button type="button" className="gs-btn" disabled={busy} onClick={() => onAdd(x)}>
							{twin ? 'Add A New One' : t === 'steam' ? 'Add Anyway' : 'Add'}
						</button>
					</>
				)}
			</div>
			<Fold>
				{open && (
					<div className="gwd-body">
						<Pic x={x} big />
						<div className="gwd-facts">
							<dl>
								<dt>Store</dt>
								<dd>{STORE_NAMES[x.store] ?? x.store}</dd>
								<dt>{t === 'notinst' || !x.installed ? 'Status' : 'Where'}</dt>
								<dd>{x.installed && x.folder ? x.folder : sub}</dd>
								<dt>Steam page</dt>
								<dd>{steamPage}</dd>
							</dl>
							<div className="gwd-btns">
								{(t === 'add' || t === 'notinst') && !job && (
									<button type="button" className="gs-btn pri" disabled={busy} onClick={() => onAdd(x)}>
										Add To Steam
									</button>
								)}
								{page && (
									<button type="button" className="gs-btn gh" onClick={() => ((globalThis as any).__gpeSettings?.close?.(), void openStorefront(x.store as StoreId, page))}>
										Store Page
									</button>
								)}
								{t !== 'in' && t !== 'hidden' && (
									<button type="button" className="gs-btn gh" disabled={busy} onClick={() => onHide(x, true)}>
										Hide
									</button>
								)}
							</div>
						</div>
					</div>
				)}
			</Fold>
		</div>
	);
}

const PAGE = 40;
const EXTRAS: [string, string][] = [['demo', 'Demos'], ['test', 'Playtests'], ['tool', 'Tools & extras']];

export function ImportList() {
	const ui = useUi();
	const [scan, setScan] = useState<ImportScan | null>(lastImportScan());
	const [loading, setLoading] = useState(false);
	const [busy, setBusy] = useState(false);
	const [tab, setTab] = useState<Tab>('add');
	const [q, setQ] = useState('');
	const [store, setStore] = useState<string>('all');
	const [shown, setShown] = useState(PAGE);
	const [note, setNote] = useState('');
	const [, tick] = useState(0);
	const bump = () => tick((n) => n + 1);
	const [undo, setUndo] = useState<ImportGame | null>(null);
	const [openKey, setOpenKey] = useState('');
	const picked = useRef(false);
	const [hiddenList, setHiddenList] = useState(getImportHidden);
	const hidden = new Set(hiddenList);
	const hide = (x: ImportGame, on: boolean) => {
		const k = hiddenKey(x);
		const next = on ? [...hiddenList.filter((y) => y !== k), k] : hiddenList.filter((y) => y !== k);
		setHiddenList(next);
		setImportHidden(next);
		setUndo(on ? x : null);
	};

	const refresh = async () => {
		setLoading(true);
		try {
			const r = await scanImport();
			setScan(r);
			setLoading(false);
			await checkSteam(r.games, bump);
		} finally {
			setLoading(false);
		}
	};
	// the signed-in accounts' libraries: read when the page opens, and again when a store is signed in or out
	const [reading, setReading] = useState(false);
	const signedIn = () => Object.entries(getAccounts() ?? {})
		.filter(([, a]: [string, any]) => a?.signedIn)
		.map(([id]) => id)
		.join();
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
		let was = signedIn();
		void readOwned(false);
		return onAccounts(() => {
			const now = signedIn();
			if (now === was) return;
			was = now;
			void readOwned(false, true);
		});
	}, []);
	useEffect(() => onDownloads(bump), []);
	// a scan started elsewhere (the folder list below, the watcher) shows here too
	useEffect(
		() =>
			onImportChange(() => {
				const l = lastImportScan();
				if (l) {
					setScan((cur) => {
						// a new scan: games it found that were never checked are checked now
						if (cur !== l) void checkSteam(l.games, bump);
						return l;
					});
				}
				bump();
			}),
		[],
	);
	useEffect(() => {
		void refresh();
	}, []);

	// a GOG game some other shortcut already starts (a copy from elsewhere) is not a GOG game of ours: not listed as one
	const [without, setWithout] = useState(getImportWithout);
	const listed = (scan?.games ?? []).filter((x) => x.store !== 'gog' || !x.shortcut || !!importRecords()[String(x.shortcut >>> 0)]);
	const extras = EXTRAS.filter(([k]) => without.includes(k) || listed.some((x) => !x.shortcut && extraKind(x.title) === k));
	const all = listed.filter((x) => x.shortcut || !without.includes(extraKind(x.title)));
	// the stores found, for the store filter (shown once games of two or more stores are listed)
	const storesFound = Array.from(new Set(all.map((x) => x.store))).sort((a, b) => (STORE_NAMES[a] ?? a).localeCompare(STORE_NAMES[b] ?? b));
	const games = store === 'all' ? all : all.filter((x) => x.store === store);
	const count = (t: Tab) => games.filter((x) => tabOf(x, hidden) === t).length;
	const query = q.trim().toLowerCase();
	const list = games.filter((x) => tabOf(x, hidden) === tab && (!query || x.title.toLowerCase().includes(query))).sort((a, b) => a.title.localeCompare(b.title));
	// shortcuts are never linked to a game by name, but a second one of the same name is not made in bulk
	// (one that has a record already is another store's copy, not this one)
	const names = useMemo(() => new Map<string, number>(((globalThis as any).appStore?.allApps ?? []).filter((a: any) => a.app_type === 1073741824).map((a: any) => [nameKey(String(a.display_name)), a.appid >>> 0])), [scan]);
	const twinOf = (x: ImportGame): number => (x.shortcut ? 0 : (names.get(nameKey(x.title)) ?? 0));
	const twin = (x: ImportGame) => !!twinOf(x) && !importRecords()[String(twinOf(x))];
	const link = async (x: ImportGame, on: boolean) => {
		const id = x.shortcut ?? twinOf(x);
		if (!id) return;
		setBusy(true);
		await (on ? linkStore(id, x) : unlinkStore(id)).catch(() => undefined);
		setBusy(false);
		const done = !!importRecords()[String(id)]?.linked === on;
		setNote(!done ? `${x.title} could not be ${on ? 'linked' : 'unlinked'}. Try again.` : on ? `${x.title} is linked to ${STORE_NAMES[x.store]}.` : `${x.title} is a standalone game again.`);
		bump();
	};
	const checking = games.some((x) => !x.shortcut && x.steam === undefined);

	const add = async (items: ImportGame[]) => {
		setBusy(true);
		let n = 0;
		const failed: string[] = [];
		for (const x of items) {
			try {
				await addGame(x);
				n++;
				setNote(`Adding… ${n} of ${items.length}`);
			} catch (e) {
				failed.push(x.title);
				console.warn('[GamePageEnhancer] import: ' + String(e));
			}
		}
		setBusy(false);
		setNote(failed.length ? `Added ${n}. Could not add: ${failed.join(', ')}` : n === 1 ? `Added ${items[0].title} to your library.` : `Added ${n} games to your library.`);
	};
	const addOne = async (x: ImportGame) => {
		if (tabOf(x, hidden) === 'steam' && !(await ui.ask({ title: 'Add it anyway?', text: `You own ${x.title} on Steam too. Add the ${STORE_NAMES[x.store]} copy as a second game in your library?`, ok: 'Add anyway' }))) return;
		await add([x]);
	};
	// only games whose Steam check is done: one still being checked might be owned on Steam
	// played on Xbox is not bought there (Game Pass, a friend's console): those are added one by one
	const ready = list.filter((x) => x.steam !== undefined && !twin(x) && !(x.store === 'xbox' && x.owned));
	const addAll = async () => {
		const items = ready.slice();
		if (!items.length) return;
		const what = tab === 'notinst' ? 'They show as not installed; Install opens each game’s own store.' : 'Each is matched to its Steam game.';
		if (!(await ui.ask({ title: `Add ${items.length} games?`, text: `${items.length} games go into your Steam library. ${what} You can remove them here again.`, ok: `Add ${items.length}` }))) return;
		await add(items);
	};
	const remove = async (x: ImportGame) => {
		if (!x.shortcut) return;
		const n = copiesOf(x).length;
		if (!(await ui.ask({ title: 'Remove from Steam?', text: `${x.title} is removed from your Steam library${n > 1 ? ` (it is there ${n} times)` : ''}. The game itself stays installed.`, ok: 'Remove', danger: true }))) return;
		setBusy(true);
		await undoImport([x.shortcut]);
		setBusy(false);
		setNote(`Removed ${x.title}.`);
	};

	// nothing ready to add and the user has not picked a tab: open on what is in their libraries instead of an empty list
	useEffect(() => {
		if (!picked.current && scan && !loading && !reading && tab === 'add' && count('add') === 0 && count('notinst') > 0) setTab('notinst');
	});
	const epic = scan?.stores?.epic;
	const tabs = [
		{ v: 'notinst', l: `Not Installed ${count('notinst')}` },
		{ v: 'add', l: `Ready To Add ${count('add')}` },
		{ v: 'steam', l: `Also On Steam ${count('steam')}` },
		{ v: 'in', l: `In Steam ${count('in')}` },
		{ v: 'hidden', l: `Hidden ${count('hidden')}` },
	];
	return (
		<div className="gwd">
			<div className="gwd-bar">
				<Seg opts={tabs} value={tab} onChange={(v) => ((picked.current = true), setTab(v as Tab), setShown(PAGE), setOpenKey(''))} label="Which games" />
				{(storesFound.length > 1 || store !== 'all') && (
					<Sel
						label="Store"
						value={store}
						opts={[{ v: 'all', l: 'All Stores' }, ...storesFound.map((s) => ({ v: s, l: `${STORE_NAMES[s] ?? s} ${all.filter((x) => x.store === s).length}` }))]}
						onChange={(v) => (setStore(String(v)), setShown(PAGE))}
					/>
				)}
				<i className="gs-sp" />
				<div className="gs-search gwd-q">
					<input value={q} placeholder="Search" onChange={(e) => (setQ(e.target.value), setShown(PAGE))} style={{ paddingLeft: 12 }} />
				</div>
				<button type="button" className="gs-btn" disabled={loading || busy} onClick={() => void refresh().then(() => readOwned(true))}>
					{loading ? 'Looking…' : 'Look Again'}
				</button>
				{(tab === 'add' || tab === 'notinst') && ready.length > 1 && (
					<button type="button" className="gs-btn" disabled={busy} data-tip={[list.some((x) => x.steam === undefined) && 'Only the games already checked against your Steam library are added.', list.some((x) => x.store === 'xbox' && x.owned) && 'Xbox games are left out: Xbox tells what you played, not what you own. Add those one by one.'].filter(Boolean).join(' ') || undefined} onClick={() => void addAll()}>
						Add All {ready.length}
					</button>
				)}
			</div>
			{scan && !scan.ok && <p className="gwd-msg">{scan.error ?? 'Could not read the games of other stores.'}</p>}
			{epic && !epic.ok && <p className="gwd-msg">{epic.reason ?? 'Epic’s library could not be read.'}</p>}
			<div className="gwd-line">
				{(tab === 'add' || tab === 'notinst') && extras.length > 0 && <span>Also list</span>}
				{(tab === 'add' || tab === 'notinst') && extras.map(([k, l]) => (
					<button type="button" key={k} className="gs-chip" aria-pressed={!without.includes(k)} data-tip={without.includes(k) ? `${l} are left out of this list and of Add all.` : `Click to leave ${l.toLowerCase()} out of this list and of Add all.`} onClick={() => { const v = without.includes(k) ? without.filter((y) => y !== k) : [...without, k]; setWithout(v); setImportWithout(v); }}>
						{l}
					</button>
				))}
				<p className="gwd-msg" role="status">{note || (reading ? 'Reading your store libraries…' : checking ? 'Checking which games you own on Steam…' : `${list.length} game${list.length === 1 ? '' : 's'}`)}</p>
			</div>
			{undo && (
				<p className="gwd-msg gwd-undo">
					<span>{undo.title} is hidden. The Hidden tab above keeps it.</span>
					<button type="button" className="gs-btn sm" onClick={() => hide(undo, false)}>
						Undo
					</button>
				</p>
			)}
			{!list.length && !loading && (
				<p className="gwd-msg">{query ? 'No game matches the search.' : tab === 'add' ? 'Every installed game from another store is already in Steam.' : tab === 'hidden' ? 'Nothing hidden.' : tab === 'notinst' ? 'No other games in your libraries. Sign in under Accounts to list what you own.' : tab === 'steam' ? 'None of these games is also yours on Steam.' : 'None yet.'}</p>
			)}
			{list.slice(0, shown).map((x) => {
				const k = x.store + ':' + x.id;
				return <Row key={k} x={x} t={tabOf(x, hidden)} twin={twin(x)} busy={busy} open={openKey === k} onLink={(y, on) => void link(y, on)} onToggle={() => setOpenKey(openKey === k ? '' : k)} onAdd={(y) => void addOne(y)} onRemove={(y) => void remove(y)} onHide={hide} />;
			})}
			{list.length > shown && (
				<div className="gwd-more">
					<button type="button" className="gs-btn" onClick={() => setShown(shown + PAGE)}>
						Show More ({list.length - shown})
					</button>
				</div>
			)}
		</div>
	);
}
