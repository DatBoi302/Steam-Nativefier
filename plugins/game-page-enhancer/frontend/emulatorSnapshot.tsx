import { useCallback, useEffect, useState } from 'react';
import { asJson } from './bridge';
import { getRow } from './emulators';
import { getEmuAutoSetup, getEmuRoot, getEmuSnapshots, setEmuRoot } from './prefs';
import { Btn } from './ui';
import { IssueIcon } from './emulatorBits';

/**
 * Snapshots of a gbe install's `steam_settings` folder. The backend keeps a copy in the plugin folder (never in the game): the configs,
 * achievements.json, stats.json, steam_interfaces.txt, the avatar and the achievement pictures. A game update or a re-install that removes or
 * rewrites those files is noticed when the widget is shown, and the copy puts them back: by a click, or by itself for files that are only
 * MISSING when "Set Up Automatically" is on. A changed file is never overwritten without a click (it is copied to .gpe-bak first).
 * The first snapshot is taken by itself once an install is healthy and none exists; after that it is only replaced by "Update" or right after
 * a Set up / Apply made by this plugin, so a game that changed a file by itself cannot overwrite the good copy.
 */

export type SnapStatus = { exists: boolean; at?: number; count?: number; settings_exists?: boolean; missing?: string[]; changed?: string[] };
type Res = { ok: boolean; count?: number; restored?: number; error?: string };

const parse = <T,>(v: unknown): T => asJson<T>(v as string);

export async function snapshotStatus(key: number, gameDir: string): Promise<SnapStatus> {
	try {
		return parse<SnapStatus>(await backend.emu_snapshot_status(key, gameDir, getEmuRoot()));
	} catch {
		return { exists: false };
	}
}

export async function snapshotSave(key: number, gameDir: string, settingsDir: string): Promise<Res> {
	try {
		return parse<Res>(await backend.emu_snapshot_save(key, gameDir, settingsDir, getEmuRoot()));
	} catch (e) {
		return { ok: false, error: String(e) };
	}
}

export async function snapshotRestore(key: number, gameDir: string, mode: 'missing' | 'all'): Promise<Res> {
	try {
		return parse<Res>(await backend.emu_snapshot_restore(key, gameDir, mode, getEmuRoot()));
	} catch (e) {
		return { ok: false, error: String(e) };
	}
}

/** Chooses the folder the snapshots live in (empty = the plugin's own) and copies the existing ones over; the old ones stay where they were. Returns a sentence for the user. */
export async function changeSnapshotFolder(folder: string): Promise<string> {
	setEmuRoot(folder);
	if (!folder) return 'Snapshots go back to the plugin’s own folder. Copies kept in the chosen folder stay there.';
	try {
		const r = parse<{ ok: boolean; copied: number; failed: number }>(await backend.emu_snapshot_migrate(folder));
		if (r.failed) return `Snapshots will be kept in ${folder}. ${r.copied} copied over, ${r.failed} could not be (check the folder is writable).`;
		return r.copied ? `Snapshots will be kept in ${folder}. ${r.copied} existing ${r.copied === 1 ? 'one was' : 'ones were'} copied over; the old copies stay where they were.` : `Snapshots will be kept in ${folder}.`;
	} catch (e) {
		return 'Could not use that folder: ' + String(e);
	}
}

export async function snapshotDrop(key: number): Promise<boolean> {
	try {
		return !!parse<{ ok: boolean }>(await backend.emu_snapshot_drop(key, getEmuRoot())).ok;
	} catch {
		return false;
	}
}

const when = (t?: number) => (t ? new Date(t * 1000).toLocaleDateString() : '');
const names = (l: string[] = []) => l.slice(0, 3).join(', ') + (l.length > 3 ? ` and ${l.length - 3} more` : '');

/** Games whose first snapshot was already tried this session. */
const tried = new Set<number>();

/** Saves the first snapshot of a healthy install (no snapshot yet, achievement list present). Safe to call often. */
export async function ensureFirstSnapshot(appid: number, settingsDir: string, healthy: boolean): Promise<void> {
	if (!getEmuSnapshots() || !healthy || tried.has(appid)) return;
	tried.add(appid);
	const dir = getRow(appid)?.dir;
	if (!dir) return;
	const st = await snapshotStatus(appid, dir);
	if (!st.exists) await snapshotSave(appid, dir, settingsDir);
}

