import { useEffect, useState } from 'react';
import { asJson } from './bridge';
import { breaks } from './diag/breaks';
import { pickFailed, pickFolder } from './backupFolder';
import { Img } from './coverFan';
import { getImportFolders, getInstallLocations, addInstallLocation, getDownloadFolder, removeInstallLocation, setDownloadFolder, setImportFolders } from './prefs';
import { bytesText, readPlaces, samePlace, type Place } from './installPlaces';
import { lastImportScan, onImportChange, scanImport, type ImportGame } from './importer';
import { autoDownloadFolder } from './itchInstall';
import { resolveSteamId3 } from './steamUser';

/** Install locations (drives) and the folders to look for games in, in the settings window's own look. Same data and prefs as before. */

const under = (g: ImportGame, root: string) => !!g.folder && g.folder.replace(/[\\/]+$/, '').toLowerCase().startsWith(root.replace(/[\\/]+$/, '').toLowerCase());

const flat = (p: string) => p.replace(/[\\/]+$/, '').toLowerCase();
/**
 * The folders worth offering: not the ones already looked in, and not a store's own folder ("D:\Games\Itch.io") when the folder around it is
 * there too, because looking in that one looks in the store's folder as well (importer.lua `folder_games`). Pure.
 */
export function foldersToOffer<T extends { path: string }>(roots: T[], chosen: string[]): T[] {
	const has = new Set([...roots.map((r) => r.path), ...chosen].map(flat));
	return roots
		.filter((r) => {
			const [, around, name] = /^(.*)\\([^\\]+)$/.exec(flat(r.path)) ?? [];
			const stores = !breaks.offers && /^(itch\.io|gog|epic games)$/.test(name ?? '') && has.has(around);
			return !stores && !chosen.some((f) => flat(f) === flat(r.path));
		})
		.slice(0, 6);
}

const Folder = () => (
	<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
		<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
	</svg>
);
const Star = ({ on }: { on: boolean }) => (
	<svg viewBox="0 0 24 24" width="15" height="15" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
		<path d="m12 3 2.700 5.600 6.100.8-4.500 4.200 1.100 6.100L12 16.800 6.600 19.700l1.100-6.100L3.200 9.400l6.100-.8z" />
	</svg>
);

function Covers({ games, max = 6 }: { games: ImportGame[]; max?: number }) {
	const shown = games.filter((g) => g.cover).slice(0, max);
	if (!shown.length) return <span className="gwi-none">{games.length ? `${games.length} game${games.length === 1 ? '' : 's'}` : 'No store games here'}</span>;
	return (
		<span className="gwi-cv">
			{shown.map((g) => (
				<Img key={g.store + g.id} src={g.cover as string} />
			))}
			{games.length > shown.length && <b>+{games.length - shown.length}</b>}
		</span>
	);
}

