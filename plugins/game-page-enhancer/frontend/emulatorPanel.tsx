import { useCallback, useEffect, useMemo, useState } from 'react';
import { InjectControls } from './achievementInject';
import { applyChanges, differences, FAMILY_NAMES, getRow, listBackups, avatarInfo, removeAvatar, mySteamIds, onEmulatorData, replaceDll, restoreFile, scanGame, setAvatar, tidyFile, cachedRelease, dateOf, isOlderBuild, type AvatarInfo, type Change, type Install, type PlanItem } from './emulators';
import { EmulatorEditor } from './emulatorEditor';
import { familyNote } from './emulatorMeta';
import { openEmulatorEditor } from './emulatorOverlay';
import { clearAchievementCache, getOverride } from './matchStore';
import { refreshAchievementsSection } from './libraryLinks';
import { EmptyEmulator } from './emulatorEmpty';
import { SnapshotLines, SnapshotUpdateButton } from './emulatorSnapshot';
import { folderName, groupInstalls } from './emulatorGroup';
import { openSetupWindow } from './setupWindow';
import { openEmulatorProfile } from './settingsWindow';
import { StubCard } from './emulatorStub';
import { planProfile, SetupPanel } from './emulatorSetup';
import { SaveStatusLine } from './saveStatus';
import { StatsControl } from './statsControl';
import { isPageSettingsOpen, subscribePageSettings } from './pageSettingsStore';
import { emuAlwaysShown, getEmuProfile } from './prefs';
import { Btn, Collapse, Icon, InfoDot, Muted, Section, TextInput } from './ui';
import { ForgetUnlocks, ListNotice } from './achievementListUi';
import { IssueIcon } from './emulatorBits';
import { LaunchFix } from './launchAsk';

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
const SHORT_NAMES: Record<Install['family'], string> = { gbe: 'steam_settings', codex: 'steam_emu.ini', ali213: 'SteamConfig.ini', skidrow: 'steam_api.ini', onlinefix: 'Online patch', cream: 'DLC unlocker' };

/** The settings a plan would change, once each (one setting can live in several files). */
const SETTING_LABEL: Record<string, string> = { username: 'name', steamid: 'SteamID', saves: 'save folder' };
function settingNames(plans: PlanItem[]): string[] {
	return [...new Set(plans.flatMap((p) => p.changes).map((c) => (c.setting === 'extra' ? c.label : SETTING_LABEL[c.setting] ?? c.setting)))];
}

/** The issues of all copies, each text once, its fix covering every folder that has it. */
function mergeIssues(installs: Install[]) {
	const out = new Map<string, Install['issues'][number] & { folders: string[] }>();
	for (const inst of installs) {
		for (const i of inst.issues) {
			const hit = out.get(i.text);
			if (!hit) out.set(i.text, { ...i, folders: [folderName(inst)] });
			else {
				hit.folders.push(folderName(inst));
				if (i.fix) hit.fix = { label: i.fix.label, changes: [...(hit.fix?.changes ?? []), ...i.fix.changes] };
			}
		}
	}
	return [...out.values()];
}

// ---- one emulator kind ------------------------------------------------------------------------------------------------

