import { useEffect, useRef, useState } from 'react';
import { escFor, openLayer } from './layers';
import { startSteamDownloads, noteDone } from './steamDownloads';
import { gamePass, noteXbox, XBOX_WHY, xboxProduct, xboxWhy } from './xbox';
import { createRoot, type Root } from 'react-dom/client';
import { pickFailed, pickFolder, pickGameFile } from './backupFolder';
import { asJson } from './bridge';
import { ensureStyles, getLibraryDocument } from './dom';
import { setStoreDownloads } from './libraryList';
import { lastImportScan } from './importer';
import { openInBrowser } from './openLink';
import { breaks } from './diag/breaks';
import { onNavigate } from './pageWatcher';
import { getAccounts, onAccounts, type StoreId } from './accounts';
import { lacksRoom, readPlaces, roomNeeded, samePlace, spaceText, type Place } from './installPlaces';
import { addInstallLocation, getDownloadFolder, getImportFolders, getInstallLocations, getKeptFolder, getScanInstalls, setKeptFolder } from './prefs';
import { resolveSteamId3 } from './steamUser';
import { INSTALL_CSS, themeVars } from './installTheme';
import { themed } from './themeColors';
import { GamePic } from './gamePic';
import { getOverride } from './matchStore';
import { bytesText } from './installPlaces';
import { downloadLegendary, epicInfo, epicModule, type EpicModule, type EpicPack } from './epicModule';

/**
 * Install for an itch.io game that is not on this PC: which file, into which folder, then the download (backend itch.lua runs it in a
 * helper of its own). A GOG game installs the same way from GOG's own installer, or through its launcher: the dialog asks which and says
 * what the difference is. One game downloads at a time, the others wait (backend downloads.lua). Meanwhile the game shows Steam's own
 * "Downloading", "Paused" or "Queued" state, and its button pauses or goes on like Steam's.
 */

export type ItchGame = { appid: number; game: string; title: string; page?: string; store?: 'itch' | 'gog' | 'epic' | 'xbox'; launcher?: { name: string; run: () => void }; /** Xbox: its package family */ family?: string; /** Diagnostics: shown instead of asking the store. */ files?: Upload[] };
export type ItchResult = { state: 'done' | 'error' | 'cancelled'; store?: string; folder?: string; exe?: string; error?: string; note?: string };
type Upload = { id: string; name: string; size: number; demo: boolean };
export type Job = { state: string; store?: string; done: number; total: number; title?: string; game?: string; order?: number; /** paused with the whole queue, so it keeps its place */ held?: boolean; folder?: string; exe?: string; error?: string; /** Xbox: Windows' own error */ code?: string; note?: string; part?: string; /** care.lua: work on an installed game, not a new install */ work?: string; begun?: boolean; found?: string; /** what can be started in a new version's folder */ programs?: string };

/** Shortcuts asked for in the window; made when that game's install is done (the exe is only known then). */
type Wish = { desk: boolean; menu: boolean; title: string };
/** Kept on disk: a download goes on without Steam, and is often done only after a restart. */
const WISHES = 'gpe-install-shortcuts';
const wishes = {
	all(): Record<string, Wish> {
		try {
			return JSON.parse(localStorage.getItem(WISHES) ?? '{}') ?? {};
		} catch {
			return {};
		}
	},
	put(id: number, w?: Wish) {
		const all = this.all();
		if (w) all[id] = w;
		else delete all[id];
		if (Object.keys(all).length) localStorage.setItem(WISHES, JSON.stringify(all));
		else localStorage.removeItem(WISHES);
	},
};
const jobs = new Map<number, Job>();
const listeners = new Set<() => void>();
let onResult: (appid: number, r: ItchResult) => Promise<void> = async (): Promise<void> => {};
let onUpdate: (appid: number, folder: string, programs: string) => Promise<void> = async (): Promise<void> => {};
let timer: ReturnType<typeof setInterval> | undefined;

export const downloadOf = (appid?: number) => (appid ? jobs.get(appid >>> 0) : undefined);
const STORE_NAME: Record<string, string> = { gog: 'GOG', epic: 'Epic Games', itch: 'itch.io', xbox: 'the Microsoft Store' };
/** Why a store's download ended or stopped, in words. */
export const whyText = (store: string | undefined, error: string): string => (store === 'xbox' ? xboxWhy(error) : (why_(STORE_NAME[store ?? 'itch'] ?? 'The store')[error] ?? `${error[0].toUpperCase()}${error.slice(1)}.`));
const ENDED = ['done', 'error', 'cancelled'];
const pctOf = (j: Job) => (j.total ? Math.min(100, Math.floor((j.done / j.total) * 100)) : 0);
/** Why a paused download stopped, in words; '' when the user paused it. */
export const downloadWhy = (j: Job) => (!j.error || j.held ? '' : whyText(j.store, j.error));
export const downloadText = (j: Job) => {
	if (j.state === 'installing') return j.store === 'xbox' ? 'Installing…' : 'Installing… Windows may ask for permission';
	if (j.store === 'xbox' && j.note && XBOX_WHY[j.note]) return XBOX_WHY[j.note];
	if (j.state === 'unpacking') return 'Unpacking…';
	if (j.state === 'verifying') return `Verifying files${j.total ? ` ${pctOf(j)}%` : '…'}`;
	if (j.state === 'removing') return 'Cancelling…';
	if (j.state === 'queued') return j.error === 'offline' ? 'Waiting for the connection' : j.error === 'drive' ? 'Waiting for its drive' : 'Waiting for its turn';
	if (j.state === 'paused') return j.total ? `Paused at ${pctOf(j)}%` : 'Paused';
	if (j.state === 'pausing') return 'Pausing…';
	return `Downloading${j.part ? ` ${j.part}` : ''}${j.total ? ` ${pctOf(j)}%` : '…'}`;
};
export const canPause = (j: Job) => j.state === 'downloading' || j.state === 'verifying' || j.state === 'queued';
export function onDownloads(f: () => void) {
	listeners.add(f);
	return (): void => void listeners.delete(f);
}

