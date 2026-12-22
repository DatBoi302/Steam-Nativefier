import { useEffect, useRef, useState, type ReactNode } from 'react';
import { backupInfo, mb, runBackup, runRestore, scanRestore, type BackupInfo, type Progress, type RestoreScan } from './artBackup';
import { openFolder, pickFolder } from './backupFolder';
import { importParts, PARTS, partsIn, type PartId } from './backupParts';
import { asJson } from './bridge';
import { coverOf, Fan } from './coverFan';
import { changeSnapshotFolder } from './emulatorSnapshot';
import { getRows } from './emulators';
import { gamesWithPictures } from './exampleGame';
import { usePrefTick } from './prefBus';
import { getArtBackupAuto, getArtBackupFolder, getEmuRoot, getEmuSnapshots, getSetBackupAuto, getSetBackupFolder, setArtBackupAuto, setArtBackupFolder, setEmuSnapshots, setSetBackupAuto, setSetBackupFolder } from './prefs';
import { backupSettingsNow, listSettingsBackups, readSettingsBackup, type SavedBackup } from './settingsBackup';
import { Inp, Sw, useUi } from './settingsKit';
import { Fold } from './ui';

/**
 * Settings > Modules & backup > Backups: three cards of equal height, each in the same order: title, state, what it holds, folder, switch,
 * (parts), buttons at the bottom. Only the settings card has the red button.
 */

