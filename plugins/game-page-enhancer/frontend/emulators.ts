import { asJson } from './bridge';
import { breaks } from './diag/breaks';
import { getEmuProfile, type EmuProfile } from './prefs';
import { getSteamKey, getSteamKeyFile } from './steamKey';
import { resolveSteamId3 } from './steamUser';

/**
 * Achievement-emulator data layer: finds the emulator files of every non-Steam game (backend/emulators.lua), keeps the results,
 * and turns the user's profile into a plan / applies it. Nothing here writes to a game unless `applyChanges` is called.
 */

export type Family = 'gbe' | 'codex' | 'ali213' | 'skidrow' | 'onlinefix' | 'cream';

export type EmuFile = { role: string; path: string; name: string; backup: boolean };
export type EmuIssue = { sev: 'info' | 'warn' | 'bad'; text: string; fix?: { label: string; changes: Change[] } };
export type Values = { username?: string; steamid?: string; language?: string; overlay?: boolean; offline?: boolean; popups?: boolean; saves?: string; appid?: string };

export type Install = {
	family: Family;
	label: string;
	dir: string;
	rel: string;
	settings?: string;
	files: EmuFile[];
	loose: EmuFile[];
	values: Values;
	/** Every value of its ini files, lower case: file name > `section|key`. */
	ini?: Record<string, Record<string, string>>;
	/** Config files it does not have and a profile makes. */
	makes?: string[];
	has_achievements?: boolean;
	/** Steam was asked and lists no achievements for this game */
	no_achievements?: boolean;
	has_stats?: boolean;
	has_interfaces?: boolean;
	/** gbe only: where the avatar in steam_settings came from ("steam" = the user's Steam picture) or "none" */
	avatar?: 'steam' | 'file' | 'none';
	allow_unknown_stats?: boolean;
	/** `kind`: whose DLL this is (gbe_fork's, Steam's original, another emulator's). */
	dll?: { path: string; bits?: number; built?: number; kind?: 'gbe' | 'steam' | 'other'; kind_label?: string; loader?: boolean };
	/** Loader layout: this folder holds gbe's steamclient DLL + a loader exe that starts the real game (`game_exe`). */
	loader?: { game_exe?: string; target?: string };
	/** What the shortcut starts (only set for a loader layout). */
	starts?: string;
	/** false: the DLL beside it does not read this install; `shadowed` (with the reason) only when ANOTHER install of the same DLL is the live one. */
	live?: boolean;
	shadowed?: string;
	/** The shortcut's exe: `packed` = wrapped in Steam's copy protection (SteamStub), `unpacked` = this plugin unpacked it (the original is kept as .gpe-bak). */
	stub?: { exe: string; state: 'packed' | 'unpacked' };
	issues: EmuIssue[];
};

export type Game = { appid: number; name: string; dir: string; exe: string };
export type Row = { appid: number; name: string; dir: string; installs: Install[] };

export type Change = { path: string; name: string; label: string; setting: string; old?: string | null; new: string; kind: 'ini' | 'file' | 'delete' | 'unset' | 'avatar'; sec?: string; key?: string; settings?: string; avatar_mode?: string; avatar_data?: string };
export type PlanItem = { family: Family; label: string; rel: string; changes: Change[] };

export const FAMILY_NAMES: Record<Family, string> = {
	gbe: 'steam_settings',
	codex: 'steam_emu.ini',
	ali213: 'SteamConfig.ini',
	skidrow: 'steam_api.ini',
	onlinefix: 'Online patch',
	cream: 'DLC unlocker',
};
/** The emulator our own module brings. */
export const OWN_FAMILY = (Object.keys(FAMILY_NAMES) as Family[])[0];

/** Steam's own language names (what every emulator expects) with the label shown in the picker. */
export const LANGUAGES: Array<{ data: string; label: string }> = [
	['english', 'English'], ['german', 'Deutsch'], ['french', 'Français'], ['italian', 'Italiano'], ['spanish', 'Español (España)'], ['latam', 'Español (Latinoamérica)'],
	['brazilian', 'Português (Brasil)'], ['portuguese', 'Português'], ['russian', 'Русский'], ['polish', 'Polski'], ['turkish', 'Türkçe'], ['ukrainian', 'Українська'],
	['schinese', '简体中文'], ['tchinese', '繁體中文'], ['japanese', '日本語'], ['koreana', '한국어'], ['dutch', 'Nederlands'], ['swedish', 'Svenska'], ['czech', 'Čeština'],
	['hungarian', 'Magyar'], ['finnish', 'Suomi'], ['danish', 'Dansk'], ['norwegian', 'Norsk'], ['romanian', 'Română'], ['greek', 'Ελληνικά'], ['thai', 'ไทย'],
	['vietnamese', 'Tiếng Việt'], ['arabic', 'العربية'], ['bulgarian', 'Български'],
].map(([data, label]) => ({ data, label }));

