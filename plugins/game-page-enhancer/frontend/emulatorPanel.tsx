import { useCallback, useEffect, useState } from 'react';
import { addAchievements, applyChanges, differences, FAMILY_NAMES, getRow, listBackups, mySteamIds, onEmulatorData, planFor, restoreFile, scanGame, setAvatar, tidyFile, type Install, type PlanItem } from './emulators';
import { familyNote } from './emulatorMeta';
import { openEmulatorEditor } from './emulatorOverlay';
import { getOverride } from './matchStore';
import { getEmuProfile } from './prefs';
import { Btn, Collapse, Muted, Section, TextInput } from './ui';

/**
 * The "Emulator" widget of a game page (non-Steam games that ship an achievement emulator): what the emulator is set to, whether it
 * matches the profile from the plugin settings, one-click apply with a preview of every line that would change, undo from the backups,
 * tidy (strip comments), avatar, and an editor for every setting of every file. Nothing is written without a click on Apply / Save.
 */

const sc = () => (globalThis as any).SteamClient;

function openFolder(path: string) {
	try {
		sc().System.OpenLocalDirectoryInSystemExplorer(path.replace(/\//g, '\\'));
	} catch (e) {
		console.warn('[GamePageEnhancer] could not open ' + path + ': ' + String(e));
	}
}

const yesNo = (v?: boolean) => (v === undefined ? '—' : v ? 'On' : 'Off');

function Value({ label, children }: { label: string; children: React.ReactNode }) {
	return (
		<div className="gpe-emu-val">
			<div className="gpe-emu-vlabel">{label}</div>
			<div className="gpe-emu-vtext">{children}</div>
		</div>
	);
}

// ---- one install -------------------------------------------------------------------------------------------------------

function InstallCard({ appid, inst, index }: { appid: number; inst: Install; index: number }) {
	const profile = getEmuProfile();
	const diffs = differences(inst, profile);
	const [preview, setPreview] = useState<PlanItem | null>(null);
	const [msg, setMsg] = useState('');
	const [busy, setBusy] = useState(false);
	const [backups, setBackups] = useState<Array<{ path: string; name: string }>>([]);
	const [avatarOpen, setAvatarOpen] = useState(false);
	const [avatarPath, setAvatarPath] = useState('');

	const refreshBackups = useCallback(() => void listBackups(inst.dir).then((b) => setBackups(b.filter((x) => x.path.startsWith(inst.dir)))), [inst.dir]);
	useEffect(refreshBackups, [refreshBackups, inst]);

	const after = async () => {
		await scanGame(appid);
		refreshBackups();
	};

	const showPlan = async () => {
		setBusy(true);
		const plan = (await planFor(inst.dir, inst.rel, profile)).find((p) => p.rel === inst.rel);
		setBusy(false);
		if (!plan || !plan.changes.length) {
			setPreview(null);
			setMsg('Already matches your profile.');
			return;
		}
		setMsg('');
		setPreview(plan);
	};
	const apply = async () => {
		if (!preview) return;
		setBusy(true);
		const res = await applyChanges(preview.changes);
		setBusy(false);
		setPreview(null);
		setMsg(res.ok ? `Applied ${preview.changes.length} change${preview.changes.length === 1 ? '' : 's'}. Undo restores the originals.` : `Could not write: ${res.failed[0]?.error ?? 'unknown error'}`);
		await after();
	};
	const undo = async () => {
		setBusy(true);
		let n = 0;
		for (const b of backups) if ((await restoreFile(b.path)).ok) n++;
		setBusy(false);
		setMsg(n ? `Restored ${n} file${n === 1 ? '' : 's'} from the backups.` : 'Nothing could be restored.');
		await after();
	};
	const tidy = async () => {
		setBusy(true);
		let removed = 0;
		for (const f of inst.files) {
			const r = await tidyFile(f.path, false);
			if (r.ok) removed += r.removed ?? 0;
		}
		setBusy(false);
		setMsg(removed ? `Removed ${removed} comment / blank lines (originals kept as .gpe-bak).` : 'Nothing to tidy.');
		await after();
	};
	const avatar = async (mode: 'steam' | 'path') => {
		if (!inst.settings) return;
		const me = mySteamIds();
		if (mode === 'steam' && !me) return setMsg('Could not read your Steam ID.');
		setBusy(true);
		const r = await setAvatar(inst.settings, mode, mode === 'steam' ? me!.id64 : avatarPath.trim());
		setBusy(false);
		setMsg(r.ok ? 'Avatar saved to steam_settings (enable “Show account avatar” in the editor if it is off).' : r.error ?? 'Could not set the avatar.');
		await after();
	};

	const realId = getOverride(appid) ?? (Number(inst.values.appid) || undefined);
	const addAch = async () => {
		if (!inst.settings || !realId) return;
		setBusy(true);
		const r = await addAchievements(realId, inst.settings);
		setBusy(false);
		setMsg(r.ok ? `Added ${r.count} achievements to steam_settings (names and descriptions; Undo removes the file).` : r.error ?? 'Could not add achievements.');
		await after();
	};

	const v = inst.values;
	return (
		<div className="gpe-emu-card">
			<div className="gpe-emu-head">
				<span className="gpe-emu-family">{FAMILY_NAMES[inst.family]}</span>
				<span className="gpe-emu-rel" title={inst.dir}>{inst.rel === '.' ? 'game folder' : inst.rel}</span>
				<span className={`gpe-emu-status ${diffs.length ? 'diff' : 'ok'}`}>{diffs.length ? `${diffs.length} differ: ${diffs.join(', ')}` : 'matches your profile'}</span>
			</div>
			<div className="gpe-emu-vals">
				<Value label="Name">{v.username ?? '—'}</Value>
				<Value label="Language">{v.language ?? '—'}</Value>
				<Value label="Overlay">{yesNo(v.overlay)}</Value>
				<Value label="Offline">{yesNo(v.offline)}</Value>
				{inst.family === 'gbe' && <Value label="Popups">{yesNo(v.popups)}</Value>}
				{inst.family === 'gbe' && <Value label="Saves">{v.saves ?? '—'}</Value>}
			</div>
			{inst.issues.length > 0 && (
				<div className="gpe-emu-issues">
					{inst.issues.map((i, k) => (
						<div key={k} className={`gpe-emu-issue ${i.sev}`}>
							{i.sev === 'bad' ? '✕' : i.sev === 'warn' ? '!' : 'i'} {i.text}
						</div>
					))}
				</div>
			)}
			<Collapse open={!!preview}>
				<div className="gpe-emu-preview">
					{(preview?.changes ?? []).map((c, k) => (
						<div key={k} className="gpe-emu-change">
							<span className="gpe-emu-cfile">{c.name}</span>
							<span className="gpe-emu-ckey">{c.label}</span>
							<span className="gpe-emu-cold">{c.old ?? '(not set)'}</span>
							<span className="gpe-emu-arrow">→</span>
							<span className="gpe-emu-cnew">{c.new}</span>
						</div>
					))}
					<div className="gpe-emu-bar">
						<Muted style={{ flex: 1 }}>Each file is copied to .gpe-bak first.</Muted>
						<Btn onClick={() => setPreview(null)}>Cancel</Btn>
						<Btn variant="primary" disabled={busy} onClick={() => void apply()}>
							Apply {preview?.changes.length}
						</Btn>
					</div>
				</div>
			</Collapse>
			<div className="gpe-emu-actions">
				<Btn variant="primary" tone="accent" disabled={busy || inst.family === 'cream'} onClick={() => void showPlan()} title="Shows exactly which lines would change before anything is written">
					Apply profile{diffs.length ? ` (${diffs.length})` : ''}
				</Btn>
				<Btn disabled={busy || inst.family === 'cream'} onClick={() => openEmulatorEditor(appid, inst.dir, inst.family)} title="Opens every setting of this emulator on its own page">
					Edit all settings
				</Btn>
				{inst.family === 'gbe' && (
					<Btn disabled={busy} onClick={() => setAvatarOpen((o) => !o)}>
						Avatar
					</Btn>
				)}
				{inst.family === 'gbe' && inst.settings && !inst.has_achievements && (
					<Btn disabled={busy || !realId} onClick={() => void addAch()} title={realId ? "Creates steam_settings/achievements.json from the game's Steam achievement list so the emulator can unlock them" : 'Match this game to its Steam page first (Find this game)'}>
						Add achievements
					</Btn>
				)}
				<Btn disabled={busy || inst.family === 'cream' || inst.files.length === 0} onClick={() => void tidy()} title="Removes comment lines and extra blank lines from the .ini files (originals kept)">
					Tidy files
				</Btn>
				<Btn disabled={busy || backups.length === 0} onClick={() => void undo()} title={backups.length ? backups.map((b) => b.name).join(', ') : 'No backups yet'}>
					Undo{backups.length ? ` (${backups.length})` : ''}
				</Btn>
				<Btn variant="ghost" onClick={() => openFolder(inst.dir)}>
					Open folder
				</Btn>
			</div>
			<Collapse open={avatarOpen && inst.family === 'gbe'}>
				<div className="gpe-emu-avatar">
					<Btn disabled={busy} onClick={() => void avatar('steam')}>
						Use my Steam picture
					</Btn>
					<div style={{ flex: 1, minWidth: 160 }}>
						<TextInput value={avatarPath} onChange={(e) => setAvatarPath(e.target.value)} onClear={() => setAvatarPath('')} placeholder="…or a .jpg / .png file on this PC" />
					</div>
					<Btn disabled={busy || !avatarPath.trim()} onClick={() => void avatar('path')}>
						Use this file
					</Btn>
				</div>
			</Collapse>
			{msg && <Muted style={{ marginTop: 6 }}>{msg}</Muted>}
			<Muted style={{ marginTop: 4, opacity: 0.55 }} key={index}>
				{familyNote(inst.family)}
			</Muted>
		</div>
	);
}

// ---- the widget --------------------------------------------------------------------------------------------------------

export function EmulatorSection({ appid }: { appid: number }) {
	const [, bump] = useState(0);
	useEffect(() => onEmulatorData(() => bump((n) => n + 1)), []);
	useEffect(() => {
		void scanGame(appid);
	}, [appid]);
	const row = getRow(appid);
	if (!row || !row.installs.length) return null;
	const total = row.installs.reduce((n, i) => n + differences(i).length, 0);
	return (
		<Section
			title="Emulator"
			headerRight={<span className={`gpe-emu-status ${total ? 'diff' : 'ok'}`}>{total ? `${total} to fix` : 'matches profile'}</span>}
		>
			<div className="gpe-emu-wrap">
				{row.installs.map((inst, i) => (
					<InstallCard key={inst.dir + inst.family} appid={appid} inst={inst} index={i} />
				))}
			</div>
		</Section>
	);
}
