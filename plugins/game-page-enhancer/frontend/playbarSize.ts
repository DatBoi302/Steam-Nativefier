import { steamWord } from './steamWords';
import { findClassModule } from 'millennium';
import { asJson } from './bridge';
import { consoleOf } from './consoleLaunch';
import { isShortcutApp } from './matchStore';
import { getCurrentAppid } from './pageWatcher';
import { registerStat, setStat } from './playbarHost';
import { resolveSteamId3 } from './steamUser';
import { identifyStore, isHelperDir, isStubExe, storeOrigin } from './storeOrigin';

/**
 * "Size on disk" in the play bar.
 *   Steam game      : what Steam itself counts (game + DLC + workshop) from `SteamClient.InstallFolder.GetInstallFolders()`; nothing is walked.
 *   non-Steam game  : the folder is measured by the backend in slices (`backend/disksize.lua`, symlinks skipped), saved per game, and only measured
 *                     again when the folder's write time changed or the stat is clicked (nested writes do not change that time, hence the click).
 *   uninstalled     : the last saved size with a `~` and the date it was measured. Sizes the "Size on Disk" plugin cached are imported once.
 */

type Bag = Record<string, string>;
type Rec = { bytes: number; files: number; folder?: string; lwt: number; at: number };
type Data = { appid: number; bytes: number; files: number; installed: boolean; steam: boolean; at: number; busy?: boolean; folder?: string };
const pair = (bag: Bag | undefined, name: string) => (bag?.[name] ? `${bag[name]} ${name}` : name);

const ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 14h18v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M5.5 14 7 5.5A1.5 1.5 0 0 1 8.5 4h7A1.5 1.5 0 0 1 17 5.5L18.5 14"/><circle cx="7.5" cy="17" r=".6" fill="currentColor"/></svg>';

