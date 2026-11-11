import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { applyChanges, differences, getRows, isScanning, LANGUAGES, lastScan, myAccountName, onEmulatorData, planFor, scanGame, scanLibrary, steamLanguage, type PlanItem, type Row } from './emulators';
import { AchievementCheck } from './emulatorHealth';
import { notifyPrefChanged, usePrefTick } from './prefBus';
import { EMU_PROFILE_DEFAULT, getEmuAuto, getEmuAutoFields, getEmuProfile, setEmuAutoField, setEmuProfile, type EmuField, type EmuProfile } from './prefs';
import { ActBtn, InfoDot, Inp, Sel, Seg, useUi, type Ui } from './settingsKit';
import type { Opt } from './settingsModel';

/**
 * The emulator profile window: opens over the settings window (Emulators page > "Edit profile…", "Games that differ", "Review and fix").
 * Three columns, like the approved mock-up: the groups, the settings of one group, and what a game will get. The settings are the real profile
 * (prefs.ts EmuProfile: name, Steam ID, avatar, language, overlay, offline, popups, save folder), each with its "Always replace" lock.
 * Two more tabs make the review roomy: "Games that differ" (the full list, one Apply per game) and "Achievement check".
 * Group structure is data (GROUPS): the catalogue of ~118 emulator settings in the mock-up plugs in as more groups once the profile stores them.
 */

type Tab = 'profile' | 'diff' | 'check';

const OWN = 'Game’s own';
const KEEP_ON_OFF: Opt[] = [
	{ v: 'keep', l: OWN },
	{ v: 'on', l: 'On' },
	{ v: 'off', l: 'Off' },
];

interface PRow {
	field: EmuField;
	label: string;
	tip: string;
	/** Is the profile setting something other than "game's own"? */
	set: (p: EmuProfile) => boolean;
	/** What a game will get, in words (only called when `set`). */
	show: (p: EmuProfile) => string;
	control: (p: EmuProfile, put: (x: Partial<EmuProfile>) => void) => ReactNode;
	/** A second line under the row. */
	sub?: (p: EmuProfile, put: (x: Partial<EmuProfile>) => void) => ReactNode;
}

const ID_OK = (v: string) => /^7656119\d{10}$/.test(v);

const seg3 = (key: 'overlay' | 'offline' | 'popups', label: string) => (p: EmuProfile, put: (x: Partial<EmuProfile>) => void) => <Seg opts={KEEP_ON_OFF} value={p[key]} onChange={(v) => put({ [key]: v } as Partial<EmuProfile>)} label={label} />;

async function pickPicture(): Promise<string> {
	try {
		const r = await (globalThis as any).SteamClient?.System?.OpenFileDialog?.({ strTitle: 'Choose a picture (PNG or JPEG)', rgFilters: [{ strFileTypeName: 'Pictures', rgExtensions: ['png', 'jpg', 'jpeg'] }] });
		const s = typeof r === 'string' ? r : Array.isArray(r) ? r[0] : r?.path ?? r?.strPath ?? '';
		return String(s ?? '').replace(/^"|"$/g, '');
	} catch {
		return '';
	}
}