export async function cancelDownload(appid: number) {
	await backend.itch_cancel(appid >>> 0);
	watch();
}
/** Pausing takes a moment (Epic's tool has to end): said at once. */
const pausing = new Map<number, number>();
export async function pauseDownload(appid: number) {
	const id = appid >>> 0;
	if (jobs.get(id)?.state === 'downloading') pausing.set(id, Date.now());
	await backend.store_pause(id);
	watch();
}
/** Goes on with it now; the one that runs waits behind it. */
export async function resumeDownload(appid: number) {
	pausing.delete(appid >>> 0);
	await backend.store_resume(appid >>> 0);
	watch();
}
export async function holdDownloads(on: boolean) {
	if (on) for (const [id, j] of jobs) if (j.state === 'downloading') pausing.set(id, Date.now());
	if (!on) pausing.clear();
	await backend.store_hold(on);
	watch();
}
export async function moveDownload(appid: number, place: number) {
	await backend.store_move(appid >>> 0, place);
	watch();
}

/**
 * Downloads whose game is no longer in the library (removed in Steam, or while Steam was closed): nothing would show or finish them. Only once it
 * has been missing for several looks in a row, and not right after a start, when Steam's list may still be filling.
 */
const missed = new Map<number, number>();
export function strays(ids: number[], has: (id: number) => boolean, settled: boolean): number[] {
	for (const id of [...missed.keys()]) if (!ids.includes(id) || has(id)) missed.delete(id);
	for (const id of ids) if (!has(id)) missed.set(id, settled ? (missed.get(id) ?? 0) + 1 : 0);
	return breaks.stray ? [] : [...missed].filter(([, n]) => n === 5 || (n > 5 && n % 60 === 0)).map(([id]) => id);
}
const inSteam = (id: number): boolean => !!(globalThis as any).appStore?.GetAppOverviewByAppID?.(id);

/**
 * What is left to do when a download ended. The backend forgets it only afterwards: were Steam closed in between, the game would lie there finished
 * while its page still says Install. Something that keeps failing is let go after a few tries.
 */
const tries = new Map<number, number>();
export async function finishThen(id: number, finish: () => Promise<void>, forget: () => Promise<unknown>): Promise<void> {
	if (breaks.stray) await forget();
	try {
		await finish();
	} catch (e) {
		console.warn('[GamePageEnhancer] finishing a download: ' + String(e));
		tries.set(id, (tries.get(id) ?? 0) + 1);
		if (tries.get(id)! < 4) return;
	}
	tries.delete(id);
	if (!breaks.stray) await Promise.resolve(forget()).catch(() => undefined); // the other finished ones still get their turn
}

/** Steam's own download limit in kilobits per second, 0 = none or lifted for now (Steam's button on its Downloads page). It counts for our downloads too. */
export function steamLimit(g: any = globalThis): number {
	if (g.downloadsStore?.m_DownloadOverview?.get?.('0')?.throttling_suspended) return 0;
	const v = Number(g.settingsStore?.m_ClientSettings?.download_throttle_rate);
	return v > 0 && !breaks.nolimit ? Math.floor(v) : 0;
}
let told = -1;
async function tellLimit(): Promise<void> {
	const now = steamLimit();
	if (now !== told && asJson<{ ok: boolean }>(await backend.store_limit(now))?.ok) told = now;
}

let polling = false;
async function poll() {
	if (polling) return;
	polling = true;
	try {
		await tellLimit();
		const all = asJson<Record<string, Job>>(await backend.itch_status()) ?? {};
		jobs.clear();
		const finished: [number, Job][] = [];
		for (const [k, j] of Object.entries(all)) {
			if (!j || typeof j !== 'object') continue;
			const id = Number(k) >>> 0;
			if (ENDED.includes(j.state)) finished.push([id, j]);
			else jobs.set(id, j);
		}
		for (const [id, at] of [...pausing]) {
			const j = jobs.get(id);
			if (j?.state === 'downloading' && Date.now() - at < 20_000) j.state = 'pausing';
			else pausing.delete(id);
		}
		setStoreDownloads(
			new Map(
				[...jobs].map(([id, j]) => {
					const status = j.state === 'paused' ? 22 : j.state === 'queued' ? 23 : 7;
					// like Steam's button: Pause, Resume. What needs a word (a problem, the installing part) opens the window instead
					const act = j.state === 'downloading' ? (): void => void pauseDownload(id) : (j.state === 'paused' && !downloadWhy(j)) || j.state === 'queued' ? (): void => void resumeDownload(id) : j.work ? (): void => workWindow(id) : undefined;
					return [id, { pct: pctOf(j), status, act }];
				}),
			),
		);
		for (const [id, j] of finished) {
			if (j.work) {
				// the game was there before and still is; a new version may have named its program differently
				await finishThen(id, () => (j.work === 'update' && j.store === 'itch' && j.state === 'done' ? onUpdate(id, j.folder ?? '', j.programs ?? '') : Promise.resolve()), () => backend.itch_clear(id));
				if (!tries.has(id)) workDone(id, j);
				continue;
				}
			if (j.store === 'xbox') noteXbox(j.game ?? '', j.state, j.error, j.code);
			if (j.state === 'done') noteDone(id);
			const w = wishes.all()[id];
			if (w) {
				wishes.put(id);
				if (j.state === 'done' && j.exe) await backend.make_shortcuts(j.exe, w.title, w.desk, w.menu, '').catch(() => undefined);
			}
			await finishThen(
				id,
				() => onResult(id, { state: j.state as ItchResult['state'], store: j.store, folder: j.folder, exe: j.exe, error: j.error, note: j.note }),
				() => backend.itch_clear(id),
			);
			if (!tries.has(id)) installDone();
		}
		for (const id of strays([...jobs.keys()], inSteam, performance.now() > 90_000 && ((globalThis as any).appStore?.allApps?.length ?? 0) > 0)) {
			if (jobs.get(id)!.state === 'removing') continue;
			console.warn(`[GamePageEnhancer] the download of ${id} is cancelled: its game is not in the library any more`);
			await backend.itch_cancel(id);
		}
		listeners.forEach((f) => f());
		if (![...jobs.values()].some((j) => j.state !== 'paused') && !missed.size && !tries.size && timer !== undefined) {
			clearInterval(timer);
			timer = undefined;
		}
	} catch (e) {
		console.warn('[GamePageEnhancer] itch download: ' + String(e));
	} finally {
		polling = false;
	}
}

