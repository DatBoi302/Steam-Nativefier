import { useEffect, useRef, useState } from 'react';
import { openFolder, pickFolder } from './backupFolder';
import { asJson } from './bridge';
import { GameHead, closeItchInstall, openCard, XGlyph } from './itchInstall';
import { bytesText } from './installPlaces';
import { gameFolder } from './importer';
import { gameKind, KIND_NAMES } from './gameType';
import { gameLabel, getOverride, isShortcutApp } from './matchStore';
import { gameInfoOf } from './saveLocation';
import { isHelperDir } from './storeOrigin';
import { resolveSteamId3 } from './steamUser';

/**
 * "Earlier saves" of a game: copies of its save folder, and bringing one back (backend savecopies.lua does the work and keeps the rules).
 * One history per save folder, so every copy of the game that uses it is named before anything is replaced.
 */

type Place = { folder: string; source: 'wiki' | 'cloud' | 'guess' | 'you'; store?: string };
type Row = { id: string; at: number; kind: string; files: number; bytes: number; bad?: string; first: boolean; kept: boolean; playing: boolean; shrank: boolean; links: number; now: boolean; parts: string[] };
type State = { folder: string; exists: boolean; history: string; running: string; files?: number; bytes?: number; at?: number; parts?: string[]; why?: string; what?: string; copies: Row[]; total: number; left: string[] };
type Answer = { done: boolean; ok?: boolean; why?: string; what?: string } & Partial<State> & { stored?: boolean; same?: boolean; files?: number };

const g = () => globalThis as any;
const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? v : []); // (an empty list arrives as {} from the backend)
const base = (p?: string) => (p ?? '').replace(/[\\/]+$/, '').replace(/^.*[\\/]/, '');

/** What went wrong, in words that say what to do. */
export function saveWhy(why?: string, what?: string): string {
	const w = base(what);
	const known: Record<string, string> = {
		running: `The game is running${what && what !== 'Steam' ? ` (${what})` : ''}. Close it first, then try again.`,
		inUse: 'A program has this save folder open. Close the game, or a folder window that shows it, then try again.',
		busy: 'Something is writing to this save right now. Try again in a moment.',
		locked: `${w || 'A file'} is locked by a program, so no whole copy can be made. Close the game and try again.`,
		unreadable: `${w || 'A file'} cannot be read. Close the game and try again.`,
		online: `${w || 'A file'} is only online in OneDrive. Open it once so it is on this PC, then try again.`,
		full: 'There is not enough free space on the drive.',
		noDrive: 'The drive is not connected.',
		noAccess: 'Windows does not allow writing there.',
		copyDamaged: `This copy is damaged (${w || 'a file'} changed or is gone), so it cannot be used.`,
		noCopy: 'This copy is gone.',
		noSave: 'There is no saved game in this folder yet.',
		wrongFolder: 'This folder holds more than this game’s saves, so it cannot be copied as a whole. Choose the save folder itself.',
		tooLarge: 'This folder is too large for a save folder. Choose the folder with only the saves.',
		links: 'This save folder has links to other folders in it, which would be lost. Open the copy and put the files back by hand.',
		steamCloud: 'Steam manages this folder itself, so a copy cannot be put back here yet. The copy can be opened.',
		leftover: 'A restore was cut off here and left an older save inside this folder. Move that folder somewhere else first.',
		parts: 'Another account’s or store’s save turned up in this folder. Look at the list again.',
		otherJob: 'Another copy is still being made. Try again in a moment.',
		noHelper: 'The program that makes the copies could not be built on this PC.',
	};
	return known[why ?? ''] ?? 'That did not work.';
}

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function job(op: string, j: object): Promise<Answer> {
	const s = asJson<{ ok: boolean; ticket?: string; why?: string }>(await backend.save_job(op, JSON.stringify(j)));
	if (!s.ok || !s.ticket) return { done: true, ok: false, why: s.why };
	for (let n = 0, t0 = Date.now(); Date.now() - t0 < 15 * 60_000; n++) {
		await pause(n < 5 ? 150 : 500);
		const a = asJson<Answer>(await backend.save_answer(s.ticket));
		if (a.done) return a;
	}
	return { done: true, ok: false, why: 'failed' };
}

