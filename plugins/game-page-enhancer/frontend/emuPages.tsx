import { nameHas } from './plainText';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CoverBelt } from './belt';
import { appsOfKind, Fan, Img } from './coverFan';
import { mixed } from './exampleGame';
import { ApplyAll, unique } from './emulatorProfileBits';
import { blockersOf, liveInstall, runAddLists, runFixPaths, runReplaceDlls, TITLES, type BlockerId } from './emulatorHealth';
import { fieldMeta, isOn } from './emulatorMeta';
import type { GameKind } from './gameType';
import { applyChanges, cachedRelease, type Change, differences, getRows, isOlderBuild, isScanning, lastScan, scanProgress, onEmulatorData, planFor, scanGame, scanLibrary, type Family, type Row } from './emulators';
import { useGlide } from './glide';
import { usePrefTick } from './prefBus';
import { getEmuAutoSetup, getEmuProfile, setEmuAutoSetup } from './prefs';

import { Seg, Sw, useUi } from './settingsKit';
import { Fold } from './ui';
import { openGamePage } from './windowFront';
import { SYMBOLS } from './symbols';
import { Nothing } from './nothing';

/**
 * The Emulators pages of the settings window: Games (every game with an emulator and what it needs) and Profile (the emulator profile that used
 * to be a window of its own: the same rows, the same stored values, now a page with topics). Nothing here writes to a game until a button is pressed.
 */

// ---- what the other pages ask for: a filter on Games, a row on Profile ---------------------------------------------------------------------

export type GameFilter = 'all' | 'fix' | 'older' | 'differ';
let filter: GameFilter = 'all';
let focusRow = '';
export const takeFocusRow = () => {
	const r = focusRow;
	focusRow = '';
	return r;
};
const EVT = 'gpe-emu-view';
const fire = () => window.dispatchEvent(new Event(EVT));
export const setGamesFilter = (f: GameFilter) => ((filter = f), fire());
export const setProfileFocus = (id: string) => ((focusRow = id), fire());
export const useView = () => {
	const [, n] = useState(0);
	useEffect(() => {
		const f = () => n((x) => x + 1);
		window.addEventListener(EVT, f);
		return () => window.removeEventListener(EVT, f);
	}, []);
};

const SHOWN = 40;
const LAST = 'gpe-emu-last-scan';
/** The games the last scan found (remembered, so the page can show them before the next scan): the first dozen and how many there were. */
const lastKnown = (): { ids: number[]; n: number } => {
	try {
		const v = JSON.parse(localStorage.getItem(LAST) ?? 'null');
		return v && Array.isArray(v.ids) ? v : { ids: [], n: 0 };
	} catch {
		return { ids: [], n: 0 };
	}
};
const cover = (appid: number) => `https://steamloopback.host/customimages/${appid}p.png`;
const open = openGamePage;

// ---- Games -----------------------------------------------------------------------------------------------------------------------------------

export type State = { row: Row; kind: 'fix' | 'older' | 'differ' | 'ok'; text: string; blockers: BlockerId[]; what: string[] };

function stateOf(row: Row): State {
	const p = getEmuProfile();
	const bl = blockersOf(row);
	const inst = liveInstall(row);
	const what = unique(row.installs.flatMap((i) => differences(i, p)));
	if (bl.length) return { row, kind: 'fix', text: bl.map((b) => TITLES[b.id].title).join(' · '), blockers: bl.map((b) => b.id), what };
	if (inst && isOlderBuild(inst)) return { row, kind: 'older', text: 'A newer emulator build is available', blockers: [], what };
	if (what.length) return { row, kind: 'differ', text: `Differs: ${what.join(', ')}`, blockers: [], what };
	return { row, kind: 'ok', text: 'Matches your profile', blockers: [], what };
}

/** Which games a filter lists. A game that needs a fix or an update can differ from the profile as well: under that filter it is listed for what differs. */
export function under(states: State[], f: GameFilter): State[] {
	if (f === 'differ') return states.filter((s) => s.what.length).map((s) => ({ ...s, kind: 'differ', text: `Differs: ${s.what.join(', ')}`, blockers: [] }));
	return f === 'all' ? states : states.filter((s) => s.kind === f);
}

const ORDER = { fix: 0, older: 1, differ: 2, ok: 3 } as const;

