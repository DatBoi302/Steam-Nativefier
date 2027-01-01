import { useEffect, useRef, useState } from 'react';
import { openFolder, pickFolder } from './backupFolder';
import { asJson } from './bridge';
import { breaks } from './diag/breaks';
import { consoleOf } from './consoleLaunch';
import { openGameWindow } from './gameWindowOpen';
import { closeItchInstall, Glyph } from './itchInstall';
import { bytesText } from './installPlaces';
import { gameFolder } from './importer';
import { gameKind, KIND_NAMES } from './gameType';
import { gameLabel, getOverride, isShortcutApp, shortcutOfLaunch } from './matchStore';
import { getSaveCopiesCap, getSaveRules, getSaveWho, type SaveWho } from './prefs';
import { gameInfoOf } from './saveLocation';
import { isHelperDir } from './storeOrigin';
import { registered } from './steamParts';
import { resolveSteamId3 } from './steamUser';

/**
 * "Earlier Saves" of a game: copies of its save folder, and bringing one back (backend savecopies.lua does the work and keeps the rules).
 * One history per save folder, so every copy of the game that uses it is named before anything is replaced.
 */

export type Place = { folder: string; source: 'xbox' | 'wiki' | 'near' | 'cloud' | 'guess' | 'you' | 'other'; store?: string; name?: string };
/** One save in a folder: an account's or store's own part, or ('') all of it. */
type Unit = { part: string; files: number; bytes: number; at: number; ext: string[] };
type Other = Unit & { place: Place };
export type Row = { id: string; at: number; kind: string; files: number; bytes: number; bad?: string; first: boolean; kept: boolean; playing: boolean; shrank: boolean; links: number; now: boolean; parts: string[]; changed: number; gone: number; more: number };
export type State = { folder: string; exists: boolean; history: string; running: string; files?: number; bytes?: number; at?: number; parts?: string[]; why?: string; what?: string; copies: Row[]; total: number; left: string[]; units: Unit[]; xbox?: boolean };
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
		overLimit: 'This save is larger than the room for automatic copies, so it is only copied when you ask for it.',
		otherJob: 'Another copy is still being made. Try again in a moment.',
		unlike: 'These two folders are laid out differently, so this save cannot be used there.',
		xboxFirst: 'Xbox has not made a save for this account on this PC yet. Start the game once, close it, then bring the save back.',
		xboxForm: 'Xbox keeps this save in a way we do not know yet, so it cannot be put back. Nothing was changed.',
		xboxFolder: 'This is only a part of an Xbox save. Choose the folder “wgs” above it, so that Xbox’s own list stays right.',
		slow: 'This takes longer than 15 minutes and is still going on. Open this window again later, before you repeat it.',
		noHelper: 'The program that makes the copies could not be built on this PC.',
	};
	return known[why ?? ''] ?? 'That did not work.';
}

const MB = 1 << 20;
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export async function saveJob(op: string, j: object): Promise<Answer> {
	const s = asJson<{ ok: boolean; ticket?: string; why?: string }>(await backend.save_job(op, JSON.stringify({ cap: getSaveCopiesCap() * MB, ...j })));
	if (!s.ok || !s.ticket) return { done: true, ok: false, why: s.why };
	for (let n = 0, t0 = Date.now(); Date.now() - t0 < 15 * 60_000; n++) {
		await pause(n < 5 ? 150 : 500);
		const a = asJson<Answer>(await backend.save_answer(s.ticket));
		if (a.done) return a;
	}
	return { done: true, ok: false, why: 'slow' }; // the helper goes on by itself
}

const ruleOf = (appid: number) => getSaveRules()[appid >>> 0] ?? {};
/** Is this game's save copied after playing? Its own choice first, then the global default. */
export const ruled = (own: boolean | undefined, who: SaveWho, shortcut: boolean): boolean => own ?? (who === 'all' || who === (shortcut ? 'ns' : 'steam'));
export const autoFor = (appid: number): boolean => ruled(ruleOf(appid).auto, getSaveWho(), isShortcutApp(appid));
/** Room for the automatic copies of a game, in MB (0 = no limit). */
export const capFor = (appid: number): number => ruleOf(appid).cap ?? getSaveCopiesCap();

const OF = 'gpe-saves-of';
/** Which game a folder of copies belongs to: said whenever one is used, so a renamed game keeps its copies in the list. */
export const ownerOf = (): Record<string, number> => {
	try {
		return JSON.parse(localStorage.getItem(OF) ?? '{}') ?? {};
	} catch {
		return {};
	}
};
export const historyKey = (dir: string): string => /\[([0-9a-f]{10})\]/.exec(dir)?.[1] ?? '';
export function remember(dir: string | undefined, appid: number): void {
	const k = historyKey(dir ?? '');
	const all = ownerOf();
	if (!k || all[k] === appid) return;
	all[k] = appid;
	localStorage.setItem(OF, JSON.stringify(all));
}

/** Every copy of this game in the library: the same Steam game, native or as a shortcut. */
export function copiesOf(appid: number): number[] {
	const real = isShortcutApp(appid) ? getOverride(appid) ?? 0 : appid;
	if (!real) return [appid];
	const all: number[] = list<any>(g().appStore?.allApps).map((a) => a.appid >>> 0).filter((id) => id === real || (isShortcutApp(id) && getOverride(id) === real));
	return all.includes(appid) ? all : [appid, ...all];
}
const copyName = (id: number) => (isShortcutApp(id) ? KIND_NAMES[gameKind(id)] : 'Steam');

