import { useEffect, useMemo, useState } from 'react';
import { usePrefTick } from './prefBus';
import { applyChanges, cachedRelease, checkRelease, dateOf, downloadRelease, FAMILY_NAMES, isOlderBuild, getRows, isScanning, LANGUAGES, lastScan, myAccountName, onEmulatorData, planFor, replaceDll, rowDifferences, scanGame, scanLibrary, steamLanguage, type Family, type PlanItem, type Row } from './emulators';
import { FolderField } from './backupFolder';
import { changeSnapshotFolder } from './emulatorSnapshot';
import { EMU_PROFILE_DEFAULT, getEmuAuto, getEmuAutoFields, getEmuRoot, setEmuAutoField, type EmuField,
	getEmuAutoSetup,
	getEmuSnapshots, getEmuProfile, getEmuShowDefault, setEmuAuto,
	setEmuAutoSetup,
	setEmuSnapshots, setEmuShowDefault, setEmuProfile, type EmuProfile } from './prefs';
import { Btn, Muted, Segmented, Select, Switch, TextInput } from './ui';
import { SectionTitle, SettingRow } from './settings';
import { openInBrowser } from './openLink';
import { AchievementCheck, blockersOf } from './emulatorHealth';

/**
 * Settings -> Emulators: one profile (name, SteamID, language, overlay, offline, achievement popups, save folder) and an overview of
 * every non-Steam game that carries an emulator, with a preview of everything "Fix all" would change before it writes a line.
 */

const KEEP_ON_OFF = [
	{ data: 'keep' as const, label: 'Keep' },
	{ data: 'on' as const, label: 'On' },
	{ data: 'off' as const, label: 'Off' },
];

/** "Always replace" for one profile item: it is put right on every visit even while "Apply Automatically" is off (on, and locked, while that is on). */
function Always({ field, fields, all, onChange }: { field: EmuField; fields: EmuField[]; all: boolean; onChange: (f: EmuField, on: boolean) => void }) {
	return (
		<label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12, opacity: all ? 0.55 : 0.85, marginLeft: 6 }} title={all ? 'Everything is replaced automatically (Apply Automatically is on)' : 'Fixes this on every visit, even with Apply Automatically off'}>
			<Switch label="Always replace" checked={all || fields.includes(field)} disabled={all} onChange={(v) => onChange(field, v)} />
			<span>Always replace</span>
		</label>
	);
}

