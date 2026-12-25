import { useEffect, useRef, useState, type ReactNode } from 'react';
import { backupInfo, mb, runBackup, runRestore, scanRestore, type BackupInfo, type Progress, type RestoreScan } from './artBackup';
import { openFolder, pickFolder } from './backupFolder';
import { importParts, PARTS, partsIn, type PartId } from './backupParts';
import { asJson } from './bridge';
import { coverOf, Fan } from './coverFan';
import { GamePic } from './gamePic';
import { getOverride } from './matchStore';
import { changeSnapshotFolder } from './emulatorSnapshot';
import { getRows } from './emulators';
import { gamesWithPictures } from './exampleGame';
import { usePrefTick } from './prefBus';
import { getArtBackupAuto, getArtBackupFolder, getEmuRoot, getEmuSnapshots, getSetBackupAuto, getSetBackupFolder, setArtBackupAuto, setArtBackupFolder, setEmuSnapshots, setSetBackupAuto, setSetBackupFolder, getSaveCopiesAuto, getSaveCopiesCap, setSaveCopiesAuto, setSaveCopiesCap } from './prefs';
import { backupSettingsNow, listSettingsBackups, readSettingsBackup, type SavedBackup } from './settingsBackup';
import { lastAutoCopy, saveJob, saveWhy, when as day } from './saveCopies';
import { InfoDot, Inp, Sel, Sw, useUi } from './settingsKit';
import { bytesText } from './installPlaces';

/**
 * Settings > Modules & backup > Backups: four cards, two in a row, each in the same order: title, state, what it holds, folder, switch,
 * (parts), buttons at the bottom. Only the settings card has the red button.
 */