export async function about(appid: number) {
	const ids = copiesOf(appid);
	const dirs = await Promise.all(ids.map(async (id) => gameFolder(id) || (await gameInfoOf(id)).dir));
	const ok = dirs.filter((d) => d && !isHelperDir(d));
	const running = list<any>(g().SteamUIStore?.RunningApps).some((a) => ids.includes(a.appid >>> 0));
	return { ids, installs: ok, playing: running };
}

export async function findPlaces(appid: number): Promise<{ places: Place[]; registry: boolean; shared?: boolean }> {
	const real = isShortcutApp(appid) ? getOverride(appid) ?? 0 : appid;
	// an emulator keeps the saves of all its games together: copying or bringing back that folder would touch the other games' saves
	if (isShortcutApp(appid) && (await consoleOf(appid))) return { places: [], registry: false, shared: true };
	const info = await gameInfoOf(appid);
	const dir = gameFolder(appid) || (isHelperDir(info.dir) ? '' : info.dir);
	const names = [gameLabel(appid, real), base(dir)].filter((n, i, a) => n && a.indexOf(n) === i);
	const r = asJson<{ places?: Place[]; registry?: boolean }>(await backend.save_places(appid, real, dir, JSON.stringify({ names, exe: isHelperDir(info.dir) ? '' : info.exe })));
	const own = { epic: 'Epic', gog: 'GOG', itch: '', xbox: '', standalone: '' }[isShortcutApp(appid) ? gameKind(appid) : 'standalone'];
	const places = list<Place>(r.places); // this version's own folder first
	return { places: own ? [...places.filter((p) => p.store === own), ...places.filter((p) => p.store !== own)] : places, registry: !!r.registry };
}

