import { useCallback, useEffect, useState } from 'react';
import { InjectControls } from './achievementInject';
import { applyChanges, differences, FAMILY_NAMES, getRow, listBackups, avatarInfo, removeAvatar, mySteamIds, onEmulatorData, planFor, replaceDll, restoreFile, scanGame, setAvatar, tidyFile, cachedRelease, dateOf, isOlderBuild, type AvatarInfo, type Change, type Install, type PlanItem } from './emulators';
import { EmulatorEditor } from './emulatorEditor';
import { familyNote } from './emulatorMeta';
import { openEmulatorEditor } from './emulatorOverlay';
import { getOverride } from './matchStore';
import { EmptyEmulator } from './emulatorEmpty';
import { SnapshotLine, SnapshotUpdateButton } from './emulatorSnapshot';
import { openSetupWindow } from './setupWindow';
import { openEmulatorProfile } from './settingsWindow';
import { StubCard } from './emulatorStub';
import { SetupPanel } from './emulatorSetup';
import { SaveStatusLine } from './saveStatus';
import { StatsControl } from './statsControl';
import { isPageSettingsOpen, subscribePageSettings } from './pageSettingsStore';
import { emuAlwaysShown, getEmuProfile } from './prefs';
import { Btn, Collapse, Icon, InfoDot, Muted, Section, TextInput } from './ui';
import { IssueIcon } from './emulatorBits';

/**
 * The "Emulator" widget of a game page (non-Steam games that ship an achievement emulator): what the emulator is set to, whether it
 * matches the profile from the plugin settings, one-click apply with a preview of every line that would change, undo from the backups,
 * tidy (strip comments), avatar, adding the achievement list, and the editor for every setting of the install, right in the widget.
 * The widget unfolds together with the page settings (hamburger button), or stays out all the time when "Display Emulator Widget" is on
 * for the game. Nothing is written without a click on Apply / Save.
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

/** Short names for the card title (the full name and what the emulator keeps sit in the ⓘ beside it). */
const SHORT_NAMES: Record<Install['family'], string> = { gbe: 'Goldberg', codex: 'RUNE / CODEX', ali213: 'ALI213', skidrow: 'SKIDROW', onlinefix: 'OnlineFix', cream: 'CreamAPI' };

/** The settings a plan would change, once each (one setting can live in several files). */
const SETTING_LABEL: Record<string, string> = { username: 'name', steamid: 'SteamID', saves: 'save folder' };
function settingNames(plan: PlanItem | undefined): string[] {
	return [...new Set((plan?.changes ?? []).map((c) => (c.setting === 'extra' ? c.label : SETTING_LABEL[c.setting] ?? c.setting)))];
}

// ---- one install -------------------------------------------------------------------------------------------------------