// ---- Steam facts -------------------------------------------------------------------------------------------------------

let id3Cached: string | null = null;
void resolveSteamId3().then((v) => (id3Cached = v));

/** The logged-in account's SteamID64 (string) and its 32-bit account id, or null. */
export function mySteamIds(): { id64: string; accountid: string } | null {
	try {
		let id = String((globalThis as any).App?.m_CurrentUser?.strSteamID ?? (window as any).App?.m_CurrentUser?.strSteamID ?? '');
		if (!/^\d{16,}$/.test(id) && id3Cached) id = (BigInt(id3Cached) + 76561197960265728n).toString();
		if (!/^\d{16,}$/.test(id)) return null;
		return { id64: id, accountid: (BigInt(id) - 76561197960265728n).toString() };
	} catch {
		return null;
	}
}

export function steamLanguage(): string {
	try {
		return new URLSearchParams(window.location.search).get('LANGUAGE') || 'english';
	} catch {
		return 'english';
	}
}

export function myAccountName(): string {
	try {
		return String((globalThis as any).App?.m_CurrentUser?.strAccountName ?? '');
	} catch {
		return '';
	}
}

// ---- profile -> backend request ----------------------------------------------------------------------------------------

type Request = { username?: string; steamid?: string; accountid?: string; language?: string; overlay?: string; offline?: string; popups?: string; saves?: string; avatar?: { mode: 'steam' | 'path'; data: string }; extra?: Array<{ family: string; file: string; sec: string; key: string; val: string }> };

export function profileRequest(p: EmuProfile = getEmuProfile()): Request {
	const r: Request = {};
	if (p.username.trim()) r.username = p.username.trim();
	if (p.steamidMode === 'mine') {
		const me = mySteamIds();
		if (me) {
			r.steamid = me.id64;
			r.accountid = me.accountid;
		}
	} else if (p.steamidMode === 'custom' && /^\d{16,}$/.test(p.steamidCustom.trim())) {
		const id = p.steamidCustom.trim();
		r.steamid = id;
		r.accountid = (BigInt(id) - 76561197960265728n).toString();
	}
	if (p.language === 'steam') r.language = steamLanguage();
	else if (p.language !== 'keep') r.language = p.language;
	if (p.overlay !== 'keep') r.overlay = p.overlay;
	if (p.offline !== 'keep') r.offline = p.offline;
	if (p.popups !== 'keep') r.popups = p.popups;
	if (p.saves.trim()) r.saves = p.saves.trim();
	if (p.avatarMode === 'steam') {
		const me = mySteamIds();
		if (me) r.avatar = { mode: 'steam', data: me.id64 };
	} else if (p.avatarMode === 'file' && /^[A-Za-z]:[\\/]/.test(p.avatarFile.trim())) r.avatar = { mode: 'path', data: p.avatarFile.trim() };
	const extra = Object.entries(p.extra ?? {}).flatMap(([id, val]) => {
		const [family, file, sec, key] = id.split('|');
		return family && file && sec && key ? [{ family, file, sec, key, val }] : [];
	});
	if (extra.length) r.extra = extra;
	return r;
}

// ---- scanning ----------------------------------------------------------------------------------------------------------

const rows = new Map<number, Row>();
let games: Game[] = [];
let scanning = false;
let scannedAt = 0;
let looked = { done: 0, total: 0 };
/** How far the scan is that runs right now. */
export const scanProgress = () => looked;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
/** Something about a game's emulator changed outside a scan (unlocks copied over ...): every widget showing it reads again. */
export const notifyEmulatorData = emit;

export function onEmulatorData(cb: () => void): () => void {
	listeners.add(cb);
	return () => void listeners.delete(cb);
}
export type Release = { ok: boolean; tag?: string; name?: string; published?: number; url?: string; error?: string; checked?: number; downloaded?: boolean };
const KEY_RELEASE = 'gpe-gbe-release';
/** An install counts as older when its DLL was linked more than this long before the newest release was published (a release is built a few days before it is published). */
const BUILD_GRACE = 14 * 86400;

