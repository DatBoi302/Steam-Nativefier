import { useEffect, useMemo, useRef, useState } from 'react';
import { asJson } from './bridge';
import { applyChanges, differences, FAMILY_NAMES, getRows, isScanning, lastScan, mySteamIds, onEmulatorData, planFor, scanGame, scanLibrary, type Family, type PlanItem, type Row } from './emulators';
import { AchievementCheck } from './emulatorHealth';
import { notifyPrefChanged, usePrefTick } from './prefBus';
import { EMU_PROFILE_DEFAULT, getEmuAuto, getEmuAutoExtras, getEmuAutoFields, getEmuProfile, setEmuAutoExtra, setEmuAutoField, setEmuProfile, type EmuProfile } from './prefs';
import { ALL_ROWS, GROUPS, ID_OK, LEAVE, ROWS, SHORT, type PGroup, type PRow, type Put } from './profileRows';
import { ActBtn, InfoDot, Seg, useUi, type Ui } from './settingsKit';

/**
 * The emulator profile window: opens over the settings window (Emulators page > "Edit profile…", "Games that differ", "Review and fix").
 * Three columns: the groups, the settings of one group, and what a game will get. The settings are data (profileRows.tsx): the profile's own
 * fields (name, Steam ID, avatar, language, overlay, offline, popups, save folder) and every other key of every emulator's ini files, which
 * live in their own sections of the nav. Each setting can be "always replaced". Two more tabs make the review roomy: "Games that differ"
 * (the full list, one Apply per game, filtered by emulator) and "Achievement check".
 */

type Tab = 'profile' | 'diff' | 'check';

const PIN = (
	<svg viewBox="0 0 24 24">
		<path d="M17 2l4 4-4 4" />
		<path d="M3 11V9a4 4 0 0 1 4-4h14" />
		<path d="M7 22l-4-4 4-4" />
		<path d="M21 13v2a4 4 0 0 1-4 4H3" />
	</svg>
);

// ---- the user's picture --------------------------------------------------------------------------------------------------------------

async function steamAvatarUrl(): Promise<string | null> {
	const me = mySteamIds();
	const fs = (globalThis as any).friendStore;
	for (const id of me ? [Number(me.accountid), me.accountid] : []) {
		try {
			const per = fs?.GetFriendState?.(id)?.persona;
			const u = per?.avatar_url_full || per?.avatar_url_medium;
			if (u) return String(u);
		} catch {
			/* try the next */
		}
	}
	try {
		const users = (await (globalThis as any).SteamClient?.User?.GetLoginUsers?.()) as Array<{ avatarUrl?: string; rtLastLogin?: number }> | undefined;
		if (users?.length) return ((me && users.find((u) => u.avatarUrl?.includes(me.id64))) || [...users].sort((a, b) => (b.rtLastLogin ?? 0) - (a.rtLastLogin ?? 0))[0])?.avatarUrl ?? null;
	} catch {
		/* none */
	}
	return null;
}

/** The picture the profile will give games: Steam's, or the chosen file; null when the profile leaves it alone. */
function useAvatar(p: EmuProfile): string | null {
	const [url, setUrl] = useState<string | null>(null);
	useEffect(() => {
		let dead = false;
		void (async () => {
			let u: string | null = null;
			if (p.avatarMode === 'steam') u = await steamAvatarUrl();
			else if (p.avatarMode === 'file' && p.avatarFile.trim()) {
				const r = asJson<{ ok: boolean; mime?: string; b64?: string }>(await backend.read_picture_file(p.avatarFile.trim()));
				u = r.ok && r.b64 ? `data:${r.mime};base64,${r.b64}` : null;
			}
			if (!dead) setUrl(u);
		})();
		return () => void (dead = true);
	}, [p.avatarMode, p.avatarFile]);
	return url;
}

/** The profile's picture (or the first letter of the name when it has none): the same one on the Emulators page and in the summary. */
export function ProfileAvatar({ p, cls = '' }: { p: EmuProfile; cls?: string }) {
	const url = useAvatar(p);
	const nm = p.username.trim() || 'P';
	return <div className={`gs-av ${cls}`}>{url ? <img src={url} alt="" draggable={false} /> : nm[0].toUpperCase()}</div>;
}

