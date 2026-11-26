import { useEffect, useRef, useState, type ReactNode } from 'react';
import { backupInfo, mb, runBackup, runRestore, scanRestore, type BackupInfo, type Progress, type RestoreScan } from './artBackup';
import { openFolder, pickFolder } from './backupFolder';
import { importParts, PARTS, partsIn, type PartId } from './backupParts';
import { asJson } from './bridge';
import { usePrefTick } from './prefBus';
import { getArtBackupAuto, getArtBackupFolder, getSetBackupAuto, getSetBackupFolder, setArtBackupAuto, setArtBackupFolder, setSetBackupAuto, setSetBackupFolder } from './prefs';
import { backupSettingsNow, listSettingsBackups, readSettingsBackup, type SavedBackup } from './settingsBackup';
import { InfoDot, Inp, Sw, useUi } from './settingsKit';

/**
 * The two backup cards of Settings > Backup & about, rebuilt on the window's own row kit (label + ⓘ on the left, one control group on
 * the right, a quiet sub-line for status). Same behaviour as the old Millennium-page panels (settings.tsx BackupPanel, artBackupPanel.tsx),
 * which stay for the old tabbed page until it is removed.
 */

function Row({ label, tip, sub, children, wrap }: { label: string; tip?: string; sub?: ReactNode; children?: ReactNode; wrap?: boolean }) {
	return (
		<div className={`gs-row ${wrap ? 'gs-rowwrap' : ''}`}>
			<div className="gs-lab">
				<div className="gs-lab-l">
					<i className="gs-dot" aria-hidden="true" />
					<span className="t">{label}</span>
					<InfoDot tip={tip} />
				</div>
				{sub && <span className="gs-sub">{sub}</span>}
			</div>
			<div className="gs-ctl">{children}</div>
		</div>
	);
}

function Btn({ children, onClick, pri, gh, off, title }: { children: ReactNode; onClick?: () => void; pri?: boolean; gh?: boolean; off?: boolean; title?: string }) {
	return (
		<button type="button" className={`gs-btn sm ${pri ? 'pri' : ''} ${gh ? 'gh' : ''}`} disabled={off} data-tip={title} onClick={onClick}>
			{children}
		</button>
	);
}

/** A folder box with Browse / Open (and Reset to the default folder). */
function Folder({ value, ph, openPath, title, onCommit }: { value: string; ph: string; openPath?: string; title: string; onCommit: (v: string) => void }) {
	return (
		<>
			<Inp value={value} onCommit={onCommit} ph={ph} wide label={title} />
			<Btn onClick={() => void pickFolder(title, value || openPath || '').then((p) => p && onCommit(p))}>Browse…</Btn>
			<Btn gh off={!(value || openPath)} onClick={() => openFolder(value || openPath || '')}>
				Open
			</Btn>
			{value && (
				<Btn gh title="Back to the default folder" onClick={() => onCommit('')}>
					Reset
				</Btn>
			)}
		</>
	);
}

