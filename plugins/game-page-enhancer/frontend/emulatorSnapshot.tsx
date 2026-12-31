import { useCallback, useEffect, useState } from 'react';
import { asJson } from './bridge';
import { getRow, getRows, scannedOnce, type Install } from './emulators';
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

/** `failed`: nobody answered. That is not "there is no copy": nothing may be saved over what could be there. */
export type SnapStatus = { exists: boolean; failed?: boolean; at?: number; count?: number; settings_exists?: boolean; settings_rel?: string; missing?: string[]; changed?: string[] };
type Res = { ok: boolean; count?: number; restored?: number; error?: string };
/** The appid, or "appid_number" for a further copy of the emulator in the same game. */
export type SnapKey = number | string;

const parse = <T,>(v: unknown): T => asJson<T>(v as string);

export async function snapshotStatus(key: SnapKey, gameDir: string): Promise<SnapStatus> {
	try {
		const s = parse<SnapStatus>(await backend.emu_snapshot_status(key as number, gameDir, getEmuRoot()));
		return typeof s?.exists === 'boolean' && !(s as { error?: string }).error ? s : { exists: false, failed: true };
	} catch {
		return { exists: false, failed: true };
	}
}

export async function snapshotSave(key: SnapKey, gameDir: string, settingsDir: string): Promise<Res> {
	try {
		return parse<Res>(await backend.emu_snapshot_save(key as number, gameDir, settingsDir, getEmuRoot()));
	} catch (e) {
		return { ok: false, error: String(e) };
	}
}

export async function snapshotRestore(key: SnapKey, gameDir: string, mode: 'missing' | 'all'): Promise<Res> {
	try {
		return parse<Res>(await backend.emu_snapshot_restore(key as number, gameDir, mode, getEmuRoot()));
	} catch (e) {
		return { ok: false, error: String(e) };
	}
}

/** Chooses the folder the snapshots live in (empty = the plugin's own) and copies the existing ones over; the old ones stay where they were. Returns a sentence for the user. */
export async function changeSnapshotFolder(folder: string): Promise<string> {
	return (await moveSnapshots(folder)).text;
}
export async function moveSnapshots(folder: string): Promise<{ ok: boolean; text: string }> {
	try {
		const r = parse<{ ok: boolean; copied: number; failed: number; error?: string }>(await backend.emu_snapshot_migrate(folder, getEmuRoot()));
		if (!r.ok) return { ok: false, text: `The folder was not changed: ${r.error ?? `${r.failed} could not be copied there`}.` };
		setEmuRoot(folder);
		return { ok: true, text: r.copied ? `${r.copied} ${r.copied === 1 ? 'game' : 'games'} copied over. The old copies stay where they were.` : 'New copies go here.' };
	} catch (e) {
		return { ok: false, text: 'The folder was not changed: ' + String(e) };
	}
}

/** "Back Up Now": a first copy for every healthy game without one. One that has a copy keeps it: what a game changed by itself must not replace the good files. */
export async function snapshotFill(say?: (done: number, total: number) => void): Promise<{ made: number; failed: string[] }> {
	let made = 0;
	const failed: string[] = [];
	if (!(await scannedOnce(say))) return { made, failed: ['your games could not be looked through'] };
	for (const r of getRows()) {
		for (const m of await snapshotMembers(r.appid, r.installs)) {
			const st = m.healthy ? await snapshotStatus(m.key, r.dir) : null;
			if (!st || st.exists || st.failed) continue;
			const s = await snapshotSave(m.key, r.dir, m.settings);
			if (s.ok) made++;
			else failed.push(`${r.name} (${s.error ?? 'could not be copied'})`);
		}
	}
	return { made, failed };
}

/** Games whose emulator files went missing since their copy was made. */
export async function snapshotGaps(say?: (done: number, total: number) => void): Promise<Array<{ appid: number; name: string; dir: string; keys: SnapKey[]; missing: number }>> {
	await scannedOnce(say);
	const out: Awaited<ReturnType<typeof snapshotGaps>> = [];
	for (const r of getRows()) {
		const all = await Promise.all((await snapshotMembers(r.appid, r.installs)).map(async (m) => ({ key: m.key, st: await snapshotStatus(m.key, r.dir) })));
		const gone = all.filter((x) => x.st.exists && x.st.missing?.length);
		if (gone.length) out.push({ appid: r.appid, name: r.name, dir: r.dir, keys: gone.map((x) => x.key), missing: gone.reduce((n, x) => n + x.st.missing!.length, 0) });
	}
	return out;
}

