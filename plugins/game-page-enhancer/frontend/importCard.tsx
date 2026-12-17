import { useEffect, useMemo, useState } from 'react';
import { getAccounts, onAccounts, type StoreId } from './accounts';
import { asJson } from './bridge';
import { pickFailed, pickFolder } from './backupFolder';
import { addGame, checkSteam, hiddenKey, importRecords, lastImportScan, onImportChange, scanImport, STORE_NAMES, syncOwned, undoImport, type ImportGame, type ImportScan } from './importer';
import { addInstallLocation, getDownloadFolder, getImportFolders, getImportHidden, getInstallLocations, removeInstallLocation, setDownloadFolder, setImportFolders, setImportHidden } from './prefs';
import { readPlaces, samePlace, spaceText, type Place } from './installPlaces';
import { Seg, Sel, Svg, useUi } from './settingsKit';
import { autoDownloadFolder, cancelDownload, downloadOf, downloadText, onDownloads } from './itchInstall';
import { gameStorePage, openStorefront } from './storefront';
import { resolveSteamId3 } from './steamUser';

/**
 * Settings > Add games: every game from another store found on this PC (GOG, Epic), in the Epic launcher's library or owned by a
 * signed-in store account, sorted into ready to add / owned but not installed / also owned on Steam / already in Steam. Adding one makes a Steam shortcut that is matched to its
 * Steam game at once (so it looks native) and goes into the store's collection. Games the importer added can be removed again here.
 */