export function Profile() {
	const [p, setP] = useState<EmuProfile>(getEmuProfile());
	const [auto, setAuto] = useState(getEmuAuto());
	const [autoSetup, setAutoSetup] = useState(getEmuAutoSetup());
	const [snaps, setSnaps] = useState(getEmuSnapshots());
	const [fields, setFields] = useState(getEmuAutoFields());
	const [snapRoot, setSnapRoot] = useState(getEmuRoot());
	const [snapNote, setSnapNote] = useState('');
	const tick = usePrefTick();
	useEffect((): void => {
		setAuto(getEmuAuto());
		setAutoSetup(getEmuAutoSetup());
		setSnaps(getEmuSnapshots());
		setFields(getEmuAutoFields());
		setSnapRoot(getEmuRoot());
		setP(getEmuProfile());
	}, [tick]);
	const [showWidget, setShowWidget] = useState(getEmuShowDefault());
	const always = (f: EmuField) => (
		<Always
			field={f}
			fields={fields}
			all={auto}
			onChange={(k, on) => {
				setEmuAutoField(k, on);
				setFields(getEmuAutoFields());
			}}
		/>
	);
	const set = (patch: Partial<EmuProfile>) => {
		const next = { ...p, ...patch };
		setP(next);
		setEmuProfile(next);
	};
	return (
		<>
			<SectionTitle hint="What every emulator should be set to. “Keep” leaves a setting exactly as the game has it. Nothing is written until you apply it.">Profile</SectionTitle>
			<SettingRow label="Player Name" description="The name games show for you. Empty keeps each game’s own.">
				<div style={{ width: 220 }}>
					<TextInput value={p.username} onChange={(e) => set({ username: e.target.value })} onClear={() => set({ username: '' })} placeholder="Name" />
				</div>
				<Btn onClick={() => set({ username: myAccountName() || p.username })} title="Your Steam account name">
					Use My Steam Name
				</Btn>
				{always('username')}
			</SettingRow>
			<SettingRow label="Steam ID" description="Keep each game’s ID, use your own, or type one. Your own ID makes friends and avatars work, but the game then sees your real ID.">
				<Segmented<EmuProfile['steamidMode']>
					label="Steam ID"
					options={[
						{ data: 'keep', label: 'Keep' },
						{ data: 'mine', label: 'Mine' },
						{ data: 'custom', label: 'Custom' },
					]}
					value={p.steamidMode}
					onChange={(v) => set({ steamidMode: v })}
				/>
				{p.steamidMode === 'custom' && (
					<div style={{ width: 190 }}>
						<TextInput value={p.steamidCustom} onChange={(e) => set({ steamidCustom: e.target.value })} placeholder="17-digit SteamID64" />
					</div>
				)}
				{always('steamid')}
			</SettingRow>
			<SettingRow label="Language" description={`Keep each game’s, follow Steam’s own (${steamLanguage()}), or pick one.`}>
				<div style={{ width: 220 }}>
					<Select<string>
						label="Language"
						options={[{ data: 'keep', label: 'Keep each game’s' }, { data: 'steam', label: `Steam’s language (${steamLanguage()})` }, ...LANGUAGES]}
						value={p.language}
						onChange={(v) => set({ language: v })}
					/>
				</div>
				{always('language')}
			</SettingRow>
			<SettingRow label="In-game Overlay" description="The emulator’s Shift+Tab overlay.">
				<Segmented label="Overlay" options={KEEP_ON_OFF} value={p.overlay} onChange={(v) => set({ overlay: v })} />
				{always('overlay')}
			</SettingRow>
			<SettingRow label="Offline Mode" description="Turns the emulator’s online functions off.">
				<Segmented label="Offline" options={KEEP_ON_OFF} value={p.offline} onChange={(v) => set({ offline: v })} />
				{always('offline')}
			</SettingRow>
			<SettingRow label="Emulator Achievement Popups" description="The popup some emulators draw in the game. Turn it off to get only this plugin’s toast, not two per unlock. Steam games are never affected.">
				<Segmented label="Achievement popups" options={KEEP_ON_OFF} value={p.popups} onChange={(v) => set({ popups: v })} />
				{always('popups')}
			</SettingRow>
			<SettingRow label="Account Avatar" description="The picture steam_settings games show for you. Keep each game’s, use your Steam picture, or a PNG / JPEG file (up to 2 MB).">
				<Segmented<EmuProfile['avatarMode']>
					label="Account avatar"
					options={[
						{ data: 'keep', label: 'Keep' },
						{ data: 'steam', label: 'My Steam picture' },
						{ data: 'file', label: 'A file' },
					]}
					value={p.avatarMode}
					onChange={(v) => set({ avatarMode: v })}
				/>
				{p.avatarMode === 'file' && (
					<div style={{ width: 260 }}>
						<TextInput value={p.avatarFile} onChange={(e) => set({ avatarFile: e.target.value })} onClear={() => set({ avatarFile: '' })} placeholder="C:\Pictures\me.png" />
					</div>
				)}
				{always('avatar')}
			</SettingRow>
			<SettingRow label="Save Folder Name" description="The folder under %AppData% that holds saves and achievements. One name for every game keeps them together; empty keeps each game’s own.">
				<div style={{ width: 220 }}>
					<TextInput value={p.saves} onChange={(e) => set({ saves: e.target.value })} onClear={() => set({ saves: '' })} placeholder="e.g. GSE Saves" />
				</div>
				{always('saves')}
			</SettingRow>
			<SettingRow label="Apply Automatically" description="Brings a game’s emulator files in line with this profile when its page opens or it gets linked (backups first). Off by default; items set to “Always replace” are fixed anyway.">
				<Switch
					label="Apply automatically"
					checked={auto}
					onChange={(v) => {
						setEmuAuto(v);
						setAuto(v);
					}}
				/>
			</SettingRow>
			<SettingRow label="Keep a Snapshot of steam_settings" description="Keeps a copy of each game’s steam_settings in this plugin’s folder. If a game update removes or changes those files, the widget says so and restores them on your click.">
				<Switch
					label="Keep a snapshot of steam_settings"
					checked={snaps}
					onChange={(v) => {
						setEmuSnapshots(v);
						setSnaps(v);
					}}
				/>
			</SettingRow>
			<SettingRow label="Emulator File Copies Folder" description="Where the steam_settings copies are kept. Empty: the plugin’s own folder. A folder on another drive survives a Steam reinstall; existing copies are copied over when you change it.">
				<FolderField
					value={snapRoot}
					title="Folder for the emulator file copies"
					placeholder="Default folder"
					onCommit={(v) => {
						void changeSnapshotFolder(v).then((t) => {
							setSnapRoot(v);
							setSnapNote(t);
						});
					}}
				/>
			</SettingRow>
			{snapNote && <Muted style={{ margin: '0 4px 6px' }}>{snapNote}</Muted>}
			<SettingRow label="Set Up Automatically" description="Does a game’s waiting Set up steps when its Emulator widget shows (save path, achievement list, stats, your profile, old unlocks). Each step is backed up and Undo reverses it; the DLL update is never automatic.">
				<Switch
					label="Set up automatically"
					checked={autoSetup}
					onChange={(v) => {
						setEmuAutoSetup(v);
						setAutoSetup(v);
					}}
				/>
			</SettingRow>
			<SettingRow label="Display Emulator Widget" description="Shows the Emulator widget on every game page with an emulator. Off by default: it then opens only with the page settings, and each game can override this.">
				<Switch
					label="Display emulator widget"
					checked={showWidget}
					onChange={(v) => {
						setEmuShowDefault(v);
						setShowWidget(v);
						window.dispatchEvent(new Event('gpe-emu-show'));
					}}
				/>
			</SettingRow>
			<div style={{ margin: '4px 4px 0' }}>
				<Btn variant="ghost" onClick={() => set({ ...EMU_PROFILE_DEFAULT })}>
					Reset profile
				</Btn>
			</div>
		</>
	);
}