/** Every copy of this game in the library: the same Steam game, native or as a shortcut. */
function copiesOf(appid: number): number[] {
	const real = isShortcutApp(appid) ? getOverride(appid) ?? 0 : appid;
	if (!real) return [appid];
	const all: number[] = list<any>(g().appStore?.allApps).map((a) => a.appid >>> 0).filter((id) => id === real || (isShortcutApp(id) && getOverride(id) === real));
	return all.includes(appid) ? all : [appid, ...all];
}
const copyName = (id: number) => (isShortcutApp(id) ? KIND_NAMES[gameKind(id)] : 'Steam');

async function about(appid: number) {
	const ids = copiesOf(appid);
	const dirs = await Promise.all(ids.map(async (id) => gameFolder(id) || (await gameInfoOf(id)).dir));
	const ok = dirs.filter((d) => d && !isHelperDir(d));
	const running = list<any>(g().SteamUIStore?.RunningApps).some((a) => ids.includes(a.appid >>> 0));
	return { ids, installs: ok, playing: running };
}

async function findPlaces(appid: number): Promise<{ places: Place[]; registry: boolean }> {
	const real = isShortcutApp(appid) ? getOverride(appid) ?? 0 : appid;
	const info = await gameInfoOf(appid);
	const dir = gameFolder(appid) || (isHelperDir(info.dir) ? '' : info.dir);
	const names = [gameLabel(appid, real), base(dir)].filter((n, i, a) => n && a.indexOf(n) === i);
	const r = asJson<{ places?: Place[]; registry?: boolean }>(await backend.save_places(appid, real, dir, JSON.stringify({ names, exe: isHelperDir(info.dir) ? '' : info.exe })));
	return { places: list<Place>(r.places), registry: !!r.registry };
}

