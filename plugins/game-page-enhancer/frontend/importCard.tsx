import { useEffect, useState } from 'react';
import { addGame, checkSteam, importRecords, lastImportScan, onImportChange, scanImport, STORE_NAMES, undoImport, type ImportGame, type ImportScan } from './importer';
import { Seg, useUi } from './settingsKit';

/**
 * Settings > Add games: every game from another store found on this PC (GOG, Epic) or in the Epic library, sorted into
 * ready to add / owned but not installed / also owned on Steam / already in Steam. Adding one makes a Steam shortcut that is matched to its
 * Steam game at once (so it looks native) and goes into the store's collection. Games the importer added can be removed again here.
 */

type Tab = 'add' | 'notinst' | 'steam' | 'in';
const tabOf = (x: ImportGame): Tab => (x.shortcut ? 'in' : x.ownedOnSteam ? 'steam' : x.installed ? 'add' : 'notinst');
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

function Row({ x, busy, onAdd, onRemove }: { x: ImportGame; busy: boolean; onAdd: (x: ImportGame) => void; onRemove: (x: ImportGame) => void }) {
	const t = tabOf(x);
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
					: x.folder ?? '';
	return (
		<div className="gs-st" style={{ gridTemplateColumns: '92px minmax(0, 1fr) auto auto' }}>
			<Pic x={x} />
			<div>
				<b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.title}</b>
				<small style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={x.folder}>
					{sub}
				</small>
			</div>
			<span className="gs-badge">{STORE_NAMES[x.store] ?? x.store}</span>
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
	const [shown, setShown] = useState(PAGE);
	const [note, setNote] = useState('');
	const [, tick] = useState(0);
	const bump = () => tick((n) => n + 1);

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
	useEffect(() => onImportChange(bump), []);
	useEffect(() => {
		void refresh();
	}, []);

	const games = scan?.games ?? [];
	const count = (t: Tab) => games.filter((x) => tabOf(x) === t).length;
	const query = q.trim().toLowerCase();
	const list = games.filter((x) => tabOf(x) === tab && (!query || x.title.toLowerCase().includes(query))).sort((a, b) => a.title.localeCompare(b.title));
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
		if (tabOf(x) === 'steam' && !(await ui.ask({ title: 'Add it anyway?', text: `You own ${x.title} on Steam too. Add the ${STORE_NAMES[x.store]} copy as a second game in your library?`, ok: 'Add anyway' }))) return;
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
	];
	return (
		<>
			<div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
				<Seg opts={tabs} value={tab} onChange={(v) => (setTab(v as Tab), setShown(PAGE))} label="Which games" />
				<span style={{ flex: 1 }} />
				<div className="gs-search" style={{ width: 200 }}>
					<input value={q} placeholder="Search" onChange={(e) => (setQ(e.target.value), setShown(PAGE))} style={{ paddingLeft: 12 }} />
				</div>
				<button type="button" className="gs-btn sm" disabled={loading || busy} onClick={() => void refresh()}>
					{loading ? 'Looking…' : 'Look again'}
				</button>
			</div>
			{scan && !scan.ok && <div className="gs-empty">{scan.error ?? 'Could not read the games of other stores.'}</div>}
			{epic && !epic.ok && <div className="gs-empty">{epic.reason ?? 'Epic’s library could not be read.'}</div>}
			{(note || checking) && (
				<div className="gs-empty" style={{ textAlign: 'left' }}>
					{note || 'Checking which games you own on Steam…'}
				</div>
			)}
			{!list.length && !loading && (
				<div className="gs-empty">{query ? 'No game matches the search.' : tab === 'add' ? 'Every installed game from another store is already in Steam.' : tab === 'notinst' ? 'No other games in your Epic library.' : tab === 'steam' ? 'None of these games is also yours on Steam.' : 'None yet.'}</div>
			)}
			<div className="gs-card-b gs-flush">
				{list.slice(0, shown).map((x) => (
					<Row key={x.store + ':' + x.id} x={x} busy={busy} onAdd={(y) => void addOne(y)} onRemove={(y) => void remove(y)} />
				))}
			</div>
			<div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
				{list.length > shown && (
					<button type="button" className="gs-btn sm" onClick={() => setShown(shown + PAGE)}>
						Show more ({list.length - shown})
					</button>
				)}
				<span style={{ flex: 1 }} />
				{(tab === 'add' || tab === 'notinst') && ready.length > 1 && (
					<button type="button" className="gs-btn sm pri" disabled={busy} onClick={() => void addAll()}>
						Add all {ready.length}
						{ready.length < list.length ? ' checked so far' : ''}
					</button>
				)}
			</div>
		</>
	);
}