export function cachedRelease(): Release | null {
	try {
		const r = JSON.parse(localStorage.getItem(KEY_RELEASE) ?? 'null') as Release | null;
		return r?.ok ? r : null;
	} catch {
		return null;
	}
}

/** Asks GitHub for the newest gbe_fork release (the backend caches for an hour); the last good answer is kept for offline use. */
export async function checkRelease(): Promise<Release> {
	try {
		const r = asJson<Release>(await backend.emu_latest_release());
		if (r.ok) {
			r.checked = Math.floor(Date.now() / 1000);
			localStorage.setItem(KEY_RELEASE, JSON.stringify(r));
			emit();
		}
		return r;
	} catch (e) {
		return { ok: false, error: String(e) };
	}
}
/** Saves the newest gbe_fork release in the plugin folder (backend). Re-reads the release afterwards so `downloaded` is current. */
export async function downloadRelease(): Promise<{ ok: boolean; error?: string }> {
	try {
		const r = asJson<{ ok: boolean; tag?: string; error?: string }>(await backend.emu_download_release());
		await checkRelease();
		return r.ok ? { ok: true } : { ok: false, error: r.error ?? 'Download failed.' };
	} catch (e) {
		return { ok: false, error: String(e) };
	}
}
/** Replaces an install's steam_api DLL with the downloaded release of the same bitness (the original is kept as .gpe-bak). */
export async function replaceDll(dllPath: string, tag: string): Promise<{ ok: boolean; error?: string }> {
	try {
		return asJson<{ ok: boolean; error?: string }>(await backend.emu_replace_dll(dllPath, tag));
	} catch (e) {
		return { ok: false, error: String(e) };
	}
}

/** True when this gbe_fork install's DLL was built clearly before the newest release (false when either date is unknown, and for a loader's steamclient DLL, which "Update DLL" does not replace). */
export function isOlderBuild(inst: Install, rel: Release | null = cachedRelease()): boolean {
	return inst.family === 'gbe' && !inst.dll?.loader && !!inst.dll?.built && !!rel?.published && inst.dll.built < rel.published - BUILD_GRACE;
}

export const dateOf = (epoch: number) => new Date(epoch * 1000).toISOString().slice(0, 10);

export const getRows = (): Row[] => Array.from(rows.values());
export const getRow = (appid: number): Row | undefined => rows.get(appid);
export const isScanning = () => scanning;
export const lastScan = () => scannedAt;

let loadedAt = 0;
async function loadGames(): Promise<Game[]> {
	loadedAt = Date.now();
	const id3 = await resolveSteamId3();
	if (!id3) return [];
	const r = asJson<{ ok: boolean; games?: Game[] }>(await backend.emu_game_dirs(id3));
	games = r.ok ? r.games ?? [] : [];
	return games;
}

type ScanRow = { key: number; dir: string; installs: Install[] };

async function scanBatch(batch: Game[]): Promise<void> {
	const entries = batch.map((g) => ({ key: g.appid, dir: g.dir, exe: g.exe, appid: undefined }));
	const r = asJson<{ ok: boolean; rows?: ScanRow[] }>(await backend.emu_scan(JSON.stringify(entries)));
	for (const row of r.rows ?? []) {
		const g = batch.find((b) => b.appid === row.key);
		if (g) rows.set(g.appid, { appid: g.appid, name: g.name, dir: g.dir, installs: row.installs ?? [] });
	}
}

/** Scans every non-Steam game's folder in small batches (the backend is single threaded), reporting progress. */
export async function scanLibrary(onProgress?: (done: number, total: number) => void): Promise<void> {
	if (scanning) return;
	scanning = true;
	emit();
	try {
		const list = (await loadGames()).filter((g) => g.dir);
		rows.clear();
		const step = 10;
		looked = { done: 0, total: list.length };
		for (let i = 0; i < list.length; i += step) {
			await scanBatch(list.slice(i, i + step));
			looked = { done: Math.min(list.length, i + step), total: list.length };
			onProgress?.(looked.done, looked.total);
			emit();
			await new Promise((r) => setTimeout(r, 15));
		}
		scannedAt = Date.now();
	} catch (e) {
		console.warn('[GamePageEnhancer] emulator scan failed: ' + String(e));
	} finally {
		scanning = false;
		emit();
	}
}

/** Waits until every game was looked at once since Steam started: before that, the rows say nothing about games that are missing in them. */
export async function scannedOnce(onProgress?: (done: number, total: number) => void): Promise<boolean> {
	for (let i = 0; scanning && i < 600; i++) await new Promise((r) => setTimeout(r, 200));
	if (!scannedAt) await scanLibrary(onProgress);
	return !!scannedAt;
}

