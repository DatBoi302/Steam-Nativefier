import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { backupInfo, mb, runBackup, runRestore, scanRestore, type BackupInfo, type Progress, type RestoreScan } from './artBackup';
import { cleanPath, folderOf, home, loadSavesRoot, moveHome, moveKind, stands, under, type Kind } from './backupHome';
import { openFolder, pickFolder } from './backupFolder';
import { importParts, PARTS, partsIn, type PartId } from './backupParts';
import { coverOf, Fan } from './coverFan';
import { breaks } from './diag/breaks';
import { snapshotFill, snapshotGaps, snapshotRestoreAll } from './emulatorSnapshot';
import { getRows, lastScan, onEmulatorData, OWN_FAMILY } from './emulators';
import { gamesWithPictures } from './exampleGame';
import { Stat } from './libraryStats';
import { notifyPrefChanged, usePrefTick } from './prefBus';
import { getArtBackupAuto, getEmuSnapshots, getSetBackupAuto, setArtBackupAuto, setEmuSnapshots, setSetBackupAuto } from './prefs';
import { saveJob, when } from './saveCopies';
import { backupSettingsNow, listSettingsBackups, readSettingsBackup, type SavedBackup } from './settingsBackup';
import { Inp, Sw, useNav, useUi } from './settingsKit';
import { Sym, SYMBOLS, type SymbolName } from './symbols';
import { Fold } from './ui';

/**
 * Backups > Backups: what this plugin makes, and what room it takes. A banner that is always there (main folder, all at once), and a line for each kind; opening one
 * closes the other. Restoring takes the place of what the opened line shows, so nothing grows.
 */

