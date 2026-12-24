import { breaks } from './diag/breaks';
import { readDetails } from './launchOptions';

/**
 * How each emulator is started, so that it opens one game full screen and CLOSES WITH IT: Steam counts play time and shows "running" as long as
 * the program is there. One entry per emulator here and one in the backend's console.lua (where it keeps its settings and saves).
 * An emulator that ends by itself, or is left with its own key, has nothing to `repair`.
 */

type Emu = {
	exe: RegExp;
	args: (file: string, core?: string) => string;
	/** the option that makes it close with the game */
	ends?: { has: RegExp; add: string };
};
const EMUS: Record<string, Emu> = {
	dolphin: { exe: /^dolphin\.exe$/i, args: (f) => `-b -e "${f}"`, ends: { has: /(^|\s)(-b|--batch)(?=\s|$)/, add: '-b' } },
	pcsx2: { exe: /^pcsx2.*\.exe$/i, args: (f) => `-batch -fullscreen -- "${f}"`, ends: { has: /(^|\s)--?(batch|nogui)(?=\s|$)/, add: '-batch' } },
	duckstation: { exe: /^duckstation.*\.exe$/i, args: (f) => `-batch -fullscreen -- "${f}"`, ends: { has: /(^|\s)--?(batch|nogui)(?=\s|$)/, add: '-batch' } },
	ppsspp: { exe: /^ppsspp.*\.exe$/i, args: (f) => `--fullscreen --pause-menu-exit "${f}"` },
	azahar: { exe: /^(azahar.*|citra-qt|lime3ds.*)\.exe$/i, args: (f) => `-f "${f}"` },
	project64: { exe: /^project64.*\.exe$/i, args: (f) => `"${f}"` },
	mgba: { exe: /^mgba.*\.exe$/i, args: (f) => `-f "${f}"` },
	melonds: { exe: /^melonds.*\.exe$/i, args: (f) => `-f "${f}"` },
	snes9x: { exe: /^snes9x.*\.exe$/i, args: (f) => `-fullscreen "${f}"` },
	flycast: { exe: /^flycast.*\.exe$/i, args: (f) => `"${f}"` },
	retroarch: { exe: /^retroarch\.exe$/i, args: (f, core) => `-f -L "${core}" "${f}"` },
};

/** The site's numbers of the consoles these emulators play, for a list without an account. */
export const CONSOLES: Record<number, string> = { 1: 'Mega Drive', 2: 'Nintendo 64', 3: 'Super Nintendo', 4: 'Game Boy', 5: 'Game Boy Advance', 6: 'Game Boy Color', 7: 'NES', 11: 'Master System', 12: 'PlayStation', 15: 'Game Gear', 16: 'GameCube', 18: 'Nintendo DS', 19: 'Wii', 21: 'PlayStation 2', 40: 'Dreamcast', 41: 'PSP', 62: 'Nintendo 3DS' };

const base = (p: string) => p.replace(/^.*[\\/]/, '');
const plain = (s?: string) => (s ?? '').replace(/^\s*"|"\s*$/g, '').trim();
const emuOf = (exe?: string): Emu | undefined => Object.values(EMUS).find((e) => e.exe.test(base(plain(exe))));

/** The start options for a game file. Pure. */
export const startOptions = (emu: string, file: string, core?: string): string => {
	const o = EMUS[emu]?.args(file, core) ?? `"${file}"`;
	return breaks.console ? o.replace(/^-b(atch)? /, '') : o;
};

export type ConsoleStart = { exe: string; file: string; opts: string; ends: boolean };
/** RetroArch as Steam sells it: `steam.exe -applaunch 1118310 …` starts it. */
const STEAM_EMUS: Record<string, string> = { '1118310': 'retroarch.exe' };
/** The program and its options, also when both stand in the program field (`"C:\\x.exe" -L core "game"`) or Steam starts it. Pure. */
function split(exe = '', opts = ''): [string, string] {
	const m = /^\s*(?:"([^"]+\.exe)"|([^"]+?\.exe))(?:\s+(.+?))?\s*$/i.exec(exe);
	const prog = m ? m[1] ?? m[2] : plain(exe);
	const all = [m?.[3], opts].filter(Boolean).join(' ');
	const id = /^steam\.exe$/i.test(base(prog)) ? /(?:^|\s)-applaunch\s+(\d+)/i.exec(all)?.[1] : undefined;
	return [(id && STEAM_EMUS[id]) || prog, all];
}

/** What a shortcut's program and options say: which game file which emulator opens, or null when it is no console game. Pure. */
export function readStart(exe?: string, opts = ''): ConsoleStart | null {
	const [prog, all] = split(exe, opts);
	const e = emuOf(prog);
	if (!e) return null;
	// the last path that is no part of the emulator itself (a core is a .dll)
	const paths = [...all.matchAll(/"([^"]+)"|(\S+)/g)].map((m) => m[1] ?? m[2]).filter((p) => /[\\/][^\\/]+\.\w{1,5}$/.test(p) && !/\.(dll|exe|cfg|ini)$/i.test(p));
	const file = paths.pop();
	return file ? { exe: prog, file: file.replace(/\//g, '\\'), opts, ends: !e.ends || e.ends.has.test(all) } : null;
}
/** The options with the one that closes the emulator together with the game; unchanged when it is there. Pure. */
export function endWithGame(exe: string, opts: string): string {
	const e = emuOf(exe)?.ends;
	return breaks.console || !e || e.has.test(opts) ? opts : `${e.add} ${opts}`.trim();
}

/** The console game a shortcut starts, read from Steam. */
export async function consoleOf(appid: number): Promise<ConsoleStart | null> {
	const d = await readDetails(appid);
	return d ? readStart(d.strShortcutExe, d.strShortcutLaunchOptions) : null;
}