/** The snapshots of every copy a game has had, as one: usable when there is no install left to ask. */
export async function snapshotAll(appid: number, gameDir: string): Promise<{ keys: SnapKey[]; count: number; at?: number }> {
	let keys: SnapKey[] = [appid];
	try {
		const r = parse<{ keys?: string[] }>(await backend.emu_snapshot_keys(appid, getEmuRoot()));
		if (Array.isArray(r.keys)) keys = r.keys;
	} catch {
		/* the backend is restarting: the main snapshot still counts */
	}
	const found: SnapKey[] = [];
	let count = 0;
	let at: number | undefined;
	for (const k of keys) {
		const s = await snapshotStatus(k, gameDir);
		if (!s.exists) continue;
		found.push(k);
		count += s.count ?? 0;
		at = Math.max(at ?? 0, s.at ?? 0) || undefined;
	}
	return { keys: found, count, at };
}

/** Puts the missing files of every copy back. `ok` when at least one snapshot could be restored; `error` names what could not. */
export async function snapshotRestoreAll(keys: SnapKey[], gameDir: string): Promise<{ ok: boolean; restored: number; error?: string }> {
	let ok = false;
	let restored = 0;
	const errors = new Set<string>();
	for (const k of keys) {
		const r = await snapshotRestore(k, gameDir, 'missing');
		if (r.ok) ok = true;
		else errors.add(r.error ?? 'Could not restore a snapshot.');
		restored += r.restored ?? 0;
	}
	return { ok, restored, error: errors.size ? [...errors].join('; ') : undefined };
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

/** An install of a card that can be snapshotted, with its own snapshot key. */
export type SnapMember = { key: SnapKey; settings: string; rel: string; healthy: boolean };

/**
 * One snapshot per copy (primary first). The snapshot saved under the plain appid stays with the folder it was taken from, whichever copy
 * that is; when none exists, or its folder is gone from the game, the primary copy owns it.
 */
export async function snapshotMembers(appid: number, installs: Install[]): Promise<SnapMember[]> {
	const dir = getRow(appid)?.dir ?? '';
	const list = installs.filter((i) => i.family === 'gbe' && i.settings && i.live !== false);
	if (!dir || !list.length) return [];
	const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
	const relOf = (i: Install) => norm(i.settings!).slice(norm(dir).length + 1);
	const base = await snapshotStatus(appid, dir);
	if (base.failed) return []; // which copy owns the plain key is not known
	let owner = base.exists && base.settings_rel ? list.findIndex((i) => relOf(i) === norm(base.settings_rel!)) : -1;
	if (owner < 0) owner = 0;
	return list.map((i, n) => {
		let h = 5381;
		for (const c of relOf(i)) h = (Math.imul(h, 33) + c.charCodeAt(0)) >>> 0;
		return { key: n === owner ? appid : `${appid}_${h}`, settings: i.settings!, rel: i.rel, healthy: !!i.has_achievements && !i.issues.some((x) => x.sev === 'bad') };
	});
}

/** Takes (or retakes) the snapshot of every copy. False when any of them failed. */
export async function snapshotSaveAll(appid: number, installs: Install[]): Promise<boolean> {
	const dir = getRow(appid)?.dir;
	if (!dir) return false;
	let ok = true;
	const list = await snapshotMembers(appid, installs);
	if (!list.length && installs.some((i) => !!i.settings && i.live !== false)) return false; // nobody answered
	for (const m of list) ok = (await snapshotSave(m.key, dir, m.settings)).ok && ok;
	return ok;
}

/** Snapshots whose first save was already tried this session. */
const tried = new Set<SnapKey>();

/** Saves the first snapshot of a healthy install (no snapshot yet, achievement list present). Safe to call often. */
export async function ensureFirstSnapshot(appid: number, key: SnapKey, settingsDir: string, healthy: boolean): Promise<void> {
	if (!getEmuSnapshots() || !healthy || tried.has(key)) return;
	tried.add(key);
	const dir = getRow(appid)?.dir;
	if (!dir) return;
	const st = await snapshotStatus(key, dir);
	if (st.failed) tried.delete(key);
	else if (!st.exists) await snapshotSave(key, dir, settingsDir);
}

type LineProps = { appid: number; refreshKey: unknown; onMsg: (m: string) => void; onDone: () => Promise<void> | void };

/** The snapshot lines of a card: the primary copy's, plus one for any other copy whose files differ from its snapshot. */
export function SnapshotLines({ installs, ...props }: LineProps & { installs: Install[] }) {
	const [members, setMembers] = useState<SnapMember[]>([]);
	useEffect(() => {
		let dead = false;
		void snapshotMembers(props.appid, installs).then((m) => !dead && setMembers(m));
		return () => {
			dead = true;
		};
	}, [props.appid, installs, props.refreshKey]);
	return (
		<>
			{members.map((m, i) => (
				<SnapshotLine key={m.key} {...props} snapKey={m.key} settings={m.settings} healthy={m.healthy} folder={i > 0 ? m.rel : undefined} />
			))}
		</>
	);
}

function SnapshotLine({ appid, snapKey, settings, healthy, folder, refreshKey, onMsg, onDone }: LineProps & { snapKey: SnapKey; settings: string; healthy: boolean; folder?: string }) {
	const [st, setSt] = useState<SnapStatus | null>(null);
	const [busy, setBusy] = useState(false);
	const dir = getRow(appid)?.dir ?? '';
	const load = useCallback(async () => {
		if (!dir) return;
		setSt(await snapshotStatus(snapKey, dir));
	}, [snapKey, dir]);
	useEffect(() => {
		let dead = false;
		void (async () => {
			if (!dir) return;
			await ensureFirstSnapshot(appid, snapKey, settings, healthy);
			let s = await snapshotStatus(snapKey, dir);
			// files a game update removed come back by themselves when "Set Up Automatically" is on (only missing ones, nothing is overwritten)
			if (s.exists && s.missing?.length && getEmuAutoSetup()) {
				const r = await snapshotRestore(snapKey, dir, 'missing');
				if (r.ok && r.restored) {
					onMsg(`Brought ${r.restored} file(s) back from the snapshot.`);
					s = await snapshotStatus(snapKey, dir);
					await onDone();
				}
			}
			if (!dead) setSt(s);
		})();
		return () => {
			dead = true;
		};
	}, [appid, snapKey, dir, settings, healthy, refreshKey]);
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
		if (folder) return null;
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
				{folder ? `In ${folder}, since` : 'Since'} the snapshot of {when(st.at)}: {miss.length ? `${miss.length} file(s) missing (${names(miss)})` : ''}
				{miss.length && chg.length ? ', ' : ''}
				{chg.length ? `${chg.length} changed (${names(chg)})` : ''}.
			</span>
			{miss.length > 0 && (
				<Btn className="gpe-emu-fix" disabled={busy} onClick={() => void act(async () => ((r) => (r.ok ? `Brought ${r.restored} file(s) back.` : r.error ?? 'Could not restore.'))(await snapshotRestore(snapKey, dir, 'missing')))}>
					Restore missing
				</Btn>
			)}
			{chg.length > 0 && (
				<Btn className="gpe-emu-fix" disabled={busy} title="Also restores changed files (current ones are backed up)" onClick={() => void act(async () => ((r) => (r.ok ? `Restored ${r.restored} file(s) from the snapshot.` : r.error ?? 'Could not restore.'))(await snapshotRestore(snapKey, dir, 'all')))}>
					Restore all
				</Btn>
			)}
			<Btn className="gpe-emu-fix" disabled={busy} title="Save the current files as the new snapshot" onClick={() => void act(async () => ((await snapshotSave(snapKey, dir, settings)).ok ? 'Snapshot updated.' : 'Could not update the snapshot.'))}>
				Keep current
			</Btn>
		</div>
	);
}