function when(at: number): string {
	const d = new Date(at * 1000);
	const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
	const ago = Math.round((day(new Date()) - day(d)) / 86_400_000);
	const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	const date = ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : d.toLocaleDateString([], { month: 'long', day: 'numeric', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
	return `${date}, ${time}`;
}
const size = (n?: number, b?: number) => `${n ?? 0} ${n === 1 ? 'file' : 'files'}, ${bytesText(b ?? 0)}`;
const KIND: Record<string, string> = { you: '', before: 'The save that was replaced', found: 'Found after a restore was cut off' };

/** An account's or store's own part of the folder, in words. `mine`: this Steam account. */
function partName(p: string, mine: string): string {
	const n = base(p.replace(/^\*/, ''));
	if (mine && (n === mine || n === String(BigInt(mine) - 76561197960265728n))) return 'Your Steam account';
	if (/^7656119\d{10}$/.test(n)) return `Steam account …${n.slice(-4)}`;
	if (/^[0-9a-f]{32}$/i.test(n)) return `Epic account ${n.slice(0, 4)}…`;
	if (/^\d+$/.test(n)) return `Account …${n.slice(-4)}`;
	return /gog|galaxy/i.test(n) ? `GOG’s own save (${n})` : /epic|eos|egs/i.test(n) ? `Epic’s own save (${n})` : `Steam’s own save (${n})`;
}
/** Is there something to choose? One account alone is simply the save; a store's folder inside the general one is a second save. */
const choices = (all: string[], copy: string[]) => (all.length === 1 && /^(\d+|[0-9a-f]{32})$/i.test(base(all[0].replace(/^\*/, ''))) ? [] : copy.filter((p) => !p.startsWith('*')));
/** Only the names the current folder and the copy both know or either has: all of it is replaced. */
export const touched = (now: string[], copy: string[]) => [...new Set([...now, ...copy])];

function Saves({ appid, title }: { appid: number; title: string }) {
	const [places, setPlaces] = useState<Place[] | null>(null);
	const [registry, setRegistry] = useState(false);
	const [at, setAt] = useState(0);
	const [st, setSt] = useState<State | null>(null);
	const [bad, setBad] = useState('');
	const [note, setNote] = useState('');
	const [busy, setBusy] = useState('');
	const [back, setBack] = useState<Row | null>(null);
	const [part, setPart] = useState<string | null>(''); // null: several saves in the folder, nothing chosen yet
	const [mine, setMine] = useState('');
	const live = useRef(true);
	const place = places?.[at];
	const guess = place?.source === 'guess';

	const send = async (op: string, extra: object = {}) => {
		const a = await about(appid);
		return job(op, { folder: place!.folder, game: title, installs: a.installs, playing: a.playing, ...extra });
	};
	const load = async () => {
		const r = await send('list');
		if (!live.current) return;
		if (!r.ok) return setSt(null), setBad(saveWhy(r.why, r.what));
		setBad('');
		setSt({ ...(r as State), copies: list(r.copies), parts: list(r.parts), left: list(r.left) });
	};
	const find = async () => {
		setPlaces(null);
		setSt(null);
		setBad('');
		setAt(0);
		const r = await findPlaces(appid).catch(() => ({ places: [] as Place[], registry: false }));
		if (live.current) setPlaces(r.places), setRegistry(r.registry);
	};
	useEffect(() => {
		live.current = true;
		void find();
		void resolveSteamId3().then((id) => live.current && /^\d+$/.test(id ?? '') && setMine(String(BigInt(id!) + 76561197960265728n)));
		return () => void (live.current = false);
	}, []);
	useEffect(() => {
		setSt(null);
		setNote('');
		if (place && !guess) void load();
	}, [place?.folder, guess]);

	const use = async (folder: string) => {
		await backend.save_choose(appid, folder);
		await find();
	};
	const choose = async () => {
		const p = await pickFolder(`Where does ${title} keep its saves?`, place?.folder ?? '');
		if (p && live.current) await use(p);
	};
	const run = async (words: string, op: string, extra: object, done: (r: Answer) => string) => {
		setBusy(words);
		setBad('');
		setNote('');
		const r = await send(op, extra).catch((): Answer => ({ done: true, ok: false }));
		if (!live.current) return;
		await load();
		if (!live.current) return;
		setBusy('');
		if (r.ok) setNote(done(r)), setBack(null);
		else setBad(saveWhy(r.why, r.what));
	};

	const others = copiesOf(appid);
	const steam = others.some((id) => !isShortcutApp(id));
	const parts = back ? touched(st?.parts ?? [], back.parts) : [];
	const pick = back ? choices(parts, back.parts) : [];
	const said = (l: string[]) => l.map((x) => partName(x, mine)).join(', ');
	const lost = parts.filter((p) => !back?.parts.includes(p)); // not in this copy: a whole restore takes them out of the folder
	const goes = [parts.length > lost.length && `Goes back: ${said(parts.filter((p) => !lost.includes(p)))}.`, lost.length && `Not in this copy, so taken out of the folder: ${said(lost)}. The copy of your current save keeps it.`].filter(Boolean).join(' ');
	const start = (r: Row) => (setBack(r), setPart(choices(touched(st?.parts ?? [], r.parts), r.parts).length ? null : ''), setNote(''), setBad(''));

	return (
		<div className="gi gk" role="dialog" aria-label={`Earlier saves of ${title}`}>
			<div className="gi-top">
				<h1>{back ? 'Bring back this save?' : 'Earlier saves'}</h1>
				<button type="button" className="gi-x" aria-label="Close" onClick={closeItchInstall}>
					<XGlyph />
				</button>
			</div>
			<div className="gi-body">
				<GameHead appid={appid} title={title} sub={back ? `${when(back.at)}. ${size(back.files, back.bytes)}` : st?.exists && st.files ? `Now: ${size(st.files, st.bytes)}${st.at ? `, last saved ${when(st.at)}` : ''}` : 'Copies of your saved game, and a way back to them'} />
				{!places && <div className="gi-spin" role="status" aria-label="Looking for the save folder" />}
				{places && !places.length && (
					<>
						<p className="gi-note">{registry ? 'This game keeps its saves in the Windows registry, not in files, so they cannot be copied here.' : 'No save folder is known for this game, or it has no saves on this PC yet.'}</p>
						<div className="gi-ft in">
							<button type="button" className="gi-b" onClick={() => void choose()}>Choose the folder</button>
						</div>
					</>
				)}
				{guess && (
					<>
						<p className="gi-note">The save folder is not known for sure. Is it one of these?</p>
						{places!.map((p) => (
							<button type="button" key={p.folder} className="gi-dv" onClick={() => void use(p.folder)}>
								<b>{base(p.folder)}</b>
								<small className="gk-in">{p.folder}</small>
							</button>
						))}
						<button type="button" className="gi-dv oth" onClick={() => void choose()}>Choose another folder</button>
					</>
				)}
				{place && !guess && !back && (
					<>
						{places!.length > 1 && (
							<>
								<p className="gi-note">This game has more than one save folder. Each has its own copies.</p>
								{places!.map((p, i) => (
									<button type="button" key={p.folder} className={'gi-dv' + (i === at ? ' on' : '')} aria-pressed={i === at} disabled={!!busy} onClick={() => setAt(i)}>
										<b>{p.store ? `${p.store}’s save` : base(p.folder)}</b>
										<small className="gk-in">{p.folder}</small>
									</button>
								))}
							</>
						)}
						{!st && !bad && <div className="gi-spin" role="status" aria-label="Looking at the saves" />}
						{st && !st.copies.length && <p className="gi-note">{st.exists && st.files ? 'No copies yet. Make one now and you can always come back to this save.' : 'There is no saved game in this folder yet.'}</p>}
						{st && !!st.copies.length && (
							<div className="gk-list">
								{st.copies.map((c) => (
									<div className="gk-row" key={c.id}>
										<div>
											<b>
												{c.at ? when(c.at) : c.id}
												{c.now && <i className="gk-tag on">Your save now</i>}
												{c.bad && <i className="gk-tag bad">Damaged</i>}
												{c.first && st.copies.length > 1 && !c.bad && <i className="gk-tag">First copy</i>}
											</b>
											<small>
												{[c.bad ? `${base(c.bad)} changed or is gone` : size(c.files, c.bytes), KIND[c.kind], c.playing && 'Made while the game was running', c.shrank && 'Much smaller than the one before'].filter(Boolean).join('. ')}
											</small>
										</div>
										{!c.now && !c.bad && place.source !== 'cloud' && (
											<button type="button" className="gi-b sm" disabled={!!busy} onClick={() => start(c)}>Bring back</button>
										)}
									</div>
								))}
							</div>
						)}
						{st && place.source === 'cloud' && <p className="gi-note">Steam manages this folder itself. Copies can be made and opened, but not put back from here yet.</p>}
						{!!st?.left.length && <div className="gi-warn" role="alert">A restore was cut off and could not be tidied up. Your older save is still in {st.left[0]}.</div>}
						{st?.why && <div className="gi-warn" role="alert">{saveWhy(st.why, st.what)}</div>}
						<p className="gi-path">
							{st?.folder ?? place.folder}{' '}
							<button type="button" className="gi-ln" disabled={!!busy} onClick={() => void choose()}>Change</button>
							{place.source === 'you' && (
								<>
									{' · '}
									<button type="button" className="gi-ln" disabled={!!busy} onClick={() => void use('')}>Find it again</button>
								</>
							)}
						</p>
						{registry && <p className="gi-note">Part of this game’s saves is in the Windows registry. That part is not copied.</p>}
					</>
				)}
				{back && (
					<>
						{pick.length > 0 && (
							<div className="gk-parts" role="radiogroup" aria-label="What to bring back">
								<p className="gi-note">Several saves share this folder. What should come back?</p>
								{['', ...pick].map((p) => (
									<label className="gi-op" key={p || 'all'}>
										<input type="radio" className="gi-m radio" name="gk-part" checked={part === p} disabled={!!busy} onChange={() => setPart(p)} />
										<span>
											<b>{p ? `Only: ${partName(p, mine)}` : 'Everything in the folder'}</b>
											<em>{p ? 'The other saves stay as they are' : goes}</em>
										</span>
									</label>
								))}
							</div>
						)}
						<dl className="gi-dl">
							<dt>Kept</dt>
							<dd>{st?.exists && st.files ? 'Your current save. It is copied and checked first, so you can switch back.' : 'Nothing to keep: there is no save in the folder now.'}</dd>
							{!pick.length && parts.length > 1 && (
								<>
									<dt>Accounts</dt>
									<dd>{goes}</dd>
								</>
							)}
							{others.length > 1 && !place?.store && (
								<>
									<dt>Used by</dt>
									<dd>{[...new Set(others.map(copyName))].join(', ')}. They can share this save folder, so this changes the save for all of them.</dd>
								</>
							)}
							<dt>Folder</dt>
							<dd className="path">{(st?.folder ?? place?.folder) + (part ? `\\${part.replace(/\//g, '\\')}` : '')}</dd>
						</dl>
						{back.playing && <div className="gi-warn">This copy was made while the game was running, so it may hold a half-written save.</div>}
						{steam && <p className="gi-note">If Steam asks which save to use at the next start, choose the one on this PC.</p>}
					</>
				)}
				{busy && <p className="gi-note" role="status">{busy}</p>}
				{note && !busy && <p className="gi-note gk-ok" role="status">{note}</p>}
				{bad && !busy && <div className="gi-warn" role="alert">{bad}</div>}
				{bad && !busy && !st && place && !guess && (
					<div className="gi-ft in">
						<button type="button" className="gi-b" onClick={() => void choose()}>Choose the folder</button>
					</div>
				)}
			</div>
			<div className="gi-ft">
				{back ? (
					<>
						<button type="button" className="gi-b pri" disabled={!!busy || part === null} onClick={() => void run('Copying your current save, then bringing the older one back…', 'restore', { id: back.id, part, parts: part ? [] : st?.parts ?? [] }, (r) => (r.same ? 'This was already your save.' : 'Done. The save you had is at the top of the list.'))}>
							Bring back
						</button>
						<button type="button" className="gi-b" disabled={!!busy} onClick={() => setBack(null)}>Go back</button>
					</>
				) : st ? (
					<>
						<button type="button" className="gi-b pri" disabled={!!busy || !st.exists || !st.files} onClick={() => void run('Copying and checking…', 'copy', {}, (r) => (r.stored ? 'Copied and checked.' : 'Nothing changed since the last copy, so that one is kept.'))}>
							Make a copy
						</button>
						<button type="button" className="gi-b" disabled={!st.copies.length} onClick={() => openFolder(st.history)}>
							{st.copies.length ? `Open copies (${bytesText(st.total)})` : 'Open copies'}
						</button>
					</>
				) : (
					<button type="button" className="gi-b" onClick={closeItchInstall}>Close</button>
				)}
			</div>
		</div>
	);
}

const CSS = `
.gk { width: min(600px, 100%); }
.gk .gi-dv > small.gk-in { margin-left: 0; }
.gk-list { display: flex; flex-direction: column; flex: none; }
.gk-row { display: flex; align-items: center; gap: 14px; min-height: 62px; padding: 10px 2px; border-bottom: 1px solid var(--gi-line); }
.gk-row:last-child { border-bottom: 0; }
.gk-row > div { flex: 1; min-width: 0; }
.gk-row b { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; }
.gk-row small { display: block; margin-top: 3px; color: var(--gi-mut); font-size: 13px; line-height: 1.4; text-wrap: pretty; font-variant-numeric: tabular-nums; }
.gk-row .gi-b { flex: none; height: 32px; }
.gk-tag { padding: 1px 8px; border-radius: 9px; background: var(--gi-soft); color: var(--gi-mut); font-style: normal; font-size: 12px; font-weight: 500; line-height: 17px; }
.gk-tag.on { background: color-mix(in srgb, var(--gi-acc) 22%, transparent); color: var(--gi-fg); }
.gk-tag.bad { background: color-mix(in srgb, #e0a21f 24%, transparent); color: var(--gi-fg); }
.gk-parts { display: flex; flex-direction: column; gap: 6px; flex: none; }
.gk .gk-ok { color: var(--gi-fg); font-weight: 600; }
`;

export function openSaveCopies(appid: number): void {
	const real = isShortcutApp(appid) ? getOverride(appid) ?? 0 : appid;
	openCard(<Saves appid={appid} title={gameLabel(appid, real)} />, CSS);
}

/** Once per start: a restore that was cut off (power loss, a crash) is finished or undone. */
export function startSaveCopies(): void {
	setTimeout((): void => void backend.save_startup(), 4000);
}

g().__gpeSaveCopies = { open: openSaveCopies, close: closeItchInstall, places: findPlaces, about, job };