export function when(at: number): string {
	const d = new Date(at * 1000);
	const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
	const ago = Math.round((day(new Date()) - day(d)) / 86_400_000);
	const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	const date = ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : d.toLocaleDateString([], { month: 'long', day: 'numeric', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
	return `${date}, ${time}`;
}
export const size = (n?: number, b?: number) => `${n ?? 0} ${n === 1 ? 'file' : 'files'}, ${bytesText(b ?? 0)}`;
export const KIND: Record<string, string> = { you: 'Made by you', auto: 'Made after playing', before: 'The save that was replaced', sync: 'Made before a cloud sync', cloud: 'The save from the cloud', found: 'Found after a restore was cut off' };

/** An account's or store's own part of the folder, in words. `mine`: this Steam account. */
function partName(p: string, mine: string): string {
	const n = base(p.replace(/^\*/, ''));
	if (mine && (n === mine || n === String(BigInt(mine) - 76561197960265728n))) return 'Your Steam account';
	if (/^7656119\d{10}$/.test(n)) return `Steam account …${n.slice(-4)}`;
	if (/^[0-9a-f]{16}_[0-9a-f]{32}$/i.test(n)) return `Xbox account …${n.slice(12, 16)}`;
	if (/^[0-9a-f]{32}$/i.test(n)) return `Epic account ${n.slice(0, 4)}…`;
	if (/^\d+$/.test(n)) return `Account …${n.slice(-4)}`;
	return /gog|galaxy/i.test(n) ? `GOG’s own save (${n})` : /epic|eos|egs/i.test(n) ? `Epic’s own save (${n})` : `Steam’s own save (${n})`;
}
export const placeName = (p: Place) => (p.store ? `${p.store}’s own folder` : p.source === 'xbox' ? 'The Xbox save folder' : p.source === 'you' ? 'The folder you chose' : p.source === 'other' ? 'Another folder' : p.name ? `The folder “${p.name}”` : 'The usual folder');
export const asState = (r: Answer): State => ({ ...(r as State), copies: list(r.copies), parts: list(r.parts), left: list(r.left), units: list<Unit>(r.units).map((u) => ({ ...u, ext: list(u.ext) })) });
/** Is there something to choose? One account alone is simply the save; a store's folder inside the general one is a second save. */
const choices = (all: string[], copy: string[]) => (all.length === 1 && /^(\d+|([0-9a-f]{16}_)?[0-9a-f]{32})$/i.test(base(all[0].replace(/^\*/, ''))) ? [] : copy.filter((p) => !p.startsWith('*')));
/** Only the names the current folder and the copy both know or either has: all of it is replaced. */
export const touched = (now: string[], copy: string[]) => [...new Set([...now, ...copy])];

/** Where the window opens: at the comparison of one copy, or at the choice of another save. */
export type StartAt = { folder?: string; copy?: string; pick?: boolean };
/**
 * What the page "Saves" shows first, read when the game window opens: read only when the page opens, an empty page moved in and the rest popped up in it
 * a moment later. Kept until the window closes.
 */
type Kept = { places: Place[]; registry: boolean; shared: boolean; st: State | null; seen: Record<string, State> };
const kept = new Map<number, Kept>();
const reading = new Map<number, Promise<void>>();
export function readSavesAhead(appid: number, title: string): Promise<void> {
	const now = reading.get(appid);
	if (now) return now;
	const p = (async () => {
		if (breaks.savespop) return;
		const r = await findPlaces(appid);
		const one: Kept = { places: r.places, registry: r.registry, shared: !!r.shared, st: null, seen: {} };
		const a = await about(appid);
		const first = r.places[0];
		if (first && first.source !== 'guess') {
			const l = await saveJob('list', { folder: first.folder, game: title, installs: a.installs, playing: a.playing, cap: capFor(appid) * MB });
			if (!l.ok) return; // the page itself says what is wrong
			one.st = one.seen[first.folder] = asState(l);
		}
		if (reading.get(appid) === p) kept.set(appid, one); // the other folders' dates are read by the page
	})().catch((): void => undefined);
	reading.set(appid, p);
	return p;
}
export function forgetSavesAhead(appid: number): void {
	reading.delete(appid);
	kept.delete(appid);
}

/** The page "Saves" of the game window (gameShell.tsx). */
export function Saves({ appid, title, at: begin }: { appid: number; title: string; at?: StartAt }) {
	const ahead = useRef(begin ? undefined : kept.get(appid));
	const was = ahead.current;
	const [places, setPlaces] = useState<Place[] | null>(was?.places ?? null);
	const [registry, setRegistry] = useState(!!was?.registry);
	const [shared, setShared] = useState(!!was?.shared);
	const [at, setAt] = useState(0);
	const [st, setSt] = useState<State | null>(was?.st ?? null);
	const [bad, setBad] = useState('');
	const [note, setNote] = useState('');
	const [busy, setBusy] = useState('');
	const [back, setBack] = useState<Row | null>(null);
	const [part, setPart] = useState<string | null>(''); // null: several saves in the folder, nothing chosen yet
	const [mine, setMine] = useState('');
	const [seen, setSeen] = useState<Record<string, State>>(was?.seen ?? {}); // the other folders of this game, for their dates
	const [view, setView] = useState<'' | 'pick' | 'use'>(''); // using the save of another folder or account
	const [other, setOther] = useState<Other | null>(null);
	const [to, setTo] = useState('');
	const [extra, setExtra] = useState<Other[]>([]);
	const live = useRef(true);
	const first = useRef(begin);
	const place = places?.[at];
	const shown = useRef(place?.folder);
	shown.current = place?.folder;
	const guess = place?.source === 'guess';

	const send = async (op: string, extra: object = {}) => {
		const a = await about(appid);
		return saveJob(op, { folder: place?.folder, game: title, installs: a.installs, playing: a.playing, cap: capFor(appid) * MB, ...extra });
	};
	const load = async () => {
		const of = place?.folder;
		const r = await send('list');
		if (!live.current || shown.current !== of) return; // another folder was chosen meanwhile
		if (!r.ok) return setSt(null), setBad(saveWhy(r.why, r.what));
		setBad('');
		setSt(asState(r));
		if (asState(r).copies.length) remember(r.history, appid);
		setSeen((s) => ({ ...s, [place!.folder]: asState(r) }));
		const k = kept.get(appid);
		if (k && places) kept.set(appid, { ...k, places, st: of === places[0]?.folder ? asState(r) : k.st, seen: { ...k.seen, [of!]: asState(r) } });
		const go = first.current;
		first.current = undefined;
		const one = go?.copy && asState(r).copies.find((c) => c.id === go.copy);
		if (one) setBack(one), setPart(choices(touched(list(r.parts), one.parts), one.parts).length ? null : '');
		else if (go?.pick) setView('pick');
	};
	const find = async (again = true) => {
		if (again) {
			setPlaces(null);
			setSt(null);
			setBad('');
			setAt(0);
			setSeen({});
			setExtra([]);
		}
		const r = await findPlaces(appid).catch((): Awaited<ReturnType<typeof findPlaces>> => ({ places: [], registry: false }));
		if (!live.current) return;
		setShared(!!r.shared);
		if (first.current?.folder) setAt(Math.max(0, r.places.findIndex((x) => x.folder === first.current!.folder)));
		setPlaces(r.places);
		setRegistry(r.registry);
		for (const p of r.places.slice(1).filter((x) => x.source !== 'guess')) {
			const a = await send('list', { folder: p.folder }).catch((): Answer => ({ done: true, ok: false }));
			if (!live.current) return;
			if (a.ok) setSeen((s) => ({ ...s, [p.folder]: asState(a) }));
		}
	};
	useEffect(() => {
		live.current = true;
		void find(!was);
		void resolveSteamId3().then((id) => live.current && /^\d+$/.test(id ?? '') && setMine(String(BigInt(id!) + 76561197960265728n)));
		return () => void (live.current = false);
	}, []);
	useEffect(() => {
		if (!ahead.current) setSt(null);
		ahead.current = undefined;
		setNote('');
		setView('');
		if (place && !guess) void load();
	}, [place?.folder, guess]);

	const use = async (folder: string) => {
		await backend.save_choose(appid, folder);
		window.dispatchEvent(new Event('gpe-saves-changed'));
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
		await load().catch(() => undefined); // the list stays as it was; the buttons must come back
		if (!live.current) return;
		setBusy('');
		window.dispatchEvent(new Event('gpe-saves-changed'));
		if (r.ok) setNote(done(r)), setBack(null), setView('');
		else setBad(saveWhy(r.why, r.what));
	};

	const others = copiesOf(appid);
	const steam = others.some((id) => !isShortcutApp(id));
	const parts = back ? touched(st?.parts ?? [], back.parts) : [];
	const pick = back ? choices(parts, back.parts) : [];
	const said = (l: string[]) => l.map((x) => partName(x, mine)).join(', ');
	const lost = parts.filter((p) => !back?.parts.includes(p)); // not in this copy: a whole restore takes them out of the folder
	const goes = [parts.length > lost.length && `Goes back: ${said(parts.filter((p) => !lost.includes(p)))}.`, lost.length && (st?.xbox ? `Not in this copy, so it stays as it is: ${said(lost)}.` : `Not in this copy, so taken out of the folder: ${said(lost)}. The copy of your current save keeps it.`)].filter(Boolean).join(' ');
	const start = (r: Row) => (setBack(r), setPart(choices(touched(st?.parts ?? [], r.parts), r.parts).length ? null : ''), setNote(''), setBad(''));

	const has = !!(st?.exists && st.files);

	// every other save of this game that could take this one's place, the newest first
	const here = st?.units ?? [];
	const accounts = here.length > 1 || !!here[0]?.part;
	const fits = (u: Unit) => !st || !st.files || !!u.part === accounts;
	const others2: Other[] = [
		...(places ?? []).flatMap((p) => (seen[p.folder]?.units ?? []).map((u) => ({ ...u, place: p }))),
		...extra,
	].filter((u) => u.files && !(u.place.folder === place?.folder && (!u.part || here.length < 2))).sort((a, b) => b.at - a.at);
	const target = here.find((u) => u.part === to) ?? here[0];
	const whose = (u: Other) => [u.part && partName(u.part, mine), u.place.folder !== place?.folder && placeName(u.place)].filter(Boolean).join(', ');
	const goTo = (u: Other): void => {
		const rest = here.filter((x) => u.place.folder !== place?.folder || x.part !== u.part);
		// where it goes: this Steam account's save, else the one played last; shown, and can be changed
		setTo((rest.find((x) => mine && partName(x.part, mine) === 'Your Steam account') ?? [...rest].sort((a, b) => b.at - a.at)[0])?.part ?? '');
		setOther(u);
		setView('use');
		setNote('');
		setBad('');
	};
	const browse = async () => {
		const p = await pickFolder(`Where is the other save of ${title}?`, place?.folder ?? '');
		if (!p || !live.current) return;
		setBad('');
		setBusy('Looking at the folder…');
		const r = await send('list', { folder: p }).catch((): Answer => ({ done: true, ok: false }));
		if (!live.current) return;
		setBusy('');
		const s = r.ok ? asState(r) : null;
		if (!s?.files) return setBad(saveWhy(r.ok ? 'noSave' : r.why, r.what));
		setExtra((x) => [...x.filter((u) => u.place.folder !== s.folder), ...s.units.map((u) => ({ ...u, place: { folder: s.folder, source: 'other' as const } }))]);
	};
	const take = (): void => {
		if (other) void run('Copying both saves, then using the one you chose…', 'use', { source: other.place.folder, from: other.part, part: target?.part ?? '', parts: st?.parts ?? [] }, (r) => (r.same ? 'This was already your save.' : 'Done. Start the game to see if it takes this save. The one you had is at the top of the list.'));
	};
	const strange = !!(other && target && !other.ext.some((x) => target.ext.includes(x)));
	const dates = other && target && target.at !== other.at ? (other.at > target.at ? ['Older date', 'Newer date'] : ['Newer date', 'Older date']) : null;
	const newer = !!(back && st?.at && back.at > st.at);
	const n = (x: number, one: string, many: string) => (x ? `${x} ${x === 1 ? one : many}` : '');
	const stores = [...new Set(others.map(copyName))];
	const bring = (): void => {
		if (back) void run('Copying your current save, then bringing the older one back…', 'restore', { id: back.id, part, parts: part ? [] : st?.parts ?? [] }, (r) => (r.same ? 'This was already your save.' : st?.xbox ? 'Done. If Xbox asks at the next start, choose the save on this PC.' : 'Done. The save you had is at the top of the list.'));
	};

	return (
		<div className={was ? 'gwn-in' : 'gwn-in gk-late'}>
			<div className="gk-hd">
				<h1>{back || view ? 'Which save do you want to use?' : 'Saves'}</h1>
				{!back && !view && <p>{has ? `Now: ${size(st!.files, st!.bytes)}${st!.at ? `, last saved ${when(st!.at)}` : ''}` : 'Copies of your saved game, and a way back to them'}</p>}
				{back && <p>{has ? `${title} can go back to an earlier save. Compare the two first.` : `${title} has no save in its folder right now.`}</p>}
				{view && <p>{`It goes into ${place ? placeName(place).replace(/^The/, 'the') : ''}. The other save stays where it is.`}</p>}
			</div>
			<div className="gi-body">
				{!places && <div className="gi-spin" role="status" aria-label="Looking for the save folder" />}
				{places && !places.length && (
					<>
						<p className="gi-note">{shared ? 'The emulator keeps the saves of all its games in one place, so they are not copied for one game alone. “Open folder > Saves” in its menu shows the folder.' : registry ? 'This game keeps its saves in the Windows registry, not in files, so they cannot be copied here.' : 'No save folder is known for this game, or it has no saves on this PC yet.'}</p>
						{!shared && (
							<div className="gi-ft in">
								<button type="button" className="gi-b" onClick={() => void choose()}>Choose The Folder</button>
							</div>
						)}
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
						<button type="button" className="gi-dv oth" onClick={() => void choose()}>Choose Another Folder</button>
					</>
				)}
				{place && !guess && !back && !view && (
					<>
						{places!.length > 1 && (
							<div className={'gk-two' + (places!.length > 2 ? ' three' : '')} role="group" aria-label="Save folders of this game">
								{places!.map((p, i) => (
									<button type="button" key={p.folder} className={'gk-pl' + (i === at ? ' on' : '')} aria-pressed={i === at} disabled={!!busy} title={p.folder} onClick={() => setAt(i)}>
										<b>{placeName(p)}</b>
										<small>{!seen[p.folder] ? 'Looking…' : seen[p.folder].files && seen[p.folder].at ? when(seen[p.folder].at!) : 'No save'}</small>
									</button>
								))}
							</div>
						)}
						{!st && !bad && <div className="gi-spin" role="status" aria-label="Looking at the saves" />}
						{st && !st.copies.length && <p className="gi-note gk-none">{has ? 'No copies yet. Make one now and you can always come back to this save.' : 'There is no saved game in this folder yet.'}</p>}
						{st && !!st.copies.length && (
							<div className="gk-list">
								{st.copies.map((c) => (
									<div className="gk-row" key={c.id}>
										<div>
											<b>
												{c.at ? when(c.at) : c.id}
												{c.now && <i className="gk-tag on">Your save now</i>}
												{c.bad && <i className="gk-tag warn">Damaged</i>}
												{c.first && st.copies.length > 1 && !c.bad && <i className="gk-tag">First copy</i>}
											</b>
											<small>
												{[c.bad ? `${base(c.bad)} changed or is gone` : size(c.files, c.bytes), KIND[c.kind], c.playing && 'Made while the game was running', c.shrank && 'Much smaller than the one before'].filter(Boolean).join('. ')}
											</small>
										</div>
										{!c.now && !c.bad && place.source !== 'cloud' && (
											<button type="button" className="gi-b sm" disabled={!!busy} onClick={() => start(c)}>Bring Back</button>
										)}
									</div>
								))}
							</div>
						)}
						{st && place.source === 'cloud' && <p className="gi-note">Steam manages this folder itself. Copies can be made and opened, but not put back from here yet.</p>}
						{!!st?.left.length && <div className="gi-warn" role="alert">A restore was cut off and could not be tidied up. Your older save is still in {st.left[0]}.</div>}
						{st?.why && <div className="gi-warn" role="alert">{saveWhy(st.why, st.what)}</div>}
						{registry && <p className="gi-note">Part of this game’s saves is in the Windows registry. That part is not copied.</p>}
					</>
				)}
				{view === 'pick' && (
					<>
						{!!others2.length && (
							<div className="gk-list">
								{others2.map((u, i) => (
									<div className="gk-row" key={u.place.folder + u.part}>
										<div>
											<b>
												{u.at ? when(u.at) : 'No date'}
												{i === 0 && others2.length > 1 && <i className="gk-tag">{accounts ? 'Played last' : 'Newest'}</i>}
											</b>
											<small>{[whose(u), fits(u) ? size(u.files, u.bytes) : 'This folder is laid out differently, so it cannot be used here'].filter(Boolean).join('. ')}</small>
										</div>
										{fits(u) && <button type="button" className="gi-b sm" disabled={!!busy} onClick={() => goTo(u)}>Choose</button>}
									</div>
								))}
							</div>
						)}
						{!others2.length && <p className="gi-note">No other save of this game was found on this PC. You can choose its folder yourself.</p>}
					</>
				)}
				{view === 'use' && other && (
					<>
						{here.filter((x) => other.place.folder !== place?.folder || x.part !== other.part).length > 1 && (
							<span className="gk-parts" role="radiogroup" aria-label="Which save makes room">
								<p>Which one do you play with now?</p>
								{here.filter((x) => other.place.folder !== place?.folder || x.part !== other.part).map((x) => (
									<label className="gi-op" key={x.part}>
										<input type="radio" className="gi-m radio" name="gk-to" checked={target?.part === x.part} disabled={!!busy} onChange={() => setTo(x.part)} />
										<span>
											<b>{x.at ? when(x.at) : 'No date'}</b>
											<em>{partName(x.part, mine)}</em>
										</span>
									</label>
								))}
							</span>
						)}
						<div className="gk-two">
							<section className="gk-side" aria-label="Your save now">
								<header>
									<Glyph d={ICON.pc} />
									<b>Your save now</b>
									{dates && <i className="gk-tag">{dates[0]}</i>}
								</header>
								<strong>{target?.at ? when(target.at) : 'No save'}</strong>
								<ul>
									{target && <li>{size(target.files, target.bytes)}{other.bytes < target.bytes * 0.9 && ', the larger one'}</li>}
									{target && <li>{target.part ? partName(target.part, mine) : placeName(place!)}</li>}
								</ul>
								<button type="button" className="gi-b" disabled={!!busy} onClick={() => setView('')}>{target ? 'Keep This Save' : 'Go Back'}</button>
							</section>
							<section className="gk-side" aria-label="The other save">
								<header>
									<Glyph d={ICON.past} />
									<b>The other save</b>
									{dates && <i className="gk-tag">{dates[1]}</i>}
								</header>
								<strong>{other.at ? when(other.at) : 'No date'}</strong>
								<ul>
									<li>{size(other.files, other.bytes)}{target && target.bytes < other.bytes * 0.9 && ', the larger one'}</li>
									<li>{whose(other)}</li>
								</ul>
								<button type="button" className="gi-b" disabled={!!busy} onClick={take}>Use This Save</button>
							</section>
						</div>
						{strange && <div className="gi-warn">The files of these two saves are of different kinds, so the game may not see this one.</div>}
						<div className="gk-safe">
							<Glyph d={ICON.safe} />
							<span>Nothing gets lost. Both saves are copied and checked first, and you can switch back at any time.</span>
						</div>
						<div className="gk-more">
							<p>Not every game takes a save from another store, account or set of DLC. If it does not show up, bring back the save you have now.</p>
							{steam && <p>If Steam asks which save to use at the next start, choose the one on this PC.</p>}
						</div>
					</>
				)}
				{back && (
					<>
						{pick.length > 0 && (
							<span className="gk-parts" role="radiogroup" aria-label="What to bring back">
								<p>Several saves share this folder. What should come back?</p>
								{['', ...pick].map((p) => (
									<label className="gi-op" key={p || 'all'}>
										<input type="radio" className="gi-m radio" name="gk-part" checked={part === p} disabled={!!busy} onChange={() => setPart(p)} />
										<span>
											<b>{p ? `Only: ${partName(p, mine)}` : 'Everything in the folder'}</b>
											<em>{p ? 'The other saves stay as they are' : goes}</em>
										</span>
									</label>
								))}
							</span>
						)}
						<div className="gk-two">
							<section className="gk-side" aria-label="Your save now">
								<header>
									<Glyph d={ICON.pc} />
									<b>Your save now</b>
									{has && <i className="gk-tag">{newer ? 'Older date' : 'Newer date'}</i>}
								</header>
								<strong>{has && st!.at ? when(st!.at) : 'No save'}</strong>
								<ul>
									{has && <li>{size(st!.files, st!.bytes)}</li>}
									{!!back.changed && <li>{n(back.changed, 'file', 'files')} changed since the copy</li>}
									{!!back.gone && <li>{n(back.gone, 'file', 'files')} the copy does not have</li>}
								</ul>
								<button type="button" className="gi-b" disabled={!!busy} onClick={() => setBack(null)}>{has ? 'Keep This Save' : 'Go Back'}</button>
							</section>
							<section className="gk-side" aria-label="The earlier save">
								<header>
									<Glyph d={ICON.past} />
									<b>Earlier save</b>
									{back.playing || back.shrank ? <i className="gk-tag warn">{back.playing ? 'Made while playing' : 'Much smaller'}</i> : has && <i className="gk-tag">{newer ? 'Newer date' : 'Older date'}</i>}
								</header>
								<strong>{when(back.at)}</strong>
								<ul>
									<li>{size(back.files, back.bytes)}</li>
									{KIND[back.kind] && <li>{KIND[back.kind]}</li>}
									{!!back.more && <li>{n(back.more, 'file', 'files')} your save now does not have</li>}
								</ul>
								<button type="button" className="gi-b pri" disabled={!!busy || part === null} onClick={bring}>Bring Back This Save</button>
							</section>
						</div>
						{back.playing && <div className="gi-warn">This copy was made while the game was running, so it may hold a half-written save.</div>}
						{has && (
							<div className="gk-safe">
								<Glyph d={ICON.safe} />
								<span>Nothing gets lost. Your save now is copied and checked first, and you can switch back at any time.</span>
							</div>
						)}
						{(!pick.length && parts.length > 1) || (others.length > 1 && !place?.store) || steam ? (
							<div className="gk-more">
								{!pick.length && parts.length > 1 && <p>{goes}</p>}
								{others.length > 1 && !place?.store && <p>{stores.length > 1 ? `Your ${stores.join(' and ')} copies` : 'All your copies'} of the game can share this folder, so this changes the save for each of them.</p>}
								{steam && <p>If Steam asks which save to use at the next start, choose the one on this PC.</p>}
							</div>
						) : null}
					</>
				)}
				{busy && <p className="gi-note" role="status">{busy}</p>}
				{note && !busy && <p className="gi-note gk-ok" role="status">{note}</p>}
				{bad && !busy && <div className="gi-warn" role="alert">{bad}</div>}
				{bad && !busy && !st && place && !guess && (
					<div className="gi-ft in">
						<button type="button" className="gi-b" onClick={() => void choose()}>Choose The Folder</button>
					</div>
				)}
			</div>
			<div className="gk-ft">
				<div>
					{view === 'pick' && <button type="button" className="gi-ln" disabled={!!busy} onClick={() => void browse()}>Choose Another Folder</button>}
					{st && !back && !view && <span>{st.copies.length ? `${st.copies.length} ${st.copies.length === 1 ? 'copy' : 'copies'}, ${bytesText(st.total)}` : 'No copies yet'}</span>}
					{place && !guess && !view && (
						<small>
							<bdi>{(st?.folder ?? place.folder) + (back && part ? `\\${part.replace(/\//g, '\\')}` : '')}</bdi>{' '}
							{!back && <button type="button" className="gi-ln" disabled={!!busy} onClick={() => void choose()}>Change</button>}
							{!back && place.source === 'you' && (
								<>
									{' · '}
									<button type="button" className="gi-ln" disabled={!!busy} onClick={() => void use('')}>Find It Again</button>
								</>
							)}
						</small>
					)}
				</div>
				{view === 'pick' && <button type="button" className="gi-b" disabled={!!busy} onClick={() => setView('')}>Go Back</button>}
				{!back && !view && st && (
					<>
						{place?.source !== 'cloud' && <button type="button" className="gi-b" disabled={!!busy} onClick={() => (setNote(''), setBad(''), setView('pick'))}>Use Another Save</button>}
						{!!st.copies.length && <button type="button" className="gi-b" onClick={() => openFolder(st.history)}>Open Folder</button>}
						<button type="button" className="gi-b pri" disabled={!!busy || !has} onClick={() => void run('Copying and checking…', 'copy', {}, (r) => (r.stored ? 'Copied and checked.' : 'Nothing changed since the last copy, so that one is kept.'))}>
							Make A Copy
						</button>
					</>
				)}
			</div>
		</div>
	);
}

export const ICON = {
	pc: 'M4 5h16v11H4zM9 20h6M12 16v4',
	past: 'M3.5 12a8.5 8.5 0 1 0 2.6-6.1M3.5 4.5v4h4M12 7.5V12l3 2',
	safe: 'M12 3l7.5 2.8v5.4c0 4.6-3.1 8-7.5 9.8-4.4-1.8-7.5-5.2-7.5-9.8V5.8zM8.8 12l2.3 2.3 4.2-4.4',
};

/** The frame both wide windows share (.gk), and what is only this one's. */
export const GK_CSS = `
.gk { width: min(700px, 100%); --gk-pad: 28px; --gk-card: color-mix(in srgb, var(--gi-fg, #dcdedf) 6%, transparent); }
.gk .gi-body { padding: 0 var(--gk-pad) 4px; gap: 14px; }
.gk-hd { position: relative; padding: 24px calc(var(--gk-pad) + 40px) 14px var(--gk-pad); }
.gk-hd h1 { margin: 0; font-size: 22px; line-height: 1.3; font-weight: 700; color: var(--gi-fg); text-wrap: balance; }
/* what is read after the page opened comes in softly */
@keyframes gk-late { from { opacity: 0; } }
@media (prefers-reduced-motion: no-preference) { .gk-late .gi-body > *, .gk-late .gk-ft > * { animation: gk-late .28s ease-out backwards; } }
.gk .gk-hd p { margin: 6px 0 0; color: var(--gi-mut) !important; font-size: 14px; line-height: 1.45; text-wrap: pretty; }
.gk-hd .gi-x { position: absolute; right: 18px; top: 20px; width: 36px; height: 36px; } .gk-hd .gi-x svg { width: 20px; height: 20px; }
.gk .gi-g { padding: 0 0 4px; border: 0; }
.gk .gi-dv > small.gk-in { margin-left: 0; }
.gk-two { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; flex: none; }
.gk-two.three { grid-template-columns: repeat(3, minmax(0, 1fr)); } .gk-two.three .gk-pl { padding: 12px 13px; }
.gk-side { display: flex; flex-direction: column; min-width: 0; padding: 18px; border-radius: calc(var(--gi-radius, 3px) * 2.4); background: var(--gk-card); box-shadow: inset 0 0 0 1px var(--gi-line); }
.gk-side header { display: flex; align-items: center; gap: 10px; min-height: 24px; margin-bottom: 12px; }
.gk-side header svg { width: 22px; height: 22px; flex: none; color: var(--gi-mut); }
.gk-side header b { font-size: 16px; font-weight: 600; }
.gk-side header .gk-tag { margin-left: auto; }
.gk-side strong { font-size: 18px; font-weight: 600; font-variant-numeric: tabular-nums; }
.gk-side ul { list-style: none; margin: 8px 0 18px; padding: 0; color: var(--gi-mut); font-size: 14px; line-height: 1.45; font-variant-numeric: tabular-nums; }
.gk-side li { padding: 2px 0; }
.gk-side .gi-b { width: 100%; height: 40px; margin-top: auto; padding: 0 10px; font-weight: 600; }
.gk-pl { min-width: 0; padding: 12px 16px; border: 0; border-radius: calc(var(--gi-radius, 3px) * 2); background: var(--gk-card); box-shadow: inset 0 0 0 1px var(--gi-line); color: inherit; font: inherit; text-align: left; cursor: pointer; transition: background-color .15s; }
.gk-pl:hover { background: color-mix(in srgb, var(--gi-fg, #dcdedf) 11%, transparent); }
.gk-pl.on { background: color-mix(in srgb, var(--gi-acc) 13%, transparent); box-shadow: inset 0 0 0 1px var(--gi-acc); }
.gk-pl b { display: block; font-size: 14px; font-weight: 600; }
.gk-pl small { display: block; margin-top: 3px; color: var(--gi-mut); font-size: 13px; overflow-wrap: anywhere; }
.gk-list { display: flex; flex-direction: column; flex: none; margin: 0 calc(var(--gk-pad) * -1); border-bottom: 1px solid var(--gi-line); }
.gk-row { display: flex; align-items: center; gap: 14px; min-height: 66px; padding: 12px var(--gk-pad); border-top: 1px solid var(--gi-line); box-sizing: border-box; }
.gk-row:hover { background: color-mix(in srgb, var(--gi-fg, #dcdedf) 3%, transparent); }
.gk-row > div { flex: 1; min-width: 0; }
.gk-row b { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; font-size: 16px; font-weight: 600; font-variant-numeric: tabular-nums; }
.gk-row small { display: block; margin-top: 3px; color: var(--gi-mut); font-size: 13px; line-height: 1.4; text-wrap: pretty; font-variant-numeric: tabular-nums; }
.gk-row .gi-b { flex: none; height: 36px; font-size: 14px; }
.gk-tag { flex: none; padding: 2px 9px; border-radius: 99px; background: color-mix(in srgb, var(--gi-fg, #dcdedf) 9%, transparent); color: var(--gi-mut); font-style: normal; font-size: 12px; font-weight: 500; line-height: 17px; white-space: nowrap; }
.gk-tag.on { background: rgba(124,197,118,.16); color: var(--gpe-good, #b5e3b0); }
.gk-tag.warn { background: rgba(229,181,103,.16); color: var(--gpe-warn, #e9c07c); }
.gk-safe { display: flex; flex: none; gap: 11px; padding: 13px 15px; border-radius: calc(var(--gi-radius, 3px) * 2); background: rgba(124,197,118,.11); color: var(--gi-fg); font-size: 14px; line-height: 1.45; }
.gk-safe svg { width: 20px; height: 20px; flex: none; color: var(--gpe-good, #7cc576); }
.gk-safe span { text-wrap: pretty; }
.gk-parts { display: flex; flex-direction: column; gap: 6px; flex: none; }
.gk-parts p { margin: 0 0 4px; font-weight: 600; }
.gk-parts .gi-op { border-radius: calc(var(--gi-radius, 3px) * 2); }
.gk-more p { margin: 0; color: var(--gi-mut); font-size: 13px; line-height: 1.45; text-wrap: pretty; } .gk-more p + p { margin-top: 6px; }
.gk .gi-note { text-align: left; } .gk .gk-ok { color: var(--gpe-good, #b5e3b0); font-weight: 600; }
.gk .gi-warn { text-align: left; border-radius: calc(var(--gi-radius, 3px) * 2); }
.gk-ft { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 18px var(--gk-pad) 24px; }
.gk-ft > div { flex: 1; min-width: 200px; } .gk-ft span { display: block; font-variant-numeric: tabular-nums; }
.gk-ft small { display: block; margin-top: 2px; color: var(--gi-mut); font-size: 13px; line-height: 1.4; overflow-wrap: anywhere; }
.gk-ft .gi-b { flex: none; height: 40px; }
@media (max-width: 620px) { .gk { --gk-pad: 18px; } .gk-two, .gk-two.three { grid-template-columns: 1fr; } }
`;

export function openSaveCopies(appid: number, at?: StartAt): void {
	openGameWindow(appid, { page: 'saves', at });
}

const LAST = 'gpe-saves-last';
export type LastCopy = { game: string; at: number; why?: string; what?: string; stored?: boolean };
export function lastAutoCopy(): LastCopy | undefined {
	try {
		return JSON.parse(localStorage.getItem(LAST) ?? '') as LastCopy;
	} catch {
		return undefined;
	}
}
const LATER = ['running', 'busy', 'inUse', 'locked', 'unreadable', 'otherJob']; // passes by itself once the game is really gone

/** One result for all folders of a game. A folder that is too wide (often the game's own, named for another version) is only a failure when nothing else was copied. */
export function afterAll(all: LastCopy[]): LastCopy | undefined {
	const good = all.filter((x) => !x.why);
	const bad = all.find((x) => x.why && !(good.length && x.why === 'wrongFolder'));
	return bad ?? (good.length ? { ...good[good.length - 1], stored: good.some((x) => x.stored) } : undefined);
}

/**
 * After playing: a copy of every save folder that is known for sure. Silent, like Steam's own cloud saves; a failure is said in
 * Settings > Backups. Steam's `userdata` is left out (Steam keeps those itself), and so is a folder we would have to guess.
 */
async function copyAfterPlaying(appid: number, wait = 8000): Promise<LastCopy | undefined> {
	const real = isShortcutApp(appid) ? getOverride(appid) ?? 0 : appid;
	const title = gameLabel(appid, real);
	const all: LastCopy[] = [];
	await pause(wait);
	const places = (await findPlaces(appid)).places.filter((p) => ['xbox', 'wiki', 'near', 'you'].includes(p.source));
	for (const p of places) {
		for (let n = 0; n < 5 && autoFor(appid); n++) {
			const a = await about(appid);
			if (a.playing) return afterAll(all); // started again: the copy is made when that ends
			const r = await saveJob('copy', { folder: p.folder, game: title, installs: a.installs, kind: 'auto', reserve: 1024 * MB, cap: capFor(appid) * MB });
			if (r.ok) remember((r as { dir?: string }).dir, appid);
			if (!r.ok && LATER.includes(r.why ?? '') && n < 4) {
				await pause(20_000);
				continue;
			}
			if (r.ok || r.why !== 'noSave') all.push({ game: title, at: Math.round(Date.now() / 1000), ...(r.ok ? { stored: !!r.stored } : { why: r.why ?? 'failed', what: r.what }) });
			break;
		}
	}
	const last = afterAll(all);
	if (last) localStorage.setItem(LAST, JSON.stringify(last));
	if (last?.why) console.warn(`[GamePageEnhancer] automatic copy of a save failed: ${last.why}`);
	return last;
}

const copying = new Map<number, Promise<unknown>>();
/** Played again and ended while the copy was still being made: that session needs its own. */
const again = new Set<number>();
/** The copy after playing that is still being made: a sync of the same folder waits for it. */
export const copyDone = (appid: number): Promise<unknown> => copying.get(appid >>> 0) ?? Promise.resolve();

/** Once per start: a restore that was cut off (power loss, a crash) is finished or undone. Then: watch for games that end. */
export function startSaveCopies(): void {
	setTimeout((): void => void backend.save_startup(), 4000);
	const G = g();
	G.__gpeSaveWatch?.unregister?.();
	G.__gpeSaveWatch = registered('a copy of the save after playing', G.SteamClient?.GameSessions, 'RegisterForAppLifetimeNotifications', (e: { unAppID: number; bRunning: boolean }): void => {
		if (e.bRunning) return;
		const id = (shortcutOfLaunch(e.unAppID) || e.unAppID) >>> 0;
		if (!id || !autoFor(id)) return;
		if (copying.has(id)) {
			again.add(id);
			return;
		}
		const run = async (): Promise<void> => {
			do {
				again.delete(id);
				await copyAfterPlaying(id).catch((x): void => console.warn('[GamePageEnhancer] automatic copy of a save: ' + String(x)));
			} while (again.has(id));
		};
		copying.set(id, run().finally((): void => void copying.delete(id)));
	});
}

g().__gpeSaveCopies = { open: openSaveCopies, close: closeItchInstall, places: findPlaces, about, job: saveJob, after: copyAfterPlaying, last: lastAutoCopy, autoFor, capFor };