function InstallCard({ appid, inst }: { appid: number; inst: Install }) {
	const profile = getEmuProfile();
	const diffs = differences(inst, profile);
	const [preview, setPreview] = useState<PlanItem | null>(null);
	const [msg, setMsg] = useState('');
	const [busy, setBusy] = useState(false);
	const [backups, setBackups] = useState<Array<{ path: string; name: string }>>([]);
	const [avatarOpen, setAvatarOpen] = useState(false);
	const [avatarPath, setAvatarPath] = useState('');
	const [pic, setPic] = useState<AvatarInfo | null>(null);
	const [picDims, setPicDims] = useState('');
	const [editing, setEditing] = useState(false);
	const [editorEver, setEditorEver] = useState(false);
	// What "Apply profile" would write is the one truth for the button, its badge and the status chip: the backend's plan. `differences()` only
	// stands in until the plan has answered (it knows the main fields only, so the two could disagree and leave a button with nothing to do).
	const [planned, setPlanned] = useState<string[] | null>(null);
	const profileKey = JSON.stringify(profile);
	const [retry, setRetry] = useState(0); // the backend is away for ~10 s after a reload: ask again rather than stay on the stand-in
	useEffect(() => {
		setPlanned(null);
		if (inst.family === 'cream') return undefined;
		let dead = false;
		let again = 0;
		void planFor(getRow(appid)?.dir ?? inst.dir, inst.rel, profile)
			.then((plans) => !dead && setPlanned(settingNames(plans.find((p) => p.rel === inst.rel && p.family === inst.family))))
			.catch(() => {
				if (!dead && retry < 5) again = window.setTimeout(() => setRetry(retry + 1), 5000);
			});
		return () => {
			dead = true;
			clearTimeout(again);
		};
	}, [inst, profileKey, retry]); // eslint-disable-line react-hooks/exhaustive-deps
	const pendingNames = inst.family === 'cream' ? [] : planned ?? diffs;
	const setClean = () => setPlanned([]);
	const canApply = pendingNames.length > 0;

	const refreshBackups = useCallback(() => void listBackups(inst.dir).then((b) => setBackups(b.filter((x) => x.path.startsWith(inst.dir)))), [inst.dir]);
	useEffect(refreshBackups, [refreshBackups, inst]); // also after a Fix All elsewhere (a fresh scan hands over a new `inst`)

	const loadPic = useCallback(() => {
		if (inst.family === 'gbe' && inst.settings) void avatarInfo(inst.settings).then(setPic);
	}, [inst.family, inst.settings]);
	useEffect(loadPic, [loadPic, inst]);

	const after = async () => {
		await scanGame(appid);
		refreshBackups();
		loadPic();
	};

	/** Every action here talks to the backend (restarting for ~10 s after a build, or the call can fail): never leave the buttons disabled or the widget stuck. */
	const guarded = <A extends unknown[]>(fn: (...a: A) => Promise<void>) => async (...a: A) => {
		try {
			await fn(...a);
		} catch (e) {
			setBusy(false);
			setMsg('That did not work (is the plugin backend restarting?): ' + String(e));
		}
	};

	const rescan = guarded(async () => {
		setBusy(true);
		await after();
		setBusy(false);
		setMsg('Scanned again.');
	});
	const fix = guarded(async (changes: Change[]) => {
		setBusy(true);
		const res = await applyChanges(changes);
		setBusy(false);
		setMsg(res.ok ? 'Fixed. Undo restores the original.' : `Could not write: ${res.failed[0]?.error ?? 'unknown error'}`);
		await after();
	});
	const showPlan = guarded(async () => {
		setBusy(true);
		const plan = (await planFor(getRow(appid)?.dir ?? inst.dir, inst.rel, profile)).find((p) => p.rel === inst.rel && p.family === inst.family);
		setBusy(false);
		if (!plan || !plan.changes.length) {
			setPreview(null);
			setClean();
			setMsg('Already matches your profile.');
			return;
		}
		setMsg('');
		setPreview(plan);
	});
	const apply = guarded(async () => {
		if (!preview) return;
		setBusy(true);
		const res = await applyChanges(preview.changes);
		setBusy(false);
		setPreview(null);
		if (res.ok) setClean();
		setMsg(res.ok ? `Applied ${preview.changes.length} change${preview.changes.length === 1 ? '' : 's'}. Undo restores the originals.` : `Could not write: ${res.failed[0]?.error ?? 'unknown error'}`);
		await after();
	});
	const undo = guarded(async () => {
		setBusy(true);
		let n = 0;
		for (const b of backups) if ((await restoreFile(b.path)).ok) n++;
		setBusy(false);
		setMsg(n ? `Restored ${n} file${n === 1 ? '' : 's'} from the backups.` : 'Nothing could be restored.');
		await after();
	});
	const updateDll = guarded(async () => {
		const rel = cachedRelease();
		if (!inst.dll || !rel?.tag || !rel.downloaded) return;
		setBusy(true);
		const r = await replaceDll(inst.dll.path, rel.tag);
		setBusy(false);
		setMsg(r.ok ? `Replaced ${inst.dll.path.split(/[\\/]/).pop()} with gbe_fork ${rel.tag}. The original is kept as .gpe-bak; Undo restores it.` : r.error ?? 'Could not replace the DLL.');
		await after();
	});
	const tidy = guarded(async () => {
		setBusy(true);
		let removed = 0;
		for (const f of inst.files) {
			const r = await tidyFile(f.path, false);
			if (r.ok) removed += r.removed ?? 0;
		}
		setBusy(false);
		setMsg(removed ? `Removed ${removed} comment / blank lines (originals kept as .gpe-bak).` : 'Nothing to tidy.');
		await after();
	});
	const avatar = guarded(async (mode: 'steam' | 'path') => {
		if (!inst.settings) return;
		const me = mySteamIds();
		if (mode === 'steam' && !me) return setMsg('Could not read your Steam ID.');
		setBusy(true);
		const r = await setAvatar(inst.settings, mode, mode === 'steam' ? me!.id64 : avatarPath.trim());
		setBusy(false);
		setMsg(r.ok ? 'Avatar saved to steam_settings (enable “Show account avatar” under All settings if it is off).' : r.error ?? 'Could not set the avatar.');
		await after();
	});
	const dropAvatar = guarded(async () => {
		if (!inst.settings) return;
		setBusy(true);
		const r = await removeAvatar(inst.settings);
		setBusy(false);
		setMsg(r.ok ? (r.kept ? 'Avatar removed. Undo brings it back.' : 'Avatar removed.') : r.error ?? 'Could not remove the avatar.');
		await after();
	});

	const realId = getOverride(appid) ?? (Number(inst.values.appid) || undefined);
	// a live gbe install gets the "Set up" panel: it does every step in one click, so the single buttons for them are not repeated
	const setup = inst.family === 'gbe' && !!inst.settings && inst.live !== false;
	const canInject = inst.family === 'gbe' && !!inst.settings && !inst.has_achievements && !setup;

	const v = inst.values;
	const canReplaceDll = inst.family === 'gbe' && !!inst.dll && !inst.dll.loader && !!cachedRelease()?.downloaded;
	return (
		<div className="gpe-emu-card">
			<div className="gpe-emu-head">
				<span className="gpe-emu-family">{SHORT_NAMES[inst.family]}</span>
				<InfoDot text={`${FAMILY_NAMES[inst.family]}${inst.dll?.built ? `, built ${dateOf(inst.dll.built)}` : ''}. ${familyNote(inst.family)}`} />
				<span className="gpe-emu-rel" title={inst.dir}>{inst.rel === '.' ? 'in the game folder' : `in ${inst.rel}`}</span>
				<span className={`gpe-emu-status ${pendingNames.length ? 'diff' : 'ok'}`} title={pendingNames.length ? `Differs from your profile: ${pendingNames.join(', ')}` : 'Every setting your profile sets is already the same here'}>
					<i aria-hidden="true" />
					{pendingNames.length ? `${pendingNames.length} setting${pendingNames.length === 1 ? ' differs' : 's differ'}` : 'Matches your profile'}
				</span>
				<Btn className="gpe-emu-ib sm" disabled={busy} title="Scan the game folder again" aria-label="Rescan" onClick={() => void rescan()}>
						<Icon name="refresh" />
					</Btn>
					<Btn className="gpe-emu-ib sm" title="Open all settings in a window" aria-label="Pop out the settings" onClick={() => openEmulatorEditor(appid, inst.dir, inst.family)}>
					<Icon name="external" />
				</Btn>
				<Btn
					className={`gpe-emu-ib sm gpe-emu-toggle ${editing ? 'open' : ''}`}
					aria-expanded={editing}
					aria-label={editing ? 'Hide all settings' : 'Show all settings'}
					title={editing ? 'Hide all settings' : 'Show all settings of this emulator'}
					onClick={() => {
						setEditorEver(true);
						setEditing((e) => !e);
					}}
				>
					<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
						<g stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
							<path d="M2 3.5h12M2 8h12M2 12.5h12" opacity=".55" />
							<circle className="k k1" cx="8" cy="3.5" r="2" fill="currentColor" />
							<circle className="k k2" cx="8" cy="8" r="2" fill="currentColor" />
							<circle className="k k3" cx="8" cy="12.5" r="2" fill="currentColor" />
						</g>
					</svg>
				</Btn>
			</div>
			{/* only what the files really say: a setting the emulator leaves at its default is not listed (it used to be a row of dashes) */}
			{(() => {
				const vals: Array<[string, string]> = [];
				if (v.username !== undefined) vals.push(['Name', v.username]);
				if (v.language !== undefined) vals.push(['Language', v.language]);
				if (v.overlay !== undefined) vals.push(['Overlay', yesNo(v.overlay)]);
				if (v.offline !== undefined) vals.push(['Offline', yesNo(v.offline)]);
				if (inst.family === 'gbe' && v.popups !== undefined) vals.push(['Popups', yesNo(v.popups)]);
				if (inst.family === 'gbe' && v.saves !== undefined) vals.push(['Saves', v.saves]);
				if (inst.starts) vals.push(['Starts', inst.starts]);
				const built = isOlderBuild(inst); // the build date only matters when a newer release exists (it is in the ⓘ otherwise)
				if (!vals.length && !built) return null;
				return (
					<div className="gpe-emu-vals">
						{vals.map(([l, x]) => (
							<Value key={l} label={l}>
								{x}
							</Value>
						))}
						{built && (
							<Value label="Build">
								<span title={isOlderBuild(inst) ? `The newest release is ${cachedRelease()?.tag}, from ${dateOf(cachedRelease()?.published ?? 0)}` : canReplaceDll ? 'The newest release' : undefined}>
									{dateOf(inst.dll!.built!)}
									{isOlderBuild(inst) && <span className="gpe-emu-old">update</span>}
								</span>
							</Value>
						)}
					</div>
				);
			})()}
			{inst.issues.length > 0 && (
				<div className="gpe-emu-issues">
					{inst.issues.map((i, k) => (
						<div key={k} className={`gpe-emu-issue ${i.sev}`}>
							<IssueIcon sev={i.sev} />
							<span>{i.text}</span>
							{i.fix && !setup && (
								<Btn className="gpe-emu-fix" disabled={busy} onClick={() => void fix(i.fix!.changes)} title="The lines are backed up first; Undo puts them back">
									{i.fix.label}
								</Btn>
							)}
						</div>
					))}
				</div>
			)}
			<StubCard inst={inst} onMsg={setMsg} onDone={after} />
			{setup && !!inst.settings && <SnapshotLine appid={appid} settings={inst.settings} healthy={inst.has_achievements && !inst.issues.some((i) => i.sev === 'bad')} refreshKey={inst} onMsg={setMsg} onDone={after} />}
			{inst.live !== false && !!realId && <SaveStatusLine real={realId} shortcut={appid} family={inst.family} rel={inst.rel} refreshKey={inst} />}
				{setup && <SetupPanel appid={appid} inst={inst} realId={realId} onMsg={setMsg} onDone={after} busy={busy} setBusy={setBusy} />}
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
				{canApply && (
					// the same look on every card: accent is kept for the set-up actions (Set up, Add achievements, Replace with gbe_fork); the badge carries the count
					<Btn disabled={busy} onClick={() => void showPlan()} title="Preview the changes before anything is written">
						Apply profile{pendingNames.length > 0 && <span className="gpe-emu-badge">{pendingNames.length}</span>}
					</Btn>
				)}
				<Btn disabled={busy} onClick={() => openEmulatorProfile('profile')} title="Your emulator profile: name, language, avatar and every other setting your games get">
					Edit profile…
				</Btn>
				{canReplaceDll && isOlderBuild(inst) && (
					<Btn disabled={busy} onClick={() => void updateDll()} title={`Update to ${cachedRelease()?.tag} (a backup is kept)`}>
						Update DLL
					</Btn>
				)}
				{setup && !!inst.settings && <SnapshotUpdateButton appid={appid} settings={inst.settings} refreshKey={inst} onMsg={setMsg} onDone={after} />}
				{canInject && realId && <InjectControls appid={appid} resolved={realId} install={inst} compact onMsg={setMsg} onDone={() => void after()} />}
				{inst.family === 'gbe' && !!realId && !setup && <StatsControl appid={appid} realId={realId} inst={inst} onMsg={setMsg} onDone={() => void after()} />}
				<span className="gpe-emu-spacer" />
				{/* the icon rail keeps the same six slots on every card: what an emulator can't do stays in place, disabled */}
				{inst.family !== 'gbe' && (
					<Btn className="gpe-emu-ib" disabled aria-label="Avatar" title={`${SHORT_NAMES[inst.family]} has no avatar setting (gbe_fork has)`}>
						<Icon name="user" />
					</Btn>
				)}
				{inst.family === 'gbe' && (
					<Btn className={`gpe-emu-ib ${avatarOpen ? 'open' : ''}`} disabled={busy} aria-expanded={avatarOpen} aria-label="Avatar" title={pic?.exists ? (pic.source === 'steam' ? 'Avatar: your Steam picture' : 'Avatar: your own picture') : 'No avatar yet: click to set one'} onClick={() => setAvatarOpen((o) => !o)}>
						{pic?.exists && pic.b64 ? <img className="gpe-emu-thumb" src={`data:${pic.mime};base64,${pic.b64}`} alt="" /> : <Icon name="user" />}
						{pic?.exists && pic.source === 'steam' && <span className="gpe-emu-ok" aria-hidden="true" />}
					</Btn>
				)}
				<Btn
					className="gpe-emu-ib"
					disabled={busy || !canReplaceDll}
					aria-label="Re-inject the DLL"
					title={
						canReplaceDll
							? `Reinstall ${cachedRelease()?.tag} even if it’s current (backup kept)`
							: inst.family !== 'gbe'
								? 'Re-inject is for gbe_fork DLLs'
								: inst.dll?.loader
									? 'This install starts through a loader; its DLL is not replaced'
									: 'The gbe_fork release is not downloaded yet (Emulators tab)'
					}
					onClick={() => void updateDll()}
				>
					<Icon name="reinject" />
				</Btn>
				<Btn className="gpe-emu-ib" disabled={busy || inst.files.length === 0} aria-label="Tidy files" onClick={() => void tidy()} title="Remove comments and blank lines (backup kept)">
					<Icon name="eraser" />
				</Btn>
				<Btn className="gpe-emu-ib" disabled={busy || backups.length === 0} aria-label="Undo" onClick={() => void undo()} title={backups.length ? `Undo: restore ${backups.map((b) => b.name).join(', ')}` : 'Undo: no backups yet'}>
					<Icon name="undo" />
					{backups.length > 0 && <span className="gpe-emu-ibadge">{backups.length}</span>}
				</Btn>
				<Btn className="gpe-emu-ib" aria-label="User Config Panel" title="Backup folders, automation, your name, API keys" onClick={openSetupWindow}>
						<Icon name="sliders" />
					</Btn>
					<Btn className="gpe-emu-ib" aria-label="Open folder" title="Open the folder" onClick={() => openFolder(inst.dir)}>
					<Icon name="folder" />
				</Btn>
			</div>
			{msg && <Muted style={{ marginTop: 8 }}>{msg}</Muted>}
			<Collapse open={avatarOpen && inst.family === 'gbe'}>
				<div className="gpe-emu-avatar">
					<span className="gpe-emu-bigthumb">
						{pic?.exists && pic.b64 ? <img src={`data:${pic.mime};base64,${pic.b64}`} alt="" onLoad={(e) => setPicDims(`${e.currentTarget.naturalWidth} x ${e.currentTarget.naturalHeight}`)} /> : <Icon name="user" size={22} />}
					</span>
					<div className="gpe-emu-avinfo">
						<div style={{ fontWeight: 600 }}>{pic?.exists ? (pic.source === 'steam' ? 'Your Steam picture' : 'Your own picture') : 'No avatar yet'}</div>
						<div className="gpe-emu-avsub">{pic?.exists ? `${pic.name}${picDims ? ' · ' + picDims : ''}${pic.size ? ' · ' + Math.max(1, Math.round(pic.size / 1024)) + ' KB' : ''}` : 'The emulator shows its default picture.'}</div>
					</div>
					<Btn disabled={busy} onClick={() => void avatar('steam')}>
						{pic?.exists && pic.source === 'steam' ? 'Refresh from Steam' : 'Use my Steam picture'}
					</Btn>
					<div style={{ flex: 1, minWidth: 160 }}>
						<TextInput value={avatarPath} onChange={(e) => setAvatarPath(e.target.value)} onClear={() => setAvatarPath('')} placeholder="…or a .jpg / .png file on this PC" />
					</div>
					<Btn disabled={busy || !avatarPath.trim()} onClick={() => void avatar('path')}>
						Use this file
					</Btn>
					<Btn disabled={busy || !pic?.exists} onClick={() => void dropAvatar()} title="Remove the avatar. Undo brings back the previous one">
						Remove
					</Btn>
				</div>
			</Collapse>
			
			{canInject && !realId && <Muted style={{ marginTop: 8 }}>Match this game to its Steam page (Page Settings → Game match) to add its achievements.</Muted>}
			{editorEver && (
				<Collapse open={editing}>
					<div className="gpe-emu-editor">
						<EmulatorEditor appid={appid} dir={inst.dir} family={inst.family} layout="inline" onSaved={refreshBackups} />
					</div>
				</Collapse>
			)}
		</div>
	);
}