// ---- the window --------------------------------------------------------------------------------------------------------------------

export function EmulatorProfileWindow({ tab: tab0, onClose }: { tab: Tab; onClose: () => void }) {
	const ui = useUi();
	const tick = usePrefTick();
	const [tab, setTab] = useState<Tab>(tab0);
	const [group, setGroup] = useState(GROUPS[0].id);
	const [q, setQ] = useState('');
	const [sum, setSum] = useState(false);
	const [openSec, setOpenSec] = useState<string[]>([]);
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
	const xs = getEmuAutoExtras();
	const isPinned = (r: PRow) => auto || (r.field ? fields.includes(r.field) : xs.includes(r.id));
	const put: Put = (patch) => {
		const next = { ...p, ...patch };
		setEmuProfile(next);
		// a setting put back to "leave as is" cannot stay pinned
		for (const r of ALL_ROWS) if (!r.set(next) && (r.field ? fields.includes(r.field) : xs.includes(r.id))) (r.field ? setEmuAutoField(r.field, false) : setEmuAutoExtra(r.id, false));
		notifyPrefChanged();
	};
	const togglePin = (r: PRow) => {
		const on = isPinned(r);
		if (r.field) setEmuAutoField(r.field, !on);
		else setEmuAutoExtra(r.id, !on);
		notifyPrefChanged();
	};

	const rows = useMemo(() => getRows().filter((r) => r.installs.length), [tick, lastScan(), getRows().length]); // eslint-disable-line react-hooks/exhaustive-deps
	// the extra settings are not part of `differences()` (it only knows the main fields), so the backend plan says which games they would change
	const [xd, setXd] = useState<Record<number, number>>({});
	const xKey = JSON.stringify(p.extra ?? {}) + rows.length + lastScan();
	useEffect(() => {
		if (!Object.keys(p.extra ?? {}).length || !rows.length) return setXd({});
		let dead = false;
		const t = setTimeout(async () => {
			const out: Record<number, number> = {};
			for (const r of rows) {
				if (dead) return;
				const n = (await planFor(r.dir, undefined, { ...EMU_PROFILE_DEFAULT, extra: p.extra })).flatMap((i) => i.changes).length;
				if (n) out[r.appid] = n;
			}
			if (!dead) setXd(out);
		}, 500);
		return () => {
			dead = true;
			clearTimeout(t);
		};
	}, [xKey]); // eslint-disable-line react-hooks/exhaustive-deps
	const differing = rows
		.map((r) => ({ row: r, what: [...unique(r.installs.flatMap((i) => differences(i, p))), ...(xd[r.appid] ? [`${xd[r.appid]} extra setting${xd[r.appid] === 1 ? '' : 's'}`] : [])], fams: unique(r.installs.map((i) => i.family)) as Family[] }))
		.filter((x) => x.what.length);

	const query = q.trim().toLowerCase();
	const countSet = (ids: string[]) => ids.filter((id) => ROWS[id]?.set(p)).length;
	const hits = query ? ALL_ROWS.filter((r) => `${r.label} ${r.tip} ${r.applies}`.toLowerCase().includes(query)).slice(0, 60) : null;
	const cur = GROUPS.find((g) => g.id === group) ?? GROUPS[0];
	const setRows = ALL_ROWS.filter((r) => r.set(p));
	const pinnedN = setRows.filter(isPinned).length;

	const resetAll = () => {
		setEmuProfile({ ...EMU_PROFILE_DEFAULT, extra: {} });
		getEmuAutoFields().forEach((f) => setEmuAutoField(f, false));
		getEmuAutoExtras().forEach((id) => setEmuAutoExtra(id, false));
		notifyPrefChanged();
		return 'Profile reset';
	};

	const list = (rs: PRow[]) => rs.map((r) => <ProfileRow key={r.id} r={r} p={p} put={put} pinned={isPinned(r)} auto={auto} onPin={() => togglePin(r)} />);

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
							<input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${ALL_ROWS.length} settings`} spellCheck={false} autoComplete="off" />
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
								<GroupBtn
									key={g.id}
									g={g}
									first={i === 0 || GROUPS[i - 1].section !== g.section}
									on={!query && g.id === group}
									n={countSet(g.rows)}
									open={!g.emu || openSec.includes(g.section) || cur.section === g.section}
									secN={GROUPS.filter((x) => x.section === g.section).reduce((m, x) => m + countSet(x.rows), 0)}
									onToggle={() => setOpenSec((o) => (o.includes(g.section) || cur.section === g.section ? o.filter((s) => s !== g.section) : [...o, g.section]))}
									onPick={() => (setQ(''), setGroup(g.id))}
								/>
							))}
							<div className="ep-reset">
								<ActBtn a={{ label: 'Reset profile…', ghost: true, confirm: { title: 'Reset the profile?', text: `Every setting goes back to “${LEAVE}” and “Always replace” is cleared. Games are not changed.`, ok: 'Reset', danger: true }, run: resetAll }} />
							</div>
						</nav>
						<div className="ep-mid">
							<div className="ep-legend">
								<i className="ep-pin">{PIN}</i>
								<span>
									<b>Always replace</b> writes a setting to every game each time, even when automatic apply is off.
								</span>
							</div>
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
											<div className="gs-card-b">{list(hits)}</div>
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
									{cur.note && <div className="ep-note">{cur.note}</div>}
									<div className="gs-card">
										<div className="gs-card-b">{list(cur.rows.map((id) => ROWS[id]).filter(Boolean))}</div>
									</div>
								</div>
							)}
						</div>
						<div className="ep-right">
							<Summary p={p} set={setRows} pinned={isPinned} pinnedN={pinnedN} rows={rows} />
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

function GroupBtn({ g, first, on, n, open, secN, onToggle, onPick }: { g: PGroup; first: boolean; on: boolean; n: number; open: boolean; secN: number; onToggle: () => void; onPick: () => void }) {
	return (
		<>
			{first && (g.emu ? (
				<button type="button" className="ep-sec" aria-expanded={open} onClick={onToggle}>
					<span>{g.section}</span>
					{secN > 0 && <em>{secN}</em>}
					<svg viewBox="0 0 24 24">
						<path d="M6 9l6 6 6-6" />
					</svg>
				</button>
			) : (
				<h4>{g.section}</h4>
			))}
			{open && (
				<button type="button" className={`ep-ni ${on ? 'on' : ''}`} onClick={onPick}>
					<span>{g.title}</span>
					<em className={n ? 'set' : ''} title={n ? `${n} set in the profile` : `${g.rows.length} settings`}>
						{n || g.rows.length}
					</em>
				</button>
			)}
		</>
	);
}

function ProfileRow({ r, p, put, pinned, auto, onPin }: { r: PRow; p: EmuProfile; put: Put; pinned: boolean; auto: boolean; onPin: () => void }) {
	const set = r.set(p);
	return (
		<div className="gs-row" data-r={r.id}>
			<div className="gs-lab">
				<span className="t">{r.label}</span>
				<InfoDot tip={r.tip} />
				{r.applies && <small className="ep-ap">{r.applies}</small>}
			</div>
			<div className="gs-ctl">
				<div className="ep-c">{r.control(p, put)}</div>
				<button type="button" className="ep-lock" aria-pressed={pinned} disabled={!set || auto} aria-label="Always replace" data-tip={auto ? 'Automatic apply replaces everything' : !set ? 'Set a value to pin it' : pinned ? 'Always replace: on' : 'Always replace: off'} onClick={onPin}>
					{PIN}
				</button>
			</div>
			{r.sub?.(p, put)}
		</div>
	);
}

/** What a game will get: the picture, the name, and one chip per setting that is not "leave as is". */
function Summary({ p, set, pinned, pinnedN, rows }: { p: EmuProfile; set: PRow[]; pinned: (r: PRow) => boolean; pinnedN: number; rows: Row[] }) {
	const nm = p.username.trim() || 'Player';
	const id = p.steamidMode === 'mine' ? mySteamIds()?.id64 ?? 'Your Steam ID' : p.steamidMode === 'custom' ? (ID_OK(p.steamidCustom) ? p.steamidCustom : 'Custom ID not set yet') : '';
	const fams = unique(rows.flatMap((r) => r.installs.map((i) => i.family))) as Family[];
	const per = fams.map((f) => ({ f, n: rows.filter((r) => r.installs.some((i) => i.family === f)).length })).sort((a, b) => b.n - a.n);
	const chips = set.filter((r) => r.id !== 'username' && !(r.id === 'steamid') && !(r.id === 'avatar'));
	return (
		<div className="ep-card ep-hero">
			<div className="ep-hero-bg" />
			<ProfileAvatar p={p} cls="ep-hero-av" />
			<div className="ep-hero-body">
				<b className="ep-hero-name">{nm}</b>
				<span className="ep-hero-id">{id || `Steam ID: ${LEAVE.toLowerCase()}`}</span>
				{p.avatarMode !== 'keep' && <span className="ep-hero-id">{p.avatarMode === 'steam' ? 'Your Steam picture' : p.avatarFile.split(/[\\/]/).pop() || 'Picture file not chosen yet'}</span>}
				{chips.length ? (
					<div className="ep-chips">
						{chips.slice(0, 9).map((r) => (
							<span className="ep-chip" key={r.id} title={`${r.label}: ${r.show(p)}`}>
								<i>{r.label}</i>
								<b>{r.show(p)}</b>
								{pinned(r) && <em className="ep-chip-pin">{PIN}</em>}
							</span>
						))}
						{chips.length > 9 && <span className="ep-chip dim">+ {chips.length - 9} more</span>}
					</div>
				) : set.length ? null : (
					<div className="ep-empty" style={{ marginTop: 10 }}>
						Nothing set yet: every game keeps its own settings.
					</div>
				)}
				<div className="ep-hero-foot">
					<span>
						<b>{set.length}</b> set
					</span>
					<span>
						<b>{pinnedN}</b> always replaced
					</span>
					{rows.length > 0 && (
						<span title={per.map((x) => `${FAMILY_NAMES[x.f]}: ${x.n}`).join('\n')}>
							reaches <b>{rows.length}</b> game{rows.length === 1 ? '' : 's'}
						</span>
					)}
				</div>
			</div>
		</div>
	);
}

type Diff = Array<{ row: Row; what: string[]; fams: Family[] }>;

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
							<span>
								{x.fams.map((f) => SHORT[f]).join(', ')} · {cap(x.what.join(', '))}
							</span>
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

/** The roomy review: every game that differs from the profile, what differs, which emulator it uses, and one Apply per game. */
function DiffTab({ list, scanned }: { list: Diff; scanned: boolean }) {
	const ui = useUi();
	const [busy, setBusy] = useState('');
	const [done, setDone] = useState<Record<number, string>>({});
	const [find, setFind] = useState('');
	const [fam, setFam] = useState<string>('all');
	if (!scanned) return <ScanFirst />;
	const famsHere = unique(list.flatMap((x) => x.fams)) as Family[];
	const shown = list.filter((x) => (fam === 'all' || x.fams.includes(fam as Family)) && (!find || x.row.name.toLowerCase().includes(find.toLowerCase())));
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
			<div className="ep-dtools">
				<input className="gs-inp wide" placeholder="Search these games" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Search games" spellCheck={false} />
				{famsHere.length > 1 && (
					<Seg
						opts={[{ v: 'all', l: `All · ${list.length}` }, ...famsHere.map((f) => ({ v: f, l: `${SHORT[f]} · ${list.filter((x) => x.fams.includes(f)).length}` }))]}
						value={fam}
						onChange={(v) => setFam(String(v))}
						label="Emulator"
					/>
				)}
			</div>
			<div className="gs-card">
				<div className="gs-card-b">
					{shown.map((x) => (
						<div className="ep-ck" key={x.row.appid}>
							<div>
								<b>{x.row.name}</b>
								<small>
									{x.fams.map((f) => SHORT[f]).join(', ')} · {cap(x.what.join(', '))} {done[x.row.appid] ? `· ${done[x.row.appid]}` : x.what.length > 1 ? 'differ from the profile' : 'differs from the profile'}
								</small>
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
			<div className="ep-note" style={{ marginTop: 12 }}>
				Games are compared with the whole profile, including the extra emulator settings (they are checked in the background, so a long list can take a moment to complete).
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