/** Re-scans one game (opened page, after a change). */
export async function scanGame(appid: number): Promise<Row | undefined> {
	if (!games.length) await loadGames();
	let g = games.find((x) => x.appid === appid);
	if (!g && Date.now() - loadedAt > 15_000) {
		await loadGames(); // added since? (asked for hundreds of removed games in a row, once is enough)
		g = games.find((x) => x.appid === appid);
	}
	if (!g || !g.dir) return undefined;
	await scanBatch([g]);
	emit();
	return rows.get(appid);
}

// ---- plan / apply ------------------------------------------------------------------------------------------------------

export async function planFor(dir: string, rel?: string, profile?: EmuProfile): Promise<PlanItem[]> {
	const r = asJson<{ ok: boolean; plan?: PlanItem[] }>(await backend.emu_plan(dir, JSON.stringify(profileRequest(profile)), rel ?? null));
	return r.ok ? r.plan ?? [] : [];
}

export async function applyChanges(changes: Change[]): Promise<{ ok: boolean; written: string[]; failed: Array<{ path: string; error: string }> }> {
	if (!changes.length) return { ok: true, written: [], failed: [] };
	const r = asJson<{ ok: boolean; written?: string[]; failed?: Array<{ path: string; error: string }>; error?: string }>(await backend.emu_apply(JSON.stringify(changes)));
	return { ok: !!r.ok, written: r.written ?? [], failed: r.failed ?? (r.error ? [{ path: '', error: r.error }] : []) };
}

export type FileView = { ok: boolean; kind?: 'ini' | 'txt'; rows?: Array<{ sec: string; key: string; val: string }>; text?: string; backup?: boolean; error?: string };

export async function readFile(path: string): Promise<FileView> {
	return asJson<FileView>(await backend.emu_read_file(path));
}

export async function tidyFile(path: string, dry: boolean): Promise<{ ok: boolean; removed?: number; error?: string }> {
	return asJson(await backend.emu_tidy(path, dry));
}

export async function restoreFile(path: string): Promise<{ ok: boolean; error?: string; removed?: boolean }> {
	return asJson(await backend.emu_restore(path));
}

/** Steamless (the SteamStub unpacker) is an optional download: is the pinned copy in the plugin folder? */
export async function steamlessReady(): Promise<boolean> {
	try {
		return !!asJson<{ ready?: boolean }>(await backend.steamless_status()).ready;
	} catch {
		return false;
	}
}
export async function steamlessDownload(): Promise<{ ok: boolean; error?: string }> {
	try {
		return asJson<{ ok: boolean; error?: string }>(await backend.steamless_download());
	} catch (e) {
		return { ok: false, error: String(e) };
	}
}
export async function steamlessUnpack(exe: string): Promise<{ ok: boolean; error?: string; before?: number; after?: number }> {
	try {
		return asJson<{ ok: boolean; error?: string; before?: number; after?: number }>(await backend.steamless_unpack(exe));
	} catch (e) {
		return { ok: false, error: String(e) };
	}
}

export async function listBackups(dir: string): Promise<Array<{ path: string; name: string }>> {
	const r = asJson<{ ok: boolean; backups?: Array<{ path: string; name: string }> }>(await backend.emu_backups(dir));
	return r.backups ?? [];
}

export async function setAvatar(settingsDir: string, mode: 'steam' | 'path' | 'b64', data: string): Promise<{ ok: boolean; error?: string }> {
	return asJson(await backend.emu_set_avatar(settingsDir, mode, data));
}

export type AvatarInfo = { ok: boolean; exists: boolean; name?: string; size?: number; source?: 'steam' | 'file'; mime?: string; b64?: string };

/** The avatar picture a gbe install has now (a thumbnail comes along when the file is small). */
export async function avatarInfo(settingsDir: string): Promise<AvatarInfo> {
	return asJson(await backend.emu_avatar_info(settingsDir));
}

export async function removeAvatar(settingsDir: string): Promise<{ ok: boolean; kept?: number; error?: string }> {
	return asJson(await backend.emu_remove_avatar(settingsDir));
}