type Tab = 'add' | 'notinst' | 'steam' | 'in' | 'hidden';
const tabOf = (x: ImportGame, hidden: Set<string>): Tab => (x.shortcut ? 'in' : hidden.has(hiddenKey(x)) ? 'hidden' : x.ownedOnSteam ? 'steam' : x.installed ? 'add' : 'notinst');
const capsule = (id: number) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/capsule_184x69.jpg`;

const PLUS = '<path d="M12 5v14M5 12h14"/>';
const BAG = '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18M16 10a4 4 0 0 1-8 0"/>';
const EYE = '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.5"/>';
const EYE_OFF = EYE + '<path d="M4 4l16 16"/>';

function Ic({ d, label, pri, disabled, onClick }: { d: string; label: string; pri?: boolean; disabled?: boolean; onClick: (e: any) => void }) {
	return (
		<button type="button" className={`gs-btn sm ic ${pri ? 'pri' : ''}`} data-tip={label} aria-label={label} disabled={disabled} onClick={onClick} style={{ width: 30, minWidth: 30, padding: 0 }}>
			<Svg d={d} />
		</button>
	);
}

function Pic({ x }: { x: ImportGame }) {
	// Steam's capsule first; the store's own picture when there is none
	const srcs = [x.steam ? capsule(x.steam) : '', x.cover ?? ''].filter(Boolean);
	const [failed, setFailed] = useState<string[]>([]);
	const src = srcs.find((s) => !failed.includes(s));
	return (
		<div style={{ flex: 'none', width: 92, height: 43, borderRadius: 3, background: 'rgba(255,255,255,.05)', overflow: 'hidden' }}>
			{src && <img alt="" key={src} src={src} onError={() => setFailed((f) => [...f, src])} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
		</div>
	);
}

function Row({ x, t, twin, busy, onAdd, onRemove, onHide }: { x: ImportGame; t: Tab; twin: boolean; busy: boolean; onAdd: (x: ImportGame) => void; onRemove: (x: ImportGame) => void; onHide: (x: ImportGame, hide: boolean) => void }) {
	const folderGame = x.store === 'folder' || x.store === 'itch';
	const made = !!x.shortcut && !!importRecords()[String(x.shortcut)]?.made;
	const page = gameStorePage(x.store, x.title, x.page);
	const job = downloadOf(x.shortcut);
	const sub = job
		? downloadText(job)
		: twin
			? 'A shortcut with this name is already in your library'
			: t === 'in'
			? x.shortcut_name && x.shortcut_name !== x.title
				? `In Steam as “${x.shortcut_name}”`
				: made
					? 'Added by Steam Nativefier'
					: 'Already in your Steam library'
			: t === 'steam'
				? 'You own this game on Steam too'
				: t === 'notinst' || !x.installed
					? x.owned
						? `In your ${STORE_NAMES[x.store]} library`
						: 'In your library, not installed'
					: folderGame && x.exe
						? x.exe
						: x.copy
							? `${x.folder ?? ''} · a GOG copy`
							: x.folder ?? '';
	return (
		<div className="gs-st" style={{ gridTemplateColumns: '92px minmax(0, 1fr) auto auto' }}>
			<Pic x={x} />
			<div>
				<b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.title}</b>
				<small style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} data-tip={x.folder}>
					{sub}
				</small>
			</div>
			<span className="gs-badge">{STORE_NAMES[x.store] ?? x.store}</span>
			<span style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
				{t !== 'in' && <Ic d={t === 'hidden' ? EYE : EYE_OFF} label={t === 'hidden' ? 'Show it in the list again' : 'Hide it (it moves to the Hidden tab)'} disabled={busy} onClick={() => onHide(x, t !== 'hidden')} />}
				{page && <Ic d={BAG} label="Store page" onClick={() => ((globalThis as any).__gpeSettings?.close?.(), void openStorefront(x.store as StoreId, page))} />}
				{job ? (
					<button type="button" className="gs-btn sm" onClick={() => void cancelDownload(x.shortcut!)}>
						Cancel
					</button>
				) : t === 'in' ? (
					made ? (
						<button type="button" className="gs-btn sm" disabled={busy} onClick={() => onRemove(x)}>
							Remove
						</button>
					) : (
						<button type="button" className="gs-btn sm" onClick={() => (globalThis as any).SteamUIStore?.Navigate?.(`/library/app/${x.shortcut}`)}>
							Open
						</button>
					)
				) : (
					<Ic d={PLUS} label={t === 'steam' ? 'Add anyway' : 'Add to Steam'} pri={t !== 'steam'} disabled={busy} onClick={() => onAdd(x)} />
				)}
			</span>
		</div>
	);
}

const PAGE = 40;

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
	const all = (scan?.games ?? []).filter((x) => x.store !== 'gog' || !x.shortcut || !!importRecords()[String(x.shortcut >>> 0)]);
	// the stores found, for the store filter (shown once games of two or more stores are listed)
	const storesFound = Array.from(new Set(all.map((x) => x.store))).sort((a, b) => (STORE_NAMES[a] ?? a).localeCompare(STORE_NAMES[b] ?? b));
	const games = store === 'all' ? all : all.filter((x) => x.store === store);
	const count = (t: Tab) => games.filter((x) => tabOf(x, hidden) === t).length;
	const query = q.trim().toLowerCase();
	const list = games.filter((x) => tabOf(x, hidden) === tab && (!query || x.title.toLowerCase().includes(query))).sort((a, b) => a.title.localeCompare(b.title));
	// shortcuts are never linked to a game by name, but a second one of the same name is not made in bulk
	const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
	const shortcutNames = useMemo(() => new Set<string>(((globalThis as any).appStore?.allApps ?? []).filter((a: any) => a.app_type === 1073741824).map((a: any) => squash(String(a.display_name)))), [scan]);
	const twin = (x: ImportGame) => !x.shortcut && !x.installed && shortcutNames.has(squash(x.title));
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
	const ready = list.filter((x) => x.steam !== undefined && !twin(x));
	const addAll = async () => {
		const items = ready.slice();
		if (!items.length) return;
		const what = tab === 'notinst' ? 'They show as not installed; Install opens each game’s own store.' : 'Each is matched to its Steam game.';
		if (!(await ui.ask({ title: `Add ${items.length} games?`, text: `${items.length} games go into your Steam library. ${what} You can remove them here again.`, ok: `Add ${items.length}` }))) return;
		await add(items);
	};
	const remove = async (x: ImportGame) => {
		if (!x.shortcut) return;
		if (!(await ui.ask({ title: 'Remove from Steam?', text: `${x.title} is removed from your Steam library. The game itself stays installed.`, ok: 'Remove', danger: true }))) return;
		setBusy(true);
		await undoImport([x.shortcut]);
		setBusy(false);
		setNote(`Removed ${x.title}.`);
	};

	const epic = scan?.stores?.epic;
	const tabs = [
		{ v: 'add', l: `Ready to add ${count('add')}` },
		{ v: 'notinst', l: `Not installed ${count('notinst')}` },
		{ v: 'steam', l: `Also on Steam ${count('steam')}` },
		{ v: 'in', l: `In Steam ${count('in')}` },
		{ v: 'hidden', l: `Hidden ${count('hidden')}` },
	];
	return (
		<>
			<div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
				<Seg opts={tabs} value={tab} onChange={(v) => (setTab(v as Tab), setShown(PAGE))} label="Which games" />
			</div>
			<div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
				<div className="gs-search" style={{ width: 200 }}>
					<input value={q} placeholder="Search" onChange={(e) => (setQ(e.target.value), setShown(PAGE))} style={{ paddingLeft: 12 }} />
				</div>
				{(storesFound.length > 1 || store !== 'all') && (
					<Sel
						label="Store"
						value={store}
						opts={[{ v: 'all', l: 'All stores' }, ...storesFound.map((s) => ({ v: s, l: `${STORE_NAMES[s] ?? s} ${all.filter((x) => x.store === s).length}` }))]}
						onChange={(v) => (setStore(String(v)), setShown(PAGE))}
					/>
				)}
				<button type="button" className="gs-btn sm" disabled={loading || busy} onClick={() => void refresh().then(() => readOwned(true))}>
					{loading ? 'Looking…' : 'Look again'}
				</button>
				<span style={{ flex: 1 }} />
				{(tab === 'add' || tab === 'notinst') && ready.length > 1 && (
					// right edge in line with the rows' Add buttons
					<button type="button" className="gs-btn sm pri" disabled={busy} onClick={() => void addAll()} style={{ marginRight: 18 }}>
						Add all {ready.length}
						{list.some((x) => x.steam === undefined) ? ' checked so far' : ''}
					</button>
				)}
			</div>
			{scan && !scan.ok && <div className="gs-empty">{scan.error ?? 'Could not read the games of other stores.'}</div>}
			{epic && !epic.ok && <div className="gs-empty">{epic.reason ?? 'Epic’s library could not be read.'}</div>}
			{(note || checking || reading) && (
				<div className="gs-empty" style={{ textAlign: 'left' }}>
					{note || (reading ? 'Reading your store libraries…' : 'Checking which games you own on Steam…')}
				</div>
			)}
			{undo && (
				<div className="gs-empty" style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', textAlign: 'left' }}>
					<span>{undo.title} is hidden. The Hidden tab above keeps it.</span>
					<button type="button" className="gs-btn sm" onClick={() => hide(undo, false)}>
						Undo
					</button>
				</div>
			)}
			{!list.length && !loading && (
				<div className="gs-empty">{query ? 'No game matches the search.' : tab === 'add' ? 'Every installed game from another store is already in Steam.' : tab === 'hidden' ? 'Nothing hidden.' : tab === 'notinst' ? 'No other games in your libraries. Sign in under Store accounts to list what you own.' : tab === 'steam' ? 'None of these games is also yours on Steam.' : 'None yet.'}</div>
			)}
			<div className="gs-card-b gs-flush">
				{list.slice(0, shown).map((x) => (
					<Row key={x.store + ':' + x.id} x={x} t={tabOf(x, hidden)} twin={twin(x)} busy={busy} onAdd={(y) => void addOne(y)} onRemove={(y) => void remove(y)} onHide={hide} />
				))}
			</div>
			<div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
				{list.length > shown && (
					<button type="button" className="gs-btn sm" onClick={() => setShown(shown + PAGE)}>
						Show more ({list.length - shown})
					</button>
				)}
			</div>
		</>
	);
}

/**
 * Settings > Add games > Install locations: the folders games can be installed into (like Steam's storage folders), each with its free space,
 * and which one Install preselects. Removing one only takes it off this list. With no choice made the automatic folder stays the default.
 */
export function DownloadLocation() {
	const [chosen, setChosen] = useState(getDownloadFolder);
	const [locs, setLocs] = useState(getInstallLocations);
	const [auto, setAuto] = useState('');
	const [info, setInfo] = useState<Place[]>([]);
	const [problem, setProblem] = useState('');
	useEffect(() => {
		void autoDownloadFolder().then(setAuto);
	}, []);
	const rows = [...locs, ...(auto && !locs.some((p) => samePlace(p, auto)) ? [auto] : [])];
	const dflt = chosen || auto || locs[0] || '';
	const key = rows.join('\n');
	useEffect(() => {
		let live = true;
		if (rows.length) void readPlaces(rows).then((r) => live && setInfo(r.places));
		return () => {
			live = false;
		};
	}, [key]);
	const sync = () => (setChosen(getDownloadFolder()), setLocs(getInstallLocations()));
	const add = async () => {
		const p = await pickFolder('A folder games can be installed into', dflt);
		setProblem(p ? '' : pickFailed);
		if (!p) return;
		addInstallLocation(p);
		sync();
	};
	return (
		<>
			<div className="gs-empty" style={{ textAlign: 'left', padding: '0 0 10px' }}>
				Where Install puts a game from itch.io or GOG: the default one is preselected, the others are one click away in the Install window. Removing a folder here only takes it off this list; nothing on the disk is touched.
			</div>
			{!rows.length && (
				<div className="gs-empty" style={{ textAlign: 'left', padding: '0 0 10px' }}>
					No folder yet. Add one, and it becomes the default.
				</div>
			)}
			{rows.map((p) => {
				const d = info.find((x) => samePlace(x.path, p));
				const isAuto = !locs.some((x) => samePlace(x, p));
				const isDefault = samePlace(p, dflt);
				return (
					<div key={p} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '5px 0', minWidth: 0 }}>
						<span style={{ minWidth: 0, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} data-tip={p}>
							<b>{p}</b>
							<small style={{ opacity: 0.65, marginLeft: 8 }}>{spaceText(d)}</small>
						</span>
						{isAuto && <span className="gs-badge" data-tip="The game folder that holds most of your games">Automatic</span>}
						{isDefault ? (
							<span className="gs-badge pri">Default</span>
						) : (
							<button type="button" className="gs-btn sm" onClick={() => (setDownloadFolder(isAuto && samePlace(p, auto) ? '' : p), sync())}>
								Make default
							</button>
						)}
						{!isAuto && (
							<button type="button" className="gs-btn sm gh" onClick={() => (removeInstallLocation(p), sync())}>
								Remove
							</button>
						)}
					</div>
				);
			})}
			<div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 6 }}>
				<button type="button" className="gs-btn sm" onClick={() => void add()}>
					Add folder…
				</button>
				{!!chosen && (
					<button type="button" className="gs-btn sm gh" onClick={() => (setDownloadFolder(''), sync())}>
						Use automatic as default
					</button>
				)}
			</div>
			{problem && (
				<div className="gs-empty" style={{ textAlign: 'left', marginTop: 8 }}>
					{problem}
				</div>
			)}
		</>
	);
}

/**
 * Settings > Add games > Game folders: folders whose sub-folders are games (itch.io downloads, DRM-free copies, GOG copies made without
 * GOG's installer). Each sub-folder no shortcut starts is listed above with its guessed exe, named after the folder. Folders that already hold
 * several of the user's shortcut games are offered with one click.
 */
export function ImportFolders() {
	const [folders, setFolders] = useState(getImportFolders);
	const [roots, setRoots] = useState<{ path: string; games: number }[]>([]);
	const [msg, setMsg] = useState('');
	const norm = (p: string) => p.replace(/[\\/]+$/, '').toLowerCase();
	useEffect(() => {
		void (async () => {
			const sid = await resolveSteamId3();
			if (!sid) return;
			const r = asJson<{ ok: boolean; roots?: { path: string; games: number }[] }>(await backend.import_roots(sid));
			if (r.ok) setRoots(r.roots ?? []);
		})();
	}, []);
	const save = async (next: string[]) => {
		setFolders(next);
		setImportFolders(next);
		setMsg('Looking in the folders…');
		try {
			const r = await scanImport();
			const n = r.stores?.folder?.installed ?? 0;
			setMsg(next.length ? (n ? `${n} game folder${n === 1 ? '' : 's'} not in Steam yet: see Ready to add above.` : 'Every game folder in there is already in Steam.') : '');
		} catch (e) {
			setMsg('Could not look in the folders: ' + String(e));
		}
	};
	const toggle = (p: string): void => {
		void save(folders.some((f) => norm(f) === norm(p)) ? folders.filter((f) => norm(f) !== norm(p)) : [...folders, p]);
	};
	const browse = async () => {
		const p = await pickFolder('A folder whose sub-folders are games', folders[0] ?? roots[0]?.path ?? '');
		if (!p) setMsg(pickFailed);
		if (p && !folders.some((f) => norm(f) === norm(p))) void save([...folders, p.replace(/[\\/]+$/, '')]);
	};
	const offers = roots.filter((r) => !folders.some((f) => norm(f) === norm(r.path)));
	return (
		<>
			<div className="gs-empty" style={{ textAlign: 'left', padding: '0 0 10px' }}>
				Folders whose sub-folders are games: itch.io downloads, DRM-free copies. Each sub-folder not in Steam yet is listed above, named after the folder.
			</div>
			<div className="gs-chips" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
				{folders.map((f) => (
					<button key={f} type="button" className="gs-chip" aria-pressed data-tip="Click to stop looking in this folder" onClick={() => toggle(f)}>
						{f}
					</button>
				))}
				{offers.map((r) => (
					<button key={r.path} type="button" className="gs-chip" aria-pressed={false} data-tip={`${r.games} of your Steam shortcuts are games in this folder: click to look for the others`} onClick={() => toggle(r.path)}>
						{r.path} <small style={{ opacity: 0.6 }}>· {r.games} in Steam</small>
					</button>
				))}
				<button type="button" className="gs-btn sm" onClick={() => void browse()}>
					Add folder…
				</button>
			</div>
			{msg && (
				<div className="gs-empty" style={{ textAlign: 'left', marginTop: 8 }}>
					{msg}
				</div>
			)}
		</>
	);
}
