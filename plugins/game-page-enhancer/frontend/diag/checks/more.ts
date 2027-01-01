import { scrollCheck } from './pages';
import { getLibraryDocument } from '../../dom';
import { readingNow, stillFrame } from '../../stillFrame';
import { breaks } from '../breaks';
import { lettersOf } from '../../plainText';
import { ChromeDevToolsProtocol } from 'millennium';
import { asJson } from '../../bridge';
import { steamLimit } from '../../itchInstall';
import { cleanUrl, isItchLogin } from '../../storeAdd';
import { SLOTS, getArtState, viaBackend, viaBackendParts, writeArt } from '../../artwork';
import { readPlaces } from '../../installPlaces';
import { getOverride } from '../../matchStore';
import { fixStep } from '../../launchFix';
import { getDownloadFolder, getImportFolders } from '../../prefs';
import { defFor, same } from '../../settingsModel';
import { resolveSteamId3 } from '../../steamUser';
import { withFreshStore } from '../fresh';
import { applyTemplate, readLink } from '../../presetStore';
import { register } from '../runner';
import { F, I, P, S, W, type Ctx, type Result } from '../types';

declare const backend: any;
const g = (): any => globalThis as any;
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const call = async (name: string, ...args: unknown[]): Promise<any> => asJson<any>(await backend.diag_fresh_call(name, JSON.stringify(args)));
const rpc = async (name: string, ...args: unknown[]): Promise<any> => asJson<any>(await backend[name](...args));

// ---- the fresh user: nothing saved, no folders, nobody signed in -------------------------------------------------------------------------

register(
	{
		id: 'set.fresh',
		group: 'fresh',
		title: 'Empty settings give every default',
		limitMs: 15_000,
		run: async () => {
			const { AREAS } = await import('../../settingsSchema');
			const off: string[] = [];
			let rows = 0;
			const before = localStorage.length;
			const { writes } = withFreshStore(() => {
				for (const a of AREAS)
					for (const card of a.tabs.flatMap((t) => t.cards)) {
						const binds = [...(card.rows ?? []).filter((r: any) => 'bind' in r).map((r: any) => ({ id: r.id, b: r.bind })), ...(card.master ? [{ id: card.master.id, b: card.master.bind }] : [])];
						for (const { id, b } of binds) {
							rows++;
							for (const kind of ['steam', 'ns'] as const) {
								try {
									const v = b.get(kind);
									if (!same(v, defFor(b, kind))) off.push(`${id}(${kind})`);
								} catch (e) {
									off.push(`${id}: threw ${String(e).slice(0, 60)}`);
								}
							}
						}
					}
				return null;
			});
			const data = { rows, differ_from_default: off.slice(0, 30), swallowed_writes: writes, store_unchanged: localStorage.length === before };
			if (localStorage.length !== before) return F('the saved settings changed during the fresh test', 'frontend/diag/fresh.ts', data);
			return off.length ? W(`${off.length} setting(s) do not read as their default when nothing is saved: ${off.slice(0, 5).join(', ')}`, 'frontend/settingsSchema.tsx: that row\'s bind.get vs bind.def', data) : P(`${rows} rows read their default`, data);
		},
	},
	{
		id: 'module.fresh',
		group: 'fresh',
		title: 'No modules installed: features degrade, nothing throws',
		run: async () => {
			const m = await call('modules_list');
			if (!m.ok) return F('modules_list failed for a fresh user: ' + (m.error ?? '?'), 'backend/modules.lua list');
			const mods: any[] = m.result?.modules ?? [];
			const still = mods.filter((x) => x.installed).map((x) => x.id);
			const others = await Promise.all(['vhs_status', 'steamless_status'].map((n) => call(n)));
			const bad = others.filter((o) => !o.ok).length;
			const data = { modules: mods.length, still_installed: still, status_calls_failed: bad };
			if (still.length) return F(`modules still show as installed in the fresh view: ${still.join(', ')}`, 'backend/paths.lua pretend_fresh; backend/modules.lua', data);
			return bad ? F(`${bad} module status call(s) failed for a fresh user`, 'backend/vhs.lua status, backend/rpc_functions.lua steamless_status', data) : P(`${mods.length} modules all report "not installed" and answer`, data);
		},
	},
	{
		id: 'fresh.folders',
		group: 'fresh',
		title: 'No game folders: install location logic',
		limitMs: 15_000,
		run: async () => {
			const { value } = withFreshStore(() => ({ folders: getImportFolders(), download: getDownloadFolder() }));
			const id3 = await resolveSteamId3();
			const places = await readPlaces([]);
			const [roots, recs, disk] = await Promise.all([id3 ? call('import_roots', id3) : Promise.resolve({ ok: true }), call('import_records'), call('disk_places', '[]')]);
			const bad = [!roots.ok && 'import_roots', !recs.ok && 'import_records', !disk.ok && 'disk_places'].filter(Boolean);
			const data = { folders_when_unset: value.folders.length, download_folder_when_unset: value.download ? 'set' : 'empty', places_for_zero_roots: places.places.length, backend_failed: bad };
			if (value.folders.length || value.download) return W('with nothing saved the folder settings are not empty', 'frontend/prefs.ts getImportFolders / getDownloadFolder', data);
			if (bad.length) return F(`fresh-user call(s) failed: ${bad.join(', ')}`, 'backend/importer.lua folder_roots, backend/itch.lua places', data);
			if (places.places.length) return W('zero roots gave a non-empty list of places', 'frontend/installPlaces.ts readPlaces', data);
			return P('zero folders: no list, no crash; the install dialog falls back to choosing a folder', data);
		},
	},
	{
		id: 'acct.fresh',
		group: 'fresh',
		title: 'Signed out: the accounts answer without a token',
		run: async () => {
			const r = await call('accounts_status');
			if (!r.ok) return F('accounts_status failed with no sign-in: ' + (r.error ?? '?'), 'backend/accounts.lua status');
			const st = r.result?.accounts ?? r.result ?? {};
			const keys = Object.keys(st).filter((k) => typeof st[k] === 'object');
			const signed = keys.filter((k) => st[k]?.signedIn);
			return signed.length ? F(`the fresh view still shows a sign-in: ${signed.join(', ')}`, 'backend/accounts.lua read (fresh flag)') : P(`${keys.length} stores, all signed out and answering`, { stores: keys });
		},
	},
);