export function formatBytes(n: number): string {
	if (!(n > 0)) return '0 B';
	const units = ['B', 'KB', 'MB', 'GB', 'TB'];
	let i = 0;
	let v = n;
	while (v >= 1000 && i < units.length - 1) {
		v /= 1000;
		i++;
	}
	return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

const dateOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

// ---- saved records ---------------------------------------------------------------------------------------------------------

let saved: Record<string, Rec> | undefined;
async function records(): Promise<Record<string, Rec>> {
	if (saved) return saved;
	try {
		const r = asJson<{ ok: boolean; sizes?: Record<string, Rec> }>(await backend.size_all());
		saved = r.ok && r.sizes && !Array.isArray(r.sizes) ? r.sizes : {};
	} catch {
		return {}; // backend restarting: asked again next time
	}
	await importOtherPlugin(saved);
	return saved;
}

async function save(appid: number, rec: Rec) {
	(saved ??= {})[String(appid)] = rec;
	try {
		await backend.size_save(String(appid), JSON.stringify(rec));
	} catch {
		/* kept in memory, saved with the next measurement */
	}
}

/** One time: the sizes and folders the "Size on Disk" plugin cached in localStorage become our records (never overwrites ours). */
async function importOtherPlugin(all: Record<string, Rec>) {
	if (localStorage.getItem('gpe-size-imported') === '1') return;
	try {
		const sizes = JSON.parse(localStorage.getItem('size-on-disk:folder-sizes:v2') ?? '{}') as Record<string, { totalSize?: number; fileCount?: number; lastWriteTime?: number; measuredAt?: number }>;
		const folders = JSON.parse(localStorage.getItem('size-on-disk:app-folders') ?? '{}') as Record<string, string | null>;
		let n = 0;
		for (const [id, folder] of Object.entries(folders)) {
			const s = folder ? sizes[folder] : undefined;
			if (!s?.totalSize || all[id]) continue;
			const rec: Rec = { bytes: s.totalSize, files: s.fileCount ?? 0, folder: folder ?? undefined, lwt: s.lastWriteTime ?? 0, at: (s.measuredAt ?? 0) * 1000 || Date.now() };
			all[id] = rec;
			void backend.size_save(id, JSON.stringify(rec));
			n++;
		}
		localStorage.setItem('gpe-size-imported', '1');
		if (n) console.log(`[GamePageEnhancer] imported ${n} saved sizes from the Size on Disk plugin`);
	} catch {
		/* nothing to import */
	}
}

// ---- where the game is ---------------------------------------------------------------------------------------------------------

type Details = { strShortcutExe?: string; strShortcutStartDir?: string; bInstalled?: boolean };
function appDetails(appid: number): Promise<Details | null> {
	return new Promise((resolve) => {
		const sc = (globalThis as any).SteamClient;
		let done = false;
		const t = setTimeout(() => !done && ((done = true), resolve(null)), 4000);
		const h = sc?.Apps?.RegisterForAppDetails?.(appid, (d: Details) => {
			if (done) return;
			done = true;
			clearTimeout(t);
			h?.unregister?.();
			resolve(d);
		});
	});
}

let shortcutDirs: Map<number, string> | undefined;
async function shortcutDir(appid: number): Promise<string | undefined> {
	const d = await appDetails(appid);
	const strip = (s?: string) => (s ?? '').replace(/^"|"$/g, '');
	const start = strip(d?.strShortcutStartDir);
	const exe = strip(d?.strShortcutExe);
	// a program that only starts the game (a store launcher, conhost...) with no folder of the game's own: the store's record knows the
	// game's folder (none for an owned game that is not installed: then there is nothing to measure)
	const exeDir = exe.replace(/[\\/][^\\/]+$/, '').toLowerCase();
	if (isStubExe(exe) && (!start || start.replace(/[\\/]+$/, '').toLowerCase() === exeDir)) return (storeOrigin(appid) ?? (await identifyStore(appid)))?.folder;
	if (isHelperDir(start)) return undefined; // added, not downloaded yet
	if (/^[A-Za-z]:[\\/]/.test(start)) return start;
	if (/^[A-Za-z]:[\\/]/.test(exe)) return exe.replace(/[\\/][^\\/]+$/, '');
	if (!shortcutDirs) {
		shortcutDirs = new Map();
		try {
			const id3 = await resolveSteamId3();
			const r = id3 ? asJson<{ ok: boolean; games?: Array<{ appid: number; dir: string }> }>(await backend.emu_game_dirs(id3)) : null;
			for (const g of r?.games ?? []) if (g.dir) shortcutDirs.set(g.appid, g.dir.replace(/\//g, '\\'));
		} catch {
			shortcutDirs = undefined;
		}
	}
	return shortcutDirs?.get(appid);
}

/** What Steam itself counts for an installed Steam game (game + DLC + workshop), or null when the game is not installed. */
async function steamSize(appid: number): Promise<number | null> {
	try {
		const folders = (await (globalThis as any).SteamClient?.InstallFolder?.GetInstallFolders?.()) as Array<{ vecApps?: Array<{ nAppID: number; nUsedSize?: number; nDLCSize?: number; nWorkshopSize?: number }> }> | undefined;
		for (const f of folders ?? []) {
			const a = f.vecApps?.find((x) => x.nAppID === appid);
			if (a) return (a.nUsedSize ?? 0) + (a.nDLCSize ?? 0) + (a.nWorkshopSize ?? 0);
		}
	} catch {
		/* not available */
	}
	return null;
}

/** Measures a folder in backend slices; `onSlice` sees the running total. Null when the folder cannot be read. */
async function measure(folder: string, restart: boolean, onSlice?: (bytes: number) => void): Promise<{ bytes: number; files: number } | null> {
	let first = restart;
	for (let i = 0; i < 100000; i++) {
		const r = asJson<{ ok: boolean; done?: boolean; bytes?: number; files?: number }>(await backend.size_measure(folder, first));
		first = false;
		if (!r.ok) return null;
		onSlice?.(r.bytes ?? 0);
		if (r.done) return { bytes: r.bytes ?? 0, files: r.files ?? 0 };
		await new Promise((res) => setTimeout(res, 25)); // let Steam breathe between slices
	}
	return null;
}

// ---- the stat --------------------------------------------------------------------------------------------------------------------

async function compute(appid: number): Promise<Data | null> {
	const all = await records();
	if (!isShortcutApp(appid)) {
		const used = await steamSize(appid);
		if (used !== null) {
			const at = Date.now();
			if (all[String(appid)]?.bytes !== used) void save(appid, { bytes: used, files: 0, lwt: 0, at });
			return { appid, bytes: used, files: 0, installed: true, steam: true, at };
		}
		const rec = all[String(appid)];
		return rec ? { appid, bytes: rec.bytes, files: rec.files, installed: false, steam: true, at: rec.at } : null;
	}
	const rec = all[String(appid)];
	const play = await consoleOf(appid);
	if (play) {
		// a console game is its file; the folder is the emulator's
		const f = asJson<{ size?: number }>(await backend.console_file(play.exe, play.file));
		const at = Date.now();
		if (f.size && rec?.bytes !== f.size) void save(appid, { bytes: f.size, files: 1, folder: play.file, lwt: 0, at });
		return f.size ? { appid, bytes: f.size, files: 1, installed: true, steam: false, at, folder: play.file.replace(/\\[^\\]*$/, '') } : null;
	}
	const folder = await shortcutDir(appid);
	if (isHelperDir(folder) || (!folder && isHelperDir(rec?.folder))) return null; // our helper's own folder, measured before this was checked
	if (!folder) return rec ? { appid, bytes: rec.bytes, files: rec.files, installed: false, steam: false, at: rec.at, folder: rec.folder } : null;
	let lwt: number | null = null;
	try {
		const r = asJson<{ ok: boolean; lwt?: number }>(await backend.size_stat(folder));
		lwt = r.ok ? r.lwt ?? 0 : null;
	} catch {
		lwt = null;
	}
	if (lwt === null) return rec ? { appid, bytes: rec.bytes, files: rec.files, installed: false, steam: false, at: rec.at, folder } : null; // folder gone: the last size, marked
	if (rec && rec.folder === folder && rec.lwt === lwt) return { appid, bytes: rec.bytes, files: rec.files, installed: true, steam: false, at: rec.at, folder };
	return recalc(appid, folder, lwt, false);
}

/** Measures a non-Steam game's folder and saves the result. While it runs the stat shows the running total. */
async function recalc(appid: number, folder: string, lwt: number, live: boolean): Promise<Data | null> {
	const done = await measure(folder, true, live ? (bytes) => setStat<Data>('size', appid, { appid, bytes, files: 0, installed: true, steam: false, at: Date.now(), busy: true, folder }) : undefined);
	if (!done) return null;
	const at = Date.now();
	await save(appid, { bytes: done.bytes, files: done.files, folder, lwt, at });
	return { appid, bytes: done.bytes, files: done.files, installed: true, steam: false, at, folder };
}

function build(doc: Document, d: Data): HTMLElement {
	const stat = findClassModule((m: Bag) => !!(m?.MiniAchievements && m?.GameStatRight)) as Bag | undefined;
	const el = doc.createElement('div');
	el.className = `${pair(stat, 'GameStat')} ${pair(stat, 'ClickablePlayBarItem')}`;
	const files = d.files ? `, ${d.files.toLocaleString('en-US')} files` : '';
	el.title = d.busy
		? 'Measuring the folder…'
		: d.steam && d.installed
			? 'What Steam counts for this game (game, DLC and workshop)'
			: d.installed
				? `Measured ${dateOf(d.at)}${files}. Click to measure again`
				: `Last measured size (${dateOf(d.at)}); the game is not installed`;
	if (!d.steam && d.installed) el.style.cursor = 'pointer';
	el.innerHTML =
		`<div class="${pair(stat, 'GameStatIcon')}">${ICON}</div>` +
		`<div class="${pair(stat, 'GameStatRight')}"><div class="${pair(stat, 'PlayBarLabel')}">${steamWord('Size on Disk').replace(/[<&]/g, '')}</div>` +
		`<div class="${pair(stat, 'PlayBarDetailLabel')}">${d.installed ? '' : '~'}${formatBytes(d.bytes)}${d.busy ? '…' : ''}</div></div>`;
	if (!d.steam && d.installed && !d.busy && d.folder) {
		const folder = d.folder;
		el.addEventListener('click', () => {
			void (async () => {
				const r = await recalc(d.appid, folder, 0, true);
				if (r && getCurrentAppid() === d.appid) setStat<Data>('size', d.appid, r);
			})();
		});
	}
	return el;
}

registerStat<Data>({ id: 'size', label: 'Size on disk', scopes: ['steam', 'nonsteam'], build, compute });