/** "steam-nativefier-settings-20261030-120345.json" -> "Oct 30, 2026, 12:03" (the raw stamp when it does not parse). */
const backupName = (n: string) => {
	const raw = n.replace('steam-nativefier-settings-', '').replace('.json', '');
	const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/.exec(raw);
	if (!m) return raw;
	const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
	return d.toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

export function SettingsBackupCard() {
	const ui = useUi();
	const tick = usePrefTick();
	const [sel, setSel] = useState<Set<PartId>>(new Set(['matches', 'links', 'prefs', 'memory']));
	const [status, setStatus] = useState('');
	const [auto, setAuto] = useState(getSetBackupAuto());
	const [folder, setFolder] = useState(getSetBackupFolder());
	const [saved, setSaved] = useState<{ dir: string; files: SavedBackup[]; error?: string } | null>(null);
	const [restoring, setRestoring] = useState(false);
	const [loaded, setLoaded] = useState<{ file: any; has: PartId[]; pick: Set<PartId>; name: string } | null>(null);
	const fileRef = useRef<HTMLInputElement | null>(null);
	useEffect((): void => {
		setAuto(getSetBackupAuto());
		setFolder(getSetBackupFolder());
	}, [tick]);
	const refresh = (): void => void listSettingsBackups().then(setSaved);
	useEffect(refresh, []);
	const flip = (set: Set<PartId>, id: PartId) => {
		const n = new Set(set);
		if (n.has(id)) n.delete(id);
		else n.add(id);
		return n;
	};

	const changeFolder = async (next: string) => {
		const old = folder;
		const oldList = await listSettingsBackups();
		setSetBackupFolder(next);
		setFolder(next);
		refresh();
		ui.saved();
		if (!oldList.files.length || old === next) return;
		const n = oldList.files.length;
		const move = await ui.ask({ title: 'Bring the old copies along?', text: `The previous folder holds ${n} backup${n === 1 ? '' : 's'}. Move them into the new folder? (Cancel leaves them where they are.)`, ok: 'Move them' });
		if (!move) return;
		const r = asJson<{ ok: boolean; count?: number; error?: string }>(await backend.settings_backup_transfer(old, next, 'move'));
		setStatus(r.ok ? `Moved ${r.count} backup${r.count === 1 ? '' : 's'} to the new folder.` : 'Could not move them: ' + (r.error ?? 'unknown error'));
		refresh();
	};
	const saveNow = async () => {
		if (!sel.size) return setStatus('Pick at least one thing to back up.');
		const r = await backupSettingsNow(false, PARTS.map((p) => p.id).filter((id) => sel.has(id)));
		setStatus(r.text);
		refresh();
	};
	const openSaved = async (name: string) => {
		const file = await readSettingsBackup(name);
		const has = file ? partsIn(file) : [];
		if (!file || !has.length) return setStatus('Could not read ' + name + '.');
		setLoaded({ file, has, pick: new Set(has), name });
	};
	const restoreNow = async () => {
		if (!loaded) return;
		const ids = loaded.has.filter((id) => loaded.pick.has(id));
		if (!ids.length) return setStatus('Pick at least one thing to restore.');
		const ok = await ui.ask({ title: 'Restore from this copy?', text: `${ids.length} part${ids.length === 1 ? '' : 's'} of ${backupName(loaded.name)} replace what you have now.`, ok: 'Restore', danger: true });
		if (!ok) return;
		try {
			const err = await importParts(loaded.file, ids);
			setStatus(err ? `Restored with problems: ${err}` : `Restored ${ids.length} part${ids.length === 1 ? '' : 's'}. Reopen a page to see the new values.`);
			setLoaded(null);
			setRestoring(false);
		} catch (e) {
			setStatus('Restore failed: ' + String(e));
		}
	};
	const newest = saved?.files[0];

	return (
		<>
			<Row label="Backup folder" tip="Where the copies are written. Empty uses the default folder inside the plugin folder." sub={!folder && saved?.dir ? `Default: ${saved.dir}` : undefined} wrap>
				<Folder value={folder} ph="Default folder" openPath={saved?.dir} title="Folder for the settings backups" onCommit={(v) => void changeFolder(v)} />
			</Row>
			<div className="gs-row gs-rowwrap">
				<div className="gs-lab">
					<div className="gs-lab-l">
						<i className="gs-dot" aria-hidden="true" />
						<span className="t">What a copy holds</span>
						<InfoDot tip="Your Steam Web API key is never written into a copy. Custom pictures have their own backup below." />
					</div>
				</div>
				<div className="gs-chips" style={{ flexBasis: '100%', padding: '0 0 6px' }}>
					{PARTS.map((p) => (
						<button key={p.id} type="button" className="gs-chip" aria-pressed={sel.has(p.id)} data-tip={p.hint} onClick={() => setSel((s) => flip(s, p.id))}>
							{p.label}
						</button>
					))}
				</div>
			</div>
			<Row label="Back up now" sub={status || (newest ? `Newest copy: ${backupName(newest.name)} · ${saved!.files.length} in the folder` : 'No copies yet')}>
				<Btn onClick={() => (setRestoring((r) => !r), setLoaded(null))}>{restoring ? 'Close restore' : 'Restore…'}</Btn>
				<Btn pri onClick={() => void saveNow()}>
					Back up now
				</Btn>
			</Row>
			{restoring && (
				<div className="gs-row gs-rowwrap gs-child">
					<div className="gs-lab">
						<div className="gs-lab-l">
							<span className="t">{loaded ? `${backupName(loaded.name)} holds` : 'Restore from a copy'}</span>
						</div>
						<span className="gs-sub">{loaded ? 'Pick the parts to bring back.' : 'Newest first, or a file from anywhere.'}</span>
					</div>
					<div className="gs-ctl">
						{loaded ? (
							<>
								<Btn gh onClick={() => setLoaded(null)}>
									Back
								</Btn>
								<Btn pri onClick={() => void restoreNow()}>
									Restore picked
								</Btn>
							</>
						) : (
							<Btn onClick={() => fileRef.current?.click()}>From a file…</Btn>
						)}
					</div>
					<div className="gs-chips" style={{ flexBasis: '100%', padding: '0 0 6px' }}>
						{loaded
							? PARTS.filter((p) => loaded.has.includes(p.id)).map((p) => (
									<button key={p.id} type="button" className="gs-chip" aria-pressed={loaded.pick.has(p.id)} data-tip={p.hint} onClick={() => setLoaded((l) => (l ? { ...l, pick: flip(l.pick, p.id) } : l))}>
										{p.label}
									</button>
								))
							: (saved?.files ?? []).slice(0, 12).map((f) => (
									<button key={f.name} type="button" className="gs-chip" onClick={() => void openSaved(f.name)}>
										{backupName(f.name)}
									</button>
								))}
						{!loaded && !saved?.files.length && <span className="gs-sub">No copies in the folder yet.</span>}
					</div>
					<input
						ref={fileRef}
						type="file"
						accept="application/json"
						style={{ display: 'none' }}
						onChange={(e) => {
							const f = e.target.files?.[0];
							e.target.value = '';
							if (!f) return;
							f.text()
								.then((t) => {
									const file = JSON.parse(t);
									const has = partsIn(file);
									if (!has.length) return setStatus('That file is not a Steam Nativefier backup.');
									setLoaded({ file, has, pick: new Set(has), name: f.name });
								})
								.catch((er: unknown) => setStatus('Could not read that file: ' + String(er)));
						}}
					/>
				</div>
			)}
			<Row label="Back up automatically" tip="Once a day, shortly after Steam starts, when something changed. The newest 20 copies are kept.">
				<Sw
					on={auto}
					label="Back up settings automatically"
					onChange={(v) => {
						setSetBackupAuto(v);
						setAuto(v);
						ui.saved();
					}}
				/>
			</Row>
		</>
	);
}

const when = (t?: number) => (t ? new Date(t * 1000).toLocaleString() : 'never');

export function ArtBackupCard() {
	const ui = useUi();
	const tick = usePrefTick();
	const [folder, setFolder] = useState(getArtBackupFolder());
	const [auto, setAuto] = useState(getArtBackupAuto());
	const [info, setInfo] = useState<BackupInfo | null>(null);
	const [defaultRoot, setDefaultRoot] = useState('');
	const [busy, setBusy] = useState(false);
	const [prog, setProg] = useState<Progress | null>(null);
	const [msg, setMsg] = useState('');
	const [rs, setRs] = useState<RestoreScan | null>(null);
	useEffect((): void => {
		setFolder(getArtBackupFolder());
		setAuto(getArtBackupAuto());
	}, [tick]);
	const load = async (f = getArtBackupFolder()) => {
		setInfo(await backupInfo(f));
		if (!defaultRoot) setDefaultRoot((await backupInfo('')).root ?? '');
	};
	useEffect(() => {
		void load();
	}, []);
	const back = async () => {
		setBusy(true);
		setMsg('');
		const r = await runBackup(setProg);
		setProg(null);
		setMsg(r.text);
		setBusy(false);
		await load();
	};
	const restore = async (names: string[], all: boolean) => {
		if (all && !(await ui.ask({ title: 'Restore every picture?', text: `${names.length} files go back into Steam’s artwork folder. Pictures that differ are replaced; the replaced ones are kept in the backup’s history.`, ok: 'Restore all', danger: true }))) return;
		setBusy(true);
		const r = await runRestore(getArtBackupFolder(), names, setProg);
		setProg(null);
		setMsg(r.text);
		setBusy(false);
		setRs(await scanRestore(getArtBackupFolder()));
	};
	const scanText = rs ? (rs.ok ? `The backup holds ${rs.total} files: ${rs.missing.length} gone from Steam’s folder, ${rs.differ.length} differ.` : rs.error ?? 'No backup to restore from.') : '';

	return (
		<>
			<Row
				label="Custom pictures"
				tip="Copies Steam’s artwork folder (covers, heroes, logos, icons, logo positions). New and changed files are added, a replaced file goes to a history folder, nothing is deleted."
				sub={busy && prog ? `${prog.phase}… ${prog.done}/${prog.total}` : msg || (info?.exists ? `Last backup ${when(info.last)} · ${info.files} files · ${mb(info.bytes ?? 0)}` : 'No backup yet')}
			>
				<Btn pri off={busy} onClick={() => void back()}>
					{busy ? 'Working…' : 'Back up now'}
				</Btn>
			</Row>
			<Row label="Backup folder" tip="Empty uses the default folder. Another drive is a good choice." sub={!folder && defaultRoot ? `Default: ${defaultRoot}` : undefined} wrap>
				<Folder
					value={folder}
					ph="Default folder"
					openPath={defaultRoot}
					title="Folder for the artwork backup"
					onCommit={(v) => {
						setArtBackupFolder(v);
						setFolder(v);
						setRs(null);
						ui.saved();
						void load(v);
					}}
				/>
			</Row>
			<Row label="Back up automatically" tip="New and changed pictures, once a day, in the background.">
				<Sw
					on={auto}
					label="Back up artwork automatically"
					onChange={(v) => {
						setArtBackupAuto(v);
						setAuto(v);
						ui.saved();
					}}
				/>
			</Row>
			<Row label="Restore pictures" tip="“Missing” puts back only files that are gone. “All” also replaces pictures that changed (the old ones are kept)." sub={scanText || undefined}>
				{!rs?.ok ? (
					<Btn off={busy} onClick={() => void scanRestore(getArtBackupFolder()).then(setRs)}>
						Check the backup
					</Btn>
				) : (
					<>
						<Btn off={busy || !rs.missing.length} onClick={() => void restore(rs.missing, false)}>
							{`Restore missing (${rs.missing.length})`}
						</Btn>
						<Btn off={busy || !(rs.missing.length + rs.differ.length)} onClick={() => void restore([...rs.missing, ...rs.differ], true)}>
							{`Restore all (${rs.missing.length + rs.differ.length})…`}
						</Btn>
					</>
				)}
			</Row>
		</>
	);
}