// ---- the two served-code patches, read from the code Steam loaded ---------------------------------------------------------------------

/** What each served-code patch is called in the report. The `find` pattern itself is NOT kept here: it is read from the backend's own list (backend/patch_specs.lua), the one Millennium applies. */
type PatchSpec = { id: string; label: string; put: string; key: RegExp; hint: string };
const PATCHES: PatchSpec[] = [
	{ id: 'menu', label: 'game context menu', put: '__gpeLibraryMenuItems', key: /BuildManageSubmenu/, hint: 'backend/patch_specs.lua (menu)' },
	{ id: 'overview', label: 'Game Overview window', put: '__gpeOverlayOverview', key: /strName:[`"']GameOverview/, hint: 'backend/patch_specs.lua (overview)' },
	{ id: 'notes', label: 'note previews', put: '__notesEnhancerRenderPreview', key: /#UserGameNotes_Untitled["'`]\)/, hint: 'backend/patch_specs.lua (notes)' },
];

/** The pattern the backend applies for a patch, as a RegExp (null when the backend did not give one or it does not compile). */
async function patternOf(id: string): Promise<RegExp | null> {
	try {
		const r = asJson<{ ok: boolean; patterns?: Record<string, string> }>(await backend.patch_patterns());
		const src = r?.ok ? r.patterns?.[id] : undefined;
		return src ? new RegExp(src) : null;
	} catch {
		return null;
	}
}