export function EmuGamesPage() {
	useView();
	const ui = useUi();
	const [, tick] = useState(0);
	const [q, setQ] = useState('');
	const [shown, setShown] = useState(SHOWN);
	const [openId, setOpenId] = useState(0);
	const [busy, setBusy] = useState('');
	const [msg, setMsg] = useState('');
	const [plan, setPlan] = useState<Record<number, Change[] | 'busy'>>({});
	useEffect(() => onEmulatorData(() => tick((n) => n + 1)), []);
	usePrefTick();
	const scanned = lastScan() > 0;
	const scanning = isScanning();
	const all = getRows().filter((r) => r.installs.length);
	const states = useMemo(() => all.map(stateOf).sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.row.name.localeCompare(b.row.name)), [all.length, lastScan(), JSON.stringify(getEmuProfile()), cachedRelease()?.tag]); // eslint-disable-line react-hooks/exhaustive-deps
	const n = (k: GameFilter) => under(states, k).length;
	const query = q.trim().toLowerCase();
	const list = under(states, filter).filter((s) => nameHas(s.row.name, query));
	const box = useRef<HTMLDivElement>(null);
	const shot = useGlide(box, `${filter} ${query}`);
	const older = states.filter((s) => s.kind === 'older');

	const finish = (r: { done: number; failed: string[] }, what: string) => setMsg(`${r.done} ${what}${r.done === 1 ? '' : 's'} done${r.failed.length ? `; not done: ${r.failed.slice(0, 4).join('; ')}` : ''}. Every changed file is kept as a .gpe-bak; Undo is on each game’s page.`);
	const act = async (s: State) => {
		setBusy(s.row.name);
		setMsg('');
		try {
			if (s.kind === 'differ') {
				const items = (await planFor(s.row.dir, undefined, getEmuProfile())).filter((i) => i.changes.length);
				const res = await applyChanges(items.flatMap((i) => i.changes));
				await scanGame(s.row.appid);
				ui.saved(res.ok ? `${s.row.name} updated` : 'Could not write');
			} else if (s.kind === 'older') finish(await runReplaceDlls([s.row], setBusy), 'DLL');
			else if (s.blockers.includes('dll')) finish(await runReplaceDlls([s.row], setBusy), 'DLL');
			else if (s.blockers.includes('list')) finish(await runAddLists([s.row], setBusy), 'list');
			else if (s.blockers.includes('path')) finish(await runFixPaths([s.row], setBusy), 'save path');
			else open(s.row.appid);
		} catch {
			setMsg('Stopped: the plugin gave no answer. Scan again to see what is left.');
		} finally {
			setBusy('');
		}
	};
	const label = (s: State) => (s.kind === 'differ' ? 'Apply' : s.kind === 'older' ? 'Update' : s.kind === 'ok' ? 'Open Page' : s.blockers.includes('dll') ? 'Replace The DLL' : s.blockers.includes('list') ? 'Add The List' : s.blockers.includes('path') ? 'Fix The Path' : 'Open Page');
	const direct = (s: State) => s.kind === 'ok' || (s.kind === 'fix' && !s.blockers.some((b) => ['dll', 'list', 'path'].includes(b)));
	const updateAll = async () => {
		if (!older.length) return;
		if (!(await ui.ask({ title: `Update ${older.length} game${older.length === 1 ? '' : 's'}?`, text: 'Their emulator DLL is replaced by the newest build. Each file is copied to .gpe-bak first; every game’s page has Undo.', ok: `Update ${older.length}` }))) return;
		setMsg('');
		try {
			finish(await runReplaceDlls(older.map((s) => s.row), setBusy), 'DLL');
		} catch {
			setMsg('Stopped: the plugin gave no answer. Scan again to see what is left.');
		} finally {
			setBusy('');
		}
	};
	const preview = async (row: Row) => {
		if (openId === row.appid) return setOpenId(0);
		setOpenId(row.appid);
		// read anew each time: the profile or the files may have changed since
		setPlan((s) => ({ ...s, [row.appid]: s[row.appid] ?? 'busy' }));
		try {
			const items = (await planFor(row.dir, undefined, getEmuProfile())).filter((i) => i.changes.length);
			setPlan((s) => ({ ...s, [row.appid]: items.flatMap((i) => i.changes) }));
		} catch {
			setOpenId((id) => (id === row.appid ? 0 : id));
			setMsg('The plugin gave no answer. Try again in a moment.');
		}
	};

	useEffect(() => {
		if (scanned && all.length) localStorage.setItem(LAST, JSON.stringify({ ids: all.slice(0, 14).map((r) => r.appid), n: all.length }));
	}, [scanned, all.length]); // eslint-disable-line react-hooks/exhaustive-deps
	const known = lastKnown();
	const covers = useMemo(() => (known.ids.length ? mixed(known.ids, (i) => i) : appsOfKind('standalone' as GameKind, 14)).map(cover), [known.ids.join()]);
	const at = scanProgress();
	if (!scanned)
		return (
			<div className="gwe">
				<div className="gw-sf gwe-scan">
					{covers.length > 0 && (
						<span className={`gwe-look ${scanning ? 'on' : ''}`}>
							<Fan srcs={covers} />
							{scanning && <CoverBelt srcs={covers} />}
						</span>
					)}
					<div>
						<b>{scanning ? 'Scanning your games…' : 'Not scanned yet'}</b>
						<small>{scanning && at.total ? `${at.done} of ${at.total} games looked at` : known.n ? `Last time ${known.n} games used the Steam emulator. A scan checks each can save its unlocks and matches your profile.` : 'A scan finds the games that use the Steam emulator, and checks that each can save its unlocks and matches your profile.'}</small>
					</div>
					<button type="button" className="gs-btn pri" disabled={scanning} onClick={() => void scanLibrary()}>
						{scanning ? 'Scanning…' : 'Scan Games'}
					</button>
				</div>
			</div>
		);
	const fine = list.filter((s) => s.kind === 'ok');
	const todo = list.filter((s) => s.kind !== 'ok');
	const visible = filter === 'all' && !query ? [...todo, ...fine.slice(0, Math.max(0, shown - todo.length))] : list.slice(0, shown);
	const rest = list.length - visible.length;
	return (
		<div className="gwe gwe-use">
			<div className="gwe-bar">
				<Seg
					view
					opts={[
						{ v: 'all', l: 'All', n: String(n('all')) },
						{ v: 'fix', l: 'Need A Fix', n: String(n('fix')) },
						{ v: 'older', l: 'Older Build', n: String(n('older')) },
						{ v: 'differ', l: 'Differ From Profile', n: String(n('differ')) },
					]}
					value={filter}
					onChange={(v) => (shot(), box.current?.scrollTo({ top: 0 }), setGamesFilter(v as GameFilter), setShown(SHOWN))}
					label="Which games"
				/>
				<i className="gs-sp" />
				<label className="gwe-auto" data-tip="Does a game’s waiting steps when you open its page: save path, achievement list, stats, old unlocks. Each step is backed up first.">
					<span>Set up by itself</span>
					<Sw on={getEmuAutoSetup()} label="Set games up by themselves" onChange={(v) => (setEmuAutoSetup(v), ui.saved())} />
				</label>
				<div className="gs-search gwe-q">
					<input value={q} placeholder="Search" onChange={(e) => (shot(), setQ(e.target.value), setShown(SHOWN))} style={{ paddingLeft: 12 }} />
				</div>
				{older.length > 1 && (
					<button type="button" className="gs-btn" disabled={!!busy} onClick={() => void updateAll()}>
						Update All {older.length}
					</button>
				)}
				<button type="button" className="gs-btn" disabled={scanning || !!busy} onClick={() => void scanLibrary()}>
					{scanning ? 'Scanning…' : 'Scan Again'}
				</button>
			</div>
			{(busy || msg) && <p className="gwe-msg">{busy ? `Working: ${busy}` : msg}</p>}
			<div className="gw-sf gwe-list" ref={box}>
				{visible.map((s) => {
					const id = s.row.appid;
					return (
						<div key={id} data-k={id} className={`gwe-g ${openId === id ? 'open' : ''}`}>
							<div className="gwe-gh">
								<span className="gwe-cv">
									<Img src={cover(id)} fallback={cover(id).replace(/p\.png$/, 'p.jpg')} />
								</span>
								<span className="gwe-tx">
									<b>{s.row.name}</b>
									<small>{s.text}</small>
								</span>
								{s.kind === 'differ' && (
									<button type="button" className="gwe-chev" aria-expanded={openId === id} aria-label="Show what would change" onClick={() => void preview(s.row)}>
										<svg viewBox="0 0 24 24">
											<path d={SYMBOLS.fold} />
										</svg>
									</button>
								)}
								<span className={`gwe-mk ${s.kind}`} aria-hidden="true">
									{s.kind === 'ok' ? '✓' : '!'}
								</span>
								<button type="button" className="gs-btn" disabled={!!busy && !direct(s)} onClick={() => (direct(s) ? open(id) : void act(s))}>
									{busy === s.row.name ? 'Working…' : label(s)}
								</button>
							</div>
							<Fold>
								{openId === id && (
									<div className="gwe-pv">
										{plan[id] === 'busy' || !plan[id] ? (
											<span>Reading the files…</span>
										) : (plan[id] as Change[]).length ? (
											(plan[id] as Change[]).map((c, i) => {
												const meta = c.key ? fieldMeta(c.key, c.sec ?? '', c.new) : null;
												const show = (v: string | null | undefined) => (v === undefined || v === null || v === '' ? 'not set' : meta?.type === 'bool' ? (isOn(v) ? 'On' : 'Off') : v);
												return (
													<div className="gwe-pvr" key={i}>
														<span>{c.kind === 'avatar' ? 'Account avatar' : meta?.label || c.label || c.setting}</span>
														<i>{c.kind === 'avatar' ? 'current picture' : show(c.old)}</i>
														<em>→</em>
														<b>{c.kind === 'avatar' ? 'new picture' : c.kind === 'delete' || c.kind === 'unset' ? 'removed' : show(c.new)}</b>
													</div>
												);
											})
										) : (
											<span>Nothing to change: the files already match.</span>
										)}
									</div>
								)}
							</Fold>
						</div>
					);
				})}
				{!list.length && <Nothing>{query ? 'No game matches that.' : 'Nothing here.'}</Nothing>}
				{rest > 0 && (
					<button type="button" className="gwe-more" onClick={() => setShown(shown + SHOWN)}>
						{filter === 'all' && !query ? `${rest} more, all fine` : `Show ${Math.min(rest, SHOWN)} More (${rest})`}
					</button>
				)}
			</div>
			{n('differ') > 0 && filter === 'differ' && <ApplyAll list={under(states, 'differ').map((s) => ({ row: s.row, what: s.what, fams: unique(s.row.installs.map((i) => i.family)) as Family[] }))} ask={ui.ask} />}
		</div>
	);
}
