import { asJson } from './bridge';
import { breaks } from './diag/breaks';
import { moveSnapshots } from './emulatorSnapshot';
import { samePlace } from './installPlaces';
import { getArtBackupFolder, getBackupHome, getEmuRoot, getSetBackupFolder, setArtBackupFolder, setBackupHome, setSetBackupFolder } from './prefs';
import { saveJob, saveWhy } from './saveCopies';

/**
 * One main folder for all backups, a folder of its own for each kind inside it. Every kind still keeps its full path where it always did; it
 * "stands in the main folder" when that path is the main folder's, so whoever set a folder apart keeps it until they say otherwise.
 * A move always copies first and reads back what it copied. Only then the new folder is used, so a move that fails changes nothing.
 */

export type Kind = 'settings' | 'artwork' | 'emu' | 'saves';
export const KINDS: Kind[] = ['settings', 'artwork', 'emu', 'saves'];
export const SUB: Record<Kind, string> = { settings: 'Nativefier Settings', artwork: 'Artworks', emu: 'Emulator Backups', saves: 'Saved Games' };

export const cleanPath = (p: string): string => p.trim().replace(/^"|"$/g, '').replace(/\//g, '\\').replace(/\\+$/, '');
export const under = (home: string, k: Kind): string => `${cleanPath(home)}\\${SUB[k]}`;

let savesRoot = '';
export async function loadSavesRoot(): Promise<string> {
	savesRoot = cleanPath(asJson<{ root?: string }>(await backend.save_root('-')).root ?? '');
	return savesRoot;
}
/** The folder a kind was given, '' = its default one. */
export const folderOf = (k: Kind): string => cleanPath(k === 'settings' ? getSetBackupFolder() : k === 'artwork' ? getArtBackupFolder() : k === 'emu' ? getEmuRoot() : savesRoot);

/** The main folder: the one that was set, or the one two or more kinds already share under our names (the first setup made it so). */
export function homeFrom(set: string, folders: Partial<Record<Kind, string>>): string {
	if (set) return cleanPath(set);
	const parents = KINDS.flatMap((k) => {
		const f = cleanPath(folders[k] ?? '');
		const tail = `\\${SUB[k]}`.toLowerCase();
		return f.toLowerCase().endsWith(tail) ? [f.slice(0, -tail.length)] : [];
	});
	return parents.find((p, i) => parents.findIndex((x) => samePlace(x, p)) < i) ?? '';
}
export const home = (): string => homeFrom(getBackupHome(), Object.fromEntries(KINDS.map((k) => [k, folderOf(k)])));

export type Stands = 'home' | 'default' | 'own';
export const standsFrom = (h: string, k: Kind, folder: string): Stands => (h && samePlace(folder, under(h, k)) ? 'home' : folder ? 'own' : 'default');
export const stands = (k: Kind): Stands => standsFrom(home(), k, folderOf(k));

/** What goes along to another main folder: all but the kinds with a folder of their own. */
export const movesAlong = (h: string, folders: Record<Kind, string>): Kind[] => KINDS.filter((k) => breaks.backuphome || standsFrom(h, k, folders[k]) !== 'own');

export type Done = { ok: boolean; text: string };
const same = (n?: number, one = 'file', many = 'files'): string => `${(n ?? 0).toLocaleString()} ${n === 1 ? one : many}`;
const OLD = 'The old ones stay where they were.';

async function moveArt(to: string, say: (t: string) => void): Promise<Done> {
	let copied = 0;
	for (let at = 0; ; ) {
		const r = asJson<{ ok: boolean; next: number; total: number; copied: number; error?: string }>(await backend.art_backup_carry(getArtBackupFolder(), to, at));
		copied += r.copied ?? 0;
		if (!r.ok) return { ok: false, text: `The folder was not changed: ${r.error ?? 'a picture could not be copied'}.` };
		if (r.next >= r.total) break;
		if (r.next <= at) return { ok: false, text: 'The folder was not changed: copying stopped.' };
		at = r.next;
		say(`Copying pictures… ${at} of ${r.total}`);
		await new Promise((x) => setTimeout(x, 60)); // the backend answers others between two slices
	}
	setArtBackupFolder(to);
	return { ok: true, text: copied ? `${same(copied, 'picture', 'pictures')} copied over. ${OLD}` : 'New copies go here.' };
}

async function moveSettings(to: string): Promise<Done> {
	const from = getSetBackupFolder();
	const had = asJson<{ files?: unknown[] }>(await backend.settings_backup_list(from)).files;
	if (Array.isArray(had) && had.length) {
		const r = asJson<{ ok: boolean; count?: number; error?: string }>(await backend.settings_backup_transfer(from, to, 'copy'));
		if (!r.ok) return { ok: false, text: `The folder was not changed: ${r.error ?? 'nothing could be copied there'}.` };
		setSetBackupFolder(to);
		return { ok: true, text: `${same(r.count, 'copy', 'copies')} copied over. ${OLD}` };
	}
	setSetBackupFolder(to);
	return { ok: true, text: 'New copies go here.' };
}

async function moveSaves(to: string): Promise<Done> {
	const from = await loadSavesRoot();
	const r = (await saveJob('relocate', { to })) as { ok?: boolean; why?: string; what?: string; moved?: number; skipped?: number };
	if (!r.ok) return { ok: false, text: `The folder was not changed. ${saveWhy(r.why, r.what)}` };
	await backend.save_root(to);
	await loadSavesRoot();
	// only now, and only the copies whose twin in the new folder reads back the same
	const g = (await saveJob('retire', { from })) as unknown as { ok?: boolean; left?: number };
	return {
		ok: true,
		text: [
			r.moved ? `${same(r.moved, 'copy', 'copies')} moved and checked.${g.ok && !g.left ? '' : ' What could not be checked stays in the old folder.'}` : 'New copies go here.',
			r.skipped ? `${same(r.skipped, 'damaged copy was', 'damaged copies were')} left behind.` : '',
		].filter(Boolean).join(' '),
	};
}

let busy = false;
/** Gives a kind another folder ('' = its default one) and brings its backups along. */
export async function moveKind(k: Kind, to: string, say: (t: string) => void = () => undefined): Promise<Done> {
	const next = cleanPath(to);
	if (busy) return { ok: false, text: 'Another folder is still being copied.' };
	if (next && !/^[a-z]:(\\|$)/i.test(next)) return { ok: false, text: 'That is no full folder path, like D:\\Backups.' };
	if (samePlace(next, folderOf(k))) return { ok: true, text: '' };
	busy = true;
	say('Copying…');
	try {
		return await (k === 'settings' ? moveSettings(next) : k === 'artwork' ? moveArt(next, say) : k === 'emu' ? moveSnapshots(next) : moveSaves(next));
	} catch (e) {
		return { ok: false, text: 'The folder was not changed: ' + String(e) };
	} finally {
		busy = false;
	}
}

/** Another main folder: what stood in the old one, or nowhere in particular, goes along. What has its own folder stays there. */
export async function moveHome(to: string, say: (t: string) => void = () => undefined): Promise<Done> {
	const next = cleanPath(to);
	if (!/^[a-z]:(\\|$)/i.test(next)) return { ok: false, text: 'That is no full folder path, like D:\\Backups.' };
	await loadSavesRoot();
	const go = movesAlong(home(), Object.fromEntries(KINDS.map((k) => [k, folderOf(k)])) as Record<Kind, string>);
	const bad: string[] = [];
	for (const k of go) {
		const r = await moveKind(k, under(next, k), say);
		if (!r.ok) bad.push(`${SUB[k]}: ${r.text}`);
	}
	if (go.length && bad.length === go.length) return { ok: false, text: bad[0] };
	setBackupHome(next);
	return bad.length ? { ok: false, text: bad.join(' ') } : { ok: true, text: 'Moved and checked. Old pictures, settings and emulator copies stay where they were.' };
}

(globalThis as any).__gpeBackupHome = { home, stands, folderOf, homeFrom, standsFrom };