/** The text of every script Steam's library window loaded (they are served through Millennium, so a patched one carries our call). */
async function chunks(c: Ctx): Promise<string[]> {
	if (c.shared.chunks) return c.shared.chunks;
	const w = g().g_PopupManager?.GetExistingPopup?.('SP Desktop_uid0')?.window ?? window;
	const urls = [...new Set([w, window].flatMap((x: any) => x.performance.getEntriesByType('resource').map((e: any) => String(e.name))))].filter((n) => /\.js(\?|$)/.test(n) && /chunk~|sp\.js|steamui|library/i.test(n) && !/themes|\/plugins\//i.test(n));
	const texts = await Promise.all(urls.map((u) => fetch(u).then((r) => r.text()).catch(() => '')));
	return (c.shared.chunks = texts.filter(Boolean));
}

register(
	...PATCHES.map(
		(p): import('../types').Check => ({
			id: `patch.${p.id}`,
			group: 'patches',
			title: `Served-code patch: ${p.label}`,
			limitMs: 30_000,
			run: async (c) => {
				const all = await chunks(c);
				if (!all.length) return S('no script of Steam was readable');
				const put = all.filter((t) => t.includes(p.put)).length;
				if (put) return P(`our call is in ${put} loaded script(s)`, { patched: put });
				const find = await patternOf(p.id);
				if (!find) return F(`the backend gave no pattern for the ${p.label} patch`, 'backend/rpc_functions.lua patch_patterns, backend/patch_specs.lua');
				const todo = all.filter((t) => find.test(t)).length;
				if (todo) return F(`Steam's code matches our pattern but our call is not in it: the patch was not applied`, p.hint, { unpatched: todo });
				return all.some((t) => p.key.test(t)) ? F(`Steam's code for the ${p.label} changed: our pattern no longer matches`, p.hint, { anchor_present: true }) : S(`the ${p.label} code is not in a script loaded yet (open that window once)`);
			},
		}),
	),
	{
		id: 'patch.sections',
		group: 'patches',
		title: 'Game page sections hook',
		run: async () => {
			const { sectionsBroken } = await import('../../nativeSections');
			const Page = g().MILLENNIUM_API?.findModuleExport?.((e: any) => typeof e?.prototype?.GetSections === 'function' && typeof e.prototype.render === 'function');
			if (!Page) return F('the game page component was not found', 'frontend/nativeSections.ts patchSections', { found: false });
			const on = !!Page.prototype.GetSections?.__gpeProviders;
			if (sectionsBroken()) return F(`the hook failed: ${sectionsBroken()}`, 'frontend/nativeSections.ts patchSections');
			return on ? P('wrapped Steam\'s GetSections') : F('Steam\'s GetSections is not wrapped', 'frontend/nativeSections.ts patchSections: found the page but the wrapper is not in place');
		},
	},
);

// ---- the internet: each address a feature uses, grouped by that feature ----------------------------------------------------------------

const NET: Array<{ id: string; feature: string; hosts: string[] }> = [
	{ id: 'steam', feature: 'game info, news, reviews and player counts', hosts: ['store.steampowered.com', 'api.steampowered.com', 'steamcommunity.com'] },
	{ id: 'art', feature: 'cover and artwork downloads', hosts: ['shared.fastly.steamstatic.com', 'cdn.cloudflare.steamstatic.com'] },
	{ id: 'sgdb', feature: 'SteamGridDB artwork search', hosts: ['www.steamgriddb.com'] },
	{ id: 'gog', feature: 'GOG library, sign-in and downloads', hosts: ['api.gog.com', 'embed.gog.com', 'gamesdb.gog.com', 'auth.gog.com', 'catalog.gog.com'] },
	{ id: 'epic', feature: 'Epic library and game details', hosts: ['account-public-service-prod.ol.epicgames.com', 'library-service.live.use1a.on.epicgames.com', 'catalog-public-service-prod06.ol.epicgames.com', 'store-site-backend-static.ak.epicgames.com'] },
	{ id: 'itch', feature: 'itch.io library and downloads', hosts: ['itch.io', 'api.itch.io'] },
	{ id: 'wiki', feature: 'save locations and game facts (PCGamingWiki)', hosts: ['www.pcgamingwiki.com'] },
	{ id: 'nexus', feature: 'the Nexus Mods link', hosts: ['www.nexusmods.com', 'data.nexusmods.com'] },
	{ id: 'github', feature: 'plugin updates and the emulator module', hosts: ['api.github.com', 'github.com'] },
];

const probe = (c: Ctx): Promise<Record<string, { code: number; ms: number; exit: number }>> =>
	(c.shared.net ??= (async () => {
		const r = asJson<any>(await backend.diag_net(JSON.stringify(NET.flatMap((n) => n.hosts.map((h) => `https://${h}/`)))));
		if (!r?.ok) throw new Error(r?.error ?? 'no answer');
		return Object.fromEntries((r.results as any[]).map((x) => [String(x.url).replace(/^https:\/\/([^/]+).*$/, '$1'), x]));
	})());

register(
	...NET.map(
		(n): import('../types').Check => ({
			id: `net.${n.id}`,
			group: 'network',
			title: `Reachable: ${n.feature}`,
			limitMs: 25_000,
			run: async (c) => {
				let res: Awaited<ReturnType<typeof probe>>;
				try {
					res = await probe(c);
				} catch (e) {
					return S('the reachability helper did not run: ' + String(e));
				}
				const got = n.hosts.map((h) => ({ h, ok: (res[h]?.code ?? 0) > 0, code: res[h]?.code ?? 0, ms: res[h]?.ms ?? 0, exit: res[h]?.exit ?? -1 }));
				const down = got.filter((x) => !x.ok);
				const data = { hosts: got.map((x) => ({ host: x.h, code: x.code, ms: x.ms, curl_exit: x.exit })) };
				if (!down.length) return P(`${n.hosts.length} address(es) answer, slowest ${Math.max(...got.map((x) => x.ms))} ms`, data);
				const why = (x: { exit: number }): string => (x.exit === 28 ? 'timed out' : x.exit === 6 ? 'name not found (DNS)' : x.exit === 35 || x.exit === 60 ? 'secure connection failed (antivirus or proxy?)' : `curl error ${x.exit}`);
				const text = down.map((x) => `${x.h} ${why(x)}`).join('; ');
				return down.length === got.length ? F(`${n.feature} will not work: ${text}`, 'the internet, a firewall, a proxy or an antivirus on this PC; backend/http calls in the feature module', data) : W(`${n.feature} may fail in part: ${text}`, 'a firewall, a proxy or an antivirus on this PC', data);
			},
		}),
	),
	{
		id: 'net.plugin-path',
		group: 'network',
		title: "A real call through the plugin's own network path",
		limitMs: 25_000,
		run: async () => {
			const t0 = Date.now();
			const r = await rpc('get_app_info', 220);
			const ms = Date.now() - t0;
			return r?.ok ? P(`Steam store answered through the plugin in ${ms} ms`, { ms }) : F('the plugin could not read a Steam store page: ' + (r?.error ?? 'no answer'), 'backend/rpc_functions.lua get_app_info (Millennium http); see net.steam for the address', { ms });
		},
	},
);

// ---- artwork: write, read back and clear on the throwaway; download paths ---------------------------------------------------------------

const PNG1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const STORE_IMG = 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/220/';

register(
	{
		id: 'art.write', // break: `artgone`
		group: 'artwork',
		title: 'Custom picture: write, read back, clear (test shortcut)',
		limitMs: 20_000,
		run: async (c) => {
			const id = await c.throwaway();
			if (!id) return S('the test shortcut could not be made');
			const sc = g().SteamClient?.Apps;
			if (!sc?.SetCustomArtworkForApp) return F("Steam's SetCustomArtworkForApp is missing", 'frontend/artwork.ts writeArt');
			const has = async (): Promise<boolean> => !!(await getArtState(id))?.capsule;
			let seen = false;
			let gone = false;
			let back = 'not tried';
			const real = sc.SetCustomArtworkForApp;
			try {
				await sc.SetCustomArtworkForApp(id, PNG1, 'png', 0);
				for (let i = 0; i < 12 && !seen; i++) {
					await wait(250);
					seen = await has();
				}
				// Steam refuses the next one: the picture that was there must come back
				if (seen) {
					sc.SetCustomArtworkForApp = (a: number, b: string, ext: string, t: number) => (ext === 'jpg' ? Promise.reject(new Error('refused on purpose')) : real.call(sc, a, b, ext, t));
					if (sc.SetCustomArtworkForApp !== real) {
						const slot = SLOTS.find((x) => x.slot === 'capsule')!;
						await writeArt(id, slot, PNG1, 'jpg', true).catch(() => undefined);
						sc.SetCustomArtworkForApp = real;
						back = 'lost';
						for (let i = 0; i < 12 && back === 'lost'; i++) {
							await wait(250);
							if (await has()) back = 'kept';
						}
					}
				}
			} finally {
				sc.SetCustomArtworkForApp = real;
				try {
					await sc.ClearCustomArtworkForApp(id, 0);
				} catch {
					/* reported below */
				}
			}
			for (let i = 0; i < 12 && !gone; i++) {
				await wait(250);
				gone = !(await has());
			}
			if (!seen) return F('Steam took the picture but the plugin could not find the file afterwards', 'frontend/artwork.ts getArtState / backend/artwork.lua art_state (grid folder)', { written: false });
			if (back === 'lost') return F('a picture that Steam refuses leaves the place empty: the one before is gone', 'frontend/artwork.ts writeArt', { back });
			return gone ? P('written, found by the plugin and cleared', { written: true, cleared: true, after_a_refusal: back }) : F('the test picture is still there after clearing', 'frontend/artwork.ts: ClearCustomArtworkForApp (the cleanup step will remove the file)', { written: true, cleared: false });
		},
	},
	{
		id: 'art.icon',
		group: 'artwork',
		title: 'Icon: fetch, set on the test shortcut, restore',
		limitMs: 25_000,
		run: async (c) => {
			const id = await c.throwaway();
			if (!id) return S('the test shortcut could not be made');
			const sc = g().SteamClient?.Apps;
			if (typeof sc?.SetShortcutIcon !== 'function') return F("Steam's SetShortcutIcon is missing", 'frontend/artwork.ts applyIcon');
			const f = await rpc('art_icon_file', 220);
			if (!f?.ok || !f.path) return F('the official icon of a test game could not be fetched: ' + (f?.error ?? '?'), 'backend/artwork.lua art_icon_file; see net.art', { fetched: false });
			let set = true;
			try {
				await sc.SetShortcutIcon(id, f.path);
			} catch {
				set = false;
			} finally {
				try {
					await sc.SetShortcutIcon(id, '');
				} catch {
					/* the shortcut is removed at the end anyway */
				}
			}
			return set ? P('fetched, set on the test shortcut and put back', { fetched: true, set: true }) : F('Steam refused the icon', 'frontend/artwork.ts applyIcon: SetShortcutIcon', { fetched: true, set: false });
		},
	},
	{
		id: 'art.fetch',
		group: 'artwork',
		title: 'Picture download: small and in parts',
		limitMs: 30_000,
		run: async () => {
			const t0 = Date.now();
			const small = await viaBackend(STORE_IMG + 'header.jpg');
			const mid = Date.now();
			const big = await viaBackendParts(STORE_IMG + 'library_hero.jpg');
			const kb = (p: { b64: string } | null): number => (p ? Math.round((p.b64.length * 3) / 4 / 1024) : 0);
			const data = { small_kb: kb(small), parts_kb: kb(big), small_ms: mid - t0, parts_ms: Date.now() - mid, error: g().__gpeArtErr || undefined };
			if (!small) return F('a small picture could not be downloaded', 'backend/artwork.lua art_fetch (curl); see net.art', data);
			if (!big) return F('the in-parts download failed', 'backend/artwork.lua art_fetch_part; frontend/artwork.ts viaBackendParts', data);
			return kb(big) > 8 * 1024 ? W('the in-parts download returned more than 8 MB for a normal picture', 'backend/artwork.lua art_fetch_part', data) : P(`${data.small_kb} KB and ${data.parts_kb} KB downloaded`, data);
		},
	},
);

// ---- other stores: scan, records, folders, helper, sign-ins ---------------------------------------------------------------------------

register(
	{
		id: 'store.scan',
		group: 'stores',
		title: 'Store scan (read only) and its records',
		limitMs: 20_000,
		run: async () => {
			const id3 = await resolveSteamId3();
			if (!id3) return S('no Steam account folder was found');
			const scan = await rpc('import_scan', id3, '[]');
			if (!scan?.ok) return F('the scan failed: ' + (scan?.error ?? '?'), 'backend/importer.lua scan');
			const games: any[] = scan.games ?? [];
			const recs = (await rpc('import_records'))?.records ?? {};
			const apps: any[] = g().appStore?.allApps ?? [];
			const orphans = Object.keys(recs).filter((k) => !apps.some((a) => String(a.appid) === k));
			const by: Record<string, number> = {};
			for (const x of games) by[x.store] = (by[x.store] ?? 0) + 1;
			const data = { games: games.length, by_store: by, records: Object.keys(recs).length, records_without_shortcut: orphans.length, stores: Object.keys(scan.stores ?? {}) };
			return orphans.length ? W(`${orphans.length} remembered store game(s) have no shortcut in the library any more`, 'frontend/importer.ts / backend/importer.lua forget: a record outlived its shortcut', data) : P(`${games.length} store game(s) found, ${data.records} records, all with a shortcut`, data);
		},
	},
	{
		id: 'store.roots',
		group: 'stores',
		title: 'Install and download folders take a file',
		limitMs: 20_000,
		run: async () => {
			const id3 = await resolveSteamId3();
			const roots = id3 ? ((await rpc('import_roots', id3))?.roots ?? []) : [];
			const dirs = [...new Set<string>([...roots.map((r: any) => String(r.path)), ...getImportFolders(), getDownloadFolder()].filter(Boolean))];
			if (!dirs.length) return I('no game folder is known yet', { not_covered: ['no install folders on this PC'] });
			const r = asJson<any>(await backend.diag_writable(JSON.stringify(dirs)));
			const d: any[] = r?.dirs ?? [];
			const missingList = dirs.filter((_, i) => !d[i]?.exists);
			const missing = missingList.length;
			const drives = [...new Set(missingList.map((p) => p.slice(0, 2).toUpperCase()))].join(', '); // never the folders themselves
			const ro = d.filter((x) => x.exists && !x.writable).length;
			const data = { folders: d.length, missing, missing_on_drives: drives, read_only: ro, with_accents: d.filter((x) => x.accents).length, with_spaces: d.filter((x) => x.spaces).length };
			if (ro) return F(`${ro} of ${d.length} game folder(s) cannot be written: installs there would fail`, 'backend/itch.lua / gog download start; folder permissions or a read-only drive', data);
			return missing ? I(`${missing} of ${d.length} game folder(s) do not exist right now (drive ${drives} not plugged in?)`, data) : P(`${d.length} folder(s) writable`, data);
		},
	},
	{
		id: 'store.helper',
		group: 'stores',
		title: 'Store launcher helper present and answering',
		run: async (c) => {
			const e = await c.env();
			const have = (e.helpers ?? []).filter((n: string) => /^gpe_store/i.test(n));
			if (!have.length) return I('not built yet (made the first time a store game needs it)', { not_covered: ['the store launcher helper was never needed on this PC'] });
			const r = await rpc('import_launcher');
			return r?.ok ? P('built, and the backend finds it', { files: have }) : F('the helper exists but the backend does not accept it: ' + (r?.error ?? '?'), 'backend/launcher.lua', { files: have });
		},
	},
	{
		id: 'acct.status',
		group: 'stores',
		title: 'Store sign-ins (yes / no only)',
		run: async () => {
			const r = await rpc('accounts_status');
			const st = r?.accounts ?? r?.stores ?? r;
			if (!st || typeof st !== 'object' || r.error) return F('accounts_status failed: ' + (r?.error ?? 'no answer'), 'backend/accounts.lua status');
			const keys = Object.keys(st).filter((k) => typeof st[k] === 'object');
			const rows = keys.map((k) => ({ store: k, signed_in: !!st[k].signedIn, needs_sign_in_again: !!st[k].needsSignIn }));
			const need = rows.filter((x) => x.needs_sign_in_again).map((x) => x.store);
			const none = rows.filter((x) => !x.signed_in && !x.needs_sign_in_again).map((x) => x.store);
			const data = { stores: rows, not_covered: none.length ? [`not signed in to ${none.join(', ')}: sign-in dependent checks could not run`] : [] };
			return need.length ? W(`${need.join(', ')}: the saved sign-in no longer works, sign in again under Settings > Stores > Accounts`, 'backend/accounts.lua (revoked flag after a failed refresh)', data) : I(`signed in: ${rows.filter((x) => x.signed_in).map((x) => x.store).join(', ') || 'none'}`, data);
		},
	},
);

register(
	{
		id: 'itch.names',
		group: 'stores',
		title: 'A downloaded game with accents or Japanese in its name: its program is found',
		limitMs: 40_000,
		run: async () => {
			const r = await rpc('itch_probe_names');
			if (!r?.ok) return W('could not be tried: ' + String(r?.error ?? 'no answer'), 'backend/itch.lua probe_names, helper()', r ?? {});
			const data = { name: r.name, listed: r.listed, picked: r.picked ?? null };
			const got = String(r.picked ?? '').split('\\').pop();
			if (got !== `${r.name}.exe`) return F(`the program of “${r.name}” was not found after unpacking (picked: ${got || 'nothing'}): such a game would only open its folder`, 'gpe_fetch Programs (backend/itch.lua), backend/importer.lua pick_program', data);
			return P(`“${got}” picked, the crash handler next to it left alone`, data);
		},
	},
	{
		id: 'epic.finish',
		group: 'stores',
		title: 'An Epic install paused after its last file can still finish',
		limitMs: 40_000,
		run: async () => {
			const r = breaks.stores ? { ok: true, again: false } : await rpc('itch_probe_names');
			if (!r?.ok) return W('could not be tried: ' + String(r?.error ?? 'no answer'), 'backend/itch.lua probe_names, helper()', r ?? {});
			return r.again === true ? P('one small file is asked for again, the rest stays') : F('such an install stops with an error at every Resume', 'gpe_fetch OneAgain (backend/itch.lua): legendary breaks off when nothing is left to download');
		},
	},
	{
		id: 'stores.limit',
		group: 'stores',
		title: 'Store downloads keep to Steam’s download limit',
		limitMs: 40_000,
		run: async () => {
			const fake = (rate: number, off: boolean) => ({ settingsStore: { m_ClientSettings: { download_throttle_rate: rate } }, downloadsStore: { m_DownloadOverview: new Map([['0', { throttling_suspended: off }]]) } });
			const read = [steamLimit(fake(1600, false)), steamLimit(fake(1600, true)), steamLimit(fake(0, false)), steamLimit({})];
			if (read.join() !== '1600,0,0,0') return F('Steam’s setting is misread: ' + read.join(', '), 'frontend/itchInstall.tsx steamLimit', { read });
			const known = (globalThis as any).settingsStore?.m_ClientSettings?.download_throttle_rate;
			if (typeof known !== 'number') return F('Steam has no such setting any more', 'frontend/itchInstall.tsx steamLimit');
			const kbit = 1600; // 200 KB/s: a few seconds of Steam's own setup file, straight and the way Epic's downloads go
			let r = await rpc('store_limit_probe', kbit, true);
			for (let i = 0; i < 100 && r?.ok && !r.runs; i++) {
				await new Promise((ok) => setTimeout(ok, 250));
				r = await rpc('store_limit_probe', kbit, false);
			}
			if (!r?.ok || !r.runs) return W('could not be tried: ' + String(r?.error ?? 'no answer'), 'backend/brake.lua BrakeTest', r ?? {});
			const speed = (r.runs as number[][]).map(([n, ms]) => Math.round(n / ms)); // KB/s
			const data = { limit: kbit / 8, speed, steam: known };
			if (speed.some((s) => s > (kbit / 8) * 1.35)) return F(`${speed.join(' and ')} KB/s at a limit of ${kbit / 8}`, 'backend/brake.lua Brake, Through', data);
			return speed.some((s) => s < (kbit / 8) * 0.5) ? W(`only ${speed.join(' and ')} KB/s at a limit of ${kbit / 8}`, 'backend/brake.lua Brake', data) : P(`${speed.join(' and ')} KB/s at a limit of ${kbit / 8}`, data);
		},
	},
	{
		id: 'launch.fix',
		group: 'game page',
		title: 'The launch fix leaves games alone that run without it or where it was turned off',
		run: () => {
			const all: Array<[string | undefined, boolean, boolean, boolean, string]> = [
				[undefined, true, false, true, 'apply'], [undefined, false, false, true, 'fine'], [undefined, false, false, false, ''],
				['fine', true, false, true, ''], ['off', true, false, true, ''], ['undone', true, false, true, ''], ['failed', true, false, true, ''],
				['applied', true, true, true, 'applied-quick'], ['applied-quick', true, true, true, 'undo'], ['applied', false, true, true, 'kept'], ['kept', true, true, true, ''],
			];
			const bad = all.filter(([s, quick, via, own, must]) => fixStep(s, quick, via, own) !== must).map(([s, quick, via]) => `${s ?? 'new'} ${quick ? 'quick' : 'long'}${via ? ' via the launcher' : ''}`);
			return bad.length ? F('wrong answer for: ' + bad.join(', '), 'frontend/launchFix.ts fixStep', { bad }) : P(`${all.length} endings of a session`);
		},
	},
	{
		id: 'itch.keepsaves',
		group: 'stores',
		title: 'Uninstalling an itch.io game keeps its saves, and installing it again brings them back',
		limitMs: 40_000,
		run: async () => {
			const r = breaks.itchkeep ? { ok: true, kept: false } : await rpc('itch_probe_names');
			if (!r?.ok) return W('could not be tried: ' + String(r?.error ?? 'no answer'), 'backend/itch.lua probe_names, helper()', r ?? {});
			return r.kept === true ? P('a made-up save and a changed file were kept, the save came back') : F('saves in the folder of an itch.io game are lost with it', 'gpe_fetch KeepOwn / PutOwn (backend/itch.lua)', r);
		},
	},
	{
		id: 'install.names',
		group: 'stores',
		title: 'A game with accents or Japanese in its path keeps its Play button (not shown as uninstalled)',
		run: async () => {
			const r = await rpc('install_probe_names');
			if (!r?.ok) return W('could not be tried: ' + String(r?.error ?? 'no answer'), 'backend/rpc_functions.lua install_probe_names', r ?? {});
			const bad: string[] = [];
			if (!r.there) bad.push(`“${r.name}” is on the disk but counts as uninstalled`);
			if (r.state !== 'here') bad.push(`the store side says “${r.state}” for it`);
			if (!r.gone) bad.push('after it was removed it still counts as installed');
			return bad.length ? F(bad.join('; '), 'backend/text.lua file_here, backend/rpc_functions.lua exe_missing', r) : P('installed while its program is there, uninstalled once it is gone', r);
		},
	},
	{
		id: 'backend.mistakes',
		group: 'game pages',
		title: 'A mistake in the backend is an error message, not a crash of the plugin',
		run: async () => {
			const r = await rpc('mistake_probe');
			if (!r?.ok) return F('the backend did not survive or did not answer: ' + String(r?.error ?? 'no answer'), 'backend/safeerrors.lua', r ?? {});
			if (!r.on) return F('the guard is off: a small mistake would end the backend (Millennium 3.7.0)', 'backend/safeerrors.lua, loaded first in backend/main.lua', r);
			return r.missed?.length ? F('not caught: ' + r.missed.join(', '), 'backend/safeerrors.lua', r) : P('five kinds of mistakes were caught', r);
		},
	},
	{
		id: 'files.names',
		group: 'game pages',
		title: 'Folders and titles with accents or other alphabets: files are read and written, names compared',
		run: async () => {
			const r = await rpc('path_probe');
			if (!r?.ok) return W('could not be tried: ' + String(r?.error ?? 'no answer'), 'backend/rpc_functions.lua path_probe', r ?? {});
			const bad: string[] = [...(r.bad ?? [])];
			const slug = applyTemplate('https://example.com/{slug}', 1, 'Civil\u00edzame Esta \u00d8re');
			if (slug !== 'https://example.com/civilizame-esta-ore') bad.push(`link address (${slug})`);
			if (lettersOf('POK\u00c9MON\u2122: \u30b2') !== 'pokemon' + '\u30b2'.normalize('NFC')) bad.push('compare titles in the window');
			return bad.length ? F('did not work: ' + bad.join(', '), 'backend/widepaths.lua, backend/text.lua, frontend/plainText.ts', r) : P('write, read, list, rename, delete, titles and link addresses all work', r);
		},
	},
	{
		id: 'links.plain',
		group: 'game pages',
		title: 'My links: a plain address works as well as one with {tokens}',
		run: () => {
			const manual = 'https://www.nintendo.co.jp/clvs/manuals/common/pdf/CLV-P-SAAJE.pdf';
			const bad: string[] = [];
			if (readLink(manual) !== manual) bad.push('a plain address is refused');
			if (applyTemplate(manual, 1, 'Elden Ring') !== manual || applyTemplate(manual, 1, '') !== manual) bad.push('a plain address does not come out unchanged');
			if (readLink('example.com/page') !== 'https://example.com/page') bad.push('an address without https:// is refused');
			if (applyTemplate(readLink('https://example.com/{slug}') ?? '', 1, 'Elden Ring') !== 'https://example.com/elden-ring') bad.push('a {slug} is not filled in');
			if (['hello', 'javascript:alert(1)', '', 'file:///C:/x.txt'].some((x) => readLink(x) !== null)) bad.push('something that is no web address is accepted');
			return bad.length ? F(bad.join('; '), 'frontend/presetStore.ts readLink, applyTemplate', { bad }) : P('plain addresses and {token} addresses both work', {});
		},
	},
	{
		id: 'itch.key',
		group: 'stores',
		title: 'itch.io API key: a bad key is refused and changes nothing',
		run: async () => {
			const before = (await rpc('accounts_status'))?.itch;
			const r = await rpc('accounts_itch_key', 'x');
			const after = (await rpc('accounts_status'))?.itch;
			if (r?.ok) return F('a key of one character was accepted', 'backend/accounts.lua itch_key (shape check)');
			if (!/does not look like/.test(String(r?.error ?? ''))) return F('a bad key was not refused by the shape check: ' + String(r?.error ?? 'no answer'), 'backend/accounts.lua itch_key');
			if (!!before?.signedIn !== !!after?.signedIn) return F('refusing a key changed the itch.io sign-in', 'backend/accounts.lua itch_key');
			return P('refused before any request, the sign-in is as it was');
		},
	},
	{
		id: 'itch.login-route',
		group: 'stores',
		title: 'itch.io login pages are recognised and an address handed to the browser is clean',
		run: async () => {
			const yes = ['https://itch.io/login', 'https://itch.io/register', 'https://itch.io/login?return_to=%2F'];
			const no = ['https://itch.io/', 'https://itch.io/games', 'https://example.com/login'];
			const bad = [...yes.filter((u) => !isItchLogin(u)), ...no.filter((u) => isItchLogin(u))];
			if (bad.length) return F('the login test is wrong for: ' + bad.join(', '), 'frontend/storeAdd.ts ITCH_LOGIN');
			const got = cleanUrl('https://itch.io/login?__cf_chl_rt_tk=SECRET&next=1#top');
			return got === 'https://itch.io/login?next=1' ? P('login and register pages are caught, shop pages are not; Cloudflare tokens are cut from an address') : F('the address for the browser still carries more than it should: ' + got.replace(/SECRET/, '…'), 'frontend/storeAdd.ts cleanUrl');
		},
	},
	{
		id: 'itch.view',
		group: 'stores',
		title: 'itch.io shop view: how Steam’s browser presents itself, and whether it stays signed in',
		run: async () => {
			const { targetInfos } = await ChromeDevToolsProtocol.send('Target.getTargets');
			const t = targetInfos.find((x: { type: string; url: string }) => x.type === 'page' && /^https:\/\/([^/]+\.)?itch\.io\//.test(x.url));
			if (!t) return S('no itch.io page is open in Steam: open it from the Store menu and run this again');
			const { sessionId } = await ChromeDevToolsProtocol.send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
			try {
				const ev = async (expression: string): Promise<any> => (await ChromeDevToolsProtocol.send('Runtime.evaluate', { expression, returnByValue: true }, sessionId)).result?.value;
				const ua = String(await ev('navigator.userAgent'));
				const hints = Number(await ev('(navigator.userAgentData && navigator.userAgentData.brands.length) || 0'));
				const cookies = await ChromeDevToolsProtocol.send('Network.getCookies', { urls: ['https://itch.io/'] }, sessionId);
				const names: string[] = (cookies.cookies ?? []).map((c: { name: string }) => c.name); // names only, never values
				const data = { valve_token_in_user_agent: /Valve Steam Client/.test(ua), client_hints_sent: hints > 0, itch_session_cookie_present: names.includes('itchio'), cloudflare_clearance: names.includes('cf_clearance'), challenge_page: /Just a moment/.test(String(await ev('document.title'))) };
				return data.challenge_page ? W('the shop view is showing Cloudflare’s check: it does not pass in Steam’s browser, use the system browser', 'Steam’s built-in Chromium (see Docs/Itch-Findings.md)', data) : I('shop view readable', data);
			} finally {
				void ChromeDevToolsProtocol.send('Target.detachFromTarget', { sessionId }).catch(() => undefined);
			}
		},
	},
);

// ---- achievements ---------------------------------------------------------------------------------------------------------------------

register(
	{
		id: 'ach.locations',
		group: 'achievements',
		title: 'Achievement save locations and schema',
		limitMs: 20_000,
		run: async (c) => {
			const cfg = await rpc('get_achievement_config');
			if (!cfg?.ok) return F('the achievement settings could not be read', 'backend/rpc_functions.lua get_achievement_config');
			const s = await c.samples();
			const real = s.B ? getOverride(s.B) : undefined;
			const id3 = await resolveSteamId3();
			const loc = real && s.B ? await rpc('list_achievement_locations', real, s.B, id3 ?? '') : null;
			const sch = await rpc('get_achievement_schema_count', 220);
			const data = { folders_set: (cfg.folders ?? []).length, games_with_own_path: Object.keys(cfg.games ?? {}).length, locations_for_sample: loc ? (loc.items ?? []).length : null, schema_220: sch?.count ?? null };
			if (loc && !loc.ok) return F('the save-location scan failed', 'backend/achievements.lua locations', data);
			if (!sch?.ok) return W('the achievement schema of a test game could not be read (offline?)', 'backend/achievements.lua schema; see net.steam', data);
			return loc ? P(`${data.locations_for_sample} location(s) found for the sample game, schema has ${data.schema_220} entries`, data) : I('no matched non-Steam game to look up', { ...data, not_covered: ['achievement locations: no matched non-Steam game'] });
		},
	},
	{
		id: 'ach.watcher',
		group: 'achievements',
		title: 'Achievement watcher is registered for game start and stop',
		run: () => {
			const on = typeof g().__gpeAchStop === 'function';
			const data = { registered: on, notifications_on: g().__gpeAchWatch !== undefined, not_covered: ['the watcher is not started during a run: stopping it saves the plugin\'s copy of a game\'s unlocks, which a test must not touch'] };
			return on ? I('registered with Steam for game start and stop (not started: it would write saved unlocks)', data) : F("the watcher is not registered with Steam's game start/stop notices", 'frontend/achievementNotify.tsx startAchievementNotifications: RegisterForAppLifetimeNotifications', data);
		},
	},
	{
		id: 'ach.popup',
		group: 'achievements',
		title: 'Achievement pop-up ingredients',
		run: async () => {
			const t = g().__TOASTER_INSTANCE;
			const sounds = await import('../../notifySound').then((m) => m.getSoundPlan()).catch((e) => String(e));
			const data = { toaster: typeof t?.toast, sound_plan_ok: typeof sounds === 'object' };
			if (typeof t?.toast !== 'function') return F("Steam's toast window is not available", 'frontend/achievementNotify.tsx show: __TOASTER_INSTANCE', data);
			return typeof sounds === 'object' ? I('Steam\'s toast window and the sound plan are ready; the pop-up itself is not shown during a run (it would appear on screen)', { ...data, not_covered: ['the achievement pop-up is not rendered'] }) : F('the sound plan failed: ' + String(sounds), 'frontend/notifySound.ts getSoundPlan', data);
		},
	},
);

// ---- matches, memory ------------------------------------------------------------------------------------------------------------------

register(
	{
		id: 'page.scroll',
		group: 'pages',
		title: 'Back to a game page returns to the place you left',
		limitMs: 30_000,
		run: scrollCheck,
	},
	{
		id: 'page.match',
		group: 'pages',
		title: 'A matched game finds its Steam data',
		limitMs: 20_000,
		run: async (c) => {
			const s = await c.samples();
			const real = s.B ? getOverride(s.B) : undefined;
			if (!s.B || !real) return S('not covered on this PC: no non-Steam game with a Steam match');
			const info = await rpc('get_app_info', real);
			return info?.ok && info.name ? P('the match resolves to a store page with a name', { has_description: !!info.short_description }) : F('a matched game could not load its Steam store data', 'backend/rpc_functions.lua get_app_info; frontend/matchStore.ts', { ok: !!info?.ok });
		},
	},
	...(['C', 'D', 'E'] as const).map(
		(k): import('../types').Check => ({
			id: `page.store.${k}`,
			group: 'pages',
			title: `Store game details: ${{ C: 'GOG', D: 'Epic', E: 'itch.io' }[k]}`,
			limitMs: 20_000,
			run: async (c) => {
				const s = await c.samples();
				const id = s[k];
				if (!id) return S(`not covered on this PC: no ${{ C: 'GOG', D: 'Epic', E: 'itch.io' }[k]} game in the library`);
				const rec = (await rpc('import_records'))?.records?.[String(id)];
				if (!rec?.id) return W('the game has no store record', 'backend/importer.lua records');
				const store = String(rec.store);
				if (store === 'itch') {
					const r = await rpc('itch_status');
					return r?.ok === false ? F('itch.io status failed: ' + (r.error ?? '?'), 'backend/itch.lua status') : P('itch.io status answers', {});
				}
				const r = await rpc('store_details', store, String(rec.id), true);
				return r?.ok ? P('the store answers for this game', { has_title: !!r.title, steam_ids: (r.steam ?? []).length }) : W('the store did not give details for this game (offline or not signed in?)', 'backend/rpc_functions.lua store_details; see net.' + (store === 'gog' ? 'gog' : 'epic'), {});
			},
		}),
	),
	{
		id: 'perf.mem',
		group: 'environment',
		title: 'Memory use',
		run: async () => {
			const m = await rpc('debug_memory');
			const js = g().performance?.memory?.usedJSHeapSize;
			const data = { backend_kb: m?.after_kb ?? null, backend_kb_before_gc: m?.before_kb ?? null, frontend_mb: js ? Math.round(js / 1048576) : null };
			if ((m?.after_kb ?? 0) > 400_000) return W(`the Lua backend holds ${Math.round(m.after_kb / 1024)} MB after a collection`, 'backend: a cache that never shrinks (store.lua users, achievements cache)', data);
			return P(`backend ${data.backend_kb ?? '?'} KB; the whole Steam UI (not only this plugin) ${data.frontend_mb ?? '?'} MB`, data);
		},
	},
);

export type { Result };

/** Twelve short videos made here, in a corner. Break: `stillhold`. */
register({
	id: 'art.still',
	group: 'artwork',
	title: 'Every animated SteamGridDB picture shows a still frame, and few are read at the same time',
	limitMs: 25_000,
	run: async () => {
		const doc = getLibraryDocument();
		const view = doc.defaultView as any;
		const draw = doc.createElement('canvas');
		draw.width = 64;
		draw.height = 32;
		const ink = draw.getContext('2d')!;
		const rec = new view.MediaRecorder(draw.captureStream(25), { mimeType: 'video/webm' });
		const parts: Blob[] = [];
		rec.ondataavailable = (e: any) => parts.push(e.data);
		const done = new Promise<void>((r) => (rec.onstop = () => r()));
		rec.start();
		for (let i = 0; i < 12; i++) {
			ink.fillStyle = `rgb(${120 + i * 8}, 90, 60)`;
			ink.fillRect(0, 0, 64, 32);
			await wait(40);
		}
		rec.stop();
		await done;
		const url = view.URL.createObjectURL(new view.Blob(parts, { type: 'video/webm' }));
		const host = doc.createElement('div');
		host.style.cssText = 'position:fixed;left:0;bottom:0;width:24px;height:4px;opacity:.01;pointer-events:none;z-index:1';
		doc.body.appendChild(host);
		const all = Array.from({ length: 12 }, () => host.appendChild(doc.createElement('canvas')));
		let bad = 0;
		let most = 0;
		const offs = all.map((c) => ((c.style.cssText = 'width:2px;height:2px;display:inline-block'), stillFrame(c, url, () => void bad++)));
		try {
			const painted = (): number => all.filter((c) => c.dataset.painted).length;
			for (let i = 0; i < 600 && painted() + bad < 12; i++) {
				most = Math.max(most, readingNow());
				await wait(25);
			}
			const data = { painted: painted(), bad, most };
			if (most > 4) return F(`${most} are read at the same time: Steam opens six connections to a server, the rest stays black`, 'frontend/stillFrame.ts next', data);
			return painted() === 12 ? P(`12 of 12, at most ${most} at a time`, data) : F(`${12 - painted()} of 12 stay black`, 'frontend/stillFrame.ts read', data);
		} finally {
			offs.forEach((x) => x());
			host.remove();
			view.URL.revokeObjectURL(url);
		}
	},
});
