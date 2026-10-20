import { asJson } from './bridge';
import { getArtBackupAuto, getArtBackupFolder, getArtBackupLastRun, setArtBackupLastRun } from './prefs';
import { resolveSteamId3 } from './steamUser';

/**
 * Backup of the custom artwork PICTURES (Steam's `userdata/<id>/config/grid` folder: capsules, heroes, logos, icons and the logo positions). The
 * settings export of this plugin only holds records about the art; this keeps the files themselves in a mirror (backend `artbackup.lua`): new and
 * changed files are copied, a file that gets replaced moves to a history folder first, nothing is ever deleted. It runs in small slices because the
 * backend is single threaded. The mirror is in the plugin folder, and optionally in a second folder of the user's choice.
 */

export type BackupInfo = { exists: boolean; root?: string; files?: number; bytes?: number; last?: number };
export type Progress = { phase: string; done: number; total: number };
type Scan = { ok: boolean; root?: string; files: number; bytes: number; todo: Array<{ name: string; size: number }>; new: number; changed: number; last: number; error?: string };
type Slice = { ok: boolean; done?: number; copied?: number; restored?: number; bytes?: number; failed?: string[]; error?: string };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
let running = false;
export const isBackupRunning = () => running;

export async function backupInfo(extra: string): Promise<BackupInfo> {
	try {
		return asJson<BackupInfo>(await backend.art_backup_status(extra));
	} catch {
		return { exists: false };
	}
}

/** One mirror (`extra` '' = the plugin folder): copies what is new or changed. */
async function mirror(id3: string, extra: string, onProgress?: (p: Progress) => void): Promise<{ copied: number; bytes: number; failed: string[]; error?: string; scanned: number }> {
	const scan = asJson<Scan>(await backend.art_backup_scan(id3, extra));
	if (!scan.ok) return { copied: 0, bytes: 0, failed: [], error: scan.error ?? 'could not look at the artwork folder', scanned: 0 };
	const names = scan.todo.map((t) => t.name);
	let at = 0;
	let copied = 0;
	let bytes = 0;
	const failed: string[] = [];
	while (at < names.length) {
		onProgress?.({ phase: extra ? 'Copying to your folder' : 'Copying', done: at, total: names.length });
		const r = asJson<Slice>(await backend.art_backup_copy(id3, extra, JSON.stringify(names.slice(at, at + 60))));
		if (r.error && !r.done) return { copied, bytes, failed, error: r.error, scanned: scan.files };
		at += Math.max(1, r.done ?? 0);
		copied += r.copied ?? 0;
		bytes += r.bytes ?? 0;
		failed.push(...(r.failed ?? []));
		await sleep(150); // the backend answers other calls between two slices
	}
	await backend.art_backup_finish(id3, extra);
	return { copied, bytes, failed, scanned: scan.files };
}

/** Backs up now: the plugin folder, and the folder the user chose (when set). */
export async function runBackup(onProgress?: (p: Progress) => void): Promise<{ ok: boolean; text: string }> {
	if (running) return { ok: false, text: 'A backup is already running.' };
	running = true;
	try {
		const id3 = await resolveSteamId3();
		if (!id3) return { ok: false, text: 'Could not tell which Steam account this is.' };
		const a = await mirror(id3, '', onProgress);
		if (a.error) return { ok: false, text: a.error };
		let text = a.copied ? `Copied ${a.copied} new or changed file(s) (${mb(a.bytes)}). ${a.scanned} files are kept.` : `Nothing new: all ${a.scanned} files are already kept.`;
		const extra = getArtBackupFolder();
		if (extra) {
			const b = await mirror(id3, extra, onProgress);
			text += b.error ? ` Your folder: ${b.error}.` : ` Your folder: ${b.copied ? b.copied + ' file(s) copied' : 'up to date'}.`;
			a.failed.push(...b.failed);
		}
		setArtBackupLastRun(Date.now());
		if (a.failed.length) return { ok: false, text: `${text} Not copied: ${a.failed.slice(0, 3).join(', ')}${a.failed.length > 3 ? ` and ${a.failed.length - 3} more` : ''}.` };
		return { ok: true, text };
	} catch (e) {
		return { ok: false, text: 'Backup failed: ' + String(e) };
	} finally {
		running = false;
	}
}

export type RestoreScan = { ok: boolean; missing: string[]; differ: string[]; total: number; error?: string };

export async function scanRestore(extra: string): Promise<RestoreScan> {
	try {
		const id3 = await resolveSteamId3();
		if (!id3) return { ok: false, missing: [], differ: [], total: 0, error: 'no Steam account' };
		return asJson<RestoreScan>(await backend.art_restore_scan(id3, extra));
	} catch (e) {
		return { ok: false, missing: [], differ: [], total: 0, error: String(e) };
	}
}

/** Puts files of the backup back (the files named in `names`); a file that is replaced is kept in the backup's history first. */
export async function runRestore(extra: string, names: string[], onProgress?: (p: Progress) => void): Promise<{ ok: boolean; text: string }> {
	if (running) return { ok: false, text: 'A backup is running.' };
	running = true;
	try {
		const id3 = await resolveSteamId3();
		if (!id3) return { ok: false, text: 'Could not tell which Steam account this is.' };
		let at = 0;
		let restored = 0;
		const failed: string[] = [];
		while (at < names.length) {
			onProgress?.({ phase: 'Restoring', done: at, total: names.length });
			const r = asJson<Slice>(await backend.art_restore(id3, extra, JSON.stringify(names.slice(at, at + 60))));
			if (r.error && !r.done) return { ok: false, text: r.error };
			at += Math.max(1, r.done ?? 0);
			restored += r.restored ?? 0;
			failed.push(...(r.failed ?? []));
			await sleep(150);
		}
		window.dispatchEvent(new Event('gpe-art-changed'));
		return { ok: !failed.length, text: `Restored ${restored} file(s).${failed.length ? ` Not restored: ${failed.slice(0, 3).join(', ')}.` : ''} Steam shows them after the library reloads.` };
	} catch (e) {
		return { ok: false, text: 'Restore failed: ' + String(e) };
	} finally {
		running = false;
	}
}

export const mb = (b: number) => (b >= 1024 * 1024 * 1024 ? (b / 1024 / 1024 / 1024).toFixed(2) + ' GB' : Math.max(1, Math.round(b / 1024 / 1024)) + ' MB');

/** Once a day, a minute after Steam's library loads, when "Back up automatically" is on: quiet, in slices. */
export function startArtBackupAuto() {
	setTimeout(() => {
		if (!getArtBackupAuto() || Date.now() - getArtBackupLastRun() < 20 * 3600_000) return;
		void runBackup().then((r) => console.log('[GamePageEnhancer] artwork backup: ' + r.text));
	}, 90_000);
}

// debugging aid (CDP): `await __gpeArtBackup.run()`, `await __gpeArtBackup.info('')`
(globalThis as any).__gpeArtBackup = { run: runBackup, info: backupInfo, scanRestore, restore: runRestore };
