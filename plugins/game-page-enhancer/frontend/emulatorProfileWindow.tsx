import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BrandLogo } from './brandIcon';
import { asJson } from './bridge';
import { applyChanges, differences, FAMILY_NAMES, getRows, isScanning, lastScan, mySteamIds, onEmulatorData, planFor, scanGame, scanLibrary, type Change, type Family, type PlanItem, type Row } from './emulators';
import { AchievementCheck } from './emulatorHealth';
import { fieldMeta, isOn } from './emulatorMeta';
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
		<path d="M9 3h6l-1 6 3 3.2V15H7v-2.8L10 9z" />
		<path d="M12 15v6" />
	</svg>
);

/** The nav's sections in order (the nav and its open / close animation work on whole sections). */
const SECTIONS: Array<{ name: string; emu: boolean; groups: PGroup[] }> = [];
for (const g of GROUPS) {
	const s = SECTIONS[SECTIONS.length - 1];
	if (s && s.name === g.section) s.groups.push(g);
	else SECTIONS.push({ name: g.section, emu: !!g.emu, groups: [g] });
}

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
	const navRef = useRef<HTMLElement>(null);
	const indRef = useRef<HTMLElement>(null);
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

	// the accent bar slides to the chosen entry (and follows it while a section opens or closes above it)
	useLayoutEffect(() => {
		const nav = navRef.current;
		const i = indRef.current;
		if (!nav || !i) return undefined;
		let raf = 0;
		const t0 = performance.now();
		const place = () => {
			const on = nav.querySelector<HTMLElement>('.ep-ni.on');
			if (!on) i.style.opacity = '0';
			else {
				i.style.opacity = '1';
				i.style.height = on.offsetHeight + 'px';
				i.style.transform = `translateY(${on.offsetTop}px)`;
			}
			if (performance.now() - t0 < 480) raf = requestAnimationFrame(place);
		};
		if (!i.dataset.init) {
			i.dataset.init = '1';
			i.style.transition = 'none';
			place();
			void i.offsetWidth;
			i.style.transition = '';
		} else place();
		return () => cancelAnimationFrame(raf);
	}, [group, q ? 1 : 0, openSec, tab]); // eslint-disable-line react-hooks/exhaustive-deps

	// a count badge appearing or a section header wrapping moves the entries: measure again after every render
	useLayoutEffect(() => {
		const on = navRef.current?.querySelector<HTMLElement>('.ep-ni.on');
		const i = indRef.current;
		if (on && i && i.dataset.init) {
			i.style.height = on.offsetHeight + 'px';
			i.style.transform = `translateY(${on.offsetTop}px)`;
		}
	});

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
					<div className="ep-top-l">
						<BrandLogo />
						<h1>Emulator profile</h1>
					</div>
					<Seg
						opts={[
							{ v: 'profile', l: 'Profile' },
							{ v: 'diff', l: `Games that differ${differing.length ? ` · ${differing.length}` : ''}` },
							{ v: 'check', l: 'Achievement check' },
						]}
						value={tab}
						onChange={(v) => setTab(v as Tab)}
						label="Section"
						cls="ghost ep-tabs"
					/>
					<div className="ep-top-r">
						<Help />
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
						<button type="button" className="gs-x gpe-x" aria-label="Close" onClick={onClose}>
							<svg viewBox="0 0 24 24">
								<path d="M6 6l12 12M18 6L6 18" />
							</svg>
						</button>
					</div>
				</div>

				{tab === 'profile' && (
					<div className="ep-main">
						<nav className="ep-nav" ref={navRef as any}>
							<i className="ep-ind" ref={indRef as any} />
							{SECTIONS.map((s) => (
								<NavSection
									key={s.name}
									s={s}
									group={query ? '' : group}
									open={!s.emu || openSec.includes(s.name) || cur.section === s.name}
									secN={s.groups.reduce((m, x) => m + countSet(x.rows), 0)}
									countSet={countSet}
									onToggle={() => setOpenSec((o) => (o.includes(s.name) || cur.section === s.name ? o.filter((x) => x !== s.name) : [...o, s.name]))}
									onPick={(id) => (setQ(''), setGroup(id))}
								/>
							))}
							<div className="ep-reset">
								<ActBtn a={{ label: 'Reset profile…', ghost: true, danger: true, confirm: { title: 'Reset the profile?', text: `Every setting goes back to “${LEAVE}” and “Always replace” is cleared. Games are not changed.`, ok: 'Reset', danger: true }, run: resetAll }} cls="" />
							</div>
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

function NavSection({ s, group, open, secN, countSet, onToggle, onPick }: { s: { name: string; emu: boolean; groups: PGroup[] }; group: string; open: boolean; secN: number; countSet: (ids: string[]) => number; onToggle: () => void; onPick: (id: string) => void }) {
	return (
		<>
			{s.emu ? (
				<button type="button" className="ep-sec" aria-expanded={open} onClick={onToggle}>
					<span>{s.name}</span>
					{secN > 0 && <em>{secN}</em>}
					<svg viewBox="0 0 24 24">
						<path d="M6 9l6 6 6-6" />
					</svg>
				</button>
			) : (
				<h4>{s.name}</h4>
			)}
			<div className="ep-sec-b" data-open={open}>
				<div className="ep-sec-in">
					{s.groups.map((g, i) => {
						const n = countSet(g.rows);
						return (
							<button key={g.id} type="button" className={`ep-ni ${g.id === group ? 'on' : ''}`} style={{ ['--i' as string]: i }} tabIndex={open ? 0 : -1} onClick={() => onPick(g.id)}>
								<span>{g.title}</span>
								<em className={n ? 'set' : ''} title={n ? `${n} set in the profile` : `${g.rows.length} settings`}>
									{n || g.rows.length}
								</em>
							</button>
						);
					})}
				</div>
			</div>
		</>
	);
}

/** The "?" in the top bar: hover or focus shows what the symbols in the rows mean. */
function Help() {
	return (
		<span className="ep-help">
			<button type="button" className="ep-help-b" aria-label="How the profile works">
				<svg viewBox="0 0 24 24">
					<circle cx="12" cy="12" r="9" />
					<path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2 1-1.2 1.9" />
					<path d="M12 17.2h.01" />
				</svg>
			</button>
			<div className="ep-pop" role="tooltip">
				<b>How the profile works</b>
				<div className="ep-pop-r">
					<span className="ep-pk on">{PIN}</span>
					<p>
						<b>Always replace</b> (lit in your accent colour): this setting is written to every game each time, even when automatic apply is off.
					</p>
				</div>
				<div className="ep-pop-r">
					<span className="ep-pk">{PIN}</span>
					<p>Not lit: the setting goes to a game only when you apply the profile.</p>
				</div>
				<div className="ep-pop-r">
					<span className="ep-pk dash">—</span>
					<p>
						<b>Leave as is.</b> The game’s file keeps what it has. Only settings you change are written.
					</p>
				</div>
				<div className="ep-pop-r">
					<span className="ep-pk dash">i</span>
					<p>Every setting of every emulator is listed. An emulator that does not have one ignores it; the i beside a setting says which ones read it.</p>
				</div>
			</div>
		</span>
	);
}

function ProfileRow({ r, p, put, pinned, auto, onPin }: { r: PRow; p: EmuProfile; put: Put; pinned: boolean; auto: boolean; onPin: () => void }) {
	const set = r.set(p);
	const tip = r.applies ? `${r.tip} Used by ${r.applies}.` : r.tip;
	return (
		<div className="gs-row" data-r={r.id}>
			<div className="gs-lab">
				<span className="t">{r.label}</span>
				<InfoDot tip={tip} />
			</div>
			<div className="ep-c">{r.control(p, put)}</div>
			<button type="button" className="ep-lock" aria-pressed={pinned} disabled={!set || auto} aria-label="Always replace" data-tip={auto ? 'Automatic apply replaces everything' : !set ? 'Set a value first' : pinned ? 'Always replace: on' : 'Always replace'} onClick={onPin}>
				{PIN}
			</button>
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
	const [sel, setSel] = useState<number[]>([]);
	const [pv, setPv] = useState<number | null>(null);
	const [plan, setPlan] = useState<Record<number, Change[] | 'busy'>>({});
	const profKey = JSON.stringify(getEmuProfile());
	useEffect(() => setPlan({}), [profKey, list.length]);
	if (!scanned) return <ScanFirst />;
	const famsHere = unique(list.flatMap((x) => x.fams)) as Family[];
	const shown = list.filter((x) => (fam === 'all' || x.fams.includes(fam as Family)) && (!find || x.row.name.toLowerCase().includes(find.toLowerCase())));
	const picked = list.filter((x) => sel.includes(x.row.appid));
	const allShown = shown.length > 0 && shown.every((x) => sel.includes(x.row.appid));
	const toggle = (id: number) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
	const toggleAll = () => setSel(allShown ? sel.filter((id) => !shown.some((x) => x.row.appid === id)) : unique([...sel, ...shown.map((x) => x.row.appid)]));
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
	/** The exact lines a game would get, read from its files (nothing is written). */
	const preview = async (row: Row) => {
		if (pv === row.appid) return setPv(null);
		setPv(row.appid);
		if (plan[row.appid]) return;
		setPlan((s) => ({ ...s, [row.appid]: 'busy' }));
		const items = (await planFor(row.dir, undefined, getEmuProfile())).filter((i) => i.changes.length);
		setPlan((s) => ({ ...s, [row.appid]: items.flatMap((i) => i.changes) }));
	};
	return (
		<>
			<div className="ep-ck-sum">
				<b>{list.length}</b>
				<span>game{list.length === 1 ? '' : 's'} differ from the profile</span>
			</div>
			<div className="ep-dtools">
				<button type="button" role="checkbox" aria-checked={allShown} className={`ep-cb ${allShown ? 'on' : ''}`} aria-label="Select every game shown" data-tip="Select every game shown" onClick={toggleAll}>
					{TICK}
				</button>
				<input className="gs-inp wide" placeholder="Search these games" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Search games" spellCheck={false} />
				{famsHere.length > 1 && (
					<Seg
						opts={[{ v: 'all', l: `All · ${list.length}` }, ...famsHere.map((f) => ({ v: f, l: `${SHORT[f]} · ${list.filter((x) => x.fams.includes(f)).length}` }))]}
						value={fam}
						onChange={(v) => setFam(String(v))}
						label="Emulator"
					/>
				)}
				<span className="gs-sp" />
				<ApplyAll list={picked} ask={ui.ask} label={picked.length ? `Apply to ${picked.length} selected…` : 'Apply to selected'} idle />
			</div>
			<div className="gs-card">
				<div className="gs-card-b">
					{shown.map((x) => {
						const id = x.row.appid;
						const on = sel.includes(id);
						const pl = plan[id];
						return (
							<div className={`ep-ck ep-ck-s ${on ? 'sel' : ''}`} key={id}>
								<button type="button" role="checkbox" aria-checked={on} className={`ep-cb ${on ? 'on' : ''}`} aria-label={`Select ${x.row.name}`} onClick={() => toggle(id)}>
									{TICK}
								</button>
								<div>
									<b>{x.row.name}</b>
									<small>
										{x.fams.map((f) => SHORT[f]).join(', ')} · {cap(x.what.join(', '))} {done[id] ? `· ${done[id]}` : x.what.length > 1 ? 'differ from the profile' : 'differs from the profile'}
									</small>
								</div>
								<div className="a">
									<button type="button" className="gs-btn sm gh" aria-expanded={pv === id} onClick={() => void preview(x.row)}>
										{pv === id ? 'Hide' : 'Preview'}
									</button>
									<button type="button" className="gs-btn sm pri" disabled={!!busy} onClick={() => void fix(x.row)}>
										{busy === x.row.name ? 'Applying…' : 'Apply'}
									</button>
								</div>
								{pv === id && (
									<div className="ep-pv">
										{pl === 'busy' || !pl ? (
											<span className="gs-mut">Reading the files…</span>
										) : pl.length ? (
											pl.map((c, i) => {
												const meta = c.key ? fieldMeta(c.key, c.sec ?? '', c.new) : null;
												const show = (v: string | null | undefined) => (v === undefined || v === null || v === '' ? 'not set' : meta?.type === 'bool' ? (isOn(v) ? 'On' : 'Off') : v);
												return (
													<div className="ep-pvr" key={i}>
														<span>{c.kind === 'avatar' ? 'Account avatar' : meta?.label || c.label || c.setting}</span>
														<i>{c.kind === 'avatar' ? 'current picture' : show(c.old)}</i>
														<em>→</em>
														<b>{c.kind === 'avatar' ? 'new picture' : c.kind === 'delete' || c.kind === 'unset' ? 'removed' : show(c.new)}</b>
														<small>{c.name}</small>
													</div>
												);
											})
										) : (
											<span className="gs-mut">Nothing to change: the files already match.</span>
										)}
									</div>
								)}
							</div>
						);
					})}
					{!shown.length && <div className="gs-empty">{list.length ? 'No game matches that.' : 'Every game matches your profile.'}</div>}
				</div>
			</div>
			<div className="ep-note" style={{ marginTop: 12 }}>
				Games are compared with the whole profile, including the extra emulator settings (they are checked in the background, so a long list can take a moment to complete).
			</div>
		</>
	);
}

const TICK = (
	<svg viewBox="0 0 24 24">
		<path d="M5 12.5l4.5 4.5L19 7.5" />
	</svg>
);

/** Footer button: previews nothing itself; the confirm text says what happens, then every differing game is written (backups first). */
function ApplyAll({ list, ask, label, idle }: { list: Diff; ask: Ui['ask']; label?: string; idle?: boolean }) {
	const ui = useUi();
	const [busy, setBusy] = useState('');
	if (!list.length && !idle) return null;
	const run = async () => {
		if (!list.length) return;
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
		<button type="button" className="gs-btn pri" disabled={!!busy || !list.length} onClick={() => void run()}>
			{busy || label || `Apply to ${list.length} game${list.length === 1 ? '' : 's'}…`}
		</button>
	);
}
