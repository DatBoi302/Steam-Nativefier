import { asJson } from './bridge';
import { consoleOf, CONSOLES, endWithGame, startOptions } from './consoleLaunch';
import { fillArt, fillIcon } from './fillerArt';
import { addGame, addToCollection, importRecords, STORE_NAMES, undoImport } from './importer';
import { isExcluded, refreshOverrideCache } from './matchStore';
import { getConsoleFolders, getConsolePrograms, getImportCollections, setConsoleSys } from './prefs';
import { hasRetroAccount, identifyRetro, refreshRetro, retroBox, retroLink, setRetroLink, type Known } from './retro';
import { resolveSteamId3 } from './steamUser';

/**
 * Console games for the library: what the backend finds (console.lua: the emulators, and the games in the folders their own settings name), what
 * the site says each file is (by the file's fingerprint, else by exactly its name), and adding one: official name, start options that close the
 * emulator together with the game, achievements, artwork, and no search for a Steam page.
 * A shortcut the user made for such a file is never replaced: `setUp` adds what is missing and leaves its name and pictures alone.
 */

export type Program = { id: string; path: string; name: string; folders: string[] };
export type ConsoleGame = { id: string; file: string; name: string; title: string; sys?: number; gid?: string; size: number; emu: string; exe: string; core?: string; shortcut?: number; shortcut_name?: string; opts?: string; known?: Known };
export type Look = { ok: boolean; error?: string; programs: Program[]; games: ConsoleGame[] };

const list = <T>(v: unknown): T[] => (Array.isArray(v) ? v : []);
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());
export const onConsoleGames = (f: () => void) => {
	listeners.add(f);
	return (): void => void listeners.delete(f);
};
let last: Look | null = null;
export const lastLook = () => last;
let turn = 0;

export async function lookForGames(): Promise<Look> {
	const mine = ++turn;
	const sid = await resolveSteamId3();
	const r = sid ? asJson<Look>(await backend.console_look(sid, JSON.stringify({ programs: getConsolePrograms(), folders: getConsoleFolders() }))) : null;
	const now: Look = { ok: !!r?.ok, error: r ? r.error : 'Could not tell which Steam account is signed in.', programs: list<Program>(r?.programs).map((p) => ({ ...p, folders: list(p.folders) })), games: list<ConsoleGame>(r?.games) };
	if (mine !== turn) return last ?? now;
	const before = new Map((last?.games ?? []).map((g) => [g.id, g.known]));
	for (const g of now.games) g.known = before.get(g.id);
	last = now;
	emit();
	void name(now);
	return now;
}
async function name(l: Look): Promise<void> {
	for (const g of l.games) {
		if (last !== l) return; // a newer look goes on
		if (g.known || !g.sys || !hasRetroAccount()) continue;
		g.known = await identifyRetro(g.file, g.sys, g.name).catch(() => undefined);
		emit();
	}
}

export const titleOf = (g: ConsoleGame) => g.known?.title ?? g.title;
export const consoleName = (g: ConsoleGame) => (g.sys && CONSOLES[g.sys]) || g.known?.sysName || 'Console game';
/** What a shortcut that is there still lacks. */
const dressing = new Set<number>();
export const isDressing = (g: ConsoleGame) => dressing.has((g.shortcut ?? 0) >>> 0);
export const lacks = (g: ConsoleGame): boolean => !!g.shortcut && !isDressing(g) && (endWithGame(g.exe, g.opts ?? '') !== (g.opts ?? '') || (!!g.known && !retroLink(g.shortcut)));
export const madeByUs = (g: ConsoleGame) => !!g.shortcut && !!importRecords()[String(g.shortcut >>> 0)]?.made;

async function notOnSteam(appid: number, on: boolean): Promise<void> {
	if (isExcluded(appid) === on) return;
	await backend.set_excluded(JSON.stringify([appid]), on);
	await refreshOverrideCache();
}

/** Achievements, artwork for empty places, and no search for a Steam page. */
async function dress(appid: number, g: ConsoleGame, icon: boolean): Promise<void> {
	try {
		await dressed(appid, g, icon);
	} finally {
		dressing.delete(appid >>> 0);
		emit();
	}
}
async function dressed(appid: number, g: ConsoleGame, icon: boolean): Promise<void> {
	const k = g.known;
	if (k && !retroLink(appid)) setRetroLink(appid, { id: k.id, title: k.title, sys: g.sys ?? 0, sysName: k.sysName, icon: k.icon || undefined, none: !k.n || undefined });
	setConsoleSys(appid, g.sys ?? 0);
	await notOnSteam(appid, true);
	if (k) await refreshRetro(appid, true);
	if (icon && k?.icon) await fillIcon(appid, undefined, k.icon).catch(() => '');
	await fillArt(appid, titleOf(g), k ? await retroBox(k.id) : undefined).catch(() => false);
	window.dispatchEvent(new CustomEvent('gpe-art-changed', { detail: { appid } }));
}

export async function addConsoleGame(g: ConsoleGame): Promise<number> {
	const start = startOptions(g.emu, g.file, g.core);
	const appid = await addGame({ store: 'console', id: g.id, title: titleOf(g), installed: true, exe: g.exe, workdir: g.exe.replace(/\\[^\\]*$/, ''), args: start }, (id) => dress(id, g, true));
	dressing.add(appid >>> 0);
	g.shortcut = appid;
	g.shortcut_name = titleOf(g);
	g.opts = start;
	emit();
	return appid;
}

/** For a shortcut the user made: the option that closes the emulator with the game, and the achievements. Name and pictures stay. */
export async function setUpShortcut(appid: number, g?: ConsoleGame): Promise<boolean> {
	const ok = await closeWithGame(appid);
	if (g) {
		const c = await consoleOf(appid);
		if (c) g.opts = c.opts;
		await dress(appid, g, false);
		if (getImportCollections()) await addToCollection(appid, STORE_NAMES.console);
	}
	emit();
	return ok;
}
/** True when Steam has the changed options (read back). */
export async function closeWithGame(appid: number): Promise<boolean> {
	const c = await consoleOf(appid);
	if (!c) return false;
	const next = endWithGame(c.exe, c.opts);
	if (next === c.opts) return true;
	(globalThis as any).SteamClient.Apps.SetShortcutLaunchOptions(appid, next);
	for (let i = 0; i < 12; i++) {
		await new Promise((r) => setTimeout(r, 250));
		if ((await consoleOf(appid))?.opts === next) return true;
	}
	return false;
}

export async function removeConsoleGame(g: ConsoleGame): Promise<void> {
	if (!g.shortcut || !madeByUs(g)) return;
	const id = g.shortcut >>> 0;
	await undoImport([id]);
	setRetroLink(id, null);
	setConsoleSys(id, null);
	await notOnSteam(id, false);
	g.shortcut = g.shortcut_name = g.opts = undefined;
	emit();
}

// debugging aid (CDP)
(globalThis as any).__gpeConsole = { look: lookForGames, last: lastLook, add: addConsoleGame, setUp: setUpShortcut, remove: removeConsoleGame, lacks, of: consoleOf };