/** Work on an installed game (update, check, repair, DLC): who keeps how it went, and the window that shows it (gameFiles.tsx). */
let workDone: (id: number, j: Job) => void = () => undefined;
export const onWorkDone = (f: typeof workDone): void => void (workDone = f);
/** A new install, or the end of one: whose copy it is has to be asked again, or its window says that GOG Galaxy looks after it. */
export let installDone: () => void = () => undefined;
export const onInstallDone = (f: () => void): void => void (installDone = f);
let workWindow: (id: number) => void = () => undefined;
export const setWorkWindow = (f: typeof workWindow): void => void (workWindow = f);
export const lookAtDownloads = (): void => watch();

function watch() {
	let tick = 0;
	// nothing to see while downloads only wait: every fourth second is enough
	timer ??= setInterval((): void => {
		if (tick++ % 4 && jobs.size && [...jobs.values()].every((j) => j.state === 'queued' || j.state === 'paused')) return;
		void poll();
	}, 1000);
	void poll();
}

/** At start-up: what happens when a download ends, and picking up downloads that ran on while Steam was reloading. */
export function startItchDownloads(result: typeof onResult, updated: typeof onUpdate) {
	onResult = result;
	onUpdate = updated;
	startSteamDownloads({ jobs: () => jobs, cancel: cancelDownload, pause: pauseDownload, resume: resumeDownload, hold: holdDownloads, move: moveDownload, onChange: onDownloads });
	// nothing asks while everything is paused: a look now and then whether those games are still in the library
	clearInterval((globalThis as any).__gpeStrayLook);
	(globalThis as any).__gpeStrayLook = setInterval(() => timer === undefined && [...jobs.keys()].some((id) => !inSteam(id)) && watch(), 30_000);
	// what stopped because nobody was signed in goes on after the sign-in
	onAccounts(() => {
		for (const [id, j] of jobs) {
			const a = getAccounts()?.[(j.store ?? 'itch') as StoreId];
			if (j.state === 'paused' && !j.held && j.error === 'signedOut' && a?.signedIn && !a.needsSignIn) void resumeDownload(id);
		}
	});
	watch();
}

/** Where downloads go when the user chose no folder: the game folder that holds most of their games. */
export async function autoDownloadFolder(): Promise<string> {
	try {
		const sid = await resolveSteamId3();
		const r = sid ? asJson<{ ok: boolean; roots?: { path: string }[] }>(await backend.import_roots(sid)) : undefined;
		return r?.roots?.[0]?.path || getImportFolders()[0] || '';
	} catch {
		return getImportFolders()[0] ?? '';
	}
}

/** Every folder games are looked for in: those under Scan for games, and the install locations while that is on. The folders emulators name are added by the backend. */
export async function searchFolders(): Promise<string[]> {
	const all = [...getImportFolders(), ...(getScanInstalls() && !breaks.scaninst ? await installFolders() : [])];
	const flat = (f: string) => f.replace(/[\\/]+$/, '').toLowerCase();
	return all.filter((f, i) => f && all.findIndex((x) => flat(x) === flat(f)) === i);
}
/** The install locations as Settings lists them: the default one too, also when it was found by itself. */
export const installFolders = async (): Promise<string[]> => [...getInstallLocations(), ...(getDownloadFolder() ? [] : [await autoDownloadFolder()])].filter(Boolean);

// ---- the dialog ----------------------------------------------------------------------------------------------------------------------

/** Steam's own language, as the names GOG gives its installers ("English", "Deutsch", "español"…). */
const LANG_NAMES: Record<string, string[]> = {
	english: ['english'], german: ['deutsch', 'german'], french: ['français', 'french'], italian: ['italiano', 'italian'], spanish: ['español', 'spanish'], latam: ['español', 'spanish'],
	russian: ['русский', 'russian'], polish: ['polski', 'polish'], portuguese: ['português', 'portuguese'], brazilian: ['português', 'portuguese'], schinese: ['中文', 'chinese'], tchinese: ['中文', 'chinese'],
	japanese: ['日本語', 'japanese'], koreana: ['한국어', 'korean'], czech: ['čeština', 'czech'], hungarian: ['magyar', 'hungarian'], turkish: ['türkçe', 'turkish'], dutch: ['nederlands', 'dutch'],
	swedish: ['svenska', 'swedish'], finnish: ['suomi', 'finnish'], danish: ['dansk', 'danish'], norwegian: ['norsk', 'norwegian'], ukrainian: ['українська', 'ukrainian'], romanian: ['română', 'romanian'],
};
const steamLang = (): string => String((globalThis as any).LocalizationManager?.m_rgLocalesToUse?.[0] ?? (globalThis as any).navigator?.language ?? 'english').toLowerCase();
function isMine(u: Upload): boolean {
	const l = steamLang();
	const keys = LANG_NAMES[l] ?? LANG_NAMES[Object.keys(LANG_NAMES).find((k) => l.startsWith(k.slice(0, 2))) ?? 'english'] ?? ['english'];
	const n = u.name.toLowerCase();
	return keys.some((k) => n.startsWith(k));
}
const preferred = (list: Upload[]): Upload | undefined => list.find(isMine);

