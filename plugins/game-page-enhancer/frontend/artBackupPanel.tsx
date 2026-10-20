import { useEffect, useState } from 'react';
import { backupInfo, mb, runBackup, runRestore, scanRestore, type BackupInfo, type Progress, type RestoreScan } from './artBackup';
import { getArtBackupAuto, getArtBackupFolder, setArtBackupAuto, setArtBackupFolder } from './prefs';
import { SettingRow } from './settings';
import { Btn, Muted, Switch, TextInput } from './ui';

/**
 * "Artwork Backup" (Settings > Library & Backup): a copy of the custom artwork pictures. Back up now, a second folder to mirror into (for example a
 * drive that is not Steam's), a daily automatic run, and a restore that puts back what is missing from Steam's folder (or everything, which
 * keeps the files it replaces in the backup's history first). The settings export does not hold pictures; this does.
 */

const sc = () => (globalThis as any).SteamClient;

function openFolder(path: string) {
	try {
		sc()?.System?.OpenLocalDirectoryInSystemExplorer?.(path.replace(/\//g, '\\'));
	} catch (e) {
		console.warn('[GamePageEnhancer] could not open ' + path + ': ' + String(e));
	}
}

const when = (t?: number) => (t ? new Date(t * 1000).toLocaleString() : 'never');

export function ArtBackupPanel() {
	const [folder, setFolder] = useState(getArtBackupFolder());
	const [auto, setAuto] = useState(getArtBackupAuto());
	const [info, setInfo] = useState<BackupInfo | null>(null);
	const [extraInfo, setExtraInfo] = useState<BackupInfo | null>(null);
	const [busy, setBusy] = useState(false);
	const [prog, setProg] = useState<Progress | null>(null);
	const [msg, setMsg] = useState('');
	const [rs, setRs] = useState<RestoreScan | null>(null);
	const [armed, setArmed] = useState(false);
	const load = async () => {
		setInfo(await backupInfo(''));
		setExtraInfo(getArtBackupFolder() ? await backupInfo(getArtBackupFolder()) : null);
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
	const check = async () => {
		setMsg('');
		// restore from the folder of the user's choice when there is a backup in it, else from the plugin folder
		const from = extraInfo?.exists ? getArtBackupFolder() : '';
		setRs(await scanRestore(from));
	};
	const restore = async (names: string[]) => {
		setBusy(true);
		const from = extraInfo?.exists ? getArtBackupFolder() : '';
		const r = await runRestore(from, names, setProg);
		setProg(null);
		setMsg(r.text);
		setBusy(false);
		setArmed(false);
		setRs(await scanRestore(from));
	};
	return (
		<>
			<SettingRow
				label="Custom Pictures"
				description={`${
					info?.exists ? `Last backup ${when(info.last)}: ${info.files} files, ${mb(info.bytes ?? 0)}.` : 'No backup yet.'
				} Copies the pictures in Steam’s artwork folder (capsules, heroes, logos, icons, logo positions): new and changed files are added, a replaced file is kept in a history folder, nothing is deleted. Kept in ${info?.root ?? 'the plugin folder'}.`}
			>
				<Btn variant="primary" disabled={busy} onClick={() => void back()}>
					{busy && prog ? `${prog.phase}… ${prog.done}/${prog.total}` : busy ? 'Working…' : 'Back Up Artwork Now'}
				</Btn>
				<Btn disabled={!info?.root} onClick={() => info?.root && openFolder(info.root)}>
					Open Folder
				</Btn>
			</SettingRow>
			<SettingRow label="Also Copy To" description="A second place for the same copy, for example a folder on another drive (a “Game Page Enhancer - Artwork Backup” folder is made inside it). Empty: only the plugin folder.">
				<div style={{ width: 300 }}>
					<TextInput
						value={folder}
						placeholder="e.g. F:\Backups"
						onChange={(e) => setFolder(e.target.value)}
						onBlur={() => {
							setArtBackupFolder(folder);
							void load();
						}}
						onClear={() => {
							setFolder('');
							setArtBackupFolder('');
							void load();
						}}
					/>
				</div>
				{extraInfo?.root && (
					<Btn onClick={() => openFolder(extraInfo.root!)} disabled={!extraInfo.exists}>
						Open
					</Btn>
				)}
			</SettingRow>
			<SettingRow label="Back Up Automatically" description="Once a day, shortly after Steam’s library loads, in the background (only what is new or changed is copied).">
				<Switch
					label="Back up artwork automatically"
					checked={auto}
					onChange={(v) => {
						setArtBackupAuto(v);
						setAuto(v);
					}}
				/>
			</SettingRow>
			<SettingRow label="Restore Artwork" description="Puts pictures of the backup back into Steam’s folder. “Missing” only adds files that are gone; “All” also replaces files that differ (each replaced file is kept in the backup’s history first). Steam shows them after the library reloads.">
				<Btn disabled={busy} onClick={() => void check()}>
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
