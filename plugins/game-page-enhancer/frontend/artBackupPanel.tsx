import { useEffect, useState } from 'react';
import { FolderField } from './backupFolder';
import { usePrefTick } from './prefBus';
import { backupInfo, mb, runBackup, runRestore, scanRestore, type BackupInfo, type Progress, type RestoreScan } from './artBackup';
import { getArtBackupAuto, getArtBackupFolder, setArtBackupAuto, setArtBackupFolder } from './prefs';
import { SettingRow } from './settings';
import { Btn, Muted, Switch } from './ui';

/**
 * "Artwork Backup" (Settings > Library & Backup): a copy of the custom artwork pictures. One place for it: the default folder, or the folder the
 * user chose (not both). Back up now, a daily automatic run, and a restore that puts back what is missing from Steam's folder (or everything, which
 * keeps the files it replaces in the backup's history first). The settings export does not hold pictures; this does.
 */

const when = (t?: number) => (t ? new Date(t * 1000).toLocaleString() : 'never');

export function ArtBackupPanel() {
	const [folder, setFolder] = useState(getArtBackupFolder());
	const [auto, setAuto] = useState(getArtBackupAuto());
	const tick = usePrefTick();
	useEffect((): void => {
		setFolder(getArtBackupFolder());
		setAuto(getArtBackupAuto());
	}, [tick]);
	const [info, setInfo] = useState<BackupInfo | null>(null);
	const [defaultRoot, setDefaultRoot] = useState('');
	const [busy, setBusy] = useState(false);
	const [prog, setProg] = useState<Progress | null>(null);
	const [msg, setMsg] = useState('');
	const [rs, setRs] = useState<RestoreScan | null>(null);
	const [armed, setArmed] = useState(false);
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
	const restore = async (names: string[]) => {
		setBusy(true);
		const r = await runRestore(getArtBackupFolder(), names, setProg);
		setProg(null);
		setMsg(r.text);
		setBusy(false);
		setArmed(false);
		setRs(await scanRestore(getArtBackupFolder()));
	};
	return (
		<>
			<SettingRow
				label="Custom Pictures"
				description={`${
					info?.exists ? `Last backup ${when(info.last)}: ${info.files} files, ${mb(info.bytes ?? 0)}.` : 'No backup yet.'
				} Copies the pictures in Steam’s artwork folder (capsules, heroes, logos, icons, logo positions): new and changed files are added, a replaced file is kept in a history folder, nothing is deleted.`}
			>
				<Btn variant="primary" disabled={busy} onClick={() => void back()}>
					{busy && prog ? `${prog.phase}… ${prog.done}/${prog.total}` : busy ? 'Working…' : 'Back Up Artwork Now'}
				</Btn>
			</SettingRow>
			<SettingRow label="Back Up Automatically" description="Once a day, shortly after Steam’s library loads, in the background (only what is new or changed is copied). That is all it takes; the location below is optional.">
				<Switch
					label="Back up artwork automatically"
					checked={auto}
					onChange={(v) => {
						setArtBackupAuto(v);
						setAuto(v);
					}}
				/>
			</SettingRow>
			<SettingRow
				label="Backup Location"
				description={`Empty: the default folder (${defaultRoot || 'in the plugin folder'}). Or pick your own, for example on another drive.`}
			>
				<FolderField
					value={folder}
					title="Folder for the artwork backup"
					placeholder="Default folder"
					openPath={defaultRoot}
					onCommit={(v) => {
						setArtBackupFolder(v);
						setFolder(v);
						setRs(null);
						void load(v);
					}}
				/>
			</SettingRow>
			<SettingRow label="Restore Artwork" description="Puts pictures of the backup (the location above) back into Steam’s folder. “Missing” only adds files that are gone; “All” also replaces files that differ (each replaced file is kept in the backup’s history first). Steam shows them after the library reloads.">
				<Btn disabled={busy} onClick={() => void scanRestore(getArtBackupFolder()).then(setRs)}>
					Check
				</Btn>
				{rs?.ok && (
					<>
						<Btn disabled={busy || !rs.missing.length} onClick={() => void restore(rs.missing)}>
							{`Restore Missing (${rs.missing.length})`}
						</Btn>
						<Btn
							disabled={busy || !(rs.missing.length + rs.differ.length)}
							onClick={() => {
								if (!armed) {
									setArmed(true);
									setTimeout((): void => setArmed(false), 4000);
									return;
								}
								void restore([...rs.missing, ...rs.differ]);
							}}
						>
							{armed ? 'Replace? Click Again' : `Restore All (${rs.missing.length + rs.differ.length})`}
						</Btn>
					</>
				)}
			</SettingRow>
			{(msg || rs) && (
				<Muted style={{ padding: '0 4px 8px' }}>
					{msg}
					{rs && !rs.ok ? ` ${rs.error ?? 'No backup to restore from.'}` : ''}
					{rs?.ok && !msg ? `The backup holds ${rs.total} files: ${rs.missing.length} are gone from Steam’s folder, ${rs.differ.length} differ in size.` : ''}
				</Muted>
			)}
		</>
	);
}