export function InstallPlaces() {
	const [chosen, setChosen] = useState(getDownloadFolder);
	const [locs, setLocs] = useState(getInstallLocations);
	const [auto, setAuto] = useState('');
	const [looked, setLooked] = useState(false); // until the search for the usual folder is done, "no folder" would be a guess
	const [info, setInfo] = useState<Place[]>([]);
	const [problem, setProblem] = useState('');
	const [, tick] = useState(0);
	useEffect(() => {
		void autoDownloadFolder().then((p) => (setAuto(p), setLooked(true)));
		return onImportChange(() => tick((n) => n + 1));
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
	const scan = lastImportScan()?.games ?? [];
	return (
		<div className="gwi">
			{!!chosen && (
			<div className="gwi-head">
				<span />
					<button type="button" className="gwi-link" onClick={() => (setDownloadFolder(''), sync())}>
						Pick the default for me
					</button>
			</div>
			)}
			{!rows.length && <p className="gwi-empty">{looked ? 'No folder yet. Add one, and it becomes the default.' : 'Looking for your game folders…'}</p>}
			{rows.map((p) => {
				const d = info.find((x) => samePlace(x.path, p));
				const isAuto = !locs.some((x) => samePlace(x, p));
				const isDefault = samePlace(p, dflt);
				const used = d?.total && d.free !== undefined ? Math.max(0, d.total - d.free) : 0;
				const pct = d?.total ? Math.min(100, Math.round((used / d.total) * 100)) : 0;
				const here = scan.filter((g) => g.installed && under(g, p));
				return (
					<div key={p} className={`gw-sf gwi-card ${isDefault ? 'def' : ''}`}>
						<div className="gwi-top">
							<b>{p}</b>
							{isAuto && <span className="gwi-badge" data-tip="The game folder that holds most of your games">Automatic</span>}
							{isDefault ? (
								<span className="gwi-def">
									<Star on /> Default
								</span>
							) : (
								<button type="button" className="gwi-link mut" onClick={() => (setDownloadFolder(isAuto && samePlace(p, auto) ? '' : p), sync())}>
									<Star on={false} /> Make default
								</button>
							)}
							<span className="gwi-free">{!d ? '' : !d.present ? 'Drive not connected' : d.free === undefined ? '' : `${bytesText(d.free)} free`}</span>
						</div>
						{!!d?.total && (
							<>
								<div className="gwi-bar" role="img" aria-label={`${pct}% used`}>
									<i style={{ width: pct + '%' }} />
								</div>
								<div className="gwi-leg">
									<span className="u">Used {bytesText(used)}</span>
									<span>Free {bytesText(d.free ?? 0)}</span>
									<span>Of {bytesText(d.total)}</span>
								</div>
							</>
						)}
						<div className="gwi-bot">
							<Covers games={here} />
							{!isAuto && (
								<button type="button" className="gwi-link mut" onClick={() => (removeInstallLocation(p), sync())}>
									Remove
								</button>
							)}
						</div>
					</div>
				);
			})}
			<div className="gwi-act">
				<button type="button" className="gs-btn" onClick={() => void add()}>
					Add a location
				</button>
			</div>
			{problem && <p className="gwi-empty">{problem}</p>}
			<p className="gwi-empty">Install puts games in the default; removing a location touches nothing on the disk.</p>
		</div>
	);
}

export function LookFolders() {
	const [folders, setFolders] = useState(getImportFolders);
	const [roots, setRoots] = useState<{ path: string; games: number }[]>([]);
	const [msg, setMsg] = useState('');
	const [all, setAll] = useState(false);
	const [, tick] = useState(0);
	const norm = (p: string) => p.replace(/[\\/]+$/, '').toLowerCase();
	useEffect(() => {
		let live = true;
		void (async () => {
			const sid = await resolveSteamId3();
			if (!sid) return;
			const r = asJson<{ ok: boolean; roots?: { path: string; games: number }[] }>(await backend.import_roots(sid));
			if (live && r.ok) setRoots(r.roots ?? []);
		})();
		const off = onImportChange(() => tick((n) => n + 1));
		return () => {
			live = false;
			off();
		};
	}, []);
	const save = async (next: string[]) => {
		setFolders(next);
		setImportFolders(next);
		setMsg('Looking in the folders…');
		try {
			const r = await scanImport();
			const n = r.stores?.folder?.installed ?? 0;
			setMsg(next.length ? (n ? `${n} game folder${n === 1 ? '' : 's'} not in Steam yet: see Ready to add.` : 'Every game folder in there is already in Steam.') : '');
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
	const offers = foldersToOffer(roots, folders);
	const scan = lastImportScan()?.games ?? [];
	return (
		<div className="gwi">
			<p className="gwi-empty">For games you put there yourself. New ones show up under Add games, Ready to add.</p>
			{folders.map((f) => {
				const found = scan.filter((g) => g.store === 'folder' && under(g, f));
				const known = roots.find((r) => norm(r.path) === norm(f));
				return (
					<div key={f} className="gw-sf gwi-card">
						<div className="gwi-top">
							<Folder />
							<b>{f}</b>
							<span className="gwi-free">{known ? `${known.games} in Steam` : ''}</span>
							<button type="button" className="gwi-link mut" onClick={() => toggle(f)}>
								Remove
							</button>
						</div>
						<div className="gwi-bot">
							<Covers games={found} />
							<span className="gwi-free">{found.length ? `${found.length} to add` : 'Nothing new'}</span>
						</div>
					</div>
				);
			})}
			{(all ? offers : offers.slice(0, 3)).map((r) => (
				<div key={r.path} className="gw-sf gwi-card gwi-offer">
					<div className="gwi-top">
						<Folder />
						<b>{r.path}</b>
						<span className="gwi-free">{r.games} in Steam</span>
						<button type="button" className="gs-btn sm" onClick={() => toggle(r.path)} data-tip={`${r.games} of your Steam shortcuts are games in this folder: click to look for the others`}>
							{folders.length ? 'Look here too' : 'Look here'}
						</button>
					</div>
				</div>
			))}
			{offers.length > 3 && (
				<button type="button" className="gwi-link mut" onClick={() => setAll(!all)}>
					{all ? 'Show fewer' : `${offers.length - 3} more with games of yours`}
				</button>
			)}
			<div className="gwi-act">
				<button type="button" className="gs-btn" onClick={() => void browse()}>
					Add a folder
				</button>
			</div>
			{msg && <p className="gwi-empty">{msg}</p>}
		</div>
	);
}
