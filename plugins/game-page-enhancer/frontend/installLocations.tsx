import { useEffect, useState } from 'react';
import { breaks } from './diag/breaks';
import { pickFailed, pickFolder } from './backupFolder';
import { asJson } from './bridge';
import { resolveSteamId3 } from './steamUser';
import { getImportFolders, getInstallLocations, getScanInstalls, setScanInstalls, addInstallLocation, getDownloadFolder, getHiddenSuggestions, removeInstallLocation, setDownloadFolder, setHiddenSuggestions, setImportFolders } from './prefs';
import { bytesText, readPlaces, samePlace, type Place } from './installPlaces';
import { lastImportScan, onImportChange, scanImport } from './importer';
import { addEmulator, consoleBusy, consolePlaces, emulatorRows, lookAgain } from './consoleTab';
import { lastLook, onConsoleGames } from './consoleGames';
import { autoDownloadFolder, installFolders } from './itchInstall';
import { notifyPrefChanged, usePrefTick } from './prefBus';
import { gamesText, ListLine, openLine } from './settingsGroup';
import { ActBtn, IcBtn } from './settingsKit';

/** Install locations (drives) and the folders to look for games in, in the settings window's own look. Same data and prefs as before. */

const flat = (p: string) => p.replace(/[\\/]+$/, '').toLowerCase();
const under = (path: string | undefined, root: string) => !!path && (flat(path) + '\\').replace(/\//g, '\\').startsWith((flat(root) + '\\').replace(/\//g, '\\'));

const Star = ({ on }: { on: boolean }) => (
	<svg viewBox="0 0 24 24" fill={on ? 'currentColor' : 'none'} aria-hidden="true">
		<path d="m12 3 2.700 5.600 6.100.8-4.500 4.200 1.100 6.100L12 16.800 6.600 19.700l1.100-6.100L3.200 9.400l6.100-.8z" />
	</svg>
);

/**
 * The rows of Install Locations: the default is always one of them (the one found by itself too), and it is the only one that cannot be
 * taken off. Pure.
 */
export function placeRows(locs: string[], chosen: string, auto: string): Array<{ path: string; dflt: boolean }> {
	const dflt = chosen || auto || locs[0] || '';
	const all = dflt && !locs.some((p) => samePlace(p, dflt)) ? [...locs, dflt] : locs;
	return all.map((path) => ({ path, dflt: !breaks.placerows && samePlace(path, dflt) }));
}

/**
 * Folders that hold games of this library and are not looked in yet. Not a store's own folder ("D:\\Games\\Itch.io") when the folder around it
 * is there too: looking in that one looks in the store's folder as well (importer.lua `folder_games`). `hidden`: the ones the user does not
 * want suggested; they are counted, so they can be brought back. Pure.
 */
export function suggestedFolders<T extends { path: string }>(roots: T[], chosen: string[], hidden: string[] = []): { shown: T[]; hidden: number } {
	const has = new Set([...roots.map((r) => r.path), ...chosen].map(flat));
	const all = roots.filter((r) => {
		const [, around, name] = /^(.*)\\([^\\]+)$/.exec(flat(r.path)) ?? [];
		const stores = /^(itch\.io|gog|epic games)$/.test(name ?? '') && has.has(around);
		return !stores && (breaks.suggest || !chosen.some((f) => flat(f) === flat(r.path)));
	});
	const shown = all.filter((r) => breaks.suggesthide || !hidden.some((f) => flat(f) === flat(r.path)));
	return { shown: shown.slice(0, 6), hidden: all.length - shown.length };
}

/** The + beside the title. */
export async function addPlace(): Promise<unknown> {
	const p = await pickFolder('A folder games can be installed into', getDownloadFolder() || getInstallLocations()[0] || '');
	if (!p) return pickFailed ? { ok: false, message: pickFailed } : undefined;
	addInstallLocation(p);
	notifyPrefChanged();
	openLine('instPlaces');
	return undefined;
}

export function InstallPlaces() {
	usePrefTick();
	const chosen = getDownloadFolder();
	const [auto, setAuto] = useState('');
	const [looked, setLooked] = useState(false); // until the search for the usual folder is done, "no folder" would be a guess
	const [info, setInfo] = useState<Place[]>([]);
	useEffect(() => void autoDownloadFolder().then((p) => (setAuto(p), setLooked(true))), []);
	const rows = looked || chosen ? placeRows(getInstallLocations(), chosen, auto) : [];
	const key = rows.map((r) => r.path).join('\n');
	useEffect(() => {
		let live = true;
		if (key) void readPlaces(key.split('\n')).then((r) => live && setInfo(r.places));
		return () => {
			live = false;
		};
	}, [key]);
	const makeDefault = (path: string) => {
		const before = rows.find((r) => r.dflt)?.path;
		if (before) addInstallLocation(before); // the one found by itself stays on the list when another becomes the default
		addInstallLocation(path);
		setDownloadFolder(path);
		notifyPrefChanged();
	};
	return (
		<div className="gwi gw-kids">
			{!rows.length && <p className="gwi-empty">{looked ? 'No folder yet. Add one with +.' : 'Looking for your game folders…'}</p>}
			{rows.map(({ path, dflt }) => {
				const d = info.find((x) => samePlace(x.path, path));
				return (
					<ListLine
						key={path}
						lead={
							<button type="button" className={`gwi-star ${dflt ? 'on' : ''}`} aria-pressed={dflt} aria-label={`Default: ${path}`} data-tip={dflt ? 'Default' : 'Make this the default'} onClick={() => !dflt && makeDefault(path)}>
								<Star on={dflt} />
							</button>
						}
						name={path}
						note={!d ? '' : !d.present ? 'Drive not connected' : d.free === undefined ? '' : `${bytesText(d.free)} free`}
					>
						<IcBtn icon="x" label="Take off this list" disabled={dflt} onClick={() => (removeInstallLocation(path), notifyPrefChanged())} />
					</ListLine>
				);
			})}
		</div>
	);
}

// the folders to look in: the + on the line and the list below share what is going on
let looking = false;
let again = false;
let trouble = '';
/** One look at a time; a change made meanwhile is looked at right after it, so an older answer never wins. */
async function lookInFolders(): Promise<void> {
	if (looking) return void (again = true);
	looking = true;
	notifyPrefChanged();
	do {
		again = false;
		trouble = '';
		try {
			const r = await scanImport();
			if (!r.ok) trouble = r.error ?? 'Could not look in the folders.';
		} catch (e) {
			trouble = 'Could not look in the folders: ' + String(e);
		}
	} while (again);
	looking = false;
	notifyPrefChanged();
}
export async function addLookFolder(): Promise<unknown> {
	// the window opens where most of the user's games are; nothing goes on the list that they did not choose
	const p = await pickFolder('A folder with games in it', getImportFolders()[0] ?? (await autoDownloadFolder()));
	if (!p) return pickFailed ? { ok: false, message: pickFailed } : undefined;
	lookAlsoIn(p);
	openLine('lookFolders');
	return undefined;
}
/** PC games and console games: two searches, one list of folders. */
const lookEverywhere = (): void => (void lookInFolders(), void lookAgain());
/** Also search install locations: the switch under Scan for games. */
export const scanInstalls = { get: getScanInstalls, set: (on: boolean): void => (setScanInstalls(on), notifyPrefChanged(), lookEverywhere()) };
function lookAlsoIn(p: string): void {
	const now = getImportFolders();
	if (now.some((f) => flat(f) === flat(p))) return;
	setImportFolders([...now, p.replace(/[\\/]+$/, '')]);
	lookEverywhere();
}

export function LookFolders() {
	usePrefTick();
	const folders = getImportFolders();
	const [, tick] = useState(0);
	const [roots, setRoots] = useState<Array<{ path: string; games: number }>>([]);
	useEffect(() => {
		let live = true;
		void resolveSteamId3()
			.then(async (sid) => (sid ? asJson<{ roots?: Array<{ path: string; games: number }> }>(await backend.import_roots(sid)).roots : []))
			.then((r) => live && setRoots(Array.isArray(r) ? r : []))
			.catch(() => undefined); // no suggestions, then
		return () => {
			live = false;
		};
	}, []);
	const rows = consolePlaces();
	const [installs, setInstalls] = useState<string[]>([]);
	useEffect(() => void installFolders().then(setInstalls), []);
	const more = suggestedFolders(roots, [...rows.map((r) => r.path), ...(getScanInstalls() ? installs : [])], getHiddenSuggestions());
	const roms = (lastLook()?.games ?? []).filter((g) => !g.shortcut);
	useEffect(() => {
		if (folders.length && !lastImportScan()) void lookInFolders();
		if (!lastLook()) void lookAgain(); // an emulator's own settings may name a folder
		const offs = [onImportChange(() => tick((n) => n + 1)), onConsoleGames(() => tick((n) => n + 1))];
		return () => offs.forEach((f) => f());
	}, []); // eslint-disable-line react-hooks/exhaustive-deps
	const fresh = (lastImportScan()?.games ?? []).filter((g) => g.store === 'folder');
	return (
		<div className="gwi gw-kids">
			{!rows.length && <p className="gwi-empty">No folder yet. Add one with +.</p>}
			{rows.map(({ path: f, from }) => {
				const n = looking || consoleBusy() ? 0 : [...fresh.map((g) => g.folder), ...roms.map((g) => g.file)].filter((x) => under(x, f) && !rows.some((r) => flat(r.path) !== flat(f) && under(r.path, f) && under(x, r.path))).length;
				return (
					<ListLine key={f} name={f} note={[n ? `${n} new` : '', from ? `Set in ${from}` : ''].filter(Boolean).join(' · ')}>
						<IcBtn icon="x" label={from ? `Change it in ${from}` : 'Take off this list'} disabled={!!from} onClick={() => (setImportFolders(getImportFolders().filter((x) => flat(x) !== flat(f))), lookEverywhere())} />
					</ListLine>
				);
			})}
			{trouble && <p className="gwi-empty" role="status">{trouble}</p>}
			{!!(more.shown.length || more.hidden) && (
				<h4 className="gwi-h">
					Suggestions
					{!!more.hidden && <IcBtn icon="reset" label={`Bring back ${more.hidden} hidden`} onClick={() => (setHiddenSuggestions([]), notifyPrefChanged())} />}
				</h4>
			)}
			{more.shown.map((r) => (
				<ListLine key={r.path} quiet name={r.path} note={`${gamesText(r.games)} in Steam`}>
					<IcBtn icon="plus" label="Scan this folder too" onClick={() => lookAlsoIn(r.path)} />
					<IcBtn icon="x" label="Hide this suggestion" onClick={() => (setHiddenSuggestions([...getHiddenSuggestions(), r.path]), notifyPrefChanged())} />
				</ListLine>
			))}
		</div>
	);
}

/** On a line of Locations: how many folders are behind it, and the + that adds one. */
export function FolderCount({ kind }: { kind: 'install' | 'scan' | 'emu' }) {
	usePrefTick();
	const [auto, setAuto] = useState('');
	useEffect(() => void (kind === 'install' && autoDownloadFolder().then(setAuto)), [kind]);
	useEffect(() => onConsoleGames(notifyPrefChanged), []);
	const n = kind === 'install' ? placeRows(getInstallLocations(), getDownloadFolder(), auto).length : kind === 'scan' ? consolePlaces().length : 0;
	const emus = kind === 'emu' ? emulatorRows().length : 0;
	const words = [emus && (emus === 1 ? '1 emulator' : `${emus} emulators`), n && (n === 1 ? '1 folder' : `${n} folders`)].filter(Boolean).join(', ');
	return (
		<>
			<span className="gwo-into">{words || 'None'}</span>
			<ActBtn a={{ label: kind === 'emu' ? 'Add an emulator' : 'Add a folder', icon: 'plus', asks: true, run: kind === 'install' ? addPlace : kind === 'scan' ? addLookFolder : addEmulator }} />
		</>
	);
}