/** "Update snapshot" for the button row of the widget (beside Apply profile / Update DLL): retakes every copy's; shown while a snapshot exists and nothing differs from it. */
export function SnapshotUpdateButton({ appid, installs, refreshKey, onMsg, onDone }: LineProps & { installs: Install[] }) {
	const [all, setAll] = useState<SnapStatus[]>([]);
	const [busy, setBusy] = useState(false);
	const dir = getRow(appid)?.dir ?? '';
	const load = useCallback(async () => {
		const out: SnapStatus[] = [];
		for (const m of await snapshotMembers(appid, installs)) out.push(await snapshotStatus(m.key, dir));
		return out;
	}, [appid, dir, installs]);
	useEffect(() => {
		let dead = false;
		if (dir) void load().then((s) => !dead && setAll(s));
		return () => {
			dead = true;
		};
	}, [dir, load, refreshKey]);
	const st = all.find((s) => s.exists);
	if (!st || !getEmuSnapshots() || all.some((s) => s.exists && (s.missing?.length || s.changed?.length))) return null;
	const count = all.reduce((n, s) => n + (s.exists ? (s.count ?? 0) : 0), 0);
	return (
		<Btn
			disabled={busy}
			title={`Retake from the current files (${count} files, taken ${when(st.at)})`}
			onClick={() =>
				void (async () => {
					setBusy(true);
					onMsg((await snapshotSaveAll(appid, installs)) ? 'Snapshot updated.' : 'Could not update the snapshot.');
					setAll(await load());
					await onDone();
					setBusy(false);
				})()
			}
		>
			Update snapshot
		</Btn>
	);
}

// debugging aid (CDP): snapshots; point 'gpe-emu-snap-root' at a scratch folder before saving anything
(globalThis as any).__gpeSnap = { snapshotSave, snapshotAll, snapshotRestoreAll };
