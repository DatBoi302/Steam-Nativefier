import { asJson } from '../../bridge';
import { PLUGIN_VERSION } from '../../appversion';
import { getLibraryDocument } from '../../dom';
import { register } from '../runner';
import { F, I, P, S, W } from '../types';

const g = (): any => globalThis as any;
const steamUa = (): { beta: string; build: string } => {
	const m = /Valve Steam Client\/([^/\s]+)\/(\d+)/.exec(navigator.userAgent);
	return { beta: m?.[1] ?? '', build: m?.[2] ?? '' };
};
const gb = (mb: number): string => (mb / 1024).toFixed(1) + ' GB';

declare const backend: any;
const OUR_ID = 'dev.hudock.gamepageenhancer';
/** The oldest Millennium this plugin was built and tried on (one place to change it). */
const MIN_MILLENNIUM = '3.0.0';
/** Enabled plugins that do part of what this one does: harmless alone, but two of them on one page fight over the same spot. */
const OVERLAP: Record<string, string> = {
	'steam-librarian': 'collections and library tools', 'steam-collections-plus': 'collections', 'non-steam-linker': 'links non-Steam games to Steam pages', 'non-steam-playtimes': 'play time of non-Steam games',
	'size-on-disk': 'size on disk', 'playercount-badge': 'players online', 'date-added': 'date added', 'steam-logo-pos': 'logo position', 'steam-easygrid': 'artwork browser', steamgriddb: 'artwork browser', 'steam-cartridges': 'library covers',
	'dev.hudock.notesenhancer': 'note previews (the same patch)', 'global_launch_options': 'launch options', 'adamraichu.auto-accept-custom-launch-args': 'launch options prompt', 'fullscreen-notifications-fix': 'toasts in fullscreen', 'epic-games': 'Epic games in the library', 'auto-claim': 'free games',
};

