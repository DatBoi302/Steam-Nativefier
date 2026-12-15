import { useEffect, useState } from 'react';
import { asJson } from './bridge';
import { pickFolder } from './backupFolder';
import { addGame, checkSteam, hiddenKey, importRecords, lastImportScan, onImportChange, scanImport, STORE_NAMES, undoImport, type ImportGame, type ImportScan } from './importer';
import { getImportFolders, getImportHidden, setImportFolders, setImportHidden } from './prefs';
import { Seg, Sel, useUi } from './settingsKit';
import { resolveSteamId3 } from './steamUser';

/**
 * Settings > Add games: every game from another store found on this PC (GOG, Epic) or in the Epic library, sorted into
 * ready to add / owned but not installed / also owned on Steam / already in Steam. Adding one makes a Steam shortcut that is matched to its
 * Steam game at once (so it looks native) and goes into the store's collection. Games the importer added can be removed again here.
 */

type Tab = 'add' | 'notinst' | 'steam' | 'in' | 'hidden';
const tabOf = (x: ImportGame, hidden: Set<string>): Tab => (x.shortcut ? 'in' : hidden.has(hiddenKey(x)) ? 'hidden' : x.ownedOnSteam ? 'steam' : x.installed ? 'add' : 'notinst');
const capsule = (id: number) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/capsule_184x69.jpg`;

function Pic({ x }: { x: ImportGame }) {
	const [bad, setBad] = useState(false);
	const src = x.steam ? capsule(x.steam) : x.cover;
	return (
		<div style={{ flex: 'none', width: 92, height: 43, borderRadius: 3, background: 'rgba(255,255,255,.05)', overflow: 'hidden' }}>
			{src && !bad && <img alt="" src={src} onError={() => setBad(true)} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
		</div>
	);
}

function Row({ x, t, busy, onAdd, onRemove, onHide }: { x: ImportGame; t: Tab; busy: boolean; onAdd: (x: ImportGame) => void; onRemove: (x: ImportGame) => void; onHide: (x: ImportGame, hide: boolean) => void }) {
	const folderGame = x.store === 'folder' || x.store === 'itch';
	const made = !!x.shortcut && !!importRecords()[String(x.shortcut)]?.made;
	const sub =
		t === 'in'
			? x.shortcut_name && x.shortcut_name !== x.title
				? `In Steam as “${x.shortcut_name}”`
				: made
					? 'Added by Steam Nativefier'
					: 'Already in your Steam library'
			: t === 'steam'
				? 'You own this game on Steam too'
				: t === 'notinst'
					? 'In your library, not installed'
					: folderGame && x.exe
						? x.exe
						: x.copy
							? `${x.folder ?? ''} · a GOG copy`
							: x.folder ?? '';
	return (
		<div className="gs-st" style={{ gridTemplateColumns: `92px minmax(0, 1fr) auto${folderGame && t !== 'in' ? ' auto' : ''} auto` }}>
			<Pic x={x} />
			<div>
				<b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.title}</b>
				<small style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={x.folder}>
					{sub}
				</small>
			</div>
			<span className="gs-badge">{STORE_NAMES[x.store] ?? x.store}</span>
			{folderGame && t !== 'in' && (
				<button type="button" className="gs-btn sm" disabled={busy} onClick={() => onHide(x, t !== 'hidden')} title={t === 'hidden' ? 'List it again' : 'Not a game: leave it out of this list and of the new-game notices'}>
					{t === 'hidden' ? 'Show' : 'Hide'}
				</button>
			)}
			{t === 'in' ? (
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
				<button type="button" className={`gs-btn sm ${t === 'steam' ? '' : 'pri'}`} disabled={busy} onClick={() => onAdd(x)}>
					{t === 'steam' ? 'Add anyway' : 'Add'}
				</button>
			)}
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
	const [hiddenList, setHiddenList] = useState(getImportHidden);
	const hidden = new Set(hiddenList);
	const hide = (x: ImportGame, on: boolean) => {
		const k = hiddenKey(x);
		const next = on ? [...hiddenList.filter((y) => y !== k), k] : hiddenList.filter((y) => y !== k);
		setHiddenList(next);
		setImportHidden(next);
	};

	const refresh = async () => {
		setLoading(true);
		try {
			const r = await scanImport();
			setScan(r);
			setLoading(false);
			await checkSteam(r.games.filter((x) => !x.shortcut), bump);
		} finally {
			setLoading(false);
		}
	};
	// a scan started elsewhere (the folder list below, the watcher) shows here too
	useEffect(
		() =>
			onImportChange(() => {
				const l = lastImportScan();
				if (l) {
					setScan((cur) => {
						// a new scan: games it found that were never checked are checked now
						if (cur !== l) void checkSteam(l.games.filter((x) => !x.shortcut), bump);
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

	const all = scan?.games ?? [];
	// the stores found, for the store filter (shown once games of two or more stores are listed)
	const storesFound = Array.from(new Set(all.map((x) => x.store))).sort((a, b) => (STORE_NAMES[a] ?? a).localeCompare(STORE_NAMES[b] ?? b));
	const games = store === 'all' ? all : all.filter((x) => x.store === store);
	const count = (t: Tab) => games.filter((x) => tabOf(x, hidden) === t).length;
	const query = q.trim().toLowerCase();
	const list = games.filter((x) => tabOf(x, hidden) === tab && (!query || x.title.toLowerCase().includes(query))).sort((a, b) => a.title.localeCompare(b.title));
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
	const ready = list.filter((x) => x.steam !== undefined);
	const addAll = async () => {
		const items = ready.slice();
		if (!items.length) return;
		const what = tab === 'notinst' ? 'They show as not installed, and Install opens Epic’s installer.' : 'Each is matched to its Steam game.';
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
		...(count('hidden') || tab === 'hidden' ? [{ v: 'hidden', l: `Hidden ${count('hidden')}` }] : []),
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
				<button type="button" className="gs-btn sm" disabled={loading || busy} onClick={() => void refresh()}>
					{loading ? 'Looking…' : 'Look again'}
				</button>
				<span style={{ flex: 1 }} />
				{(tab === 'add' || tab === 'notinst') && ready.length > 1 && (
					// right edge in line with the rows' Add buttons
					<button type="button" className="gs-btn sm pri" disabled={busy} onClick={() => void addAll()} style={{ marginRight: 18 }}>
						Add all {ready.length}
						{ready.length < list.length ? ' checked so far' : ''}
					</button>
				)}
			</div>
			{scan && !scan.ok && <div className="gs-empty">{scan.error ?? 'Could not read the games of other stores.'}</div>}
			{epic && !epic.ok && <div className="gs-empty">{epic.reason ?? 'Epic’s library could not be read.'}</div>}
			{(note || checking) && (
				<div className="gs-empty" style={{ textAlign: 'left' }}>
					{note || 'Checking which games you own on Steam…'}
				</div>
			)}
			{!list.length && !loading && (
				<div className="gs-empty">{query ? 'No game matches the search.' : tab === 'add' ? 'Every installed game from another store is already in Steam.' : tab === 'hidden' ? 'Nothing hidden.' : tab === 'notinst' ? 'No other games in your Epic library.' : tab === 'steam' ? 'None of these games is also yours on Steam.' : 'None yet.'}</div>
			)}
			<div className="gs-card-b gs-flush">
				{list.slice(0, shown).map((x) => (
					<Row key={x.store + ':' + x.id} x={x} t={tabOf(x, hidden)} busy={busy} onAdd={(y) => void addOne(y)} onRemove={(y) => void remove(y)} onHide={hide} />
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
					<button key={f} type="button" className="gs-chip" aria-pressed title="Click to stop looking in this folder" onClick={() => toggle(f)}>
						{f}
					</button>
				))}
				{offers.map((r) => (
					<button key={r.path} type="button" className="gs-chip" aria-pressed={false} title={`${r.games} of your Steam shortcuts are games in this folder: click to look for the others`} onClick={() => toggle(r.path)}>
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