// ---- which install does the game really use -------------------------------------------------------------------------------

/** The folder of the exe the shortcut starts (null: unknown). Steam answers asynchronously, with a timeout. */
function shortcutExeDir(appid: number): Promise<string | null> {
	return new Promise((resolve) => {
		let done = false;
		const t = setTimeout(() => !done && ((done = true), resolve(null)), 4000);
		const h = sc()?.Apps?.RegisterForAppDetails?.(appid, (d: { strShortcutExe?: string }) => {
			if (done) return;
			done = true;
			clearTimeout(t);
			h?.unregister?.();
			const exe = (d?.strShortcutExe ?? '').replace(/^"|"$/g, '').replace(/\\/g, '/');
			resolve(exe.includes('/') ? exe.slice(0, exe.lastIndexOf('/')) : null);
		});
	});
}

/** The install whose DLL the exe Steam starts loads: the folder of the exe itself, else the closest folder above it. -1 when it cannot be told. */
function primaryInstall(installs: Install[], exeDir: string | null): number {
	if (!exeDir || installs.length < 2) return -1;
	const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
	const exe = norm(exeDir);
	let best = -1;
	let bestLen = -1;
	installs.forEach((inst, i) => {
		const d = norm(inst.dir);
		if ((exe === d || exe.startsWith(d + '/')) && d.length > bestLen) {
			best = i;
			bestLen = d.length;
		}
	});
	return best;
}