type Filter = 'all' | 'diff' | 'issues' | 'blocked';

/** Which gbe_fork release is newest, and how many installed gbe_fork DLLs were built clearly before it. */
/** `embedded`: the settings window's "Emulator updates" card (its own row markup, no heading). */
export function Releases({ embedded }: { embedded?: boolean } = {}) {
	const [rel, setRel] = useState(cachedRelease());
	const [busy, setBusy] = useState(false);
	const [err, setErr] = useState('');
	const [note, setNote] = useState('');
	const [, tick] = useState(0);
	useEffect(() => onEmulatorData(() => tick((n) => n + 1)), []);
	const check = async () => {
		setBusy(true);
		setErr('');
		const r = await checkRelease();
		if (r.ok) setRel(cachedRelease());
		else setErr(r.error ?? 'Could not reach GitHub.');
		setBusy(false);
	};
	useEffect(() => {
		// once every 12 hours at most, when the tab opens
		if (!rel || Date.now() / 1000 - (rel.checked ?? 0) > 12 * 3600) void check();
	}, []); // eslint-disable-line react-hooks/exhaustive-deps
	const installs = getRows().flatMap((r) => r.installs.filter((i) => i.family === 'gbe' && i.dll?.built));
	const older = installs.filter((i) => isOlderBuild(i, rel)).length;
	const scanned = lastScan() > 0;
	const summary = !rel
		? err || 'Not checked yet.'
		: `Newest: ${rel.name && rel.name !== rel.tag ? `${rel.name} (${rel.tag})` : rel.tag}${rel.published ? `, published ${dateOf(rel.published)}` : ''}. ${
				installs.length && scanned
					? older
						? `${older} of ${installs.length} steam_settings installs in your library carry a DLL built more than two weeks before it.`
						: `All ${installs.length} steam_settings installs in your library are as new as that release.`
					: 'Scan your library (below) to compare your installs.'
			}${err ? ` (${err})` : ''}`;
	const download = async () => {
		setBusy(true);
		setErr('');
		setNote('');
		const r = await downloadRelease();
		setBusy(false);
		if (r.ok) {
			setRel(cachedRelease());
			setNote(`Saved in the plugin folder (${cachedRelease()?.tag ?? 'latest release'}).`);
		} else setErr(r.error ?? 'Download failed.');
	};
	const outdated = getRows().flatMap((r) => r.installs.filter((i) => !!i.dll && isOlderBuild(i, rel)));
	const updateAll = async () => {
		const tag = rel?.tag;
		if (!tag || !rel?.downloaded) return;
		setBusy(true);
		setErr('');
		setNote('');
		let done = 0;
		let problem = '';
		for (const row of getRows()) {
			let touched = false;
			for (const inst of row.installs) {
				if (!inst.dll || !isOlderBuild(inst, rel)) continue;
				const r = await replaceDll(inst.dll.path, tag);
				if (r.ok) {
					done++;
					touched = true;
				} else problem = `${row.name}: ${r.error ?? 'could not replace the DLL'}`;
			}
			if (touched) await scanGame(row.appid);
		}
		setBusy(false);
		if (done) setNote(`Replaced ${done} DLL${done === 1 ? '' : 's'}. Each original is kept as .gpe-bak; Undo on the game restores it.`);
		if (problem) setErr(problem);
	};
	if (embedded) {
		const gb = (label: string, run: (e: React.MouseEvent) => void, opts: { off?: boolean; pri?: boolean; gh?: boolean; tip?: string } = {}) => (
			<button type="button" className={`gs-btn sm ${opts.pri ? 'pri' : ''} ${opts.gh ? 'gh' : ''}`} disabled={opts.off} data-tip={opts.tip} onClick={run}>
				{label}
			</button>
		);
		const row = (label: string, sub: string, ctl: React.ReactNode) => (
			<div className="gs-row">
				<div className="gs-lab">
					<div className="gs-lab-l">
						<i className="gs-dot" aria-hidden="true" />
						<span className="t">{label}</span>
					</div>
					<span className="gs-sub">{sub}</span>
				</div>
				<div className="gs-ctl">{ctl}</div>
			</div>
		);
		const relText = !rel ? err || 'Not checked yet' : `${rel.name && rel.name !== rel.tag ? rel.name : rel.tag}${rel.published ? ` · published ${dateOf(rel.published)}` : ''}${rel.downloaded ? ' · downloaded' : ''}`;
		const instText = !scanned || !installs.length ? 'Scan your games (Games with an emulator, above) to compare' : older ? `${older} of ${installs.length} steam_settings installs are older than it` : `All ${installs.length} steam_settings installs are as new as it`;
		return (
			<>
				{row(
					'Newest emulator release',
					relText,
					<>
						{gb('Release page', (e) => rel?.url && openInBrowser(e, rel.url), { off: !rel?.url, gh: true })}
						{gb(busy ? 'Working…' : 'Check now', () => void check(), { off: busy })}
						{gb(rel?.downloaded ? 'Download again' : 'Download', () => void download(), { off: busy || !rel, tip: 'Into the plugin folder; nothing in your games changes' })}
					</>,
				)}
				{row(
					'Your installs',
					note || err || instText,
					gb(`Update outdated (${outdated.length})`, () => void updateAll(), { off: busy || !rel?.downloaded || outdated.length === 0, pri: outdated.length > 0 && !!rel?.downloaded, tip: rel?.downloaded ? 'Each original DLL is kept as .gpe-bak' : 'Download the release first' }),
				)}
			</>
		);
	}
	return (
		<>
			<SectionTitle>Emulator Updates</SectionTitle>
			<SettingRow label="Emulator releases" description={note ? `${summary} ${note}` : summary}>
				<Btn disabled={busy} onClick={() => void check()}>
					{busy ? 'Checking…' : 'Check Now'}
				</Btn>
				<Btn
					disabled={busy || !rel}
					onClick={() => void download()}
					title="Download the newest release"
				>
					{rel?.downloaded ? 'Download Again' : 'Download Latest'}
				</Btn>
				<Btn
					disabled={busy || !rel?.downloaded || outdated.length === 0}
					onClick={() => void updateAll()}
					title="Update every outdated DLL (backups kept)"
				>
					{`Update Outdated (${outdated.length})`}
				</Btn>
				<Btn disabled={!rel} onClick={(e: React.MouseEvent) => rel?.url && openInBrowser(e, rel.url)}>
					Open Release Page
				</Btn>
			</SettingRow>
		</>
	);
}

