import { asJson } from './bridge';
import { isShortcutApp } from './matchStore';

/**
 * Launch options of a game (the text Steam puts after the exe) and the "chips": the flags engines commonly understand, one click each. A chip is
 * one or more words; it is "on" when those words are in the options, and clicking toggles them. Chips of one group exclude each other
 * (windowed / fullscreen). The words are added at the END of the options, which is right with and without `%command%`.
 */

export type Chip = { label: string; words: string[]; group?: string; hint?: string };
export type ChipSet = { id: string; name: string; chips: Chip[] };

const c = (label: string, words: string, group?: string, hint?: string): Chip => ({ label, words: words.split(' '), group, hint });

export const ENGINE_CHIPS: Record<string, ChipSet> = {
	unity: {
		id: 'unity',
		name: 'Unity',
		chips: [
			c('Borderless', '-popupwindow', 'mode', 'A window without a border, as big as the screen'),
			c('Windowed', '-screen-fullscreen 0', 'mode'),
			c('Fullscreen', '-screen-fullscreen 1', 'mode'),
			c('Monitor 1', '-monitor 1', 'monitor', 'Which screen the game opens on (1 = the first)'),
			c('Monitor 2', '-monitor 2', 'monitor'),
			c('Monitor 3', '-monitor 3', 'monitor'),
			c('DirectX 11', '-force-d3d11', 'api'),
			c('Vulkan', '-force-vulkan', 'api'),
			c('OpenGL', '-force-opengl', 'api'),
			c('No Log File', '-nolog'),
		],
	},
	unreal: {
		id: 'unreal',
		name: 'Unreal Engine',
		chips: [
			c('Windowed', '-windowed', 'mode'),
			c('Fullscreen', '-fullscreen', 'mode'),
			c('DirectX 11', '-dx11', 'api'),
			c('DirectX 12', '-dx12', 'api'),
			c('Vulkan', '-vulkan', 'api'),
			c('Skip Splash', '-nosplash', undefined, 'Skips the start-up splash screens'),
			c('All CPU Cores', '-USEALLAVAILABLECORES'),
			c('High Priority', '-high'),
			c('No VSync', '-novsync'),
		],
	},
	source: {
		id: 'source',
		name: 'Source',
		chips: [
			c('Skip Intro Video', '-novid'),
			c('Windowed', '-windowed', 'mode'),
			c('Borderless', '-windowed -noborder', 'mode', 'A window without a border'),
			c('Fullscreen', '-fullscreen', 'mode'),
			c('Console', '-console', undefined, 'Opens the developer console'),
			c('High Priority', '-high'),
			c('No Controller', '-nojoy'),
		],
	},
	godot: {
		id: 'godot',
		name: 'Godot',
		chips: [
			c('Fullscreen', '--fullscreen', 'mode'),
			c('Windowed', '--windowed', 'mode'),
			c('Vulkan', '--rendering-driver vulkan', 'api'),
			c('OpenGL', '--rendering-driver opengl3', 'api'),
			c('Verbose Log', '--verbose'),
		],
	},
	electron: {
		id: 'electron',
		name: 'Electron / Chromium',
		chips: [
			c('Fullscreen', '--start-fullscreen'),
			c('No GPU', '--disable-gpu', undefined, 'Helps when the window is blank or flickers'),
			c('No Sandbox', '--no-sandbox'),
			c('Log', '--enable-logging'),
		],
	},
};

/** Offered when no engine is recognised: flags many games accept, though none is promised. */
export const GENERIC_CHIPS: ChipSet = {
	id: 'generic',
	name: 'Common',
	chips: [
		c('Windowed', '-windowed', 'mode'),
		c('Fullscreen', '-fullscreen', 'mode'),
		c('Borderless', '-borderless', 'mode'),
		c('Skip Splash', '-nosplash'),
		c('Console', '-console'),
		c('Log', '-log'),
	],
};

// ---- the text of the options ------------------------------------------------------------------------------------------------------

