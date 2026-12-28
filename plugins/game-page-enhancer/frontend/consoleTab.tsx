import { useEffect, useState } from 'react';
import { pickFailed, pickFolder } from './backupFolder';
import { breaks } from './diag/breaks';
import { emulatorsWith, lastLook, lookForGames, onConsoleGames } from './consoleGames';
import { notifyPrefChanged, usePrefTick } from './prefBus';
import { getConsolePrograms, getHiddenEmulators, getImportFolders, setConsolePrograms, setHiddenEmulators } from './prefs';
import { ListLine, openLine } from './settingsGroup';
import { IcBtn } from './settingsKit';

/** Installs & Updates > Emulators: the ones found on this PC and those the user picked. Their games are added on Add Games (addGames.tsx). */

const same = (a: string, b: string) => a.replace(/[\\/]+$/, '').toLowerCase() === b.replace(/[\\/]+$/, '').toLowerCase();

/** The last look at the PC's console games, and a new one when the page opens. */
function useLook(setNote: (s: string) => void) {
	const [, tick] = useState(0);
	const [loading, setLoading] = useState(!lastLook());
	const look = async () => {
		setLoading(true);
		await lookForGames().catch((e: unknown) => setNote('Could not look: ' + String(e)));
		setLoading(false);
	};
	useEffect(() => {
		const off = onConsoleGames(() => tick((n) => n + 1));
		void look();
		return off;
	}, []);
	return { loading, look };
}

// the + on the line and the list below share one note
let setupNote = '';
let setupBusy = false;
const say = (s: string, busy = false): void => {
	setupNote = s;
	setupBusy = busy;
	notifyPrefChanged();
};
/** Off the list. One that is found by itself would come back with the next look, so it is remembered as hidden. */
function takeOff(path: string): void {
	setConsolePrograms(getConsolePrograms().filter((x) => !same(x, path)));
	setHiddenEmulators([...getHiddenEmulators().filter((x) => !same(x, path)), path]);
	void lookAgain();
}
export async function lookAgain(): Promise<void> {
	say('', true);
	let bad = '';
	await lookForGames().catch((e: unknown) => (bad = 'Could not look: ' + String(e)));
	say(bad);
}
export async function addEmulator(): Promise<unknown> {
	const p = await pickFolder('The folder of an emulator', emulatorRows()[0]?.path.replace(/[\\/][^\\/]*$/, '') ?? '');
	if (!p) return pickFailed ? { ok: false, message: pickFailed } : undefined;
	openLine('emuPlaces');
	const before = emulatorRows().map((e) => e.path);
	say('', true);
	try {
		const found = await emulatorsWith(p);
		const fresh = found.filter((x) => !before.some((b) => same(b, x.path)));
		if (fresh.length) setConsolePrograms([...getConsolePrograms(), ...fresh.map((x) => x.path)]);
		const inside = (path: string) => path.toLowerCase().startsWith(p.replace(/[\\/]+$/, '').toLowerCase() + '\\');
		const back = getHiddenEmulators().filter((x) => !inside(x)); // adding one by hand brings a hidden one back
		const shown = back.length !== getHiddenEmulators().length;
		if (shown) setHiddenEmulators(back);
		if (fresh.length || shown) await lookAgain();
		// one whose settings name no folder brings no games along (RetroArch has lists of its own)
		const bare = fresh.some((x) => x.id !== 'retroarch' && !x.folders.length);
		say(!found.some((x) => inside(x.path)) ? 'No emulator we know in that folder.' : bare ? 'Add the folder of its games under Scan for games.' : '');
	} catch (e) {
		say('Could not look: ' + String(e));
	}
	return undefined;
}

export const consoleBusy = (): boolean => setupBusy;

/** Every folder games are looked for in. `from`: the emulator whose own settings name it (it is changed there). Pure but for its sources. */
export function consolePlaces(programs = lastLook()?.programs ?? [], own = getImportFolders()): Array<{ path: string; from?: string }> {
	const out: Array<{ path: string; from?: string }> = own.map((path) => ({ path }));
	for (const p of [...programs].sort((a, b) => a.name.localeCompare(b.name))) for (const path of p.folders) if (!out.some((x) => same(x.path, path))) out.push({ path, from: p.name });
	return out;
}

/** The emulators: found by themselves, and those the user picked (only these can be taken off; one whose file is gone still can). Pure but for its sources. */
export function emulatorRows(programs = lastLook()?.programs ?? [], picked = getConsolePrograms()): Array<{ path: string; name: string; mine: boolean }> {
	const gone = picked.filter((p) => !programs.some((x) => same(x.path, p)));
	const found = breaks.emurows ? programs.filter((p) => p.folders.length) : programs;
	return [...found, ...gone.map((path) => ({ path, name: path.replace(/^.*[\\/]/, '').replace(/\.\w+$/, '') }))]
		.map(({ path, name }) => ({ path, name, mine: picked.some((p) => same(p, path)) }))
		.sort((a, b) => a.name.localeCompare(b.name));
}

/** Emulators: the ones on this PC. The folders of their games stand under Scan for games. */
export function ConsoleSetup() {
	usePrefTick();
	const { loading } = useLook(say);
	const busy = loading || setupBusy;
	const emus = emulatorRows();
	return (
		<div className="gwi gw-kids" data-gpe-consolesetup={busy ? 'busy' : 'ready'}>
			{!emus.length && !setupNote && <p className="gwi-empty">{busy ? 'Looking for emulators…' : 'None found yet. Add one with +.'}</p>}
			{emus.map(({ path, name }) => (
				<ListLine key={path} name={name} note={path.replace(/[\\/][^\\/]*$/, '')}>
					<IcBtn icon="x" label="Take off this list" disabled={busy} onClick={() => takeOff(path)} />
				</ListLine>
			))}
			{!!lastLook()?.hidden && (
				<h4 className="gwi-h">
					{lastLook()!.hidden} hidden
					<IcBtn icon="reset" label="Bring back" disabled={busy} onClick={() => (setHiddenEmulators([]), void lookAgain())} />
				</h4>
			)}
			{setupNote && <p className="gwi-empty" role="status">{setupNote}</p>}
		</div>
	);
}