register(
	{
		id: 'env.versions',
		group: 'environment',
		title: 'Versions',
		limitMs: 45_000, // the first question to PowerShell; 10 s is normal on a PC with a strict antivirus
		run: async (c) => {
			const e = await c.env();
			const ua = steamUa();
			const win = e.os?.win ? `Windows ${e.os.win.version}` : 'Windows ?';
			const build = ua.build || e.steam_version || ''; // some clients leave the build out of the browser's name: the package manifest has it too
			const unknown = [!build && 'Steam build', !e.os?.win && 'Windows build', !e.millennium && 'Millennium'].filter(Boolean);
			const data = { plugin: PLUGIN_VERSION, millennium: e.millennium, steam: `${ua.beta || 'stable'} ${build}`.trim(), steam_client: e.steam_version, beta_channel: e.beta || '(none)', windows: win, windows_caption: e.os?.win?.caption, arch: e.os?.win?.arch, ram_mb: e.os?.win?.ram_mb, powershell: e.os?.ps };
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
			const w = getLibraryDocument().defaultView; // the plugin itself runs in a hidden window of 1 x 1
			if (!w || w.innerWidth < 100) return W('the library window has no size', 'frontend/dom.ts getLibraryDocument', { inner_w_px: w?.innerWidth });
			const d = w.devicePixelRatio;
			const is = (q: string): boolean => w.matchMedia(q).matches;
			let gpu = '';
			try {
				const gl: any = w.document.createElement('canvas').getContext('webgl');
				gpu = String(gl?.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) ?? 'no WebGL');
				gl?.getExtension('WEBGL_lose_context')?.loseContext();
			} catch {
				/* not known */
			}
			const data = { scale_pct: Math.round(d * 100), window_px: `${w.innerWidth}x${w.innerHeight}`, screen_px: `${w.screen.width}x${w.screen.height}`, second_screen: !!(w.screen as any).isExtended, animations_off: is('(prefers-reduced-motion: reduce)'), high_contrast: is('(forced-colors: active)'), gpu };
			const odd = [w.innerWidth < 1180 && 'a narrow window (settings pages in one column)', data.animations_off && 'Windows animations are off', data.high_contrast && 'high contrast colours', /swiftshader|basic render|no webgl/i.test(gpu) && 'drawn without the graphics card'].filter(Boolean);
			const text = `${data.scale_pct} % scale, window ${data.window_px}`;
			return odd.length ? I(`${text}; ${odd.join('; ')}`, data) : P(text, data);
		},
	},
	{
		id: 'env.theme',
		group: 'environment',
		title: 'Skin',
		run: async (c) => {
			const t = (await c.env()).theme;
			if (!t?.readable) return S('Millennium’s settings could not be read, so the skin is not known');
			if (t.active === 'default') return P('no skin', t);
			if (!t.css) return I(`${t.active} is chosen, but Millennium is set not to load its styles`, t);
			return t.folder_found ? I(`${t.active}${t.version ? ' ' + t.version : ''}`, t) : W(`the skin “${t.active}” is chosen but its folder is not there`, 'Millennium > Themes: choose it again', t);
		},
	},
	{
		id: 'env.plugins',
		group: 'environment',
		title: 'Plugins Millennium loads',
		run: async (c) => {
			const e = await c.env();
			const all: any[] = e.plugin_list ?? [];
			const on = all.filter((p) => p.enabled);
			const ours = all.filter((p) => p.id === OUR_ID);
			const data = { installed: all.length, enabled: on.map((p) => (p.version ? `${p.id} ${p.version}` : p.id)).sort(), copies_of_ours: ours.map((p) => `${p.kind}${p.version ? ' ' + p.version : ''}`) };
			if (ours.length > 1) return W(`Steam Nativefier is installed ${ours.length} times (${data.copies_of_ours.join(' + ')}): Millennium loads one of them, and which one is not obvious`, 'remove the extra copy from steam/millennium/plugins (a .star file and a folder with its own plugin.json are two copies)', data);
			return I(`${on.length} other plugin(s) enabled: ${data.enabled.filter((n: string) => !n.startsWith(OUR_ID)).slice(0, 14).join(', ') || 'none'} (${all.length} installed)`, data);
		},
	},
	{
		id: 'env.conflicts',
		group: 'environment',
		title: 'Plugins that overlap with this one',
		run: async (c) => {
			const e = await c.env();
			const on = new Set<string>((e.plugin_list ?? []).filter((p: any) => p.enabled).map((p: any) => String(p.id)));
			const hit = Object.entries(OVERLAP).filter(([id]) => on.has(id)).map(([id, what]) => `${id} (${what})`);
			return hit.length ? I(`${hit.length} enabled plugin(s) cover the same ground: ${hit.join('; ')}`, { overlapping: hit }) : P('no known overlapping plugin is enabled');
		},
	},
	{
		id: 'env.install',
		group: 'environment',
		title: 'How the plugin is installed',
		run: async (c) => {
			const e = await c.env();
			const i = e.install ?? {};
			const h = e.helper ?? { missing: [], present: [] };
			const how = i.star && i.folder_with_manifest ? 'a .star file and a manifest folder' : i.star ? 'a .star file' : i.folder_with_manifest ? 'a folder with a manifest' : 'loaded from elsewhere (a development build)';
			const data = { version: PLUGIN_VERSION, how, star_ok: i.star_ok, star_kb: i.star_kb, helpers_present: h.present, helpers_missing: h.missing, shortcuts_use_launcher: h.shortcuts_use_launcher };
			if (i.star && i.star_ok === false) return F(`the plugin file is damaged or cut short (${i.star_kb} KB, no Millennium header)`, 'reinstall Steam Nativefier (a download that stopped half way, or an antivirus that cut the file)', data);
			if (h.missing.length) return W(`${h.missing.join(', ')} is missing although its source is there: an antivirus most likely removed it${h.shortcuts_use_launcher ? ', and games in your library start through it' : ''}`, 'add the plugin folder to the antivirus exclusions; the plugin rebuilds the helper the next time it is needed (backend/launcher.lua)', data);
			return P(`version ${PLUGIN_VERSION}, ${how}`, data);
		},
	},
	{
		id: 'env.millennium',
		group: 'environment',
		title: 'Millennium is new enough',
		run: async (c) => {
			const e = await c.env();
			const v = String(e.millennium ?? '');
			const n = (x: string): number[] => (x.match(/\d+/g) ?? []).slice(0, 3).map(Number);
			const a = n(v);
			const b = n(MIN_MILLENNIUM);
			if (!a.length) return S('Millennium did not say its version');
			const old = a[0] < b[0] || (a[0] === b[0] && (a[1] ?? 0) < (b[1] ?? 0));
			return old ? W(`Millennium ${v} is older than ${MIN_MILLENNIUM}, which this plugin was built for`, 'update Millennium', { millennium: v, minimum: MIN_MILLENNIUM }) : P(`Millennium ${v}`, { millennium: v, minimum: MIN_MILLENNIUM });
		},
	},
	{
		id: 'env.flags',
		group: 'environment',
		title: 'Steam start flags and Windows path length',
		run: async (c) => {
			const e = await c.env();
			if (!e.os) return S('Windows did not say how Steam was started');
			const flags: string[] = e.os?.steam_flags ?? [];
			const gpuOff = flags.some((f) => /disable-gpu/i.test(f));
			const data = { flags, long_paths: e.os?.long_paths ?? null, dev: flags.includes('-dev') };
			const bits = [gpuOff && 'the UI is drawn without the graphics card (heavy artwork loads slowly)', e.os?.long_paths === 0 && 'Windows long paths are off (paths over 260 characters fail)'].filter(Boolean);
			return bits.length ? I(bits.join('; '), data) : P(`${flags.length} start flag(s)`, data);
		},
	},
	{
		id: 'env.clock',
		group: 'environment',
		title: "This PC's clock against a server's",
		run: async () => {
			const r = asJson<any>(await backend.diag_clock());
			if (!r?.ok) return S('could not compare: ' + (r?.error ?? 'no answer'));
			const off = Math.abs(Number(r.offset_s));
			const data = { offset_s: r.offset_s };
			return off > 120 ? W(`the clock is ${Math.round(off / 60)} minutes off: store sign-ins and token expiry will misbehave`, 'Windows: Settings > Time & language > sync now', data) : P(`within ${Math.max(1, Math.round(off))} s`, data);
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
			if (e.data_writable === undefined) return S('the backend did not answer');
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
		id: 'env.crashes',
		group: 'environment',
		title: 'Windows went down, or the graphics driver restarted, in the last 14 days',
		run: async (c) => {
			const x = (await c.env()).os?.crashes;
			if (!x) return S('PowerShell did not answer');
			const down: string[] = [x.down ?? []].flat();
			const codes: string[] = [x.codes ?? []].flat();
			if (!down.length && !x.gpu) return P('neither');
			return I([down.length ? `Windows stopped without shutting down ${down.length} time(s), last ${down[0]}${codes.length ? ` (${codes.join(', ')})` : ''}` : '', x.gpu ? `the graphics driver restarted ${x.gpu} time(s)` : ''].filter(Boolean).join('; ') + ' (a driver or the hardware)', x);
		},
	},
	{
		id: 'env.blocks',
		group: 'environment',
		title: 'Windows rules that stop our helpers or saves',
		run: async (c) => {
			const e = await c.env();
			const b = e.os?.blocks;
			if (!b) return S('PowerShell did not answer');
			const stop: string[] = [];
			if (b.smart_app === 1) stop.push('Smart App Control is on: Windows refuses programs built on this PC');
			if (b.applocker === 1) stop.push('AppLocker rules decide which programs may start');
			if (b.restricted === true) stop.push('software restriction rules block programs');
			if (b.language && b.language !== 'FullLanguage') stop.push(`PowerShell runs in ${b.language}`);
			if (stop.length) return F(stop.join('; '), 'installing, updating, cloud saves and store starts need backend/importer.lua, itch.lua and cloudsync.lua helpers', b);
			const warn: string[] = [];
			if (b.folders === 1) warn.push('Controlled folder access is on: writing to Documents and Saved Games can be refused');
			if (b.hosts?.length) warn.push(`the hosts file redirects ${b.hosts.slice(0, 4).join(', ')}`);
			if (b.dotnet > 0 && b.dotnet < 461808) warn.push('.NET Framework is older than 4.7.2: secure connections of the helpers can fail');
			return warn.length ? W(warn.join('; '), 'ask for the message Windows shows; the fix is on that PC', b) : P(b.smart_app === 2 ? 'nothing (Smart App Control is only watching)' : 'nothing in the way', b);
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
			if (e.ps === false) return F(e.timed_out ? 'PowerShell did not answer within 35 s' : 'PowerShell did not run', 'backend/diagnostics.lua, modules and renders use hidden PowerShell: execution policy or AV block', data);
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