/** Splits on spaces, keeping quoted pieces together. */
export function tokens(opts: string): string[] {
	return opts.match(/"[^"]*"|\S+/g) ?? [];
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Index where the chip's words start in the options' words, or -1. */
function find(toks: string[], words: string[]): number {
	for (let i = 0; i + words.length <= toks.length; i++) if (words.every((w, k) => same(toks[i + k], w))) return i;
	return -1;
}

export const hasChip = (opts: string, chip: Chip) => find(tokens(opts), chip.words) >= 0;

/** The options with the chip switched on or off (its group mates are switched off). */
export function toggleChip(opts: string, chip: Chip, set: Chip[]): string {
	let toks = tokens(opts);
	const at = find(toks, chip.words);
	if (at >= 0) {
		toks.splice(at, chip.words.length);
		return toks.join(' ');
	}
	if (chip.group) {
		for (const other of set) {
			if (other === chip || other.group !== chip.group) continue;
			const i = find(toks, other.words);
			if (i >= 0) toks.splice(i, other.words.length);
		}
	}
	toks = toks.concat(chip.words);
	return toks.join(' ');
}

// ---- reading and writing the game's options ---------------------------------------------------------------------------------------

type Details = { strLaunchOptions?: string; strShortcutLaunchOptions?: string; strInstallFolder?: string; strShortcutExe?: string; strShortcutStartDir?: string };
const sc = () => (globalThis as any).SteamClient;

export function readDetails(appid: number): Promise<Details | null> {
	return new Promise((resolve) => {
		let done = false;
		let h: { unregister?: () => void } | undefined;
		const finish = (d: Details | null) => {
			if (done) return;
			done = true;
			try {
				h?.unregister?.();
			} catch {
				/* already gone */
			}
			resolve(d);
		};
		try {
			h = sc()?.Apps?.RegisterForAppDetails?.(appid, (d: Details) => finish(d ?? null));
		} catch {
			finish(null);
		}
		setTimeout(() => finish(null), 4000);
	});
}

/**
 * A shortcut of a store game starts our helper with words that name the game (`epic <app> launch <namespace> <item>`). They are not the
 * user's launch options: `head` is ours, `user` what stands behind it (after `--`, or without it when typed in Steam's Properties).
 */
export function splitStore(raw: string): { head: string; user: string } {
	const t = tokens(raw);
	if (!/^(epic|gog|itch|xbox)$/.test(t[0] ?? '') || !/^(launch|install)$/.test(t[2] ?? '')) return { head: '', user: raw };
	let i = 3;
	const end = t[0] === 'epic' ? 5 : 4;
	while (i < t.length && i < end && (t[i] === '-' || !t[i].startsWith('-'))) i++;
	return { head: t.slice(0, i).join(' '), user: t.slice(t[i] === '--' ? i + 1 : i).join(' ') };
}

export const joinStore = (head: string, user: string) => (head && user.trim() ? `${head} -- ${user.trim()}` : head || user);

const unq = (s?: string) => (s ?? '').replace(/^"|"$/g, '');

export type Current = { options: string; folder: string };

/** The game's launch options and the folder to look for its engine in. */
export async function readLaunch(appid: number): Promise<Current> {
	const d = await readDetails(appid);
	const shortcut = isShortcutApp(appid);
	const options = shortcut ? (d?.strShortcutLaunchOptions ?? d?.strLaunchOptions ?? '') : (d?.strLaunchOptions ?? '');
	let folder = '';
	if (shortcut) {
		const start = unq(d?.strShortcutStartDir);
		const exe = unq(d?.strShortcutExe);
		folder = start || exe.replace(/[\\/][^\\/]*$/, '');
	} else {
		folder = d?.strInstallFolder ?? '';
	}
	return { options, folder: folder.replace(/\\/g, '/') };
}

/** Sets the options (a non-Steam game keeps them in the shortcut, a Steam game in Steam's own record). */
export function writeLaunch(appid: number, options: string) {
	if (isShortcutApp(appid)) sc()?.Apps?.SetShortcutLaunchOptions?.(appid, options);
	else sc()?.Apps?.SetAppLaunchOptions?.(appid, options);
}

export async function detectEngines(folder: string): Promise<string[]> {
	if (!folder) return [];
	try {
		return asJson<{ engines: string[] }>(await backend.detect_engine(folder)).engines ?? [];
	} catch {
		return [];
	}
}

/** The chip sets for the engines found (or the common set). */
export const setsFor = (engines: string[]): ChipSet[] => {
	const sets = engines.map((e) => ENGINE_CHIPS[e]).filter(Boolean);
	return sets.length ? sets : [GENERIC_CHIPS];
};