export type SaveCheck = { state: 'ok' | 'warn' | 'todo' | 'info'; text: string };
export type SaveStatus = {
	ok: boolean;
	found: boolean;
	family?: Family;
	rel?: string;
	state?: 'saving' | 'waiting' | 'elsewhere' | 'attention' | 'unknown';
	target?: { dir: string; file: string; how: string; bogus?: boolean };
	dir_exists?: boolean;
	earned?: number;
	inside_game?: boolean;
	elsewhere?: { path: string; source: string; earned: number };
	/** set when the emulator is set up such that no unlock can be recorded */
	blocked?: 'no_list' | 'dll';
	checks?: SaveCheck[];
	/** last write of the save file (unix seconds) */
	saved_at?: number;
	/** a CODEX / RUNE save that lists no unlock (the empty file those write at the first start) */
	stub?: boolean;
};

/** Is the live emulator of a game set up so unlocks land where this plugin reads them? (DLL, achievement list, save path, save file) */
export async function saveStatus(realAppid: number, shortcutAppid: number, gameDir: string): Promise<SaveStatus> {
	const id3 = await resolveSteamId3();
	return asJson(await backend.get_save_status(realAppid, shortcutAppid, gameDir, id3 ?? ''));
}

/** Copies the unlocks an old emulator left in another folder into the save file the live gbe emulator reads (never overwrites one). */
export async function carryUnlocks(realAppid: number, shortcutAppid: number, gameDir: string): Promise<{ ok: boolean; count?: number; error?: string }> {
	const id3 = await resolveSteamId3();
	return asJson(await backend.emu_carry_unlocks(realAppid, shortcutAppid, gameDir, id3 ?? ''));
}

/** Writes steam_settings/achievements.json for a gbe install that has none, from Steam's public achievement list of the game. */
export async function addAchievements(realAppid: number, settingsDir: string): Promise<{ ok: boolean; count?: number; icons?: string[]; error?: string }> {
	return asJson(await backend.emu_add_achievements(realAppid, settingsDir));
}

/** How many stats Steam lists for the game (needs the user's Web API key, typed in the settings or in a key file). */
export async function getSteamStats(realAppid: number): Promise<{ ok: boolean; count?: number; achievements?: number; error?: string; no_key?: boolean }> {
	return asJson(await backend.get_steam_stats(realAppid, getSteamKey(), getSteamKeyFile()));
}

/** Writes steam_settings/stats.json for a gbe install that has none (Steam's stats list of the game). */
export async function addStats(realAppid: number, settingsDir: string): Promise<{ ok: boolean; count?: number; error?: string }> {
	return asJson(await backend.emu_add_stats(realAppid, settingsDir, getSteamKey(), getSteamKeyFile()));
}

/** Is the key accepted by Steam? (the Settings "Test" button) */
export async function testSteamKey(key: string, file: string): Promise<{ ok: boolean; message: string }> {
	try {
		return asJson(await backend.test_steam_key(key, file));
	} catch {
		return { ok: false, message: 'Could not test (is the plugin backend restarting?).' };
	}
}

/** Downloads achievement pictures into steam_settings/images: big batches while the backend can fetch in parallel (system curl), else 2 at a time (~0.5 s a picture) so one call never holds Steam up for long. */
export async function addIcons(settingsDir: string, urls: string[], onProgress?: (done: number, total: number) => void, quiet = false): Promise<{ done: number; failed: number }> {
	let done = 0;
	let failed = 0;
	let batch = quiet ? 2 : 40; // one curl run (it opens a console window for a moment: few, big runs)
	let sequential = quiet;
	for (let i = 0; i < urls.length; ) {
		const r = asJson<{ ok: boolean; done?: number; failed?: number; fast?: boolean; handled?: number }>(await backend.emu_add_icons(settingsDir, JSON.stringify(urls.slice(i, i + batch)), sequential));
		if (!r.ok) {
			failed += urls.length - i;
			break;
		}
		done += r.done ?? 0;
		failed += r.failed ?? 0;
		i += Math.max(1, r.handled ?? batch);
		onProgress?.(Math.min(urls.length, i), urls.length);
		if (!sequential && !r.fast) {
			sequential = true; // curl is not available: slow path, short calls
			batch = 2;
		}
	}
	return { done, failed };
}

/** How many achievements Steam lists for a game (0: none / not reachable). Cached per game for the session. */
const schemaCounts = new Map<number, number>();
export async function getSchemaCount(realAppid: number): Promise<number> {
	const hit = schemaCounts.get(realAppid);
	if (hit !== undefined) return hit;
	try {
		const r = asJson<{ ok: boolean; count?: number }>(await backend.get_achievement_schema_count(realAppid));
		if (r.ok) schemaCounts.set(realAppid, r.count ?? 0);
		return r.count ?? 0;
	} catch {
		return 0;
	}
}

