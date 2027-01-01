import { addAchievements, addIcons, applyChanges, cachedRelease, checkRelease, downloadRelease, replaceDll, scanGame, type Change, type Install, type Row } from './emulators';
import { getOverride } from './matchStore';

/**
 * "Achievement check" of the Emulators tab: which games CANNOT record an unlock yet, found from the library scan alone (nothing is read or written
 * until a button is pressed). A game with an emulator's files but Steam's own DLL, a game with no achievement list, a save path that would put the
 * unlocks inside the game folder: each is one line with the games it concerns and one button that fixes them all, with the same backed-up writes
 * as the single-game buttons (Undo is on every game's page). Nothing here replaces a DLL or writes a file without a second click.
 */

export type BlockerId = 'stub' | 'dll' | 'path' | 'list';
export type Blocker = { id: BlockerId; text: string; fixable: boolean };

const PATH_FIXES = new Set(['Use normal save folder', 'Remove them']);

/** The install the game really runs: the live one, else the first that is not shadowed. */
export function liveInstall(row: Row): Install | undefined {
	return row.installs.find((i) => i.live !== false && !i.shadowed) ?? row.installs[0];
}

const fixesOf = (inst: Install, labels: (l: string) => boolean): Change[] => inst.issues.filter((i) => i.fix && labels(i.fix.label)).flatMap((i) => i.fix!.changes);

/** What keeps this game from saving an unlock (empty: nothing the scan can see). */
export function blockersOf(row: Row): Blocker[] {
	const inst = liveInstall(row);
	if (!inst) return [];
	const out: Blocker[] = [];
	if (inst.stub?.state === 'packed') out.push({ id: 'stub', text: 'The game exe is wrapped in Steam’s copy protection (SteamStub): the emulator DLL cannot run until it is unpacked', fixable: false });
	if (inst.dll?.kind === 'steam') {
		out.push({ id: 'dll', text: 'Steam’s own DLL is still in place, so the emulator is not running and nothing unlocks', fixable: inst.family === 'gbe' && !!inst.settings && !inst.dll.loader });
	} else if (inst.family === 'gbe' && inst.dll?.kind === 'other') {
		out.push({ id: 'dll', text: 'The DLL beside steam_settings is not the plugin’s emulator, so the emulator is not running', fixable: false });
	}
	if (fixesOf(inst, (l) => PATH_FIXES.has(l)).length) out.push({ id: 'path', text: 'The config still holds the template’s example save path: unlocks would be saved inside the game folder', fixable: true });
	if (inst.family === 'gbe' && inst.settings && !inst.has_achievements) {
		// a game without achievements on Steam misses nothing
		if (!inst.no_achievements) out.push({ id: 'list', text: 'No achievement list (steam_settings/achievements.json): nothing can unlock', fixable: !!getOverride(row.appid) });
	}
	return out;
}

export const TITLES: Record<BlockerId, { title: string; hint: string; action?: string }> = {
	dll: { title: 'Steam’s own DLL is still in place', hint: 'The emulator’s files are there, but the game loads Steam’s original DLL, so no unlock is ever saved.', action: 'Replace The DLL' },
	list: { title: 'No achievement list', hint: 'The emulator only unlocks what steam_settings/achievements.json names. Needs the game’s Steam match.', action: 'Add The Lists' },
	path: { title: 'Unlocks would save inside the game folder', hint: 'The template’s example save path is still in the config; removing it brings back the normal save folder.', action: 'Fix The Save Paths' },
	stub: { title: 'Wrapped in Steam’s copy protection', hint: 'Open the game’s page: its Emulator widget can unpack the exe.' },
};

export type Result = { done: number; failed: string[] };

export async function runFixPaths(rows: Row[], onProgress: (m: string) => void): Promise<Result> {
	const res: Result = { done: 0, failed: [] };
	for (let i = 0; i < rows.length; i++) {
		onProgress(`Save paths: ${i + 1} of ${rows.length}…`);
		const inst = liveInstall(rows[i]);
		const changes = inst ? fixesOf(inst, (l) => PATH_FIXES.has(l)) : [];
		const r = await applyChanges(changes);
		if (r.ok) res.done++;
		else res.failed.push(`${rows[i].name} (${r.failed[0]?.error ?? 'could not write'})`);
		await scanGame(rows[i].appid);
	}
	return res;
}

export async function runAddLists(rows: Row[], onProgress: (m: string) => void): Promise<Result> {
	const res: Result = { done: 0, failed: [] };
	for (let i = 0; i < rows.length; i++) {
		onProgress(`Achievement lists: ${i + 1} of ${rows.length} (${rows[i].name})…`);
		const inst = liveInstall(rows[i]);
		const real = getOverride(rows[i].appid);
		if (!inst?.settings || !real) {
			res.failed.push(`${rows[i].name} (no Steam match)`);
			continue;
		}
		const r = await addAchievements(real, inst.settings);
		if (!r.ok) {
			res.failed.push(`${rows[i].name} (${r.error ?? 'Steam lists none'})`);
			continue;
		}
		if (r.icons?.length) await addIcons(inst.settings, r.icons, () => undefined);
		res.done++;
		await scanGame(rows[i].appid);
	}
	return res;
}

export async function runReplaceDlls(rows: Row[], onProgress: (m: string) => void): Promise<Result> {
	const res: Result = { done: 0, failed: [] };
	onProgress('Getting the emulator…');
	let rel = cachedRelease();
	if (!rel?.downloaded) {
		await checkRelease();
		const d = await downloadRelease();
		if (!d.ok) return { done: 0, failed: [d.error ?? 'Could not download the emulator.'] };
		rel = cachedRelease();
	}
	if (!rel?.tag || !rel.downloaded) return { done: 0, failed: ['The emulator is not downloaded yet.'] };
	for (let i = 0; i < rows.length; i++) {
		onProgress(`DLLs: ${i + 1} of ${rows.length} (${rows[i].name})…`);
		const inst = liveInstall(rows[i]);
		if (!inst?.dll) continue;
		const r = await replaceDll(inst.dll.path, rel.tag);
		if (!r.ok) {
			res.failed.push(`${rows[i].name} (${r.error ?? 'could not replace the DLL'})`);
			continue;
		}
		res.done++;
		// the original DLL is now a backup beside it: the interfaces file can be made from it
		const row = await scanGame(rows[i].appid);
		const after = row && liveInstall(row);
		const ifaces = after ? fixesOf(after, (l) => l === 'Create it') : [];
		if (ifaces.length) await applyChanges(ifaces);
		await scanGame(rows[i].appid);
	}
	return res;
}