const ROWS: Record<string, PRow> = {
	username: {
		field: 'username',
		label: 'Player name',
		tip: 'The name games show for you. Empty keeps each game’s own.',
		set: (p) => !!p.username.trim(),
		show: (p) => p.username,
		control: (p, put) => (
			<>
				<Inp value={p.username} onCommit={(v) => put({ username: v })} ph={OWN} label="Player name" />
				<button type="button" className="gs-btn sm gh" data-tip="Your Steam account name" onClick={() => put({ username: myAccountName() || p.username })}>
					Use my Steam name
				</button>
			</>
		),
	},
	steamid: {
		field: 'steamid',
		label: 'Steam ID',
		tip: 'Your own ID makes friends and avatars work, but the game then sees your real ID.',
		set: (p) => p.steamidMode !== 'keep',
		show: (p) => (p.steamidMode === 'mine' ? 'Your Steam ID' : ID_OK(p.steamidCustom) ? p.steamidCustom : 'Custom, not set yet'),
		control: (p, put) => (
			<Seg
				opts={[
					{ v: 'keep', l: OWN },
					{ v: 'mine', l: 'Mine' },
					{ v: 'custom', l: 'Custom' },
				]}
				value={p.steamidMode}
				onChange={(v) => put({ steamidMode: v as EmuProfile['steamidMode'] })}
				label="Steam ID"
			/>
		),
		sub: (p, put) =>
			p.steamidMode === 'custom' ? (
				<div className="ep-sub in">
					<Inp value={p.steamidCustom} onCommit={(v) => put({ steamidCustom: v.replace(/\D/g, '') })} ph="7656119…" label="Custom Steam ID" mono />
					<span className="gs-mut">{p.steamidCustom && !ID_OK(p.steamidCustom) ? '17 digits, starting 7656119' : p.steamidCustom ? 'Games will see this ID' : 'The 17-digit ID from a Steam profile link'}</span>
				</div>
			) : null,
	},
	avatar: {
		field: 'avatar',
		label: 'Account avatar',
		tip: 'The picture gbe_fork games show for you: your Steam picture, or a PNG / JPEG file up to 2 MB.',
		set: (p) => p.avatarMode !== 'keep',
		show: (p) => (p.avatarMode === 'steam' ? 'Your Steam picture' : p.avatarFile ? p.avatarFile.split(/[\\/]/).pop() ?? 'A file' : 'A file, not chosen yet'),
		control: (p, put) => (
			<Seg
				opts={[
					{ v: 'keep', l: OWN },
					{ v: 'steam', l: 'Steam picture' },
					{ v: 'file', l: 'A file' },
				]}
				value={p.avatarMode}
				onChange={(v) => put({ avatarMode: v as EmuProfile['avatarMode'] })}
				label="Account avatar"
			/>
		),
		sub: (p, put) =>
			p.avatarMode === 'file' ? (
				<div className="ep-sub in">
					<Inp value={p.avatarFile} onCommit={(v) => put({ avatarFile: v })} ph="C:\Pictures\me.png" label="Avatar file" wide />
					<ActBtn a={{ label: 'Browse…', run: async () => {
								const f = await pickPicture();
								if (f) put({ avatarFile: f });
							} }} cls="sm gh" />
				</div>
			) : null,
	},
	language: {
		field: 'language',
		label: 'Language',
		tip: 'Each game’s own, Steam’s own language, or one you pick.',
		set: (p) => p.language !== 'keep',
		show: (p) => (p.language === 'steam' ? `Steam’s language (${steamLanguage()})` : LANGUAGES.find((l) => l.data === p.language)?.label ?? p.language),
		control: (p, put) => <Sel opts={[{ v: 'keep', l: OWN }, { v: 'steam', l: `Steam’s language (${steamLanguage()})` }, ...LANGUAGES.map((l) => ({ v: l.data, l: l.label }))]} value={p.language} onChange={(v) => put({ language: String(v) })} label="Language" />,
	},
	overlay: { field: 'overlay', label: 'In-game overlay', tip: 'The emulator’s Shift+Tab overlay.', set: (p) => p.overlay !== 'keep', show: (p) => (p.overlay === 'on' ? 'On' : 'Off'), control: seg3('overlay', 'In-game overlay') },
	offline: { field: 'offline', label: 'Offline mode', tip: 'Turns the emulator’s online functions off.', set: (p) => p.offline !== 'keep', show: (p) => (p.offline === 'on' ? 'On' : 'Off'), control: seg3('offline', 'Offline mode') },
	popups: { field: 'popups', label: 'Emulator achievement popups', tip: 'The popup some emulators draw in the game. Turn it off to get only this plugin’s toast, not two per unlock. Steam games are never affected.', set: (p) => p.popups !== 'keep', show: (p) => (p.popups === 'on' ? 'On' : 'Off'), control: seg3('popups', 'Emulator achievement popups') },
	saves: {
		field: 'saves',
		label: 'Save folder name',
		tip: 'The folder under %AppData% that holds saves and achievements. One name for every game keeps them together. Empty keeps each game’s own.',
		set: (p) => !!p.saves.trim(),
		show: (p) => p.saves,
		control: (p, put) => <Inp value={p.saves} onCommit={(v) => put({ saves: v })} ph="e.g. GSE Saves" label="Save folder name" />,
	},
};