const backupName = (n: string) => {
	const m = /(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/.exec(n);
	return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : n;
};
const when = (t?: number) => (t ? new Date(t * 1000).toLocaleString() : 'never');

type CardProps = {
	art: ReactNode;
	title: string;
	state: string;
	warn?: boolean;
	holds: string;
	folder: string;
	onFolder: (v: string) => void;
	def?: string;
	openPath?: string;
	sw: ReactNode;
	chips?: ReactNode;
	/** Opened (Restore): takes the place of the folder and the chips, its buttons that of the buttons. The card keeps its height. */
	extra?: ReactNode;
	children?: ReactNode;
	/** What the card shows now ('' = its settings): a change fades the new text and buttons in. */
	mode?: string;
};
/** The picture takes whatever height the settings leave over, so a new row costs picture, never a scroll bar. */
function Card({ art, title, state, warn, holds, folder, onFolder, def, openPath, sw, chips, extra, children, mode = '' }: CardProps) {
	const row = useRef<HTMLDivElement>(null);
	const was = useRef(mode);
	useEffect(() => {
		// the pressed button is gone after a swap: the keyboard goes on from the new row
		if (was.current !== mode) row.current?.querySelector('button')?.focus({ preventScroll: true });
		was.current = mode;
	}, [mode]);
	return (
		<section className="gw-sf gwb-card" data-r={`bk-${title.toLowerCase().split(' ')[0]}`}>
			<div className="gwb-head">
				<div className="gwb-art" aria-hidden="true">{art}</div>
				<div className="gwb-tt">
					<b className="gwb-ti">{title}</b>
					<small className={'gwb-st' + (warn ? ' gwb-err' : '')} role="status" data-tip={state.length > 80 ? state : undefined}>{state}</small>
				</div>
			</div>
			<div className="gwb-body">
				<p className="gwb-ho gwb-in" key={mode}>{holds}</p>
				<div className={'gwb-mid' + (extra ? ' ex' : '')}>
					<div className="gwb-set" aria-hidden={!!extra}>
						<div className="gwb-fo">
							<Inp value={folder} onCommit={onFolder} ph={def || 'Default folder'} wide label={`Folder for ${title}`} />
							<button type="button" className="gs-btn" onClick={() => void pickFolder(`Folder for ${title}`, folder || openPath || '').then((p) => p && onFolder(p))}>
								Browse…
							</button>
							<button type="button" className="gs-btn" disabled={!folder && !openPath} onClick={() => openFolder(folder || openPath || '')}>
								Open
							</button>
							<button type="button" className="gs-btn gh" disabled={!folder} data-tip={folder ? 'Back to the default folder' : 'This is the default folder'} onClick={() => onFolder('')}>
								Default
							</button>
						</div>
						{chips}
					</div>
					{extra && <div className="gwb-in" key={mode}>{extra}</div>}
				</div>
				<div className="gwb-bt gwb-in" key={'b' + mode} ref={row}>
					{children}
					{!extra && <div className="gwb-sw">{sw}</div>}
				</div>
			</div>
		</section>
	);
}

/** A game's wide picture behind a card's title. */
const Hero = ({ appid }: { appid?: number }) => (appid ? <GamePic appid={appid} real={getOverride(appid) ?? 0} kind="hero" /> : null);
const playedAt = (id: number): number => (window as any).appStore?.GetAppOverviewByAppID?.(id)?.rt_last_time_played || 0;
/** Games with pictures of their own, the one played last first: the page shows what the user is busy with. */
const recent = () => gamesWithPictures().map((x) => ({ ...x, at: playedAt(x.appid) })).sort((a, b) => b.at - a.at);
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

const Line = ({ label, children }: { label: string; children: ReactNode }) => (
	<div className="gwb-ln">
		<span>{label}</span>
		{children}
	</div>
);

const flip = (set: Set<PartId>, id: PartId) => {
	const n = new Set(set);
	if (n.has(id)) n.delete(id);
	else n.add(id);
	return n;
};

function SettingsCard() {
	const ui = useUi();
	const tick = usePrefTick();
	const [sel, setSel] = useState<Set<PartId>>(new Set(['matches', 'links', 'prefs', 'memory']));
	const [status, setStatus] = useState('');
	const [auto, setAuto] = useState(getSetBackupAuto());
	const [folder, setFolder] = useState(getSetBackupFolder());
	const [saved, setSaved] = useState<{ dir: string; files: SavedBackup[] } | null>(null);
	const [restoring, setRestoring] = useState(false);
	const [loaded, setLoaded] = useState<{ file: any; has: PartId[]; pick: Set<PartId>; name: string } | null>(null);
	const fileRef = useRef<HTMLInputElement | null>(null);
	useEffect((): void => (setAuto(getSetBackupAuto()), setFolder(getSetBackupFolder())), [tick]);
	const refresh = (): void => void listSettingsBackups().then(setSaved);
	useEffect(refresh, []);
	const changeFolder = async (next: string) => {
		const old = folder;
		const oldList = await listSettingsBackups();
		setSetBackupFolder(next);
		setFolder(next);
		refresh();
		ui.saved();
		if (!oldList.files.length || old === next) return;
		const n = oldList.files.length;
		if (!(await ui.ask({ title: 'Bring the old copies along?', text: `The previous folder holds ${n} backup${n === 1 ? '' : 's'}. Move them into the new folder? (Cancel leaves them where they are.)`, ok: 'Move them' }))) return;
		const r = asJson<{ ok: boolean; count?: number; error?: string }>(await backend.settings_backup_transfer(old, next, 'move'));
		setStatus(r.ok ? `Moved ${r.count} backup${r.count === 1 ? '' : 's'} to the new folder.` : 'Could not move them: ' + (r.error ?? 'unknown error'));
		refresh();
	};
	const saveNow = async () => {
		if (!sel.size) return setStatus('Pick at least one thing to back up.');
		setStatus((await backupSettingsNow(false, PARTS.map((p) => p.id).filter((id) => sel.has(id)))).text);
		refresh();
	};
	const openSaved = async (name: string) => {
		const file = await readSettingsBackup(name);
		const has = file ? partsIn(file) : [];
		if (!file || !has.length) return setStatus('Could not read ' + name + '.');
		setLoaded({ file, has, pick: new Set(has), name });
	};
	const restoreNow = async () => {
		if (!loaded) return;
		const ids = loaded.has.filter((id) => loaded.pick.has(id));
		if (!ids.length) return setStatus('Pick at least one thing to restore.');
		if (!(await ui.ask({ title: 'Restore from this copy?', text: `${ids.length} part${ids.length === 1 ? '' : 's'} of ${backupName(loaded.name)} replace what you have now.`, ok: 'Restore', danger: true }))) return;
		try {
			const err = await importParts(loaded.file, ids);
			setStatus(err ? `Restored with problems: ${err}` : `Restored ${ids.length} part${ids.length === 1 ? '' : 's'}. Reopen a page to see the new values.`);
			setLoaded(null);
			setRestoring(false);
		} catch (e) {
			setStatus('Restore failed: ' + String(e));
		}
	};
	const newest = saved?.files[0];
	return (
		<Card
			art={<span className="gwb-tiles">{['M4 5h16v14H4zM4 10h16', 'M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700', 'M4 8h9M17 8h3M4 16h3M11 16h9M15 6v4M9 14v4'].map((d) => <span key={d} className="gwb-tile"><svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg></span>)}</span>}
			title="Settings"
			mode={!restoring ? '' : loaded ? 'pick' : 'list'}
			state={status || (newest ? `Newest copy: ${backupName(newest.name)} · ${saved!.files.length} in the folder` : 'Never backed up')}
			holds={!restoring ? 'Settings, matches and links in one file. Never your Steam Web API key.' : loaded ? `${backupName(loaded.name)}: what should come back?` : 'Which copy? The newest is first.'}
			folder={folder}
			onFolder={(v) => void changeFolder(v)}
			def={saved?.dir}
			openPath={saved?.dir}
			sw={
				<Line label="Back up when something changed">
					<Sw on={auto} label="Back up settings automatically" onChange={(v) => (setSetBackupAuto(v), setAuto(v), ui.saved())} />
				</Line>
			}
			chips={
				<div className="gwb-chips">
					<span>In each copy</span>
					{PARTS.map((p) => (
						<button key={p.id} type="button" className="gs-chip" aria-pressed={sel.has(p.id)} data-tip={p.hint} onClick={() => setSel((s) => flip(s, p.id))}>
							{p.label}
						</button>
					))}
				</div>
			}
			extra={
				restoring && (
					<div className="gwb-rs">
						<div className="gwb-chips">
							{loaded
								? PARTS.filter((p) => loaded.has.includes(p.id)).map((p) => (
										<button key={p.id} type="button" className="gs-chip" aria-pressed={loaded.pick.has(p.id)} data-tip={p.hint} onClick={() => setLoaded((l) => (l ? { ...l, pick: flip(l.pick, p.id) } : l))}>
											{p.label}
										</button>
									))
								: (saved?.files ?? []).slice(0, 6).map((f) => (
										<button key={f.name} type="button" className="gs-chip" onClick={() => void openSaved(f.name)}>
											{backupName(f.name)}
										</button>
									))}
							{!loaded && !saved?.files.length && <small>No copies in the folder yet.</small>}
						</div>
						<input
							ref={fileRef}
							type="file"
							accept="application/json"
							style={{ display: 'none' }}
							onChange={(e) => {
								const f = e.target.files?.[0];
								e.target.value = '';
								if (!f) return;
								f.text()
									.then((t) => {
										const file = JSON.parse(t);
										const has = partsIn(file);
										if (!has.length) return setStatus('That file is not a Steam Nativefier backup.');
										setLoaded({ file, has, pick: new Set(has), name: f.name });
									})
									.catch((er: unknown) => setStatus('Could not read that file: ' + String(er)));
							}}
						/>
					</div>
				)
			}
		>
			{!restoring ? (
				<button type="button" className="gs-btn pri" onClick={() => void saveNow()}>Back Up Now</button>
			) : loaded ? (
				<>
					<button type="button" className="gs-btn pri" onClick={() => void restoreNow()}>Restore Picked</button>
					<button type="button" className="gs-btn" onClick={() => setLoaded(null)}>Back</button>
				</>
			) : (
				<button type="button" className="gs-btn" onClick={() => fileRef.current?.click()}>From A File…</button>
			)}
			<button type="button" className="gs-btn" onClick={() => (setRestoring((x) => !x), setLoaded(null))}>{restoring ? 'Close' : 'Restore…'}</button>
		</Card>
	);
}

function ArtCard() {
	const ui = useUi();
	const tick = usePrefTick();
	const [folder, setFolder] = useState(getArtBackupFolder());
	const [auto, setAuto] = useState(getArtBackupAuto());
	const [info, setInfo] = useState<BackupInfo | null>(null);
	const [root, setRoot] = useState('');
	const [busy, setBusy] = useState(false);
	const [prog, setProg] = useState<Progress | null>(null);
	const [msg, setMsg] = useState('');
	const [rs, setRs] = useState<RestoreScan | null>(null);
	useEffect((): void => (setFolder(getArtBackupFolder()), setAuto(getArtBackupAuto())), [tick]);
	const load = async (f = getArtBackupFolder()) => {
		setInfo(await backupInfo(f));
		if (!root) setRoot((await backupInfo('')).root ?? '');
	};
	useEffect(() => void load(), []); // eslint-disable-line react-hooks/exhaustive-deps
	const back = async () => {
		setBusy(true);
		setMsg('');
		const r = await runBackup(setProg);
		setProg(null);
		setMsg(r.text);
		setBusy(false);
		await load();
	};
	const restore = async (names: string[], all: boolean) => {
		if (all && !(await ui.ask({ title: 'Restore every picture?', text: `${names.length} files go back into Steam’s artwork folder. Pictures that differ are replaced; the replaced ones are kept in the backup’s history.`, ok: 'Restore all', danger: true }))) return;
		setBusy(true);
		const r = await runRestore(getArtBackupFolder(), names, setProg);
		setProg(null);
		setMsg(r.text);
		setBusy(false);
		setRs(await scanRestore(getArtBackupFolder()));
	};
	const scanText = rs ? (rs.ok ? `The copy holds ${rs.total} files: ${rs.missing.length} gone from Steam’s folder, ${rs.differ.length} differ.` : rs.error ?? 'No backup to restore from.') : '';
	const covers = recent().slice(0, 8).map((g) => coverOf(g.appid));
	return (
		<Card
			art={<Fan srcs={covers} />}
			title="Artwork"
			mode={rs?.ok ? 'restore' : ''}
			state={busy && prog ? `${prog.phase}… ${prog.done}/${prog.total}` : msg || (rs && !rs.ok ? scanText : '') || (info?.exists ? `Last backup ${when(info.last)} · ${info.files} files · ${mb(info.bytes ?? 0)}` : 'Never backed up')}
			holds="Covers, heroes, logos and icons. A replaced picture is kept too."
			folder={folder}
			onFolder={(v) => (setArtBackupFolder(v), setFolder(v), setRs(null), ui.saved(), void load(v))}
			def={root}
			openPath={root}
			sw={
				<Line label="Back up once a day">
					<Sw on={auto} label="Back up artwork automatically" onChange={(v) => (setArtBackupAuto(v), setAuto(v), ui.saved())} />
				</Line>
			}
			extra={
				rs?.ok && (
					<div className="gwb-rs">
						<span>{scanText}</span>
					</div>
				)
			}
		>
			{rs?.ok ? (
				<>
					<button type="button" className="gs-btn" disabled={busy || !rs.missing.length} onClick={() => void restore(rs.missing, false)}>{`Restore Missing (${rs.missing.length})`}</button>
					<button type="button" className="gs-btn" disabled={busy || !(rs.missing.length + rs.differ.length)} onClick={() => void restore([...rs.missing, ...rs.differ], true)}>{`Restore All (${rs.missing.length + rs.differ.length})…`}</button>
					<button type="button" className="gs-btn" disabled={busy} onClick={() => setRs(null)}>Close</button>
				</>
			) : (
				<>
					<button type="button" className="gs-btn" disabled={busy} onClick={() => void back()}>{busy ? 'Working…' : 'Back Up Now'}</button>
					<button type="button" className="gs-btn" disabled={busy} onClick={() => void scanRestore(getArtBackupFolder()).then(setRs)}>Restore…</button>
				</>
			)}
		</Card>
	);
}

function EmuCard() {
	const ui = useUi();
	const tick = usePrefTick();
	const [on, setOn] = useState(getEmuSnapshots());
	const [folder, setFolder] = useState(getEmuRoot());
	const [msg, setMsg] = useState('');
	useEffect((): void => (setOn(getEmuSnapshots()), setFolder(getEmuRoot())), [tick]);
	const covered = getRows().filter((r) => r.installs.length);
	const last = lastAutoCopy()?.game;
	const pics = recent();
	// the covered game played last; none yet: a recent one that is not the picture of "Saved games"
	const hero = [...covered].sort((a, b) => playedAt(b.appid) - playedAt(a.appid))[0]?.appid ?? (pics.slice(1).find((x) => plain(x.name) !== plain(last ?? '')) ?? pics[0])?.appid;
	return (
		<Card
			art={<Hero appid={hero} />}
			title="Steam Emulator Files"
			state={msg || (covered.length ? `${covered.length} ${covered.length === 1 ? 'game' : 'games'} covered` : 'No games scanned yet')}
			holds="Steam emulator files, restored from the game page widget."
			folder={folder}
			onFolder={(v) => void changeSnapshotFolder(v).then((t) => (setFolder(v), setMsg(t), ui.saved()))}
			openPath={folder}
			sw={
				<Line label="Keep a copy for each game">
					<Sw on={on} label="Keep a copy of each game’s emulator files" onChange={(v) => (setEmuSnapshots(v), setOn(v), ui.saved())} />
				</Line>
			}
		/>
	);
}

type Use = { ok?: boolean; root: string; there: boolean; drive: boolean; games: number; copies: number; bytes: number; at: number; game: string; top?: { game: string; bytes: number }[] };
const ROOM = [512, 1024, 2048, 5120, 10240, 0].map((v) => ({ v, l: v ? bytesText(v * 1048576) : 'No limit' }));

function SavesCard() {
	const ui = useUi();
	const tick = usePrefTick();
	const [auto, setAuto] = useState(getSaveCopiesAuto());
	const [cap, setCap] = useState(getSaveCopiesCap());
	const [folder, setFolder] = useState('');
	const [use, setUse] = useState<Use | null>(null);
	const [msg, setMsg] = useState('');
	const [busy, setBusy] = useState(false);
	useEffect((): void => (setAuto(getSaveCopiesAuto()), setCap(getSaveCopiesCap())), [tick]);
	const load = async () => {
		setFolder(asJson<{ root?: string }>(await backend.save_root('-')).root ?? '');
		const r = (await saveJob('usage', {})) as unknown as Use;
		if (r.ok) setUse(r);
	};
	useEffect(() => void load(), []); // eslint-disable-line react-hooks/exhaustive-deps
	const move = async (to: string) => {
		if (busy) return;
		setBusy(true);
		setMsg('Copying your copies to the new folder…');
		const old = use;
		try {
			const r = (await saveJob('relocate', { to })) as { ok?: boolean; why?: string; what?: string; moved?: number; skipped?: number };
			if (r.ok) {
				const from = asJson<{ root?: string }>(await backend.save_root('-')).root ?? '';
				await backend.save_root(to);
				// only now, and only the copies whose twin in the new folder reads back the same
				const g = (await saveJob('retire', { from })) as unknown as { ok?: boolean; gone?: number; left?: number };
				ui.saved();
				setMsg([r.moved ? `${r.moved} ${r.moved === 1 ? 'copy' : 'copies'} moved and checked.${g.ok && !g.left ? '' : ' What could not be checked stays in the old folder.'}` : old && !old.drive ? 'New copies go here. The old folder is not connected, so its copies stay there.' : 'New copies go here.', r.skipped ? `${r.skipped} damaged ${r.skipped === 1 ? 'one was' : 'ones were'} not copied.` : ''].filter(Boolean).join(' '));
			} else setMsg(`The folder was not changed. ${saveWhy(r.why, r.what)}`);
		} catch {
			setMsg('The folder was not changed: no answer. Your copies are all still there.');
		}
		await load().catch(() => undefined);
		setBusy(false);
	};
	const last = lastAutoCopy();
	const failed = !msg && !!last?.why;
	const state = msg || (failed ? `${last!.game} was not copied (${day(last!.at)}). ${saveWhy(last!.why, last!.what)}` : !use ? 'Looking…' : !use.drive ? 'The drive with your copies is not connected' : use.copies ? `Last: ${use.game}, ${day(use.at)} · ${use.copies} ${use.copies === 1 ? 'copy' : 'copies'} · ${bytesText(use.bytes)}` : 'No copies yet');
	const pics = recent();
	const hero = (use?.game && pics.find((x) => plain(x.name) === plain(use.game))) || pics[0];
	return (
		<Card
			art={<Hero appid={hero?.appid} />}
			title="Saved Games"
			state={state}
			warn={failed || use?.drive === false}
			holds="Checked copies, for “Earlier Saves” in a game’s menu."
			folder={folder}
			onFolder={(v) => void move(v)}
			def={folder ? '' : use?.root}
			openPath={use?.there ? use.root : ''}
			chips={
				<div className="gwb-chips">
					<span>{use?.top?.length ? 'Largest' : 'The first copy is made after you play.'}</span>
					{use?.top?.length ? use.top.map((x) => <i key={x.game} className="gwb-tag" data-tip={x.game.length > 18 ? x.game : undefined}>{x.game}<em>{bytesText(x.bytes)}</em></i>) : null}
				</div>
			}
			sw={
				<Line label="Copy after playing">
					<Sw on={auto} label="Copy the save after playing" onChange={(v) => (setSaveCopiesAuto(v), setAuto(v), ui.saved())} />
				</Line>
			}
		>
			<div className="gwb-room">
				<span>Room per game</span>
				<InfoDot tip="For automatic copies: the oldest make room for new ones. Copies you make yourself always stay. A folder on another drive also protects your saves when this one fails." />
				<Sel opts={ROOM} value={cap} label="Room for each game’s automatic copies" onChange={(v) => (setSaveCopiesCap(Number(v)), setCap(Number(v)), ui.saved())} />
			</div>
		</Card>
	);
}

export function BackupsPage() {
	return (
		<div className="gwb">
			<SettingsCard />
			<SavesCard />
			<ArtCard />
			<EmuCard />
		</div>
	);
}