/** `installs`: every copy of one emulator kind in the game, the primary one first. The card shows the primary's values; its actions run on all. */
function InstallCard({ appid, installs, inMenu = false }: { appid: number; installs: Install[]; inMenu?: boolean }) {
	const inst = installs[0];
	const profile = getEmuProfile();
	const diffs = [...new Set(installs.flatMap((i) => differences(i, profile)))];
	const [preview, setPreview] = useState<PlanItem[] | null>(null);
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
	const [plans, setPlans] = useState<PlanItem[] | null>(null);
	const profileKey = JSON.stringify(profile);
	const [retry, setRetry] = useState(0); // the backend is away for ~10 s after a reload: ask again rather than stay on the stand-in
	useEffect(() => {
		let dead = false;
		let again = 0;
		// the previous plan stays up while the new one is fetched, so the notice does not blink on every rescan
		void planProfile(appid, installs)
			.then((p) => !dead && setPlans(p))
			.catch(() => {
				if (!dead && retry < 5) again = window.setTimeout(() => setRetry(retry + 1), 5000);
			});
		return () => {
			dead = true;
			clearTimeout(again);
		};
	}, [installs, profileKey, retry]); // eslint-disable-line react-hooks/exhaustive-deps
	const pendingNames = plans ? settingNames(plans) : inst.family === 'cream' ? [] : diffs; // CreamAPI has no profile settings of its own
	const setClean = () => setPlans([]);
	const canApply = pendingNames.length > 0;

	const refreshBackups = useCallback(
		() => void Promise.all(installs.map((i) => listBackups(i.dir).then((b) => b.filter((x) => x.path.startsWith(i.dir))))).then((all) => setBackups([...new Map(all.flat().map((b) => [b.path, b])).values()])),
		[installs],
	);
	useEffect(refreshBackups, [refreshBackups]); // also after a Fix All elsewhere (a fresh scan hands over new installs)

	const loadPic = useCallback(() => {
		if (inst.family === 'gbe' && inst.settings) void avatarInfo(inst.settings).then(setPic);
	}, [inst.family, inst.settings]);
	useEffect(loadPic, [loadPic, inst]);

	// Set up / Add achievements write the list and the profile: the page's achievements were read (and cached) before, so read them again and
	// re-mount the section, instead of waiting for the user to leave the page and come back
	const refreshPageAchievements = () => {
		clearAchievementCache();
		refreshAchievementsSection();
	};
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
		const plan = await planProfile(appid, installs);
		setBusy(false);
		if (!plan.length) {
			setPreview(null);
			setClean();
			setMsg('Already matches your profile.');
			return;
		}
		setMsg('');
		setPlans(plan);
		setPreview(plan);
	});
	const apply = guarded(async () => {
		if (!preview) return;
		setBusy(true);
		const changes = preview.flatMap((p) => p.changes);
		const res = await applyChanges(changes);
		setBusy(false);
		setPreview(null);
		if (res.ok) setClean();
		setMsg(res.ok ? `Applied ${changes.length} change${changes.length === 1 ? '' : 's'}${preview.length > 1 ? ` in ${preview.length} folders` : ''}. Undo restores the originals.` : `Could not write: ${res.failed[0]?.error ?? 'unknown error'}`);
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
	const updateDll = guarded(async (targets: Install[]) => {
		const rel = cachedRelease();
		const paths = [...new Set(targets.flatMap((i) => (i.dll ? [i.dll.path] : [])))];
		if (!paths.length || !rel?.tag || !rel.downloaded) return;
		setBusy(true);
		const errors: string[] = [];
		for (const p of paths) {
			const r = await replaceDll(p, rel.tag);
			if (!r.ok) errors.push(r.error ?? 'Could not replace the DLL.');
		}
		setBusy(false);
		const what = paths.length > 1 ? `${paths.length} DLLs` : paths[0].split(/[\\/]/).pop();
		setMsg(errors.length ? errors.join(' ') : `Replaced ${what} with the emulator ${rel.tag}. The original is kept as .gpe-bak; Undo restores it.`);
		await after();
	});
	const tidy = guarded(async () => {
		setBusy(true);
		let removed = 0;
		for (const f of installs.flatMap((i) => i.files)) {
			const r = await tidyFile(f.path, false);
			if (r.ok) removed += r.removed ?? 0;
		}
		setBusy(false);
		setMsg(removed ? `Removed ${removed} comment / blank lines (originals kept as .gpe-bak).` : 'Nothing to tidy.');
		await after();
	});
	const avatarDirs = installs.flatMap((i) => (i.family === 'gbe' && i.settings ? [i.settings] : []));
	const avatar = guarded(async (mode: 'steam' | 'path') => {
		if (!avatarDirs.length) return;
		const me = mySteamIds();
		if (mode === 'steam' && !me) return setMsg('Could not read your Steam ID.');
		setBusy(true);
		let error: string | undefined;
		for (const d of avatarDirs) {
			const r = await setAvatar(d, mode, mode === 'steam' ? me!.id64 : avatarPath.trim());
			if (!r.ok) error = r.error ?? 'Could not set the avatar.';
		}
		setBusy(false);
		setMsg(error ?? 'Avatar saved to steam_settings (enable “Show account avatar” under All settings if it is off).');
		await after();
	});
	const dropAvatar = guarded(async () => {
		if (!avatarDirs.length) return;
		setBusy(true);
		let error: string | undefined;
		let kept = 0;
		for (const d of avatarDirs) {
			const r = await removeAvatar(d);
			if (!r.ok) error = r.error ?? 'Could not remove the avatar.';
			kept += r.kept ?? 0;
		}
		setBusy(false);
		setMsg(error ?? (kept ? 'Avatar removed. Undo brings it back.' : 'Avatar removed.'));
		await after();
	});

	const realId = getOverride(appid) ?? (Number(inst.values.appid) || undefined);
	// on a live gbe install "Set up" does every gbe step in one click, so the single buttons for them are not repeated
	const setup = inst.family === 'gbe' && !!inst.settings && inst.live !== false;
	const issues = mergeIssues(installs);
	const canInject = inst.family === 'gbe' && !!inst.settings && !inst.has_achievements && !setup;
	const lacksList = canInject && !inst.no_achievements;

	const v = inst.values;
	// another copy only gets a new DLL where it already has gbe_fork's: Steam's original is not swapped out from the side
	const replaceable = cachedRelease()?.downloaded ? installs.filter((i, n) => i.family === 'gbe' && !!i.dll && !i.dll.loader && (n === 0 || i.dll.kind === 'gbe')) : [];
	const outdated = replaceable.filter((i) => isOlderBuild(i));
	const canReplaceDll = replaceable.length > 0;
	const stale = installs.find((i) => isOlderBuild(i));
	if (inMenu) {
		const vals: Array<[string, string]> = [];
		if (inst.dll?.built) vals.push(['Build', stale ? `${dateOf(stale.dll!.built!)}, update available` : dateOf(inst.dll.built)]);
		vals.push(['Name', v.username || 'Not set']);
		if (v.language !== undefined) vals.push(['Language', v.language]);
		if (v.overlay !== undefined) vals.push(['Overlay', yesNo(v.overlay)]);
		if (v.offline !== undefined) vals.push(['Offline', yesNo(v.offline)]);
		if (inst.family === 'gbe' && v.popups !== undefined) vals.push(['Popups', yesNo(v.popups)]);
		if (inst.family === 'gbe' && v.saves !== undefined) vals.push(['Saves', v.saves]);
		const folderShort = inst.rel === '.' ? 'The game folder' : 'Inside the game folder';
		return (
			<div className="gm-grid">
				<div className="gm-card">
					<h3>
						Steam API Module
						<InfoDot text={`${FAMILY_NAMES[inst.family]}${inst.dll?.built ? `, built ${dateOf(inst.dll.built)}` : ''}. ${familyNote(inst.family)}`} />
						<span className={pendingNames.length ? 'gm-no' : 'gm-ok'} title={pendingNames.length ? `Differs from your profile: ${pendingNames.join(', ')}` : 'Every setting your profile sets is already the same here'}>
							{pendingNames.length ? `${pendingNames.length} setting${pendingNames.length === 1 ? ' differs' : 's differ'}` : '✓ Matches your profile'}
						</span>
					</h3>
					{vals.map(([l, x]) => (
						<div key={l} className="gm-ln">
							<span className="gm-lbl">{l}</span>
							<b>{x}</b>
						</div>
					))}
					{installs.length > 1 && <OtherFolders appid={appid} installs={installs} />}
					<div className="gm-btns">
						<button type="button" className="gm-btn2" disabled={busy} title="Your emulator profile: name, language, avatar and every other setting your games get" onClick={() => openEmulatorProfile('profile')}>
							Open Profile
						</button>
						<button
							type="button"
							className="gm-btn2"
							aria-expanded={editing}
							onClick={() => {
								setEditorEver(true);
								setEditing((e) => !e);
							}}
						>
							{editing ? 'Hide This Game’s Settings' : 'This Game’s Settings'}
						</button>
						{canApply && (
							<button type="button" className="gm-btn2" disabled={busy} title="Preview the changes before anything is written" onClick={() => void showPlan()}>
								Apply Profile ({pendingNames.length})
							</button>
						)}
						{outdated.length > 0 && (
							<button type="button" className="gm-btn2" disabled={busy} title={`Update to ${cachedRelease()?.tag} (a backup is kept)`} onClick={() => void updateDll(outdated)}>
								Update Module
							</button>
						)}
						{inst.family === 'gbe' && (
							<button type="button" className="gm-btn2" disabled={busy} aria-expanded={avatarOpen} onClick={() => setAvatarOpen((o) => !o)}>
								Avatar
							</button>
						)}
						<button type="button" className="gm-btn2" onClick={() => openEmulatorEditor(appid, inst.dir, inst.family)}>
							Open In A Window
						</button>
					</div>
					<Collapse open={!!preview}>
						<div className="gpe-emu-preview">
							{(preview ?? []).map((p) => (
								<div key={p.rel}>
									{installs.length > 1 && <Muted>in {p.rel === '.' ? 'the game folder' : p.rel}</Muted>}
									{p.changes.map((c, k) => (
										<div key={k} className="gpe-emu-change">
											<span className="gpe-emu-cfile">{c.name}</span>
											<span className="gpe-emu-ckey">{c.label}</span>
											<span className="gpe-emu-cold">{c.old ?? '(not set)'}</span>
											<span className="gpe-emu-arrow">→</span>
											<span className="gpe-emu-cnew">{c.new}</span>
										</div>
									))}
								</div>
							))}
							<div className="gpe-emu-bar">
								<Btn variant="primary" disabled={busy} onClick={() => void apply()}>
									Apply {preview?.reduce((n, p) => n + p.changes.length, 0)}
								</Btn>
								<Btn onClick={() => setPreview(null)}>Cancel</Btn>
								<Muted style={{ flex: 1 }}>Each file is copied to .gpe-bak first.</Muted>
							</div>
						</div>
					</Collapse>
					<Collapse open={avatarOpen && inst.family === 'gbe'}>
						<div className="gpe-emu-avatar">
							<span className="gpe-emu-bigthumb">
								{pic?.exists && pic.b64 ? <img src={`data:${pic.mime};base64,${pic.b64}`} alt="" onLoad={(e) => setPicDims(`${e.currentTarget.naturalWidth} x ${e.currentTarget.naturalHeight}`)} /> : <Icon name="user" size={22} />}
							</span>
							<div className="gpe-emu-avinfo">
								<div style={{ fontWeight: 600 }}>{pic?.exists ? (pic.source === 'steam' ? 'Your Steam picture' : 'Your own picture') : 'No avatar yet'}</div>
								<div className="gpe-emu-avsub">{pic?.exists ? `${pic.name}${picDims ? ' · ' + picDims : ''}` : 'The emulator shows its default picture.'}</div>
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
							<Btn disabled={busy || !pic?.exists} onClick={() => void dropAvatar()}>
								Remove
							</Btn>
						</div>
					</Collapse>
					{editorEver && (
						<Collapse open={editing}>
							<div className="gpe-emu-editor">
								<EmulatorEditor appid={appid} dir={inst.dir} family={inst.family} layout="inline" onSaved={refreshBackups} />
								{!!realId && <ForgetUnlocks appid={appid} real={realId} />}
							</div>
						</Collapse>
					)}
				</div>
				<div className="gm-card">
					<h3>Setup</h3>
					{issues.length > 0 && (
						<div className="gpe-emu-issues">
							{issues.map((i, k) => (
								<div key={k} className={`gpe-emu-issue ${i.sev}`}>
									<IssueIcon sev={i.sev} />
									<span>
										{i.text}
										{installs.length > 1 && !i.folders.includes(folderName(inst)) && ` (in ${i.folders.join(', ')})`}
									</span>
									{i.fix && !setup && (
										<Btn className="gpe-emu-fix" disabled={busy} onClick={() => void fix(i.fix!.changes)} title="The lines are backed up first; Undo puts them back">
											{i.fix.label}
										</Btn>
									)}
								</div>
							))}
						</div>
					)}
					{!!realId &&
						installs
							.filter((i) => i.family === 'gbe' && i.settings && i.live !== false && !i.shadowed)
							.map((i) => <ListNotice key={i.settings} appid={appid} real={realId} install={i} refreshKey={inst} onMsg={setMsg} onDone={after} />)}
					<StubCard inst={installs.find((i) => i.stub) ?? inst} onMsg={setMsg} onDone={after} />
					{setup && <SnapshotLines appid={appid} installs={installs} refreshKey={inst} onMsg={setMsg} onDone={after} />}
					{inst.live !== false && !!realId && <SaveStatusLine real={realId} shortcut={appid} family={inst.family} rel={inst.rel} refreshKey={inst} />}
					<SetupPanel
						appid={appid}
						installs={installs}
						plans={plans}
						realId={realId}
						onMsg={setMsg}
						onDone={async () => {
							setPreview(null);
							await after();
							refreshPageAchievements();
						}}
						busy={busy}
						setBusy={setBusy}
					/>
					<div className="gm-btns">
						{setup && <SnapshotUpdateButton appid={appid} installs={installs} refreshKey={inst} onMsg={setMsg} onDone={after} />}
						{lacksList && realId && <InjectControls appid={appid} resolved={realId} install={inst} compact onMsg={setMsg} onDone={() => void after().then(refreshPageAchievements)} />}
						{inst.family === 'gbe' && !!realId && !setup && <StatsControl appid={appid} realId={realId} inst={inst} onMsg={setMsg} onDone={() => void after()} />}
					</div>
					{lacksList && !realId && <p className="gm-mut">Match this game to its Steam page (Game tab) to add its achievements.</p>}
					{msg && <p className="gm-mut">{msg}</p>}
				</div>
				<div className="gm-card">
					<h3>Safety</h3>
					<div className="gm-ln">
						<span className="gm-lbl">Copy of the files</span>
						<b>{backups.length ? `${backups.length} kept` : 'None yet'}</b>
						<button type="button" className="gm-btn2 sm" disabled={busy || backups.length === 0} title={backups.length ? `Restore ${backups.map((b) => b.name).join(', ')}` : 'No backups yet'} onClick={() => void undo()}>
							Undo
						</button>
					</div>
					<div className="gm-ln">
						<span className="gm-lbl">Game folder</span>
						<b title={inst.dir}>{folderShort}</b>
						<button type="button" className="gm-btn2 sm" disabled={busy} onClick={() => void rescan()}>
							Scan Again
						</button>
					</div>
					<div className="gm-btns">
						<button type="button" className="gm-btn2" onClick={() => openFolder(inst.dir)}>
							Open Folder
						</button>
						<button type="button" className="gm-btn2" disabled={busy || installs.every((i) => i.files.length === 0)} title="Remove comments and blank lines (backup kept)" onClick={() => void tidy()}>
							Tidy Files
						</button>
						<button type="button" className="gm-btn2" disabled={busy || !canReplaceDll} title={canReplaceDll ? `Reinstall ${cachedRelease()?.tag} even if it’s current (backup kept)` : 'The module cannot be put back for this install'} onClick={() => void updateDll(replaceable)}>
							Put The Module Back
						</button>
						<button type="button" className="gm-btn2" title="Backup folders, automation, your name, API keys" onClick={openSetupWindow}>
							Setup Window
						</button>
					</div>
				</div>
			</div>
		);
	}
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
				const built = !!stale; // the build date only matters when a newer release exists (it is in the ⓘ otherwise)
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
								<span title={`The newest release is ${cachedRelease()?.tag}, from ${dateOf(cachedRelease()?.published ?? 0)}${stale !== inst ? `. The older copy is in ${folderName(stale!)}` : ''}`}>
									{dateOf(stale!.dll!.built!)}
									<span className="gpe-emu-old">update</span>
								</span>
							</Value>
						)}
					</div>
				);
			})()}
			{installs.length > 1 && <OtherFolders appid={appid} installs={installs} />}
			{issues.length > 0 && (
				<div className="gpe-emu-issues">
					{issues.map((i, k) => (
						<div key={k} className={`gpe-emu-issue ${i.sev}`}>
							<IssueIcon sev={i.sev} />
							<span>
								{i.text}
								{installs.length > 1 && !i.folders.includes(folderName(inst)) && ` (in ${i.folders.join(', ')})`}
							</span>
							{i.fix && !setup && (
								<Btn className="gpe-emu-fix" disabled={busy} onClick={() => void fix(i.fix!.changes)} title="The lines are backed up first; Undo puts them back">
									{i.fix.label}
								</Btn>
							)}
						</div>
					))}
				</div>
			)}
			{!!realId &&
				installs
					.filter((i) => i.family === 'gbe' && i.settings && i.live !== false && !i.shadowed)
					.map((i) => <ListNotice key={i.settings} appid={appid} real={realId} install={i} refreshKey={inst} onMsg={setMsg} onDone={after} />)}
			<StubCard inst={installs.find((i) => i.stub) ?? inst} onMsg={setMsg} onDone={after} />
			{setup && <SnapshotLines appid={appid} installs={installs} refreshKey={inst} onMsg={setMsg} onDone={after} />}
			{inst.live !== false && !!realId && <SaveStatusLine real={realId} shortcut={appid} family={inst.family} rel={inst.rel} refreshKey={inst} />}
			{/* every emulator: the one status notice (it renders nothing when no step waits) */}
			<SetupPanel
				appid={appid}
				installs={installs}
				plans={plans}
				realId={realId}
				onMsg={setMsg}
				onDone={async () => {
					setPreview(null); // what it listed may have just been written
					await after();
					refreshPageAchievements();
				}}
				busy={busy}
				setBusy={setBusy}
			/>
			<Collapse open={!!preview}>
				<div className="gpe-emu-preview">
					{(preview ?? []).map((p) => (
						<div key={p.rel}>
							{installs.length > 1 && <Muted>in {p.rel === '.' ? 'the game folder' : p.rel}</Muted>}
							{p.changes.map((c, k) => (
								<div key={k} className="gpe-emu-change">
									<span className="gpe-emu-cfile">{c.name}</span>
									<span className="gpe-emu-ckey">{c.label}</span>
									<span className="gpe-emu-cold">{c.old ?? '(not set)'}</span>
									<span className="gpe-emu-arrow">→</span>
									<span className="gpe-emu-cnew">{c.new}</span>
								</div>
							))}
						</div>
					))}
					<div className="gpe-emu-bar">
						<Btn variant="primary" disabled={busy} onClick={() => void apply()}>
							Apply {preview?.reduce((n, p) => n + p.changes.length, 0)}
						</Btn>
						<Btn onClick={() => setPreview(null)}>Cancel</Btn>
						<Muted style={{ flex: 1 }}>Each file is copied to .gpe-bak first.</Muted>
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
				{outdated.length > 0 && (
					<Btn disabled={busy} onClick={() => void updateDll(outdated)} title={`Update to ${cachedRelease()?.tag} (a backup is kept)`}>
						Update DLL
					</Btn>
				)}
				{setup && <SnapshotUpdateButton appid={appid} installs={installs} refreshKey={inst} onMsg={setMsg} onDone={after} />}
				{lacksList && realId && <InjectControls appid={appid} resolved={realId} install={inst} compact onMsg={setMsg} onDone={() => void after().then(refreshPageAchievements)} />}
				{inst.family === 'gbe' && !!realId && !setup && <StatsControl appid={appid} realId={realId} inst={inst} onMsg={setMsg} onDone={() => void after()} />}
				<span className="gpe-emu-spacer" />
				{/* the icon rail keeps the same six slots on every card: what an emulator can't do stays in place, disabled */}
				{inst.family !== 'gbe' && (
					<Btn className="gpe-emu-ib" disabled aria-label="Avatar" title={`${SHORT_NAMES[inst.family]} has no avatar setting (steam_settings installs have)`}>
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
								? 'Re-inject is for steam_settings installs'
								: inst.dll?.loader
									? 'This install starts through a loader; its DLL is not replaced'
									: 'The emulator release is not downloaded yet (Settings > Modules & backup)'
					}
					onClick={() => void updateDll(replaceable)}
				>
					<Icon name="reinject" />
				</Btn>
				<Btn className="gpe-emu-ib" disabled={busy || installs.every((i) => i.files.length === 0)} aria-label="Tidy files" onClick={() => void tidy()} title="Remove comments and blank lines (backup kept)">
					<Icon name="eraser" />
				</Btn>
				<Btn className="gpe-emu-ib" disabled={busy || backups.length === 0} aria-label="Undo" onClick={() => void undo()} title={backups.length ? `Undo: restore ${backups.map((b) => b.name).join(', ')}` : 'Undo: no backups yet'}>
					<Icon name="undo" />
					{backups.length > 0 && <span className="gpe-emu-ibadge">{backups.length}</span>}
				</Btn>
				<Btn className="gpe-emu-ib" aria-label="User Config Panel" title="Backup folders, automation, your name, API keys" onClick={openSetupWindow}>
						<Icon name="sliders" />
					</Btn>
					<Btn className="gpe-emu-ib" aria-label="Open Folder" title="Open the folder" onClick={() => openFolder(inst.dir)}>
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
			
			{lacksList && !realId && <Muted style={{ marginTop: 8 }}>Match this game to its Steam page (Page Settings → Game match) to add its achievements.</Muted>}
			{editorEver && (
				<Collapse open={editing}>
					<div className="gpe-emu-editor">
						<EmulatorEditor appid={appid} dir={inst.dir} family={inst.family} layout="inline" onSaved={refreshBackups} />
						{!!realId && <ForgetUnlocks appid={appid} real={realId} />}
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

/** The other copies of this emulator: one slim line; opened, it lists their folders. */
function OtherFolders({ appid, installs }: { appid: number; installs: Install[] }) {
	const [open, setOpen] = useState(false);
	const others = installs.slice(1);
	return (
		<div className="gpe-emu-shadow">
			<button type="button" className="gpe-emu-also" aria-expanded={open} onClick={() => setOpen((o) => !o)} title={others.map((i) => i.dir).join('\n')}>
				<Icon name="chevron" size={14} />
				<span>
					Also In {others.length} other folder{others.length === 1 ? '' : 's'}
				</span>
				<span className="gpe-emu-also-note">changes here go to every folder</span>
			</button>
			<Collapse open={open}>
				<div className="gpe-emu-shadow-body">
					{others.map((i) => {
						const diffs = differences(i);
						return (
							<div key={i.dir} className="gpe-emu-shadow-actions" style={{ alignItems: 'center' }}>
								<span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
									<code>{folderName(i)}</code>
									{diffs.length > 0 && ` · differs from your profile: ${diffs.join(', ')}`}
								</span>
								<Btn onClick={() => openEmulatorEditor(appid, i.dir, i.family)} aria-label="All settings of this copy" title="All settings as this copy has them. Save writes every folder.">
									<Icon name="external" />
								</Btn>
								<Btn onClick={() => openFolder(i.dir)} aria-label="Open Folder" title="Open the folder">
									<Icon name="folder" />
								</Btn>
							</div>
						);
					})}
				</div>
			</Collapse>
		</div>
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
						<Btn disabled={busy} onClick={() => openFolder(inst.dir)} aria-label="Open Folder" title="Open the folder">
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

/** `inMenu`: the cards inside the page menu's Emulator tab. Otherwise the widget on the page, which steps aside while the menu is open. */
export function EmulatorSection({ appid, inMenu = false }: { appid: number; inMenu?: boolean }) {
	const [, bump] = useState(0);
	useEffect(() => onEmulatorData(() => bump((n) => n + 1)), []);
	useEffect(() => {
		void scanGame(appid);
	}, [appid]);
	const [menuOpen, setOpen] = useState(isPageSettingsOpen());
	useEffect(() => subscribePageSettings(() => setOpen(isPageSettingsOpen())), []);
	const open = inMenu || menuOpen;
	// "Display Emulator Widget" changed in the page settings
	useEffect(() => {
		const on = () => bump((n) => n + 1);
		window.addEventListener('gpe-emu-show', on);
		return () => window.removeEventListener('gpe-emu-show', on);
	}, []);
	// undefined until Steam has answered: the primary copy must not change under a card that is already acting
	const [exeDir, setExeDir] = useState<string | null | undefined>(undefined);
	useEffect(() => {
		let dead = false;
		setExeDir(undefined);
		void shortcutExeDir(appid).then((d) => !dead && setExeDir(d));
		return () => {
			dead = true;
		};
	}, [appid]);
	const row = getRow(appid);
	// installs the live DLL never reads fold away; the rest become one card per emulator kind
	const groups = useMemo(() => (exeDir === undefined ? [] : groupInstalls((row?.installs ?? []).filter((i) => !i.shadowed), exeDir)), [row, exeDir]);
	if (!row) return null;
	if (!inMenu && menuOpen) return null; // the menu shows the same cards
	// no emulator in the folder: the card that says why (only while the page settings are open; nothing is looked up before)
	if (!row.installs.length) {
		if (!open || !row.dir) return null;
		if (inMenu)
			return (
				<>
					<div className="gpe-emu-wrap">
						<EmptyEmulator appid={appid} dir={row.dir} />
					</div>
					<LaunchFix appid={appid} />
				</>
			);
		return (
			<Collapse open={open}>
				<Section title="Steam Emulator">
					<div className="gpe-emu-wrap">
						<EmptyEmulator appid={appid} dir={row.dir} />
					</div>
				</Section>
			</Collapse>
		);
	}
	const shadowed = row.installs.filter((i) => i.shadowed);
	const shown = open || emuAlwaysShown(appid);
	const cards = (
		<div className="gpe-emu-wrap">
			{groups.map((g) => (
				<InstallCard key={g[0].dir + g[0].family} appid={appid} installs={g} inMenu={inMenu} />
			))}
			{shadowed.map((inst) => (
				<ShadowedInstall key={inst.dir + inst.family} appid={appid} inst={inst} />
			))}
		</div>
	);
	if (inMenu)
		return (
			<>
				{cards}
				<LaunchFix appid={appid} />
			</>
		);
	return (
		<Collapse open={shown}>
			<Section title="Steam Emulator">
				<div className="gpe-emu-wrap">
					{groups.map((g) => (
						<InstallCard key={g[0].dir + g[0].family} appid={appid} installs={g} />
					))}
					{shadowed.map((inst) => (
						<ShadowedInstall key={inst.dir + inst.family} appid={appid} inst={inst} />
					))}
				</div>
			</Section>
		</Collapse>
	);
}