/**
 * Can this game's achievements be added to its emulator, and if not why not? `target` is the install that gets the file.
 */
export type InjectState = { can: boolean; reason: string; target?: Install; has: boolean };
export function injectState(row: Row | undefined): InjectState {
	const installs = row?.installs ?? [];
	if (!installs.length) return { can: false, has: false, reason: 'No achievement emulator was found in this game’s folder.' };
	const gbe = installs.filter((i) => i.family === 'gbe' && i.settings);
	if (!gbe.length) return { can: false, has: false, reason: `${installs[0].label} keeps its own achievement file and unlocks them by itself: nothing to add.` };
	const target = gbe.find((i) => !i.has_achievements);
	if (!target) return { can: false, has: true, reason: 'This game’s emulator already has its achievement list.' };
	return { can: true, has: false, reason: '', target };
}

// ---- comparing a game with the profile --------------------------------------------------------------------------------

/** Same rule as the backend's `matches` (emulators.lua): surrounding spaces never count, names and languages ignore case. */
const same = (a?: string, b?: string) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

const WORDS: Record<string, boolean> = { '1': true, true: true, yes: true, on: true, '0': false, false: false, no: false, off: false };
const sameValue = (a: string, b: string): boolean => {
	const [x, y] = [a.trim(), b.trim()];
	return x === y || (WORDS[x.toLowerCase()] !== undefined && WORDS[x.toLowerCase()] === WORDS[y.toLowerCase()]);
};

/** The profile settings this install does not match yet (only settings the profile sets and the emulator has, or gets a file for). The backend's `plan` in short. */
export function differences(inst: Install, profile: EmuProfile = getEmuProfile()): string[] {
	const want = profileRequest(profile);
	const v = inst.values;
	const makes = (file: string) => !breaks.emumake && !!inst.makes?.includes(file);
	const user = makes('configs.user.ini');
	const out: string[] = [];
	if (want.username && (user || (v.username !== undefined && !same(v.username, want.username)))) out.push('name');
	if (want.steamid && v.steamid !== undefined && inst.family === 'gbe' && v.steamid.trim() !== want.steamid) out.push('SteamID');
	else if (want.steamid && user) out.push('SteamID'); // only the family that has these files can miss them
	if (want.language && (user || (v.language !== undefined && !same(v.language, want.language)))) out.push('language');
	if (want.overlay && v.overlay !== undefined && v.overlay !== (want.overlay === 'on')) out.push('overlay');
	if (want.offline && (makes('configs.main.ini') || (v.offline !== undefined && v.offline !== (want.offline === 'on')))) out.push('offline');
	if (want.popups && v.popups !== undefined && v.popups !== (want.popups === 'on')) out.push('popups');
	if (want.saves && (user || (v.saves !== undefined && v.saves.trim() !== want.saves))) out.push('save folder');
	if (want.avatar && inst.family === 'gbe' && inst.settings && inst.avatar !== undefined && inst.avatar !== (want.avatar.mode === 'steam' ? 'steam' : 'file')) out.push('avatar');
	for (const x of want.extra ?? []) {
		if (x.family !== inst.family || breaks.emumake) continue;
		const has = inst.ini?.[x.file.toLowerCase()];
		const now = has?.[`${x.sec}|${x.key}`.toLowerCase()];
		if (has ? now === undefined || !sameValue(now, String(x.val)) : makes(x.file)) out.push(x.key);
	}
	return [...new Set(out)];
}

/** Counted like the game page's cards: copies of one emulator are one, a setting that differs in several of them counts once; folders no DLL reads do not count. */
export function rowDifferences(row: Row, profile?: EmuProfile): number {
	return new Set(row.installs.filter((i) => !i.shadowed).flatMap((i) => differences(i, profile).map((d) => `${i.family}:${d}`))).size;
}

// debugging aid (CDP): `await __gpeEmu.scanLibrary()`, `__gpeEmu.getRows()`, `await __gpeEmu.planFor(dir)`
(globalThis as any).__gpeEmu = { scanLibrary, scanGame, getRows, rowDifferences, planFor, applyChanges, readFile, tidyFile, restoreFile, listBackups, setAvatar, addAchievements, addIcons, getSchemaCount, injectState, profileRequest, differences, downloadRelease, replaceDll, steamlessReady, steamlessDownload, steamlessUnpack, saveStatus, carryUnlocks, getSteamStats, addStats };