export function Overview() {
	const [, bump] = useState(0);
	const [progress, setProgress] = useState('');
	const [query, setQuery] = useState('');
	const [family, setFamily] = useState<'all' | Family>('all');
	const [filter, setFilter] = useState<Filter>('all');
	const [plans, setPlans] = useState<Array<{ row: Row; items: PlanItem[] }> | null>(null);
	const [busy, setBusy] = useState('');
	const [done, setDone] = useState('');
	useEffect(() => onEmulatorData(() => bump((n) => n + 1)), []);
	useEffect(() => {
		if (!lastScan() && !isScanning()) void scan(); // a single visited game page also leaves a row behind: only a full scan counts
	}, []);

	const scan = async () => {
		setProgress('Scanning…');
		await scanLibrary((d, t) => setProgress(`Scanned ${d} of ${t} games…`));
		setProgress('');
	};

	const rows = getRows().filter((r) => r.installs.length);
	const profile = getEmuProfile();
	const view = rows
		.filter((r) => (query ? r.name.toLowerCase().includes(query.toLowerCase()) : true))
		.filter((r) => (family === 'all' ? true : r.installs.some((i) => i.family === family)))
		.filter((r) => (filter === 'diff' ? rowDifferences(r, profile) > 0 : filter === 'issues' ? r.installs.some((i) => i.issues.some((x) => x.sev !== 'info')) : filter === 'blocked' ? blockersOf(r).length > 0 : true))
		.sort((a, b) => a.name.localeCompare(b.name));
	const needFix = rows.filter((r) => rowDifferences(r, profile) > 0);
	const withIssues = rows.filter((r) => r.installs.some((i) => i.issues.some((x) => x.sev !== 'info')));

	const preview = async () => {
		const out: Array<{ row: Row; items: PlanItem[] }> = [];
		for (let i = 0; i < needFix.length; i++) {
			setBusy(`Checking ${i + 1} of ${needFix.length}…`);
			const items = (await planFor(needFix[i].dir, undefined, profile)).filter((p) => p.changes.length);
			if (items.length) out.push({ row: needFix[i], items });
		}
		setBusy('');
		setDone(out.length ? '' : 'Everything already matches your profile.');
		setPlans(out);
	};
	const applyAll = async () => {
		if (!plans) return;
		let files = 0;
		let failed = 0;
		for (let i = 0; i < plans.length; i++) {
			setBusy(`Writing ${i + 1} of ${plans.length}…`);
			const res = await applyChanges(plans[i].items.flatMap((p) => p.changes));
			files += res.written.length;
			failed += res.failed.length;
			await scanGame(plans[i].row.appid);
		}
		setBusy('');
		setPlans(null);
		setDone(`Updated ${files} file${files === 1 ? '' : 's'} in ${plans.length} game${plans.length === 1 ? '' : 's'}${failed ? `, ${failed} could not be written` : ''}. Every original is kept as a .gpe-bak.`);
	};
	const fixOne = async (row: Row) => {
		setBusy(`Updating ${row.name}…`);
		const items = (await planFor(row.dir, undefined, profile)).filter((p) => p.changes.length);
		const res = await applyChanges(items.flatMap((p) => p.changes));
		await scanGame(row.appid);
		setBusy('');
		setDone(res.ok ? `${row.name}: ${res.written.length} file${res.written.length === 1 ? '' : 's'} updated.` : `${row.name}: ${res.failed[0]?.error ?? 'could not write'}`);
	};

	const families = useMemo(() => Array.from(new Set(rows.flatMap((r) => r.installs.map((i) => i.family)))), [rows.length]);
	const scanning = isScanning();

	return (
		<>
			<SectionTitle hint="Every non-Steam game whose folder holds an achievement emulator. Scanning only reads; nothing is written until you apply.">Library Overview</SectionTitle>
			<div className="gpe-emu-summary">
				<span>
					<b>{rows.length}</b> games with an emulator
				</span>
				<span className={needFix.length ? 'diff' : 'ok'}>
					<b>{needFix.length}</b> differ from your profile
				</span>
				<span className={withIssues.length ? 'warn' : 'ok'}>
					<b>{withIssues.length}</b> with warnings
				</span>
				<span style={{ flex: 1 }} />
				<Btn onClick={() => void scan()} disabled={scanning}>
					{scanning ? progress || 'Scanning…' : lastScan() ? 'Rescan' : 'Scan Library'}
				</Btn>
				<Btn variant="primary" tone="accent" disabled={!needFix.length || !!busy || scanning} onClick={() => void preview()}>
					Fix All ({needFix.length})
				</Btn>
			</div>
			{(busy || done) && <Muted style={{ margin: '6px 4px' }}>{busy || done}</Muted>}
			{!scanning && <AchievementCheck rows={rows} />}
			{plans && (
				<div className="gpe-emu-card" style={{ margin: '8px 4px' }}>
					<div style={{ fontWeight: 600, marginBottom: 6 }}>
						Preview: {plans.reduce((n, p) => n + p.items.reduce((m, i) => m + i.changes.length, 0), 0)} changes in {plans.length} games
					</div>
					<div className="gpe-emu-previewlist">
						{plans.map((p) => (
							<details key={p.row.appid}>
								<summary>
									{p.row.name} <span style={{ opacity: 0.6 }}>· {p.items.reduce((m, i) => m + i.changes.length, 0)}</span>
								</summary>
								{p.items.flatMap((i) => i.changes).map((c, k) => (
									<div key={k} className="gpe-emu-change">
										<span className="gpe-emu-cfile">{c.name}</span>
										<span className="gpe-emu-ckey">{c.label}</span>
										<span className="gpe-emu-cold">{c.old ?? '(not set)'}</span>
										<span className="gpe-emu-arrow">→</span>
										<span className="gpe-emu-cnew">{c.new}</span>
									</div>
								))}
							</details>
						))}
					</div>
					<div className="gpe-emu-bar">
						<Muted style={{ flex: 1 }}>Each file is copied to .gpe-bak before it is changed; Undo is on every game’s page.</Muted>
						<Btn onClick={() => setPlans(null)}>Cancel</Btn>
						<Btn variant="primary" disabled={!!busy} onClick={() => void applyAll()}>
							Apply to {plans.length} game{plans.length === 1 ? '' : 's'}
						</Btn>
					</div>
				</div>
			)}
			<div className="gpe-emu-filters">
				<div style={{ flex: 1, minWidth: 160 }}>
					<TextInput value={query} onChange={(e) => setQuery(e.target.value)} onClear={() => setQuery('')} placeholder="Search games" />
				</div>
				<div style={{ width: 170 }}>
					<Select<string> label="Emulator" options={[{ data: 'all', label: 'All emulators' }, ...families.map((f) => ({ data: f, label: FAMILY_NAMES[f] }))]} value={family} onChange={(v) => setFamily(v as 'all' | Family)} />
				</div>
				<Segmented<Filter>
					label="Filter"
					options={[
						{ data: 'all', label: 'All' },
						{ data: 'diff', label: 'Differ' },
						{ data: 'issues', label: 'Warnings' },
						{ data: 'blocked', label: 'No unlocks' },
					]}
					value={filter}
					onChange={setFilter}
				/>
			</div>
			<div className="gpe-emu-table">
				<div className="gpe-emu-tr head">
					<span>Game</span>
					<span>Emulator</span>
					<span>Name</span>
					<span>Language</span>
					<span>Overlay</span>
					<span />
				</div>
				{view.slice(0, 300).map((r) => {
					const first = r.installs[0];
					const d = rowDifferences(r, profile);
					const warn = r.installs.flatMap((i) => i.issues).filter((x) => x.sev !== 'info');
					return (
						<div key={r.appid} className="gpe-emu-tr">
							<span className="gpe-emu-game" title={r.dir}>
								{r.name}
								{warn.length > 0 && (
									<span className="gpe-emu-warn" title={warn.map((w) => w.text).join('\n')}>
										!
									</span>
								)}
							</span>
							<span title={r.installs.map((i) => `${FAMILY_NAMES[i.family]} (${i.rel})`).join('\n')}>
								{FAMILY_NAMES[first.family]}
								{r.installs.length > 1 ? ` +${r.installs.length - 1}` : ''}
							</span>
							<span>{first.values.username ?? '—'}</span>
							<span>{first.values.language ?? '—'}</span>
							<span>{first.values.overlay === undefined ? '—' : first.values.overlay ? 'On' : 'Off'}</span>
							<span className="gpe-emu-act">
								{d > 0 ? (
									<Btn disabled={!!busy} onClick={() => void fixOne(r)}>
										Fix ({d})
									</Btn>
								) : (
									<span className="gpe-emu-ok">✓</span>
								)}
							</span>
						</div>
					);
				})}
				{view.length === 0 && <Muted style={{ padding: 10 }}>{scanning ? 'Scanning…' : rows.length ? 'No game matches this filter.' : 'No emulator files found yet. Press Scan Library.'}</Muted>}
				{view.length > 300 && <Muted style={{ padding: 8 }}>Showing the first 300 of {view.length}: narrow the search.</Muted>}
			</div>
		</>
	);
}

/** The settings part of the tab (profile + updates), without the library overview: what the settings search lists. */
export function EmulatorSettings() {
	return (
		<div>
			<Profile />
			<Releases />
		</div>
	);
}

export function EmulatorsTab() {
	return (
		<div>
			<Profile />
			<Releases />
			<Overview />
		</div>
	);
}