export function SnapshotLine({ appid, settings, healthy, refreshKey, onMsg, onDone }: { appid: number; settings: string; healthy: boolean; refreshKey: unknown; onMsg: (m: string) => void; onDone: () => Promise<void> | void }) {
	const [st, setSt] = useState<SnapStatus | null>(null);
	const [busy, setBusy] = useState(false);
	const dir = getRow(appid)?.dir ?? '';
	const load = useCallback(async () => {
		if (!dir) return;
		setSt(await snapshotStatus(appid, dir));
	}, [appid, dir]);
	useEffect(() => {
		let dead = false;
		void (async () => {
			if (!dir) return;
			await ensureFirstSnapshot(appid, settings, healthy);
			let s = await snapshotStatus(appid, dir);
			// files a game update removed come back by themselves when "Set Up Automatically" is on (only missing ones, nothing is overwritten)
			if (s.exists && s.missing?.length && getEmuAutoSetup()) {
				const r = await snapshotRestore(appid, dir, 'missing');
				if (r.ok && r.restored) {
					onMsg(`Brought ${r.restored} file(s) back from the snapshot.`);
					s = await snapshotStatus(appid, dir);
					await onDone();
				}
			}
			if (!dead) setSt(s);
		})();
		return () => {
			dead = true;
		};
	}, [appid, dir, settings, healthy, refreshKey]);
	if (!st || !st.exists || !getEmuSnapshots()) return null;
	const miss = st.missing ?? [];
	const chg = st.changed ?? [];
	const act = async (fn: () => Promise<string>) => {
		setBusy(true);
		onMsg(await fn());
		await load();
		await onDone();
		setBusy(false);
	};
	if (!miss.length && !chg.length) {
		return (
			<div className="gpe-emu-save saving gpe-emu-snap">
				<span className="gpe-emu-savedot" aria-hidden="true" />
				<span className="gpe-emu-savetext">
					Snapshot kept ({st.count} files, {when(st.at)}): nothing has changed since.
				</span>
			</div>
		);
	}
	return (
		<div className="gpe-emu-issue warn gpe-emu-snap">
			<IssueIcon sev="warn" />
			<span style={{ flex: 1, minWidth: 0 }}>
				Since the snapshot of {when(st.at)}: {miss.length ? `${miss.length} file(s) missing (${names(miss)})` : ''}
				{miss.length && chg.length ? ', ' : ''}
				{chg.length ? `${chg.length} changed (${names(chg)})` : ''}.
			</span>
			{miss.length > 0 && (
				<Btn className="gpe-emu-fix" disabled={busy} onClick={() => void act(async () => ((r) => (r.ok ? `Brought ${r.restored} file(s) back.` : r.error ?? 'Could not restore.'))(await snapshotRestore(appid, dir, 'missing')))}>
					Restore missing
				</Btn>
			)}
			{chg.length > 0 && (
				<Btn className="gpe-emu-fix" disabled={busy} title="Also restores changed files (current ones are backed up)" onClick={() => void act(async () => ((r) => (r.ok ? `Restored ${r.restored} file(s) from the snapshot.` : r.error ?? 'Could not restore.'))(await snapshotRestore(appid, dir, 'all')))}>
					Restore all
				</Btn>
			)}
			<Btn className="gpe-emu-fix" disabled={busy} title="Save the current files as the new snapshot" onClick={() => void act(async () => ((await snapshotSave(appid, dir, settings)).ok ? 'Snapshot updated.' : 'Could not update the snapshot.'))}>
				Keep current
			</Btn>
		</div>
	);
}

/** "Update snapshot" for the button row of the widget (beside Apply profile / Update DLL): shown while a snapshot exists and nothing differs from it. */
export function SnapshotUpdateButton({ appid, settings, refreshKey, onMsg, onDone }: { appid: number; settings: string; refreshKey: unknown; onMsg: (m: string) => void; onDone: () => Promise<void> | void }) {
	const [st, setSt] = useState<SnapStatus | null>(null);
	const [busy, setBusy] = useState(false);
	const dir = getRow(appid)?.dir ?? '';
	useEffect(() => {
		let dead = false;
		if (dir) void snapshotStatus(appid, dir).then((s) => !dead && setSt(s));
		return () => {
			dead = true;
		};
	}, [appid, dir, refreshKey]);
	if (!st?.exists || !getEmuSnapshots() || st.missing?.length || st.changed?.length) return null;
	return (
		<Btn
			disabled={busy}
			title={`Retake from the current files (${st.count} files, taken ${when(st.at)})`}
			onClick={() =>
				void (async () => {
					setBusy(true);
					onMsg((await snapshotSave(appid, dir, settings)).ok ? 'Snapshot updated.' : 'Could not update the snapshot.');
					setSt(await snapshotStatus(appid, dir));
					await onDone();
					setBusy(false);
				})()
			}
		>
			Update snapshot
		</Btn>
	);
}