const backupName = (n: string) => {
	const m = /(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/.exec(n);
	return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : n;
};
const when = (t?: number) => (t ? new Date(t * 1000).toLocaleString() : 'never');

function Card({ head, title, state, holds, folder, onFolder, def, openPath, sw, chips, extra, children }: { head: ReactNode; title: string; state: string; holds: string; folder: string; onFolder: (v: string) => void; def?: string; openPath?: string; sw: ReactNode; chips?: ReactNode; extra?: ReactNode; children?: ReactNode }) {
	const el = useRef<HTMLElement>(null);
	const open = !!extra;
	useEffect(() => {
		// a card that has something open grows alone: the other two keep their height
		const row = el.current?.parentElement;
		row?.classList.toggle('opened', !!row.querySelector('.gwb-card[data-open]'));
	}, [open]);
	return (
		<section ref={el} data-open={open ? '1' : undefined} className="gw-sf gwb-card" data-r={`bk-${title.toLowerCase().split(' ')[0]}`}>
			<div className="gwb-head">{head}</div>
			<div className="gwb-body">
				<b className="gwb-ti">{title}</b>
				<small className="gwb-st">{state}</small>
				<p className="gwb-ho">{holds}</p>
				<div className="gwb-fo">
					<Inp value={folder} onCommit={onFolder} ph={def ? `Default: ${def}` : 'Default folder'} wide label={`Folder for ${title}`} />
					<button type="button" className="gs-btn" onClick={() => void pickFolder(`Folder for ${title}`, folder || openPath || '').then((p) => p && onFolder(p))}>
						Browse…
					</button>
					{folder && (
						<button type="button" className="gs-btn gh" data-tip="Back to the default folder" aria-label="Back to the default folder" onClick={() => onFolder('')}>
							Default
						</button>
					)}
				</div>
				{(folder || openPath) && (
					<button type="button" className="gwb-open" onClick={() => openFolder(folder || openPath || '')}>
						Open the folder
					</button>
				)}
				<div className="gwb-sw">{sw}</div>
				{chips}
				<Fold>{extra}</Fold>
				<div className="gwb-bt">{children}</div>
			</div>
		</section>
	);
}

const Line = ({ label, children }: { label: string; children: ReactNode }) => (
	<div className="gwb-ln">
		<span>{label}</span>
		{children}
	</div>
);

const flip = (set: Set<PartId>, id: PartId) => {
	const n = new Set(set);
	if (n.has(id)) n.delete(id);
	else n.add(id);
	return n;
};

function SettingsCard() {
	const ui = useUi();
	const tick = usePrefTick();
	const [sel, setSel] = useState<Set<PartId>>(new Set(['matches', 'links', 'prefs', 'memory']));
	const [status, setStatus] = useState('');
	const [auto, setAuto] = useState(getSetBackupAuto());
	const [folder, setFolder] = useState(getSetBackupFolder());
	const [saved, setSaved] = useState<{ dir: string; files: SavedBackup[] } | null>(null);
	const [restoring, setRestoring] = useState(false);
	const [loaded, setLoaded] = useState<{ file: any; has: PartId[]; pick: Set<PartId>; name: string } | null>(null);
	const fileRef = useRef<HTMLInputElement | null>(null);
	useEffect((): void => (setAuto(getSetBackupAuto()), setFolder(getSetBackupFolder())), [tick]);
	const refresh = (): void => void listSettingsBackups().then(setSaved);
	useEffect(refresh, []);
	const changeFolder = async (next: string) => {
		const old = folder;
		const oldList = await listSettingsBackups();
		setSetBackupFolder(next);
		setFolder(next);
		refresh();
		ui.saved();
		if (!oldList.files.length || old === next) return;
		const n = oldList.files.length;
		if (!(await ui.ask({ title: 'Bring the old copies along?', text: `The previous folder holds ${n} backup${n === 1 ? '' : 's'}. Move them into the new folder? (Cancel leaves them where they are.)`, ok: 'Move them' }))) return;
		const r = asJson<{ ok: boolean; count?: number; error?: string }>(await backend.settings_backup_transfer(old, next, 'move'));
		setStatus(r.ok ? `Moved ${r.count} backup${r.count === 1 ? '' : 's'} to the new folder.` : 'Could not move them: ' + (r.error ?? 'unknown error'));
		refresh();
	};
	const saveNow = async () => {
		if (!sel.size) return setStatus('Pick at least one thing to back up.');
		setStatus((await backupSettingsNow(false, PARTS.map((p) => p.id).filter((id) => sel.has(id)))).text);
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
		if (!(await ui.ask({ title: 'Restore from this copy?', text: `${ids.length} part${ids.length === 1 ? '' : 's'} of ${backupName(loaded.name)} replace what you have now.`, ok: 'Restore', danger: true }))) return;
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
	const fan = gamesWithPictures().slice(0, 1);
	return (
		<Card
			head={<span className="gwb-tiles">{['M4 5h16v14H4zM4 10h16', 'M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700', 'M4 8h9M17 8h3M4 16h3M11 16h9M15 6v4M9 14v4'].map((d) => <span key={d} className="gwb-tile"><svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg></span>)}</span>}
			title="Settings"
			state={status || (newest ? `Newest copy: ${backupName(newest.name)} · ${saved!.files.length} in the folder` : 'Never backed up')}
			holds="Your settings, matches and links in one file. Your Steam Web API key is never written into it."
			folder={folder}
			onFolder={(v) => void changeFolder(v)}
			def={saved?.dir}
			openPath={saved?.dir}
			sw={
				<Line label="Back up when something changed">
					<Sw on={auto} label="Back up settings automatically" onChange={(v) => (setSetBackupAuto(v), setAuto(v), ui.saved())} />
				</Line>
			}
			chips={
				<div className="gwb-chips">
					<span>In each copy</span>
					{PARTS.map((p) => (
						<button key={p.id} type="button" className="gs-chip" aria-pressed={sel.has(p.id)} data-tip={p.hint} onClick={() => setSel((s) => flip(s, p.id))}>
							{p.label}
						</button>
					))}
				</div>
			}
			extra={
				restoring && (
					<div className="gwb-rs">
						<span>{loaded ? `${backupName(loaded.name)} holds:` : 'Pick a copy, newest first:'}</span>
						<div className="gwb-chips">
							{loaded
								? PARTS.filter((p) => loaded.has.includes(p.id)).map((p) => (
										<button key={p.id} type="button" className="gs-chip" aria-pressed={loaded.pick.has(p.id)} data-tip={p.hint} onClick={() => setLoaded((l) => (l ? { ...l, pick: flip(l.pick, p.id) } : l))}>
											{p.label}
										</button>
									))
								: (saved?.files ?? []).slice(0, 8).map((f) => (
										<button key={f.name} type="button" className="gs-chip" onClick={() => void openSaved(f.name)}>
											{backupName(f.name)}
										</button>
									))}
							{!loaded && !saved?.files.length && <small>No copies in the folder yet.</small>}
						</div>
						<div className="gwb-bt">
							{loaded ? (
								<>
									<button type="button" className="gs-btn" onClick={() => setLoaded(null)}>Back</button>
									<button type="button" className="gs-btn" onClick={() => void restoreNow()}>Restore picked</button>
								</>
							) : (
								<button type="button" className="gs-btn" onClick={() => fileRef.current?.click()}>From a file…</button>
							)}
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
				)
			}
		>
			<button type="button" className="gs-btn pri" onClick={() => void saveNow()}>
				Back up now
			</button>
			<button type="button" className="gs-btn" onClick={() => (setRestoring((r) => !r), setLoaded(null))}>
				{restoring ? 'Close restore' : 'Restore…'}
			</button>
			{fan.length === 0 && null}
		</Card>
	);
}

function ArtCard() {
	const ui = useUi();
	const tick = usePrefTick();
	const [folder, setFolder] = useState(getArtBackupFolder());
	const [auto, setAuto] = useState(getArtBackupAuto());
	const [info, setInfo] = useState<BackupInfo | null>(null);
	const [root, setRoot] = useState('');
	const [busy, setBusy] = useState(false);
	const [prog, setProg] = useState<Progress | null>(null);
	const [msg, setMsg] = useState('');
	const [rs, setRs] = useState<RestoreScan | null>(null);
	useEffect((): void => (setFolder(getArtBackupFolder()), setAuto(getArtBackupAuto())), [tick]);
	const load = async (f = getArtBackupFolder()) => {
		setInfo(await backupInfo(f));
		if (!root) setRoot((await backupInfo('')).root ?? '');
	};
	useEffect(() => void load(), []); // eslint-disable-line react-hooks/exhaustive-deps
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
	const scanText = rs ? (rs.ok ? `The copy holds ${rs.total} files: ${rs.missing.length} gone from Steam’s folder, ${rs.differ.length} differ.` : rs.error ?? 'No backup to restore from.') : '';
	const covers = gamesWithPictures().slice(0, 6).map((g) => coverOf(g.appid));
	return (
		<Card
			head={<Fan srcs={covers} />}
			title="Artwork"
			state={busy && prog ? `${prog.phase}… ${prog.done}/${prog.total}` : msg || (info?.exists ? `Last backup ${when(info.last)} · ${info.files} files · ${mb(info.bytes ?? 0)}` : 'Never backed up')}
			holds="Covers, heroes, logos, icons and logo positions. A replaced file goes to a history folder; nothing is deleted."
			folder={folder}
			onFolder={(v) => (setArtBackupFolder(v), setFolder(v), setRs(null), ui.saved(), void load(v))}
			def={root}
			openPath={root}
			sw={
				<Line label="Back up once a day">
					<Sw on={auto} label="Back up artwork automatically" onChange={(v) => (setArtBackupAuto(v), setAuto(v), ui.saved())} />
				</Line>
			}
			extra={
				rs?.ok && (
					<div className="gwb-rs">
						<span>{scanText}</span>
						<div className="gwb-bt">
							<button type="button" className="gs-btn" disabled={busy || !rs.missing.length} onClick={() => void restore(rs.missing, false)}>{`Restore missing (${rs.missing.length})`}</button>
							<button type="button" className="gs-btn" disabled={busy || !(rs.missing.length + rs.differ.length)} onClick={() => void restore([...rs.missing, ...rs.differ], true)}>{`Restore all (${rs.missing.length + rs.differ.length})…`}</button>
						</div>
					</div>
				)
			}
		>
			<button type="button" className="gs-btn" disabled={busy} onClick={() => void back()}>
				{busy ? 'Working…' : 'Back up now'}
			</button>
			<button type="button" className="gs-btn" disabled={busy} onClick={() => void scanRestore(getArtBackupFolder()).then(setRs)}>
				Restore…
			</button>
			{rs && !rs.ok && <small className="gwb-err">{scanText}</small>}
		</Card>
	);
}

function EmuCard() {
	const ui = useUi();
	const tick = usePrefTick();
	const [on, setOn] = useState(getEmuSnapshots());
	const [folder, setFolder] = useState(getEmuRoot());
	const [msg, setMsg] = useState('');
	useEffect((): void => (setOn(getEmuSnapshots()), setFolder(getEmuRoot())), [tick]);
	const covered = getRows().filter((r) => r.installs.length);
	const ids = (covered.length ? covered.map((r) => r.appid) : gamesWithPictures().map((g) => g.appid)).slice(0, 6);
	return (
		<Card
			head={<Fan srcs={ids.map(coverOf)} />}
			title="Emulator files"
			state={msg || (covered.length ? `${covered.length} ${covered.length === 1 ? 'game' : 'games'} covered` : 'No games scanned yet')}
			holds="Restores a game’s emulator files when an update removes or changes them. The widget on the game page does the restoring."
			folder={folder}
			onFolder={(v) => void changeSnapshotFolder(v).then((t) => (setFolder(v), setMsg(t), ui.saved()))}
			openPath={folder}
			sw={
				<Line label="Keep a copy for each game">
					<Sw on={on} label="Keep a copy of each game’s emulator files" onChange={(v) => (setEmuSnapshots(v), setOn(v), ui.saved())} />
				</Line>
			}
		/>
	);
}

export function BackupsPage() {
	return (
		<div className="gwb">
			<SettingsCard />
			<ArtCard />
			<EmuCard />
		</div>
	);
}