const size = (n: number) => (n >= 1 << 30 ? `${(n / (1 << 30)).toFixed(1)} GB` : n >= 1 << 20 ? `${Math.round(n / (1 << 20))} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const why_ = (store: string): Record<string, string> => ({
	signedOut: `Sign in to ${store} first.`,
	refused: `${store} did not accept the sign-in. Sign in again.`,
	notOwned: `This ${store} account does not own the game.`,
	offline: `${store} could not be reached.`,
	drive: 'The drive it goes to is not connected. It goes on by itself once it is.',
});

/** The folder a download goes to, as the backend makes it (itch.lua `start`, `gog_start` and `safe_name`). */
function targetOf(root: string, title: string, store: string): string {
	const r = root.replace(/[\\/]+$/, '');
	const name = title.replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s.]+/, '').slice(0, 80).replace(/[\s.]+$/, '');
	if (store === 'gog') return `${/\\gog$/i.test(r) ? r : r + '\\GOG'}\\${name}`;
	if (store === 'epic') return `${/\\epic games$/i.test(r) ? r : r + '\\Epic Games'}\\${name}`;
	return `${/\\itch\.io$/i.test(r) ? r : r + '\\Itch.io'}\\${name}`;
}

/** Settings opens over this window, which waits underneath: `back` runs once Settings is closed again. */
export const openSettingsOver = (page: 'stores.storage' | 'stores.acc', back?: () => void): void =>
	void import('./settingsWindow').then((m) => {
		if (back) m.onSettingsClosed(back);
		m.openSettingsWindow(page, page === 'stores.storage' ? 'instPlaces' : undefined);
	});

/** Through the store's launcher, or without it: what each means (one line each). */
function How({ g, direct, set }: { g: ItchGame; direct: boolean; set: (v: boolean) => void }) {
	const name = g.launcher!.name;
	const epic = g.store === 'epic';
	const row = (v: boolean, title: string, text: string) => (
		<label className="gi-op mid">
			<b>
				<Mark type="radio" name="gpe-how" on={direct === v} set={() => set(v)} />
				{title}
			</b>
			<em>{text}</em>
		</label>
	);
	return (
			<div className="gi-two">
				{row(false, `Through ${name}`, /website/i.test(name) ? 'Opens your GOG library, where you download the installer yourself.' : 'Installs the game and keeps it updated, with cloud saves and achievements.')}
			{row(true, `Without ${name}`, epic ? 'Installed and updated from Steam by legendary, a separate program. Cloud saves are a switch per game.' : 'GOG’s own installer, run from here. Updates and cloud saves work from Steam; new GOG achievements need Comet.')}
			</div>
	);
}


/** A round or square mark the theme's colour fills; the real input stays underneath for the keyboard and screen readers. */
const Mark = ({ type, name, on, set }: { type: 'radio' | 'checkbox'; name?: string; on: boolean; set: (v: boolean) => void }) => <input className={`gi-m ${type}`} type={type} name={name} checked={on} onChange={(e) => set(e.target.checked)} />;

const Glyph = ({ d, fill, cls }: { d: string; fill?: boolean; cls?: string }) => (
	<svg className={cls} viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
		<path d={d} />
	</svg>
);
const G = {
	folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
	star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z',
	warn: 'M12 4l9 16H3zM12 10v4M12 17h.01',
	cog: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-2.91 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.07.07a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 3.1 14H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.07-.07a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 10 3.1V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.07-.07a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 20.9 10H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
	drive: 'M3.5 13.5 6 6.5h12l2.5 7M3.5 13.5h17v4h-17zM17 15.5h.01',
	x: 'M6 6l12 12M18 6 6 18',
	away: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
};

/** Picture, name and store in one line, as in Steam's own install window; a letter tile when the game has no picture at all. */
export function GameHead({ appid, title, sub, right }: { appid?: number; title: string; sub: React.ReactNode; right?: string }) {
	const rec = lastImportScan()?.games.find((x) => x.title === title);
	return (
		<div className="gi-g">
			<span className="gi-art">
				<em aria-hidden="true">{title.trim()[0]}</em>
				<GamePic appid={appid ?? 0} real={appid ? (getOverride(appid) ?? 0) : 0} kind="wide" last={rec?.cover ? [rec.cover] : []} />
			</span>
			<div>
				{title}
				<small>{sub}</small>
			</div>
			{right && <b>{right}</b>}
		</div>
	);
}

/** When the user was sent to the download page of a game: from then on a new archive in Downloads is offered, also when this window was closed meanwhile. */
const asked = new Map<number, number>();

function Dialog({ g }: { g: ItchGame }) {
	const gog = g.store === 'gog';
	const epic = g.store === 'epic';
	const xbox = g.store === 'xbox'; // no folder to choose: Windows puts it on the drive set for new apps
	const [drive, setDrive] = useState<{ path?: string; free?: number; total?: number; services?: boolean } | null>(null);
	// the first Xbox game brings Microsoft's Gaming Services and new input services: a game that runs meanwhile can lose its controller
	const first = xbox && drive?.services === false && !breaks.xbox;
	const [playing, setPlaying] = useState(false);
	const [inPass, setInPass] = useState(false);
	useEffect(() => void (xbox && gamePass().then((s) => setInPass(s.has(g.game))).catch(() => null)), []);
	useEffect(() => {
		if (!first) return undefined;
		const look = (): void => setPlaying(((globalThis as any).SteamUIStore?.RunningApps ?? []).length > 0);
		look();
		const t = setInterval(look, 1500);
		return () => clearInterval(t);
	}, [first]);
	const from = gog ? 'GOG' : epic ? 'Epic Games' : xbox ? 'the Microsoft Store' : 'itch.io';
	const WHY = why_(from);
	const [direct, setDirect] = useState(!g.launcher || epic || xbox);
	const [mod, setMod] = useState<EpicModule | null>(null); // Epic: legendary, the program that does the installing
	const [modPct, setModPct] = useState<number | null>(null);
	const [uploads, setUploads] = useState<Upload[] | null>(null);
	const [why, setWhy] = useState('');
	const [pick, setPick] = useState('');
	// the default location of Settings > Add games is preselected; the others are one click away. KEPT = the folder this game had before an
	// uninstall (its saved games are there, GOG's installer goes back into it), also when that is in another location than the default.
	const KEPT = '\0kept';
	const [places, setPlaces] = useState<Place[] | null>(null);
	const [kept, setKept] = useState<Place | undefined>();
	const [dflt, setDflt] = useState('');
	const [sel, setSel] = useState('');
	const [once, setOnce] = useState<Place | undefined>(); // a folder browsed for this install only
	const [keepOnce, setKeepOnce] = useState(false);
	const [problem, setProblem] = useState('');
	const [busy, setBusy] = useState(false);
	const [, tick] = useState(0);
	const [showAllFiles, setShowAllFiles] = useState(false);
	const [desk, setDesk] = useState(false);
	const [menu, setMenu] = useState(false);
	const [dlc, setDlc] = useState<{ app: string; title: string }[]>([]); // Epic: owned DLC that is a download of its own
	const [withDlc, setWithDlc] = useState(true);
	const [packs, setPacks] = useState<EpicPack[]>([]); // Epic: parts of the game that are a choice (backend epic.lua, optional packs)
	const [wanted, setWanted] = useState<string[]>([]);
	const job = downloadOf(g.appid);
	const chosen = useRef({ sel, dflt, once });
	chosen.current = { sel, dflt, once };

	useEffect(() => onDownloads(() => tick((n) => n + 1)), []);
	// itch.io links to another site for it: the user downloads the file there and hands it over
	const [own, setOwn] = useState<'' | 'away' | 'none'>('');
	const picking = useRef(false);
	const take = (f: { path: string; name: string; size: number }): void => {
		const u = { id: 'own:' + f.path, name: f.name, size: f.size, demo: false };
		setUploads((l) => (l?.some((x) => x.id === u.id) ? l.map((x) => (x.id === u.id ? u : x)) : [...(l ?? []), u]));
		setPick((p) => p || u.id);
	};
	useEffect(() => {
		if (!own || job) return undefined;
		const look = async (): Promise<void> => {
			const since = asked.get(g.appid >>> 0);
			if (!since) return;
			const r = asJson<{ files?: Array<{ path: string; name: string; size: number }> }>(await backend.itch_new_files(since));
			(Array.isArray(r.files) ? r.files : []).slice(0, 3).forEach(take);
		};
		void look();
		const t = setInterval((): void => void look().catch((): void => undefined), 2500);
		return () => clearInterval(t);
	}, [own, !!job]);
	const chooseFile = async () => {
		if (picking.current) return;
		picking.current = true;
		const path = await pickGameFile(g.title);
		picking.current = false;
		if (!path) return;
		const f = asJson<{ ok: boolean; path?: string; name?: string; size?: number }>(await backend.itch_own_file(path));
		if (!f.ok) return setWhy('That is not a game download. It takes .zip, .7z, .rar, .tar.gz and .exe files.');
		setWhy('');
		take(f as { path: string; name: string; size: number });
		setPick('own:' + f.path);
	};
	const loadPlaces = async () => {
		if (xbox) {
			setPlaces([]);
			return setDrive(asJson(await backend.xbox_drive()));
		}
		const d = getDownloadFolder() || (await autoDownloadFolder()) || getInstallLocations()[0] || '';
		const uniq = (l: string[]) => l.filter((p, i, all) => !!p && all.findIndex((q) => samePlace(q, p)) === i);
		const roots = uniq([d, ...getInstallLocations()]);
		// the automatic folder and the game folders are only searched for the folder this game had (an uninstall before locations existed)
		const search = uniq([...roots, await autoDownloadFolder(), ...getImportFolders()]);
		const keptKey = (gog ? 'gog:' : 'epic:') + g.game;
		const r = await readPlaces(search, gog || epic ? { title: g.title, id: g.game, store: gog ? 'gog' : 'epic', hint: getKeptFolder(keptKey) } : undefined);
		const now = r.places.filter((p) => roots.some((q) => samePlace(q, p.path)));
		// back from Settings: the choice made here stays, unless that location is gone or another one was made the default there
		const before = chosen.current;
		const stays = before.sel && samePlace(before.dflt, d) && (before.sel === KEPT ? !!r.kept : [...now, ...(before.once ? [before.once] : [])].some((p) => samePlace(p.path, before.sel)));
		setDflt(d);
		setPlaces(now);
		setKept(r.kept);
		if (!stays) setSel(r.kept ? KEPT : d);
	};
	// Epic: what the game needs (legendary asks Epic), once the program is there
	const loadEpic = async () => {
		const r = await epicInfo(g.game);
		const list: Upload[] = r.ok ? [{ id: g.game, name: g.title, size: r.disk ?? 0, demo: false }] : [];
		setUploads(list);
		setDlc(Array.isArray(r.dlc) ? r.dlc : []);
		setPacks(Array.isArray(r.packs) ? r.packs : []);
		setPick(preferred(list)?.id ?? list[0]?.id ?? '');
		if (!r.ok) setWhy(WHY[r.reason ?? ''] ?? 'Epic Games did not answer.');
	};
	const getModule = async () => {
		setBusy(true);
		setWhy('');
		setModPct(0);
		const r = await downloadLegendary(setModPct);
		setModPct(null);
		setBusy(false);
		if (!r.ok) return setWhy(`legendary was not downloaded: ${r.error ?? 'unknown reason'}`);
		setMod(await epicModule());
		setUploads(null);
		await loadEpic();
	};
	const loadFiles = () =>
		askFiles().catch(() => {
			setUploads([]); // never "Asking…" for good
			setWhy(`${from} did not list the files.`);
		});
	const askFiles = async () => {
		setWhy('');
		if (g.files) {
			setUploads(g.files);
			setPick(g.files[0]?.id ?? '');
			return;
		}
		if (xbox) {
			setUploads(null);
			const p = await xboxProduct(g.game).catch(() => undefined);
			if (p) g.family = p.family || g.family;
			setUploads(p?.pc ? [{ id: g.game, name: g.title, size: p.size, demo: false }] : []);
			setPick(p?.pc ? g.game : '');
			return setWhy(p?.pc ? '' : p === undefined ? XBOX_WHY.offline : 'The Microsoft Store has no PC version of it.');
		}
		if (epic) {
			const m = await epicModule();
			setMod(m);
			setUploads([]);
			if (!m.signedIn) setWhy(WHY.signedOut);
			else if (m.present) {
				setUploads(null);
				await loadEpic();
			}
			return;
		}
		const r = asJson<{ ok: boolean; reason?: string; external?: boolean; uploads?: Upload[] }>(await (gog ? backend.gog_installers(g.game) : backend.itch_uploads(g.game)));
		const list = Array.isArray(r.uploads) ? r.uploads : [];
		setUploads(list);
		setPick(preferred(list)?.id ?? list[0]?.id ?? '');
		if (!r.ok) setWhy(WHY[r.reason ?? ''] ?? `${from} did not list the files.`);
		else if (!list.length && gog) setWhy('GOG offers no Windows installer for this game.');
		else if (!list.length) setOwn(r.external ? 'away' : 'none');
	};
	useEffect(() => {
		void loadFiles();
		void loadPlaces();
	}, []);


	const shown = [...(places ?? []), ...(once && !(places ?? []).some((p) => samePlace(p.path, once.path)) ? [once] : [])];
	const target = sel === KEPT ? kept : shown.find((p) => samePlace(p.path, sel));
	const folder = target?.path ?? '';
	const want = (uploads?.find((u) => u.id === pick)?.size ?? 0) + packs.reduce((n, p) => n + (wanted.includes(p.id) ? p.size : 0), 0);
	const roomFactor = epic || xbox ? 1.2 : 2;
	const noRoom = xbox ? false /* the drive is Windows' choice: it says so itself when there is no room */ : lacksRoom(target, want, roomFactor);
	const gone = !!target && !target.present;

	const download = async () => {
		setBusy(true);
		setWhy('');
		const useKept = sel === KEPT && !!kept;
		const r = asJson<{ ok: boolean; error?: string }>(
			await (xbox
				? backend.xbox_install(g.appid, g.game, g.title, g.family ?? '', want)
				: gog
					? backend.gog_download(g.appid, g.game, pick, g.title, folder, useKept ? kept!.path : '')
					: epic
						? backend.epic_download(g.appid, g.game, g.title, folder, useKept ? kept!.path : '', withDlc ? dlc.map((d) => d.app).join(',') : '', wanted.join(','))
						: backend.itch_download(g.appid, g.game, pick, g.title, folder)
			).catch(() => '{}'),
		);
		setBusy(false);
		if (!r.ok) return setWhy(r.error ? (WHY[r.error] ?? r.error) : 'The download did not start.');
		if (useKept) setKeptFolder((gog ? 'gog:' : 'epic:') + g.game, '');
		else if (once && keepOnce && samePlace(once.path, folder)) addInstallLocation(once.path);
		watch();
		closeItchInstall();
	};
	const change = async () => {
		const p = await pickFolder('Where this game is downloaded', folder || dflt);
		setProblem(p ? '' : pickFailed);
		if (!p) return;
		const path = p.replace(/[\\/]+$/, '');
		const known = (places ?? []).find((x) => samePlace(x.path, path));
		if (known) return setSel(known.path);
		const r = await readPlaces([path]);
		setOnce(r.places[0] ?? { path, present: true });
		setKeepOnce(false);
		setSel(path);
	};
	const ready = !job && !!uploads?.length;

	const wantUpload = uploads?.find((u) => u.id === pick);
	const launcherWay = !!g.launcher && !direct;
	const dis = (!folder && !xbox) || !pick || busy || gone || noRoom || !places || (first && playing);
	const startInstall = async () => {
		wishes.put(g.appid >>> 0, desk || menu ? { desk, menu, title: g.title } : undefined);
		await download();
	};
	return (
		<div className="gi" role="dialog" aria-label={`Install ${g.title}`}>
			<div className="gi-top">
				<h1>Install</h1>
				<button type="button" className="gi-x gpe-x" aria-label="Close" onClick={closeItchInstall}>
					<Glyph d={G.x} />
				</button>
			</div>
			<div className="gi-body">
				<GameHead
					appid={g.appid}
					title={g.title}
					sub={
						<>
							from {from}
							{inPass && ' · in PC Game Pass'}
							{xbox && g.launcher && (
								<>
									{' · '}
									<button type="button" className="gi-ln" onClick={() => (closeItchInstall(), g.launcher!.run())}>
										Open In The Microsoft Store
									</button>
								</>
							)}
							{g.page && !xbox && !own && (
								<>
									{' · '}
									<button type="button" className="gi-ln" onClick={(e) => openInBrowser(e as never, g.page!)}>
										Open Game Page
									</button>
								</>
							)}
						</>
					}
					right={wantUpload && !launcherWay ? size(wantUpload.size) : undefined}
				/>
				{job ? (
					<>
						<div className="gi-job">
							<b>{downloadText(job)}</b>
							{['downloading', 'pausing', 'paused', 'queued'].includes(job.state) && !!job.total && (
								<>
									<span className="gi-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor((job.done / job.total) * 100)}>
										<i className="me" style={{ width: `${Math.min(100, (job.done / job.total) * 100)}%` }} />
									</span>
									<small>
										{size(job.done)} of {size(job.total)}
									</small>
								</>
							)}
						</div>
						{job.state === 'paused' && downloadWhy(job) && (
							<div className="gi-warn" role="alert">
								{downloadWhy(job)}
							</div>
						)}
						{job.state !== 'installing' && job.state !== 'removing' && (
							<div className="gi-ft in">
								{job.state === 'downloading' || job.state === 'pausing' ? (
									<button type="button" className="gi-b pri" disabled={job.state === 'pausing'} onClick={() => void pauseDownload(g.appid)}>
										Pause
									</button>
								) : (
									job.state !== 'unpacking' && (
										<button type="button" className="gi-b pri" onClick={() => void resumeDownload(g.appid)}>
											{job.state === 'queued' ? 'Download Now' : 'Resume'}
										</button>
									)
								)}
								<button type="button" className="gi-b" onClick={() => void cancelDownload(g.appid).then(closeItchInstall)}>
									Cancel Download
								</button>
							</div>
						)}
					</>
				) : (
					<>
						{g.launcher && !xbox && <How g={g} direct={direct} set={setDirect} />}
						{!launcherWay && (!uploads || (ready && !places)) && (
							<div role="status">
								<div className="gi-spin" />
								<p className="gi-note">Asking {from}…</p>
							</div>
						)}
						{own && (
							<>
								<p className="gi-note">{own === 'away' ? 'The download of this game is on another site.' : 'itch.io lists no Windows download for this game.'} Get the file yourself, then choose it here. It is set up like any other itch.io game.</p>
								{g.page && (
									<button type="button" className="gi-dv oth" onClick={(e) => (asked.set(g.appid >>> 0, Math.floor(Date.now() / 1000)), openInBrowser(e as never, g.page!), tick((n) => n + 1))}>
										<Glyph d={G.away} />
										Open The Download Page
									</button>
								)}
								<button type="button" className="gi-dv oth" onClick={() => void chooseFile()}>
									<Glyph d={G.folder} />
									Choose The File…
								</button>
								{asked.has(g.appid >>> 0) && !uploads?.length && <p className="gi-note" role="status">Waiting for the download. It shows up here once it is in your Downloads folder.</p>}
							</>
						)}
						{!launcherWay && !epic && !xbox && !!uploads && (own ? uploads.length > 0 : !gog || uploads.length > 1) && (
							<>
								<div className="gi-h">Which file</div>
								{(showAllFiles ? uploads : uploads.filter((u) => u.id === pick || !preferred(uploads))).map((u) => (
									<label key={u.id} className="gi-op">
										<Mark type="radio" name="gpe-itch-file" on={pick === u.id} set={() => setPick(u.id)} />
										<span>{u.name}</span>
										<small>
											{u.demo ? 'demo · ' : ''}
											{size(u.size)}
										</small>
									</label>
								))}
								{!showAllFiles && !!preferred(uploads) && uploads.length > 1 && (
									<button type="button" className="gi-b sm" style={{ alignSelf: 'center' }} onClick={() => setShowAllFiles(true)}>
										Other Languages ({uploads.length - 1})
									</button>
								)}
							</>
						)}
						{!launcherWay && !xbox && ready && places && (
							<div className="gi-cks">
								<label className="gi-ck">
									<Mark type="checkbox" on={desk} set={setDesk} />
									Create desktop shortcut
								</label>
								<label className="gi-ck">
									<Mark type="checkbox" on={menu} set={setMenu} />
									Create start menu shortcut
								</label>
								{!!dlc.length && (
									<label className="gi-ck" title={dlc.map((d) => d.title).join('\n')}>
										<Mark type="checkbox" on={withDlc} set={setWithDlc} />
										Install its DLC ({dlc.length})
									</label>
								)}
							</div>
						)}
						{!!packs.length && ready && places && (
							<div className="gi-packs">
								{packs.map((p) => (
									<label key={p.id} className="gi-ck" title={p.about}>
										<Mark type="checkbox" on={wanted.includes(p.id)} set={(on) => setWanted((w) => (on ? [...w, p.id] : w.filter((x) => x !== p.id)))} />
										<span>{p.name}</span>
										<small>{size(p.size)}</small>
									</label>
								))}
							</div>
						)}
						{xbox && ready && drive && (
							<>
								<div className="gi-h">
									Install to
									<button type="button" className="gi-x" aria-label="Windows settings: where new apps go" title="Windows settings: where new apps go" onClick={() => (globalThis as any).SteamClient?.System?.OpenInSystemBrowser?.('ms-settings:savelocations')}>
										<Glyph d={G.cog} />
									</button>
								</div>
								<div className="gi-dv">
									<b>
										<span>
											<Glyph d={G.drive} />
											{drive.path || 'Windows chooses the drive'}
										</span>
										<i>{drive.free ? `${size(drive.free)} free` : ''}</i>
									</b>
									<small>{drive.path ? 'Your newest Xbox game went there. Windows chooses.' : 'It asks for nothing and says so when there is no room.'}</small>
								</div>
								{first && playing && <div className="gi-warn" role="alert">Close the game that is running first. The first Xbox game also adds Microsoft’s Gaming Services, and that can cut off a controller.</div>}
							</>
						)}
						{!launcherWay && !xbox && ready && places && (
							<>
								<div className="gi-h">
									Install to
									<button type="button" className="gi-x" aria-label="Install locations" title="Install locations" onClick={() => openSettingsOver(breaks.wrongpage ? ('stores' as never) : 'stores.storage', () => void loadPlaces())}>
										<Glyph d={G.cog} />
									</button>
								</div>
								{kept && (
									<button type="button" className={`gi-dv${sel === KEPT ? ' on' : ''}`} disabled={!kept.present} onClick={() => setSel(KEPT)}>
										<b>
											<span>
												<Glyph d={G.folder} />
												Its earlier folder
											</span>
											<i>{spaceText(kept)}</i>
										</b>
										<small>{kept.path} · keeps your saved games</small>
									</button>
								)}
								{shown.map((p) => {
									const bad = lacksRoom(p, want, roomFactor);
									const usedPct = p.total && p.free !== undefined ? Math.max(0, Math.min(100, (1 - p.free / p.total) * 100)) : 0;
									const mePct = p.total ? Math.min(100, (Math.min(roomNeeded(want, roomFactor), p.free ?? 0) / p.total) * 100) : 0;
									return (
										<button key={p.path} type="button" className={`gi-dv${sel !== KEPT && samePlace(sel, p.path) ? ' on' : ''}`} disabled={!p.present} onClick={() => setSel(p.path)}>
											<b>
												<span>
													<Glyph d={bad ? G.warn : G.drive} cls={bad ? 'w' : undefined} />
													{p.path}
													{once && samePlace(p.path, once.path) && !places.some((x) => samePlace(x.path, p.path)) ? ' · this time only' : ''}
												</span>
												<i>
													{samePlace(p.path, dflt) && <Glyph d={G.star} fill />}
													{spaceText(p)}
												</i>
											</b>
											{p.total ? (
												<span className={`gi-bar${bad ? ' bad' : ''}`}>
													<i style={{ width: `${usedPct}%` }} />
													<i style={{ width: `${mePct}%`, left: `${usedPct}%` }} />
												</span>
											) : null}
										</button>
									);
								})}
								<button type="button" className="gi-dv oth" onClick={() => void change()}>
									<Glyph d={G.folder} />
									Another Folder…
								</button>
								{once && sel === once.path && !places.some((x) => samePlace(x.path, once.path)) && (
									<label className="gi-ck">
										<Mark type="checkbox" on={keepOnce} set={setKeepOnce} />
										Keep it as an install location
									</label>
								)}
								{gone && <div className="gi-warn" role="alert">That drive is not connected. Connect it, or choose another folder.</div>}
								{!gone && noRoom && (
									<div className="gi-warn" role="alert">
										Not enough space: about {size(roomNeeded(want, roomFactor))} is needed{epic ? '' : ' (the download and the installed game)'}, {size(target?.free ?? 0)} free.
									</div>
								)}
								{problem && <div className="gi-warn" role="alert">{problem}</div>}
								{sel !== KEPT && <p className="gi-path">{folder ? `Into ${targetOf(folder, g.title, g.store ?? 'itch')}` : 'No folder yet. Choose one here.'}</p>}
							</>
						)}
						{!launcherWay && epic && mod && mod.signedIn && !mod.present && (
							<>
								<div className="gi-warn">
									Downloads legendary ({bytesText(mod.size)}, {mod.license}) first. A separate free program that installs Epic games. It comes from its official release page and is checked before it is used.
								</div>
								<div className="gi-ft in">
									<button type="button" className="gi-b pri" disabled={busy} onClick={() => void getModule()}>
										{modPct !== null ? `Downloading ${modPct}%` : 'Download And Continue'}
									</button>
								</div>
							</>
						)}
						{why && !launcherWay && <div className="gi-warn" role="alert">{why}</div>}
						{!launcherWay && (why === WHY.signedOut || why === WHY.refused) && (
							<div className="gi-ft in">
								<button type="button" className="gi-b pri" onClick={() => openSettingsOver('stores.acc', () => void loadFiles())}>
									Open Accounts
								</button>
							</div>
						)}
					</>
				)}
			</div>
			{!job && (
				<div className="gi-ft">
					{launcherWay ? (
						<button type="button" className="gi-b pri" onClick={() => (closeItchInstall(), g.launcher!.run())}>
							Open {g.launcher!.name}
						</button>
					) : (
						ready && (
							<button type="button" className="gi-b pri" disabled={dis} onClick={() => void startInstall()}>
								{busy ? 'Starting…' : gog || epic || xbox ? `Install (${size(want)}${dlc.length && withDlc ? ' + DLC' : ''})` : 'Install'}
							</button>
						)
					)}
					<button type="button" className="gi-b" onClick={closeItchInstall}>
						Cancel
					</button>
				</div>
			)}
		</div>
	);
}

export type ItchRemoval = { appid?: number; title: string; folder: string; gog?: boolean; epic?: boolean; xbox?: boolean; run: () => Promise<void> };

function Remove({ r }: { r: ItchRemoval }) {
	// like Steam's: the window closes, the rest happens in the background (importer.ts removeInBackground)
	const go = () => {
		const run = r.run();
		if (breaks.uninstwait) void run.then(closeItchInstall);
		else closeItchInstall();
	};
	return (
		<div className="gi" role="dialog" aria-label={`Uninstall ${r.title}`}>
			<div className="gi-top">
				<h1>Uninstall</h1>
				<button type="button" className="gi-x gpe-x" aria-label="Close" onClick={closeItchInstall}>
					<Glyph d={G.x} />
				</button>
			</div>
			<div className="gi-body">
				<GameHead appid={r.appid} title={r.title} sub={r.gog ? 'Installed from GOG' : r.epic ? 'Installed from Epic Games' : r.xbox ? 'Installed from the Microsoft Store' : 'Downloaded from itch.io'} />
				<dl className="gi-dl">
					<dt>Removed</dt>
					<dd>{r.gog || r.epic || r.xbox ? 'The game’s files' : 'The game’s folder. It goes to the Recycle Bin.'}</dd>
					<dt>Kept</dt>
					<dd>{r.xbox ? 'A copy of your saved games, and its place in your library' : r.gog || r.epic ? 'Your saved games, and its place in your library' : 'A copy of your saved games, put back when you install it again'}</dd>
					<dt>Folder</dt>
					<dd className="path">{r.folder}</dd>
				</dl>
			</div>
			<div className="gi-ft">
				<button type="button" className="gi-b pri" onClick={go}>
					Uninstall
				</button>
				<button type="button" className="gi-b" onClick={closeItchInstall}>
					Cancel
				</button>
			</div>
		</div>
	);
}

let host: HTMLElement | null = null;
let root: Root | null = null;
let keys: ((e: KeyboardEvent) => void) | null = null;

export function closeItchInstall(_e?: unknown, now = false) {
	const h = host;
	const r = root;
	if (!h) return;
	if (keys) h.ownerDocument.removeEventListener('keydown', keys, true);
	keys = null;
	host = null;
	root = null;
	const gone = () => {
		try {
			r?.unmount();
		} catch {
			/* already gone */
		}
		h.remove();
	};
	if (now) return gone();
	h.classList.add('leaving');
	setTimeout(gone, 180);
}

export const openItchInstall = (g: ItchGame): void => (jobs.get(g.appid >>> 0)?.work ? workWindow(g.appid) : open(<Dialog g={g} />));
(globalThis as any).__gpeInstall = openItchInstall;
export const openItchRemoval = (r: ItchRemoval): void => open(<Remove r={r} />);

/** A window in this frame for another module, with the styles it adds. */
export const openCard = (dialog: React.ReactElement, css = ''): void => open(dialog, css);
export const XGlyph = () => <Glyph d={G.x} />;
export { Glyph };

function open(dialog: React.ReactElement, css = '') {
	closeItchInstall(undefined, true);
	const doc = getLibraryDocument();
	ensureStyles(doc);
	const h = doc.createElement('div');
	h.className = 'gpe-emu-page-host gpe-signin-host';
	if (!doc.getElementById('gpe-install-css')) {
		const st = doc.createElement('style');
		st.id = 'gpe-install-css';
		st.textContent = themed(INSTALL_CSS);
		doc.head.appendChild(st);
	}
	if (css) {
		const st = doc.createElement('style');
		st.textContent = themed(css);
		h.appendChild(st);
	}
	for (const [k, v] of Object.entries(themeVars(doc))) h.style.setProperty(k, v);
	// only a click on the dimmed page around the card: React handles its events on this same element, so stopPropagation cannot help
	h.addEventListener('click', (e) => {
		if (e.target === h) closeItchInstall();
	});
	openLayer(h);
	host = h;
	keys = (e) => {
		if (e.key === 'Escape' && escFor(h, e)) {
			e.stopPropagation();
			closeItchInstall();
		}
	};
	doc.addEventListener('keydown', keys, true);
	const box = doc.createElement('div');
	box.style.display = 'contents';
	h.appendChild(box);
	root = createRoot(box);
	root.render(dialog);
}

// not on a replay of the open page: that happens by itself when the match of a game just added comes in
onNavigate((_appid, { refresh }) => {
	if (!refresh) closeItchInstall();
});

(globalThis as any).__gpeItch = { open: openItchInstall, removal: openItchRemoval, close: closeItchInstall, jobs: () => [...jobs], poll, watch };

/** Diagnostics: shows a download that is not there (nothing is fetched); `undefined` takes it away again. */
export function pretendDownload(appid: number, j?: Job) {
	if (j) jobs.set(appid >>> 0, j);
	else jobs.delete(appid >>> 0);
	listeners.forEach((f) => f());
}