/** An install the exe does not use: one slim line that opens the full card. */
function OtherInstall({ appid, inst }: { appid: number; inst: Install }) {
	const [open, setOpen] = useState(false);
	if (open) return <InstallCard appid={appid} inst={inst} />;
	return (
		<button type="button" className="gpe-emu-also" onClick={() => setOpen(true)} title="Open this copy">
			<Icon name="chevron" size={14} />
			<span>
				Also found in <code>{inst.rel === '.' ? 'game folder' : inst.rel}</code>
			</span>
			<InfoDot text="The game ignores this copy. Apply profile still updates it." />
			<span className="gpe-emu-also-note">not used by the exe Steam starts</span>
		</button>
	);
}

/** An install that the DLL beside it never reads (another install of the same DLL is the live one): one slim line; opened, it offers Clean up. */
function ShadowedInstall({ appid, inst }: { appid: number; inst: Install }) {
	const [open, setOpen] = useState(false);
	const [busy, setBusy] = useState(false);
	const [msg, setMsg] = useState('');
	const files = inst.files.map((f) => f.name).join(', ');
	const cleanUp = async () => {
		setBusy(true);
		try {
			const changes: Change[] = inst.files.map((f) => ({ path: f.path, name: f.name, label: f.name, setting: 'cleanup', old: 'present', new: 'removed', kind: 'delete' }));
			const res = await applyChanges(changes);
			setMsg(res.ok ? 'Cleaned up. Undo on the card above brings the file back.' : `Could not remove: ${res.failed[0]?.error ?? 'unknown error'}`);
			await scanGame(appid);
		} catch (e) {
			setMsg('That did not work (is the plugin backend restarting?): ' + String(e));
		}
		setBusy(false);
	};
	return (
		<div className="gpe-emu-shadow">
			<button type="button" className="gpe-emu-also" aria-expanded={open} onClick={() => setOpen((o) => !o)} title="Why is this here?">
				<Icon name="chevron" size={14} />
				<span>
					{FAMILY_NAMES[inst.family]}: <code>{files}</code>
				</span>
				<span className="gpe-emu-also-note">not used</span>
			</button>
			<Collapse open={open}>
				<div className="gpe-emu-shadow-body">
					<div>
						Not used: {inst.shadowed}. {inst.family === 'gbe' ? 'The steam_settings folder is left as it is (it may hold an achievement list or settings worth keeping).' : 'It is usually left over from the release and does nothing, so nothing is lost by removing it.'}
					</div>
					<div className="gpe-emu-shadow-actions">
						{inst.family !== 'gbe' && (
							<Btn disabled={busy} onClick={() => void cleanUp()} title="Backs up the file first. Undo on the main card restores it">
								Clean up
							</Btn>
						)}
						<Btn disabled={busy} onClick={() => openFolder(inst.dir)} aria-label="Open folder" title="Open the folder">
							<Icon name="folder" />
						</Btn>
					</div>
					{msg && <Muted>{msg}</Muted>}
				</div>
			</Collapse>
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
	const [open, setOpen] = useState(isPageSettingsOpen());
	useEffect(() => subscribePageSettings(() => setOpen(isPageSettingsOpen())), []);
	// "Display Emulator Widget" changed in the page settings
	useEffect(() => {
		const on = () => bump((n) => n + 1);
		window.addEventListener('gpe-emu-show', on);
		return () => window.removeEventListener('gpe-emu-show', on);
	}, []);
	const [exeDir, setExeDir] = useState<string | null>(null);
	useEffect(() => {
		let dead = false;
		setExeDir(null);
		void shortcutExeDir(appid).then((d) => !dead && setExeDir(d));
		return () => {
			dead = true;
		};
	}, [appid]);
	const row = getRow(appid);
	if (!row) return null;
	// no emulator in the folder: the card that says why (only while the page settings are open; nothing is looked up before)
	if (!row.installs.length) {
		if (!open || !row.dir) return null;
		return (
			<Collapse open={open}>
				<Section title="Emulator">
					<div className="gpe-emu-wrap">
						<EmptyEmulator appid={appid} dir={row.dir} />
					</div>
				</Section>
			</Collapse>
		);
	}
	// installs the live DLL never reads fold away; the exe-folder rule picks the primary one among the rest
	const shadowed = row.installs.filter((i) => i.shadowed);
	const active = row.installs.filter((i) => !i.shadowed);
	const primary = primaryInstall(active, exeDir);
	const installs = primary > 0 ? [active[primary], ...active.filter((_, i) => i !== primary)] : active;
	const shown = open || emuAlwaysShown(appid);
	return (
		<Collapse open={shown}>
			<Section title="Emulator">
				<div className="gpe-emu-wrap">
					{installs.map((inst, i) => (primary >= 0 && i > 0 ? <OtherInstall key={inst.dir + inst.family} appid={appid} inst={inst} /> : <InstallCard key={inst.dir + inst.family} appid={appid} inst={inst} />))}
					{shadowed.map((inst) => (
						<ShadowedInstall key={inst.dir + inst.family} appid={appid} inst={inst} />
					))}
				</div>
			</Section>
		</Collapse>
	);
}
