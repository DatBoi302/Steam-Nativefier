import { PLUGIN_VERSION } from '../../appversion';
import { register } from '../runner';
import { F, I, P, S, W } from '../types';

const g = (): any => globalThis as any;
const steamUa = (): { beta: string; build: string } => {
	const m = /Valve Steam Client\/([^/\s]+)\/(\d+)/.exec(navigator.userAgent);
	return { beta: m?.[1] ?? '', build: m?.[2] ?? '' };
};
const gb = (mb: number): string => (mb / 1024).toFixed(1) + ' GB';

register(
	{
		id: 'env.versions',
		group: 'environment',
		title: 'Versions',
		limitMs: 25_000,
		run: async (c) => {
			const e = await c.env();
			const ua = steamUa();
			const win = e.os?.win ? `Windows ${e.os.win.version}` : 'Windows ?';
			const unknown = [!ua.build && 'Steam build', !e.os?.win && 'Windows build', !e.millennium && 'Millennium'].filter(Boolean);
			const data = { plugin: PLUGIN_VERSION, millennium: e.millennium, steam: `${ua.beta || 'stable'} ${ua.build}`.trim(), steam_client: e.steam_version, beta_channel: e.beta || '(none)', windows: win, windows_caption: e.os?.win?.caption, arch: e.os?.win?.arch, ram_mb: e.os?.win?.ram_mb, powershell: e.os?.ps };
			return unknown.length ? W('could not read: ' + unknown.join(', '), 'backend/diagnostics.lua M.env, frontend/diag/checks/env.ts', data) : P(`plugin ${PLUGIN_VERSION}, Millennium ${e.millennium}, Steam ${data.steam}, ${win}`, data);
		},
	},
	{
		id: 'env.lang',
		group: 'environment',
		title: 'Language',
		run: async (c) => {
			const e = await c.env();
			const steam = String(await g().SteamClient?.Settings?.GetCurrentLanguage?.().catch?.(() => '') ?? '');
			const data = { steam, windows_culture: e.os?.locale?.culture, windows_ui: e.os?.locale?.ui, ansi_cp: e.os?.locale?.ansi_cp };
			c.shared.lang = steam;
			return steam && steam !== 'english' ? I(`Steam runs in ${steam}: text-based code paths are the usual suspects (names with accents, mojibake)`, data) : P(`Steam ${steam || '?'}, Windows ${data.windows_culture ?? '?'}`, data);
		},
	},
	{
		id: 'env.display',
		group: 'environment',
		title: 'Display',
		run: async () => {
			const d = g().devicePixelRatio ?? 1;
			const data = { scale_pct: Math.round(d * 100), inner_w_px: innerWidth, inner_h_px: innerHeight, screen_w_px: screen.width, screen_h_px: screen.height };
			return [1, 1.25, 1.5, 2].some((s) => Math.abs(d - s) < 0.01) ? P(`${data.scale_pct} % scale, ${data.inner_w_px}x${data.inner_h_px}`, data) : I(`${data.scale_pct} % scale (not a standard step; layout maths with fractions)`, data);
		},
	},
	{
		id: 'env.plugins',
		group: 'environment',
		title: 'Other plugins',
		run: async (c) => {
			const e = await c.env();
			const others = (e.plugins ?? []).filter((n: string) => !/gamepageenhancer/i.test(n));
			return I(`${others.length} other plugin folder(s): ${others.slice(0, 12).join(', ') || 'none'}`, { others });
		},
	},
	{
		id: 'env.paths',
		group: 'environment',
		title: 'Folders',
		run: async (c) => {
			const e = await c.env();
			const flags = (d: any): string[] => [d?.onedrive && 'inside OneDrive', d?.network && 'on a network share', d?.non_ascii && 'non-ASCII characters', d?.spaces && 'spaces'].filter(Boolean);
			const data = { steam_flags: flags(e.steam_dir), data_flags: flags(e.data_dir), data_writable: e.data_writable, steam_drive: e.steam_dir?.drive };
			if (!e.data_writable) return F('the plugin cannot write its data folder', 'backend/paths.lua (DATA); folder permissions, antivirus, or Steam installed under Program Files with a restricted user', data);
			if (e.data_dir?.onedrive || e.data_dir?.network) return W('the data folder is ' + flags(e.data_dir).join(', ') + ': saves can be delayed or locked', 'backend/paths.lua', data);
			return data.steam_flags.length ? I('Steam folder has ' + data.steam_flags.join(', '), data) : P('data folder writable', data);
		},
	},
	{
		id: 'env.drives',
		group: 'environment',
		title: 'Disk space',
		run: async (c) => {
			const e = await c.env();
			const d: any[] = e.os?.drives ?? [];
			if (!d.length) return S('Windows did not list the drives');
			const mine = [e.steam_dir?.drive, e.data_dir?.drive].filter(Boolean);
			const sel = d.filter((x) => mine.includes(String(x.letter).charAt(0)));
			const low = sel.reduce((a, x) => Math.min(a, x.free_mb), 1e9);
			const data = { drives: sel.map((x) => ({ drive: x.letter, free_mb: x.free_mb, size_mb: x.size_mb, type: x.type })) };
			if (low < 200) return F(`less than 200 MB free on a drive the plugin writes to (${gb(low)})`, 'every download / render / backup: backend/artwork.lua, vhs.lua', data);
			return low < 2048 ? W(`only ${gb(low)} free on a drive the plugin writes to`, 'downloads of modules and renders may fail', data) : P(`${gb(low)} free at least`, data);
		},
	},
	{
		id: 'env.admin',
		group: 'environment',
		title: 'Run as administrator',
		run: async (c) => {
			const e = await c.env();
			if (e.os?.admin === undefined) return S('could not ask Windows');
			return e.os.admin ? W('Steam runs as administrator: files it makes belong to the admin and drag-and-drop from Explorer stops working', 'start Steam normally; backend writes in userdata', { admin: true }) : P('not elevated', { admin: false });
		},
	},
	{
		id: 'env.av',
		group: 'environment',
		title: 'Antivirus',
		run: async (c) => {
			const e = await c.env();
			if (!e.os) return S('PowerShell did not answer: ' + (e.ps === false ? 'blocked or missing' : 'unknown'));
			const av: string[] = e.os.av ?? [];
			const other = av.filter((n) => !/defender/i.test(n));
			const data = { products: av, defender_realtime: e.os.defender_realtime };
			return other.length ? I('third-party antivirus: ' + other.join(', ') + ' (can quarantine the helper programs the plugin builds)', data) : P(av.join(', ') || 'none reported', data);
		},
	},
	{
		id: 'env.tools',
		group: 'environment',
		title: 'Windows tools',
		run: async (c) => {
			const e = await c.env();
			const t = e.os?.tools ?? {};
			const data = { curl: t['curl.exe'] ?? null, tar: t['tar.exe'] ?? null, csc: !!e.csc, powershell_ok: e.ps !== false };
			if (e.ps === false) return F('PowerShell did not run', 'backend/diagnostics.lua, modules and renders use hidden PowerShell: execution policy or AV block', data);
			if (!t['tar.exe']) return F('tar.exe is missing: modules cannot be unpacked and this report cannot be zipped', 'backend/vhs.lua install, emulators.lua', data);
			if (!t['curl.exe']) return W('curl.exe is missing: picture downloads fall back to the slow path', 'backend/artwork.lua:111', data);
			return e.csc ? P('curl, tar, PowerShell and the C# compiler are there', data) : W('the C# compiler is missing: the store launcher helper cannot be built', 'backend/launcher.lua csc()', data);
		},
	},
	{
		id: 'net.proxy',
		group: 'environment',
		title: 'Proxy',
		run: async (c) => {
			const e = await c.env();
			const x = e.os?.proxy;
			if (!x) return S('Windows did not say');
			const on = [x.user ? 'Windows setting' : '', x.winhttp ? 'WinHTTP' : '', x.env ? 'environment variable' : ''].filter(Boolean);
			return on.length ? I('a proxy is set (' + on.join(', ') + '; the address is not recorded)') : P('no proxy');
		},
	},
);