const at = (name: string): number => {
	const m = /(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/.exec(name);
	return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() / 1000 : 0;
};
const n1 = (n: number, one: string, many: string): string => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** Where one kind of backup is kept: in the main folder, or in one of its own. */
export function Where({ kind, title, real, onDone }: { kind: Kind; title: string; /** the folder in use, when it is the default one */ real?: string; onDone: (text: string) => void }) {
	const ui = useUi();
	const [busy, setBusy] = useState(false);
	const now = folderOf(kind);
	const st = stands(kind);
	const h = home();
	const go = async (to: string): Promise<void> => {
		if (busy || !to) return;
		setBusy(true);
		const r = await moveKind(kind, to, onDone);
		setBusy(false);
		onDone(r.text);
		notifyPrefChanged();
		if (r.ok) ui.saved();
	};
	const path = now || real || '';
	return (
		<div className="gwk-where">
			<Sym name="folder" size={15} />
			<bdi data-tip={path.length > 60 ? path : undefined}>{path.replace(/\//g, '\\') || 'The default folder'}</bdi>
			{st !== 'home' && h && (
				<button type="button" className="gs-btn sm" disabled={busy} onClick={() => void go(under(h, kind))}>
					Move Into The Main Folder
				</button>
			)}
			<button type="button" className="gs-btn sm" disabled={busy} onClick={() => void pickFolder(`Folder for ${title}`, path).then(go)}>
				{st === 'own' ? 'Change…' : 'Use Another Folder…'}
			</button>
			<button type="button" className="gs-btn sm gs-ic" disabled={!path} aria-label="Open the folder" data-tip="Open the folder" onClick={() => openFolder(path)}>
				<Sym name="external" size={14} />
			</button>
		</div>
	);
}

/** One colour for a kind: its part of the bar in the banner, and its symbol in the list (checked for colour blindness). */
const TINT = { artwork: '#d95926', saves: '#199e70', settings: '#3987e5' } as Record<string, string>;
type LineProps = { id: string; icon: SymbolName; name: string; state: string; warn?: boolean; size?: string; auto: { on: boolean; label: string; set: (v: boolean) => void }; open: boolean; onOpen: () => void; /** what the tray shows: a change fades the new content in */ mode: string; children: ReactNode; acts: ReactNode };
function Line({ id, icon, name, state, warn, size, auto, open, onOpen, mode, children, acts }: LineProps) {
	const row = useRef<HTMLDivElement>(null);
	const was = useRef(mode);
	useEffect(() => {
		// the pressed button is gone after a swap: the keyboard goes on from the new ones
		if (was.current !== mode) row.current?.querySelector('button')?.focus({ preventScroll: true });
		was.current = mode;
	}, [mode]);
	return (
		<div className={`gwm-m gw-line ${open ? 'open' : ''}`} data-r={`bk-${id}`}>
			<div className="gwk-h gw-lh has" onClick={(e) => !(e.target as HTMLElement).closest('.gwk-sw') && onOpen()}>
				<button type="button" className="gwm-tg gw-arr" aria-expanded={open} aria-label={name}>
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d={SYMBOLS.fold} /></svg>
				</button>
				<span className="gwm-ic" style={{ '--c': TINT[id] } as CSSProperties} aria-hidden="true"><Sym name={icon} size={20} /></span>
				<b>{name}</b>
				<small className={warn ? 'bad' : ''} role="status" data-tip={state.length > 90 ? state : undefined}>{state}</small>
				<span className="gwm-n">{size}</span>
				<span className="gwk-sw" onPointerEnter={(e) => e.currentTarget.parentElement?.setAttribute('data-sw', '')} onPointerLeave={(e) => e.currentTarget.parentElement?.removeAttribute('data-sw')}><Sw on={auto.on} label={auto.label} onChange={auto.set} /></span>
			</div>
			<Fold>
				{open && (
					<div className="gwk-tray gw-kids">
						<div className="gwk-in" key={mode}>{children}</div>
						<div className="gwk-acts gwk-in" key={'b' + mode} ref={row}>{acts}</div>
					</div>
				)}
			</Fold>
		</div>
	);
}

const flip = (set: Set<PartId>, id: PartId): Set<PartId> => {
	const n = new Set(set);
	if (!n.delete(id)) n.add(id);
	return n;
};
type Kid = { open: boolean; onOpen: () => void; round: number; again: () => void };

function SettingsLine({ open, onOpen, round, again, saved }: Kid & { saved: { dir: string; files: SavedBackup[] } | null }) {
	const ui = useUi();
	usePrefTick();
	const [msg, setMsg] = useState('');
	const [restoring, setRestoring] = useState(false);
	const [loaded, setLoaded] = useState<{ file: any; has: PartId[]; pick: Set<PartId>; name: string } | null>(null);
	const fileRef = useRef<HTMLInputElement | null>(null);
	useEffect(() => setMsg(''), [round]);
	const close = (): void => (setLoaded(null), setRestoring(false));
	const take = (file: any, name: string): void => {
		const has = file ? partsIn(file) : [];
		if (!has.length) return setMsg('That file is not a Steam Nativefier backup.');
		setMsg('');
		setLoaded({ file, has, pick: new Set(has), name });
	};
	const restore = async (): Promise<void> => {
		const ids = loaded!.has.filter((id) => loaded!.pick.has(id));
		if (!(await ui.ask({ title: 'Restore From This Copy?', text: `${n1(ids.length, 'part replaces', 'parts replace')} what you have now.`, ok: 'Restore', danger: true }))) return;
		try {
			const err = await importParts(loaded!.file, ids);
			setMsg(err ? `Restored with problems: ${err}` : `Restored ${n1(ids.length, 'part', 'parts')}. Reopen a page to see them.`);
			close();
			notifyPrefChanged();
		} catch (e) {
			setMsg('Restore failed: ' + String(e));
		}
	};
	const files = saved?.files ?? [];
	const nameOf = (n: string): string => (at(n) ? when(at(n)) : n);
	return (
		<Line
			id="settings" icon="sliders" name="Settings" open={open} onOpen={onOpen}
			state={msg || (!saved ? 'Looking…' : files.length ? `${nameOf(files[0].name)} · ${n1(files.length, 'copy', 'copies')}` : 'Never backed up')}
			size={files.length ? mb(files.reduce((n, f) => n + f.size, 0)) : ''}
			auto={{ on: getSetBackupAuto(), label: 'Back up settings automatically', set: (v) => (setSetBackupAuto(v), notifyPrefChanged(), ui.saved()) }}
			mode={loaded ? 'pick' : restoring ? 'list' : ''}
			acts={
				loaded ? (
					<>
						<button type="button" className="gs-btn pri" disabled={!loaded.pick.size} onClick={() => void restore()}>Restore Picked</button>
						<button type="button" className="gs-btn" onClick={() => setLoaded(null)}>Back</button>
					</>
				) : restoring ? (
					<>
						<button type="button" className="gs-btn" onClick={() => fileRef.current?.click()}>From A File…</button>
						<button type="button" className="gs-btn" onClick={close}>Back</button>
					</>
				) : (
					<button type="button" className="gs-btn" onClick={() => setRestoring(true)}>Restore…</button>
				)
			}
		>
			{loaded ? (
				<>
					<p>{nameOf(loaded.name)}: what should come back?</p>
					<div className="gwk-chips">
						{PARTS.filter((p) => loaded.has.includes(p.id)).map((p) => (
							<button key={p.id} type="button" className="gs-chip" aria-pressed={loaded.pick.has(p.id)} data-tip={p.hint} onClick={() => setLoaded((l) => l && { ...l, pick: flip(l.pick, p.id) })}>{p.label}</button>
						))}
					</div>
				</>
			) : restoring ? (
				<>
					<p>{files.length > 8 ? 'Which copy? Older ones open from a file.' : files.length ? 'Which copy?' : 'No copies in the folder yet. A file you saved works too.'}</p>
					<div className="gwk-chips">
						{files.slice(0, 8).map((f) => (
							<button key={f.name} type="button" className="gs-chip" onClick={() => void readSettingsBackup(f.name).then((x) => take(x, f.name))}>{nameOf(f.name)}</button>
						))}
					</div>
				</>
			) : (
				<>
					<p>Settings, matches, links and icon records in one file. The newest 20 stay. Your Steam key is never in it.</p>
					<Where kind="settings" title="Settings" real={saved?.dir} onDone={(t) => (setMsg(t), again())} />
				</>
			)}
			<input
				ref={fileRef} type="file" accept="application/json" style={{ display: 'none' }}
				onChange={(e) => {
					const f = e.target.files?.[0];
					e.target.value = '';
					if (f) void f.text().then((t) => take(JSON.parse(t), f.name)).catch((): void => setMsg('That file cannot be read.'));
				}}
			/>
		</Line>
	);
}

function ArtLine({ open, onOpen, round, again, info, say }: Kid & { info: BackupInfo | null; say: string }) {
	const ui = useUi();
	usePrefTick();
	const [msg, setMsg] = useState('');
	const [busy, setBusy] = useState(false);
	const [rs, setRs] = useState<RestoreScan | null>(null);
	useEffect(() => setMsg(''), [round]);
	const step = (p: Progress): void => setMsg(`${p.phase}… ${p.done} of ${p.total}`);
	const look = async (): Promise<void> => {
		setBusy(true);
		const r = await scanRestore(cleanPath(folderOf('artwork')));
		setBusy(false);
		if (r.ok) setRs(r);
		else setMsg('There is no backup to restore from.');
	};
	const restore = async (names: string[], all: boolean): Promise<void> => {
		if (all && !(await ui.ask({ title: 'Restore Every Picture?', text: `${n1(names.length, 'file goes', 'files go')} back into Steam’s artwork folder. Pictures that get replaced are kept in the backup.`, ok: 'Restore All', danger: true }))) return;
		setBusy(true);
		const r = await runRestore(cleanPath(folderOf('artwork')), names, step);
		setMsg(r.text);
		setBusy(false);
		setRs(null);
	};
	return (
		<Line
			id="artwork" icon="art" name="Artwork" open={open} onOpen={onOpen}
			state={say || msg || (!info ? 'Looking…' : info.exists ? `${info.last ? when(info.last) : 'Not finished yet'} · ${n1(info.files ?? 0, 'picture', 'pictures')}` : 'Never backed up')}
			size={info?.exists ? mb(info.bytes ?? 0) : ''}
			auto={{ on: getArtBackupAuto(), label: 'Back up artwork automatically', set: (v) => (setArtBackupAuto(v), notifyPrefChanged(), ui.saved()) }}
			mode={rs ? 'restore' : ''}
			acts={
				rs ? (
					<>
						<button type="button" className="gs-btn pri" disabled={busy || !rs.missing.length} onClick={() => void restore(rs.missing, false)}>Restore Missing</button>
						<button type="button" className="gs-btn" disabled={busy || !(rs.missing.length + rs.differ.length)} onClick={() => void restore([...rs.missing, ...rs.differ], true)}>Restore All…</button>
						<button type="button" className="gs-btn" disabled={busy} onClick={() => setRs(null)}>Back</button>
					</>
				) : (
					<button type="button" className="gs-btn" disabled={busy || !!say} onClick={() => void look()}>Restore…</button>
				)
			}
		>
			{rs ? (
				<>
					<p>{rs.missing.length + rs.differ.length ? 'Compared with the pictures Steam has now:' : 'Steam still has every picture of the backup.'}</p>
					<div className="gwk-stats">
						<Stat n={rs.missing.length.toLocaleString()} l="Missing" />
						<Stat n={rs.differ.length.toLocaleString()} l="Changed" />
						<Stat n={(rs.total - rs.missing.length - rs.differ.length).toLocaleString()} l="The Same" />
					</div>
				</>
			) : (
				<>
					<p>Covers, headers, logos and icons. A picture you replace is kept too.</p>
					<Where kind="artwork" title="Artwork" real={info?.root} onDone={(t) => (setMsg(t), again())} />
				</>
			)}
		</Line>
	);
}

type Gap = Awaited<ReturnType<typeof snapshotGaps>>[number];
function EmuLine({ open, onOpen, round, again }: Kid) {
	const ui = useUi();
	usePrefTick();
	const [msg, setMsg] = useState('');
	const [busy, setBusy] = useState(false);
	const [gaps, setGaps] = useState<Gap[] | null>(null);
	useEffect(() => setMsg(''), [round]);
	const covered = getRows().filter((r) => r.installs.some((i) => i.family === OWN_FAMILY && i.settings)).length;
	const known = lastScan() > 0;
	const [, redraw] = useState(0);
	useEffect(() => onEmulatorData(() => redraw((n) => n + 1)), []);
	const look = async (): Promise<void> => {
		setBusy(true);
		setGaps(await snapshotGaps((d, t) => setMsg(`Looking through your games… ${d} of ${t}`)));
		if (!known) setMsg('');
		setBusy(false);
	};
	const fix = async (g: Gap): Promise<void> => {
		setBusy(true);
		const r = await snapshotRestoreAll(g.keys, g.dir);
		setMsg(r.ok ? `${g.name}: ${n1(r.restored, 'file', 'files')} back.` : `${g.name}: ${r.error ?? 'could not be restored.'}`);
		await look();
	};
	return (
		<Line
			id="emu" icon="emulator" name="Steam Emulator Files" open={open} onOpen={onOpen}
			state={msg || (!known ? 'Your games were not looked through yet' : covered ? n1(covered, 'game', 'games') : 'No game uses it')}
			auto={{ on: getEmuSnapshots(), label: 'Keep a copy of each game’s emulator files', set: (v) => (setEmuSnapshots(v), notifyPrefChanged(), ui.saved()) }}
			mode={gaps ? 'restore' : ''}
			acts={gaps ? <button type="button" className="gs-btn" disabled={busy} onClick={() => setGaps(null)}>Back</button> : <button type="button" className="gs-btn" disabled={busy || (known && !covered)} onClick={() => void look()}>{busy ? 'Looking…' : 'Restore…'}</button>}
		>
			{gaps ? (
				<>
					<p>{gaps.length ? 'These games lost files. Click one to put them back.' : 'Every game still has its files.'}</p>
					<div className="gwk-chips">
						{gaps.slice(0, 10).map((g) => (
							<button key={g.appid} type="button" className="gs-chip" disabled={busy} onClick={() => void fix(g)}>{`${g.name}, ${n1(g.missing, 'file', 'files')}`}</button>
						))}
					</div>
				</>
			) : (
				<>
					<p>A game update can remove these files. The copy brings them back.</p>
					<Where kind="emu" title="Steam Emulator Files" onDone={(t) => (setMsg(t), again())} />
				</>
			)}
		</Line>
	);
}

type Saves = { copies: number; bytes: number; games: number };
/** Saved games have a page of their own: this line says what is there and leads to it. */
function SavesLine({ saves }: { saves: Saves | null }) {
	const { go } = useNav();
	return (
		<div className="gwm-m gw-line">
			<div className="gwk-h gw-lh has" onClick={() => go('data.saves')}>
				<i />
				<span className="gwm-ic" style={{ '--c': TINT.saves } as CSSProperties} aria-hidden="true"><Sym name="game" size={20} /></span>
				<b>Saved Games</b>
				<small>{!saves ? 'Looking…' : saves.copies ? `${n1(saves.games, 'game', 'games')} · ${n1(saves.copies, 'copy', 'copies')}` : 'No copies yet'}</small>
				<span className="gwm-n">{saves?.copies ? mb(saves.bytes) : ''}</span>
				<button type="button" className="gwk-go" aria-label="Saved Games"><Sym name="right" size={16} /></button>
			</div>
		</div>
	);
}

export function BackupsPage() {
	const ui = useUi();
	usePrefTick();
	const [open, setOpen] = useState('');
	const [round, setRound] = useState(0);
	const [saved, setSaved] = useState<{ dir: string; files: SavedBackup[] } | null>(null);
	const [info, setInfo] = useState<BackupInfo | null>(null);
	const [saves, setSaves] = useState<Saves | null>(null);
	const [busy, setBusy] = useState(false);
	const [msg, setMsg] = useState('');
	const [artSay, setArtSay] = useState('');
	const [covers] = useState(() => gamesWithPictures().map((x) => ({ ...x, k: Math.random() })).sort((a, b) => a.k - b.k).slice(0, 4).map((g) => coverOf(g.appid)));
	const load = async (): Promise<void> => {
		await loadSavesRoot().catch(() => undefined);
		setSaved(await listSettingsBackups());
		const i = await backupInfo(folderOf('artwork'));
		setInfo(i);
		const u = (await saveJob('usage', {})) as unknown as { ok?: boolean; copies: number; bytes: number; each?: Array<{ game: string; copies: number }> };
		setSaves({ copies: u.ok ? u.copies : 0, bytes: u.ok ? u.bytes : 0, games: new Set((Array.isArray(u.each) ? u.each : []).filter((e) => e.copies).map((e) => e.game)).size });
	};
	useEffect(() => void load(), []); // eslint-disable-line react-hooks/exhaustive-deps
	const h = home();
	const all = getSetBackupAuto() && getArtBackupAuto() && getEmuSnapshots();
	const setAll = (v: boolean): void => (setSetBackupAuto(v), setArtBackupAuto(v), setEmuSnapshots(v), notifyPrefChanged(), ui.saved());
	const change = async (to: string): Promise<void> => {
		const next = cleanPath(to);
		if (busy || !next || next === h) return;
		if (!(await ui.ask({ title: 'Use This Folder?', text: 'Your backups are copied there and checked first. Whatever has its own folder stays where it is.', ok: 'Use It' }))) return void notifyPrefChanged();
		setBusy(true);
		const r = await moveHome(next, setMsg);
		setMsg(r.text);
		setBusy(false);
		notifyPrefChanged();
		await load();
	};
	const back = async (): Promise<void> => {
		setBusy(true);
		setMsg('Backing up…');
		setRound((n) => n + 1);
		const bad: string[] = [];
		const s = await backupSettingsNow(false);
		if (!s.ok) bad.push(s.text);
		const a = await runBackup((p) => setArtSay(`${p.phase}… ${p.done} of ${p.total}`));
		setArtSay('');
		if (!a.ok) bad.push(a.text);
		const e = await snapshotFill((d, t) => setMsg(`Looking through your games… ${d} of ${t}`)).catch((x) => ({ failed: [String(x)] }));
		if (e.failed.length) bad.push(`Steam emulator files: ${e.failed.slice(0, 3).join(', ')}.`);
		setMsg(bad.length ? bad.join(' ') : 'Everything is backed up.');
		setBusy(false);
		await load();
	};
	const files = saved?.files ?? [];
	const last = Math.max(files.length ? at(files[0].name) : 0, info?.last ?? 0);
	const parts = [
		{ id: 'artwork', n: info?.bytes ?? 0 },
		{ id: 'saves', n: saves?.bytes ?? 0 },
		{ id: 'settings', n: files.reduce((n, f) => n + f.size, 0) },
	].filter((p) => p.n);
	const total = parts.reduce((n, p) => n + p.n, 0);
	const kid = (id: string): Kid => ({ open: open === id, onOpen: () => setOpen(open === id ? '' : id), round, again: () => void load() });
	return (
		<div className="gwk">
			<div className="gw-hero gwk-bk" style={breaks.homegrow ? { height: 900 } : undefined}>
				<div className="gwk-fan" aria-hidden="true"><Fan srcs={covers} /></div>
				<div className="gwk-l">
					<h2>Your Backups</h2>
					<p role="status" data-tip={msg.length > 90 ? msg : undefined}>{msg || (!saved || !info ? 'Looking…' : last ? `Last one: ${when(last)}` : 'Nothing is backed up yet')}</p>
					<div className="gwk-size">
						<p><b>{saves && saved && info ? mb(total) : '…'}</b> on disk</p>
						<div className="gwk-split" aria-hidden="true">{saves && parts.map((p) => <i key={p.id} style={{ '--c': TINT[p.id], flex: `${p.n} 1 5px` } as CSSProperties} />)}</div>
					</div>
					<div className="gwk-main">
						<span>Main folder</span>
						<Inp value={h} onCommit={(v) => void change(v)} ph="One folder for everything, like D:\Backups" wide label="Main folder for all backups" />
						<button type="button" className="gs-btn" disabled={busy} onClick={() => void pickFolder('One folder for all backups', h).then((p) => p && change(p))}>Browse…</button>
						<button type="button" className="gs-btn" disabled={!h} onClick={() => openFolder(h)}>Open</button>
						<button type="button" className="gs-btn pri" disabled={busy} onClick={() => void back()}>{busy ? 'Working…' : 'Back Up Now'}</button>
						<Sw on={all} label="Back up everything automatically" onChange={setAll} />
						<span>Back up automatically</span>
					</div>
				</div>
			</div>
			<div className="gwm-list gw-sf">
				<SettingsLine {...kid('settings')} saved={saved} />
				<ArtLine {...kid('artwork')} info={info} say={artSay} />
				<EmuLine {...kid('emu')} />
				<SavesLine saves={saves} />
			</div>
		</div>
	);
}
