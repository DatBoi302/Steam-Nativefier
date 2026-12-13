import { asJson } from './bridge';
import { PARTS, exportParts } from './backupParts';
import { afterFirstRun } from './firstRun';
import { getSetBackupAuto, getSetBackupFolder, getSetBackupHash, getSetBackupLastRun, setSetBackupHash, setSetBackupLastRun } from './prefs';

/**
 * Copies of this plugin's settings backup (the same JSON the Settings page downloads) written into a folder: the default one inside the plugin
 * folder, or the folder the user chose. "Back up automatically" writes one a day when something changed and keeps the newest 20 (the backend
 * prunes). The API keys are never written into these copies (the "Download a Copy" file keeps them, as it always did).
 */

export type SavedBackup = { name: string; size: number };

const pad = (n: number) => String(n).padStart(2, '0');
const stamp = () => {
	const d = new Date();
	return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
};

const hash = (s: string) => {
	let h = 5381;
	for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
	return String(h >>> 0) + ':' + s.length;
};

let running = false;

/** Writes a backup of the parts into the backup folder, without the API keys. `auto`: skipped when nothing changed since the last one. */
export async function backupSettingsNow(auto: boolean, ids = PARTS.map((p) => p.id)): Promise<{ ok: boolean; text: string }> {
	if (running) return { ok: false, text: 'A backup is already running.' };
	running = true;
	try {
		const data = await exportParts(ids, false);
		const sig = hash(JSON.stringify(data.parts));
		if (auto && sig === getSetBackupHash()) return { ok: true, text: 'Nothing changed since the last backup.' };
		const r = asJson<{ ok: boolean; dir?: string; name?: string; error?: string }>(
			await backend.settings_backup_write(getSetBackupFolder(), `steam-nativefier-settings-${stamp()}.json`, JSON.stringify(data, null, 2)),
		);
		if (!r.ok) return { ok: false, text: 'Backup failed: ' + (r.error ?? 'unknown error') };
		if (auto) {
			setSetBackupHash(sig);
			setSetBackupLastRun(Date.now());
		}
		return { ok: true, text: `Saved ${r.name} in ${r.dir}.` };
	} catch (e) {
		return { ok: false, text: 'Backup failed: ' + String(e) };
	} finally {
		running = false;
	}
}

export async function listSettingsBackups(): Promise<{ dir: string; files: SavedBackup[]; error?: string }> {
	try {
		const r = asJson<{ ok: boolean; dir?: string; files: SavedBackup[]; error?: string }>(await backend.settings_backup_list(getSetBackupFolder()));
		return { dir: r.dir ?? '', files: r.files ?? [], error: r.ok ? undefined : r.error };
	} catch (e) {
		return { dir: '', files: [], error: String(e) };
	}
}

export async function readSettingsBackup(name: string): Promise<any | null> {
	try {
		const r = asJson<{ ok: boolean; content?: string }>(await backend.settings_backup_read(getSetBackupFolder(), name));
		return r.ok && r.content ? JSON.parse(r.content) : null;
	} catch {
		return null;
	}
}

/** Once a day, a little after the library loads, when "Back up automatically" is on. */
export function startSettingsBackupAuto() {
	setTimeout(
		() =>
			afterFirstRun(() => {
				if (!getSetBackupAuto() || Date.now() - getSetBackupLastRun() < 20 * 3600_000) return;
				void backupSettingsNow(true).then((r) => console.log('[GamePageEnhancer] settings backup: ' + r.text));
			}),
		70_000,
	);
}

// debugging aid (CDP): `await __gpeSettingsBackup.now(false)`, `await __gpeSettingsBackup.list()`
(globalThis as any).__gpeSettingsBackup = { now: backupSettingsNow, list: listSettingsBackups, read: readSettingsBackup };