/** The groups of the nav. A group is a title and the rows it holds, so more groups (the emulator catalogue) are one entry each. */
const GROUPS: Array<{ id: string; title: string; section: string; rows: string[] }> = [
	{ id: 'identity', title: 'Identity', section: 'Account', rows: ['username', 'steamid', 'avatar'] },
	{ id: 'language', title: 'Language', section: 'Account', rows: ['language'] },
	{ id: 'overlay', title: 'Overlay & popups', section: 'In the game', rows: ['overlay', 'offline', 'popups'] },
	{ id: 'saves', title: 'Saves', section: 'In the game', rows: ['saves'] },
];

// ---- the window --------------------------------------------------------------------------------------------------------------------

export function EmulatorProfileWindow({ tab: tab0, onClose }: { tab: Tab; onClose: () => void }) {
	const ui = useUi();
	const tick = usePrefTick();
	const [tab, setTab] = useState<Tab>(tab0);
	const [group, setGroup] = useState(GROUPS[0].id);
	const [q, setQ] = useState('');
	const [sum, setSum] = useState(false);
	const [, bump] = useState(0);
	const root = useRef<HTMLDivElement>(null);
	useEffect(() => onEmulatorData(() => bump((n) => n + 1)), []);
	useEffect(() => root.current?.querySelector<HTMLElement>('.ep-ni.on, .gs-seg button.on')?.focus({ preventScroll: true }), []);
	useEffect(() => setTab(tab0), [tab0]);
	useEffect(() => {
		// the window sits above the settings window: Esc closes only this one (capture phase, before the settings window's own handler)
		const doc = root.current!.ownerDocument;
		const key = (e: KeyboardEvent) => {
			if (e.key !== 'Escape' || doc.querySelector('.gs-menu') || doc.querySelector('.gs-cf.on')) return;
			e.stopPropagation();
			e.preventDefault();
			if (q) return setQ('');
			onClose();
		};
		doc.addEventListener('keydown', key, true);
		return () => doc.removeEventListener('keydown', key, true);
	}, [onClose, q]);

	void tick;
	const p = getEmuProfile();
	const auto = getEmuAuto();
	const fields = getEmuAutoFields();
	const put = (patch: Partial<EmuProfile>) => {
		const next = { ...p, ...patch };
		setEmuProfile(next);
		// a setting put back to "game's own" cannot stay locked
		for (const r of Object.values(ROWS)) if (!r.set(next) && fields.includes(r.field)) setEmuAutoField(r.field, false);
		notifyPrefChanged();
	};

	const rows = useMemo(() => getRows().filter((r) => r.installs.length), [tick, lastScan(), getRows().length]); // eslint-disable-line react-hooks/exhaustive-deps
	const differing = rows.map((r) => ({ row: r, what: unique(r.installs.flatMap((i) => differences(i, p))) })).filter((x) => x.what.length);

	const query = q.trim().toLowerCase();
	const countSet = (ids: string[]) => ids.filter((id) => ROWS[id].set(p)).length;
	const hits = query ? Object.values(ROWS).filter((r) => `${r.label} ${r.tip}`.toLowerCase().includes(query)) : null;
	const cur = GROUPS.find((g) => g.id === group) ?? GROUPS[0];
	const setRows = Object.values(ROWS).filter((r) => r.set(p));
	const lockedN = setRows.filter((r) => auto || fields.includes(r.field)).length;

	return (
		<div className="ep-host on" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
			<div ref={root} className={`ep ${tab !== 'profile' ? 'chk' : ''} ${sum ? 'sum' : ''}`} role="dialog" aria-label="Emulator profile">
				<div className="ep-top">
					<h1>Emulator profile</h1>
					<Seg
						opts={[
							{ v: 'profile', l: 'Profile' },
							{ v: 'diff', l: `Games that differ${differing.length ? ` · ${differing.length}` : ''}` },
							{ v: 'check', l: 'Achievement check' },
						]}
						value={tab}
						onChange={(v) => setTab(v as Tab)}
						label="Section"
						cls="ghost"
					/>
					<span className="gs-sp" />
					{tab === 'profile' && (
						<label className="gs-search">
							<svg viewBox="0 0 24 24">
								<circle cx="11" cy="11" r="7" />
								<path d="M20 20l-3.5-3.5" />
							</svg>
							<input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${Object.keys(ROWS).length} settings`} spellCheck={false} autoComplete="off" />
						</label>
					)}
					{tab === 'profile' && (
						<button type="button" className="gs-btn sm ep-sumbtn" aria-expanded={sum} onClick={() => setSum((s) => !s)}>
							Summary
						</button>
					)}
					<button type="button" className="gs-x" aria-label="Close" onClick={onClose}>
						<svg viewBox="0 0 24 24">
							<path d="M6 6l12 12M18 6L6 18" />
						</svg>
					</button>
				</div>

				{tab === 'profile' && (
					<div className="ep-main">
						<nav className="ep-nav">
							{GROUPS.map((g, i) => (
								<GroupBtn key={g.id} g={g} first={i === 0 || GROUPS[i - 1].section !== g.section} on={!query && g.id === group} n={countSet(g.rows)} onPick={() => (setQ(''), setGroup(g.id))} />
							))}
						</nav>
						<div className="ep-mid">
							{hits ? (
								<>
									<div className="ep-mid-h">
										<h2>Search</h2>
										<span className="gs-mut">
											{hits.length} match{hits.length === 1 ? '' : 'es'}
										</span>
									</div>
									{hits.length ? (
										<div className="gs-card">
											<div className="gs-card-b">{hits.map((r) => <ProfileRow key={r.field} r={r} p={p} put={put} auto={auto} fields={fields} />)}</div>
										</div>
									) : (
										<div className="ep-empty">Nothing matches that.</div>
									)}
								</>
							) : (
								<div className="ep-pane" key={cur.id}>
									<div className="ep-mid-h">
										<h2>{cur.title}</h2>
										<span className="gs-mut">
											{cur.rows.length} setting{cur.rows.length === 1 ? '' : 's'} · {cur.section}
										</span>
									</div>
									<div className="gs-card">
										<div className="gs-card-b">{cur.rows.map((id) => <ProfileRow key={id} r={ROWS[id]} p={p} put={put} auto={auto} fields={fields} />)}</div>
									</div>
									<div style={{ marginTop: 14 }}>
										<ActBtn a={{ label: 'Reset profile…', ghost: true, confirm: { title: 'Reset the profile?', text: 'Every setting goes back to “Game’s own” and “Always replace” is cleared. Games are not changed.', ok: 'Reset', danger: true }, run: () => (setEmuProfile({ ...EMU_PROFILE_DEFAULT }), getEmuAutoFields().forEach((f) => setEmuAutoField(f, false)), notifyPrefChanged(), 'Profile reset') }} />
									</div>
								</div>
							)}
						</div>
						<div className="ep-right">
							<Summary p={p} set={setRows} lockedN={lockedN} auto={auto} fields={fields} />
							<Differ list={differing} onAll={() => setTab('diff')} />
						</div>
					</div>
				)}

				{tab === 'diff' && (
					<div className="ep-chk">
						<div className="ep-chk-in">
							<DiffTab list={differing} scanned={lastScan() > 0} />
						</div>
					</div>
				)}
				{tab === 'check' && (
					<div className="ep-chk">
						<div className="ep-chk-in">{lastScan() > 0 ? <AchievementCheck rows={rows} /> : <ScanFirst />}</div>
					</div>
				)}

				<div className="ep-foot">
					<span className="gs-mut">Nothing is written until you apply. Each file is backed up first.</span>
					<span className="gs-sp" />
					{tab === 'diff' || differing.length > 0 ? <ApplyAll list={differing} ask={ui.ask} /> : null}
					<button type="button" className="gs-btn" onClick={onClose}>
						Done
					</button>
				</div>
			</div>
		</div>
	);
}

const unique = <T,>(a: T[]) => [...new Set(a)];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function GroupBtn({ g, first, on, n, onPick }: { g: (typeof GROUPS)[number]; first: boolean; on: boolean; n: number; onPick: () => void }) {
	return (
		<>
			{first && <h4>{g.section}</h4>}
			<button type="button" className={`ep-ni ${on ? 'on' : ''}`} onClick={onPick}>
				<span>{g.title}</span>
				<em className={n ? 'set' : ''} title={n ? `${n} set in the profile` : `${g.rows.length} settings`}>
					{n || g.rows.length}
				</em>
			</button>
		</>
	);
}

function ProfileRow({ r, p, put, auto, fields }: { r: PRow; p: EmuProfile; put: (x: Partial<EmuProfile>) => void; auto: boolean; fields: EmuField[] }) {
	const set = r.set(p);
	const locked = auto || fields.includes(r.field);
	return (
		<div className="gs-row" data-r={r.field}>
			<div className="gs-lab">
				<span className="t">{r.label}</span>
				<InfoDot tip={r.tip} />
			</div>
			<div className="gs-ctl">
				{r.control(p, put)}
				<button
					type="button"
					className="ep-lock"
					aria-pressed={locked}
					disabled={!set || auto}
					aria-label="Always replace"
					data-tip={auto ? 'Everything is replaced automatically (Apply my profile automatically is on).' : !set ? 'Set a value first. Then this writes it to every game every time.' : 'Always replace: written to every game every time, even when automatic apply is off.'}
					onClick={() => (setEmuAutoField(r.field, !locked), notifyPrefChanged())}
				>
					<svg viewBox="0 0 24 24">
						<rect x="5" y="11" width="14" height="9" rx="2" />
						<path d="M8 11V8a4 4 0 0 1 8 0v3" />
					</svg>
				</button>
			</div>
			{r.sub?.(p, put)}
		</div>
	);
}

function Summary({ p, set, lockedN, auto, fields }: { p: EmuProfile; set: PRow[]; lockedN: number; auto: boolean; fields: EmuField[] }) {
	const nm = p.username.trim() || 'Player';
	return (
		<div className="ep-card">
			<small>What a game will get</small>
			<div className="ep-id">
				<div className="gs-av">{nm[0].toUpperCase()}</div>
				<div>
					<b>{nm}</b>
					<span>{ROWS.steamid.set(p) ? ROWS.steamid.show(p) : 'Each game’s own Steam ID'}</span>
				</div>
			</div>
			{set.length ? (
				<dl className="ep-kv">
					{set.map((r) => (
						<div key={r.field} style={{ display: 'contents' }}>
							<dt>{r.label}</dt>
							<dd title={r.show(p)}>
								{r.show(p)}
								{auto || fields.includes(r.field) ? ' 🔒' : ''}
							</dd>
						</div>
					))}
				</dl>
			) : (
				<div className="ep-empty">Nothing set yet. “Game’s own” leaves a setting as each game has it.</div>
			)}
			<div className="ep-empty" style={{ marginTop: 10 }}>
				{set.length} set · {lockedN} always replaced
			</div>
		</div>
	);
}

type Diff = Array<{ row: Row; what: string[] }>;

function Differ({ list, onAll }: { list: Diff; onAll: () => void }) {
	return (
		<div className="ep-card ep-diff">
			<small>
				Games that differ <em>{list.length}</em>
			</small>
			<div className="list">
				{list.slice(0, 3).map((x) => (
					<div className="ep-dr" key={x.row.appid}>
						<div>
							<b>{x.row.name}</b>
							<span>{cap(x.what.join(', '))}</span>
						</div>
					</div>
				))}
				{!list.length && <div className="ep-empty">Every game matches the profile.</div>}
			</div>
			{list.length > 3 && (
				<button type="button" className="gs-btn sm gh ep-more" onClick={onAll}>
					Show all {list.length}
				</button>
			)}
		</div>
	);
}

function ScanFirst() {
	const scanning = isScanning();
	return (
		<div className="gs-card">
			<div className="gs-card-b gs-flush">
				<div className="gs-empty">
					The game folders have not been scanned yet.
					<div style={{ marginTop: 12 }}>
						<button type="button" className="gs-btn pri" disabled={scanning} onClick={() => void scanLibrary()}>
							{scanning ? 'Scanning…' : 'Scan games'}
						</button>
					</div>
				</div>
			</div>
		</div>
	);
}

/** The roomy review: every game that differs from the profile, what differs, and one Apply per game. */
function DiffTab({ list, scanned }: { list: Diff; scanned: boolean }) {
	const ui = useUi();
	const [busy, setBusy] = useState('');
	const [done, setDone] = useState<Record<number, string>>({});
	const [find, setFind] = useState('');
	if (!scanned) return <ScanFirst />;
	const shown = list.filter((x) => !find || x.row.name.toLowerCase().includes(find.toLowerCase()));
	const fix = async (row: Row) => {
		const p = getEmuProfile();
		setBusy(row.name);
		const items = (await planFor(row.dir, undefined, p)).filter((i) => i.changes.length);
		const res = await applyChanges(items.flatMap((i) => i.changes));
		await scanGame(row.appid);
		setBusy('');
		setDone((d) => ({ ...d, [row.appid]: res.ok ? `${res.written.length} file${res.written.length === 1 ? '' : 's'} updated` : res.failed[0]?.error ?? 'Could not write' }));
		ui.saved(res.ok ? `${row.name} updated` : 'Could not write');
	};
	return (
		<>
			<div className="ep-ck-sum">
				<b>{list.length}</b>
				<span>game{list.length === 1 ? '' : 's'} differ from the profile</span>
			</div>
			<div style={{ margin: '0 0 12px' }}>
				<input className="gs-inp wide" style={{ width: '100%' }} placeholder="Search these games" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Search games" spellCheck={false} />
			</div>
			<div className="gs-card">
				<div className="gs-card-b">
					{shown.map((x) => (
						<div className="ep-ck" key={x.row.appid}>
							<div>
								<b>{x.row.name}</b>
								<small>{cap(x.what.join(', '))} {done[x.row.appid] ? `· ${done[x.row.appid]}` : x.what.length > 1 ? 'differ from the profile' : 'differs from the profile'}</small>
							</div>
							<div className="n" />
							<div className="a">
								<button type="button" className="gs-btn sm pri" disabled={!!busy} onClick={() => void fix(x.row)}>
									{busy === x.row.name ? 'Applying…' : 'Apply'}
								</button>
							</div>
						</div>
					))}
					{!shown.length && <div className="gs-empty">{list.length ? 'No game matches that.' : 'Every game matches your profile.'}</div>}
				</div>
			</div>
		</>
	);
}

/** Footer button: previews nothing itself; the confirm text says what happens, then every differing game is written (backups first). */
function ApplyAll({ list, ask }: { list: Diff; ask: Ui['ask'] }) {
	const ui = useUi();
	const [busy, setBusy] = useState('');
	if (!list.length) return null;
	const run = async () => {
		if (!(await ask({ title: `Apply the profile to ${list.length} game${list.length === 1 ? '' : 's'}?`, text: 'Their emulator files are changed to match the profile. Each file is copied to .gpe-bak first; every game’s page has Undo.', ok: `Apply to ${list.length}` }))) return;
		const p = getEmuProfile();
		let files = 0;
		let failed = 0;
		for (let i = 0; i < list.length; i++) {
			setBusy(`Writing ${i + 1} of ${list.length}…`);
			const items: PlanItem[] = (await planFor(list[i].row.dir, undefined, p)).filter((x) => x.changes.length);
			const res = await applyChanges(items.flatMap((x) => x.changes));
			files += res.written.length;
			failed += res.failed.length;
			await scanGame(list[i].row.appid);
		}
		setBusy('');
		ui.saved(`Updated ${files} file${files === 1 ? '' : 's'}${failed ? `, ${failed} could not be written` : ''}`);
	};
	return (
		<button type="button" className="gs-btn pri" disabled={!!busy} onClick={() => void run()}>
			{busy || `Apply to ${list.length} game${list.length === 1 ? '' : 's'}…`}
		</button>
	);
}
