import { bagKeys, getSteamBag, selectorStatus, type BagId } from '../../steamSelectors';
import { getLibraryDocument } from '../../dom';
import { register } from '../runner';
import { probeSteamParts, registrationStatus } from '../../steamParts';
import { ncStatus } from '../../nativeClasses';
import { STEAM_LABELS } from '../../steamText';
import { F, I, P, S, W } from '../types';

const g = (): any => globalThis as any;

/** The most used class tokens on the library window (names only, never text), so a broken selector can be repaired from the report. */
function classTokens(max: number): Array<{ cls: string; n: number }> {
	const seen = new Map<string, number>();
	try {
		const els = getLibraryDocument().querySelectorAll('[class]');
		for (let i = 0; i < Math.min(els.length, 4000); i++) for (const t of String((els[i] as Element).getAttribute('class')).split(/\s+/)) if (t && t.length < 40) seen.set(t, (seen.get(t) ?? 0) + 1);
	} catch {
		/* no document */
	}
	return [...seen.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(([cls, n]) => ({ cls, n }));
}

register(
	{
		id: 'sel.bags',
		group: 'selectors',
		title: "Steam's CSS class names resolve",
		run: (c) => {
			const st = selectorStatus();
			const nc = ncStatus(); // the achievements UI looks its classes up by shape (nativeClasses.ts GROUPS / ANCHORS): a second kind of group
			const ids = [...Object.keys(st), ...Object.keys(nc.groups).map((g) => `nc:${g}`)];
			const failed = [...Object.keys(st).filter((i) => !st[i].ok), ...Object.keys(nc.groups).filter((g) => !nc.groups[g]).map((g) => `nc:${g}`)];
			const anchorsGone = Object.keys(nc.anchors).filter((a) => !nc.anchors[a]);
			const fallback = Object.keys(st).filter((i) => st[i].ok && st[i].how === 'fallback');
			c.shared.failedBags = failed.filter((f) => !f.startsWith('nc:'));
			const data = { total: ids.length, failed, anchorsGone, fallback, how: Object.fromEntries(Object.keys(st).map((i) => [i, st[i].how ?? 'none'])) };
			if (failed.length || anchorsGone.length)
				return F(
					`${failed.length} of ${ids.length} class groups did not resolve: ${failed.slice(0, 8).join(', ')}${failed.length > 8 ? '…' : ''}${anchorsGone.length ? `; ${anchorsGone.length} class anchor(s) gone: ${anchorsGone.slice(0, 6).join(', ')}` : ''}`,
					'frontend/steamSelectors.ts SPECS (the keys each group is found by) or frontend/nativeClasses.ts GROUPS / ANCHORS (the "nc:" ones); real class names are in data/selectors.json',
					data,
				);
			return fallback.length ? W(`${fallback.length} group(s) found only by the loose rule: ${fallback.join(', ')}`, 'frontend/steamSelectors.ts SPECS: the strict key set no longer matches', data) : P(`all ${ids.length} resolve`, data);
		},
	},
	{
		id: 'steam.parts',
		group: 'selectors',
		title: "Steam's own components the features borrow",
		run: () => {
			// every part is looked up NOW, whatever page is open: a feature whose part is gone stops showing without any other sign
			const list = probeSteamParts();
			const missing = list.filter((p) => !p.ok && !p.fallback);
			const covered = list.filter((p) => !p.ok && p.fallback);
			const data = { total: list.length, parts: list };
			if (!list.length) return F('no parts were declared (the plugin did not load its page features)', 'frontend/steamParts.ts');
			if (missing.length)
				return F(
					`${missing.length} of ${list.length} not found: ${missing.map((p) => `${p.name} (${p.feature})`).join('; ')}`,
					'frontend/steamParts.ts: the test given to steamPart() at the place the part is declared no longer matches Steam\'s code; data lists every part',
					data,
				);
			if (covered.length) return I(`${list.length - covered.length} of ${list.length} found; ${covered.map((p) => `${p.name}: ${p.fallback}`).join('; ')}`, data);
			return P(`all ${list.length} found`, data);
		},
	},
	{
		id: 'steam.register',
		group: 'selectors',
		title: "Steam's live-update registrations gave a handle",
		run: () => {
			// SteamClient.*.Register* answers undefined when Steam removed the function; the feature then silently gets no live updates
			const list = registrationStatus();
			const missing = list.filter((r) => r.state === 'missing').map((r) => r.name);
			const nohandle = list.filter((r) => r.state === 'nohandle').map((r) => r.name);
			const data = { total: list.length, missing, nohandle, names: list.map((r) => `${r.name}: ${r.state}`) };
			if (!list.length) return S('no registration was made yet');
			if (missing.length) return F(`${missing.length} of ${list.length} registrations: Steam has no such function: ${missing.join('; ')}`, 'frontend/steamParts.ts registered(); search the plugin for the name: Steam renamed or removed that SteamClient function', data);
			return nohandle.length ? I(`${list.length} registrations work; ${nohandle.length} give no handle back so they cannot be unregistered (a plugin reload adds another listener): ${nohandle.join('; ')}`, data) : P(`${list.length} registrations gave a handle`, data);
		},
	},
	{
		id: 'steam.globals',
		group: 'selectors',
		title: "Steam's stores and client functions the plugin calls",
		run: () => {
			// Most calls into Steam are optional chains: if Steam renames one of these, the feature quietly turns off. Each is looked up here.
			const G = g();
			const fn = (o: any, k: string) => typeof o?.[k] === 'function';
			const has: Record<string, boolean> = {
				'MainWindowBrowserManager.m_lastLocation (every page feature)': typeof G.MainWindowBrowserManager?.m_lastLocation?.pathname === 'string',
				'MainWindowBrowserManager.m_history.listen (page changes)': fn(G.MainWindowBrowserManager?.m_history, 'listen'),
				'MainWindowBrowserManager.ShowURL (shops, links)': fn(G.MainWindowBrowserManager, 'ShowURL'),
				'g_PopupManager.GetExistingPopup (the library window)': fn(G.g_PopupManager, 'GetExistingPopup'),
				'SteamUIStore.Navigate': fn(G.SteamUIStore, 'Navigate'),
				'SteamUIStore.RunningApps (play time)': Array.isArray(G.SteamUIStore?.RunningApps),
				'appStore.GetAppOverviewByAppID': fn(G.appStore, 'GetAppOverviewByAppID'),
				'appDetailsStore.GetAppDetails': fn(G.appDetailsStore, 'GetAppDetails'),
				'collectionStore (collections, game list)': !!G.collectionStore?.allAppsCollection,
				'friendStore (friends comparison)': !!G.friendStore,
			};
			const client: Record<string, string[]> = {
				Apps: ['AddShortcut', 'RemoveShortcut', 'SetShortcutName', 'SetShortcutExe', 'SetShortcutStartDir', 'SetShortcutLaunchOptions', 'SetShortcutIcon', 'SetAppLaunchOptions', 'SetCustomArtworkForApp', 'ClearCustomArtworkForApp', 'RegisterForAppDetails', 'RegisterForAppOverviewChanges', 'RegisterForGameActionUserRequest', 'RegisterForGameActionEnd', 'GetAchievementsInTimeRange', 'GetFriendAchievementsForApp'],
				System: ['OpenFileDialog', 'OpenInSystemBrowser', 'OpenLocalDirectoryInSystemExplorer', 'CopyToClipboard'],
				Window: ['BringToFront', 'ResizeTo', 'DefaultMonitorHasFullscreenWindow'],
				Browser: ['GetBrowserID'],
				BrowserView: ['Create', 'Destroy'],
				User: ['GetSteamID', 'GetLoginUsers', 'StartRestart'],
				URL: ['ExecuteSteamURL'],
				Downloads: ['RegisterForDownloadOverview', 'EnableAllDownloads'],
				GameSessions: ['RegisterForAppLifetimeNotifications'],
				InstallFolder: ['GetInstallFolders'],
				Settings: ['GetCurrentLanguage'],
			};
			for (const [ns, list] of Object.entries(client)) for (const k of list) has[`SteamClient.${ns}.${k}`] = fn(G.SteamClient?.[ns], k);
			// used only with a fallback of the plugin's own (the clipboard API, the backend reading loginusers.vdf): missing = information
			const OPTIONAL = new Set(['SteamClient.System.CopyToClipboard', 'SteamClient.User.GetSteamID']);
			const missing = Object.keys(has).filter((k) => !has[k] && !OPTIONAL.has(k));
			const spare = Object.keys(has).filter((k) => !has[k] && OPTIONAL.has(k));
			const data = { checked: Object.keys(has).length, missing, spare };
			if (missing.length) return F(`${missing.length} of ${data.checked} missing: ${missing.join('; ')}`, 'Steam renamed or removed these; search the plugin for each name (frontend/**) and update the call', data);
			if (spare.length) return I(`${data.checked - spare.length} of ${data.checked} present; gone but covered by the plugin's own fallback: ${spare.join('; ')}`, data);
			return P(`all ${data.checked} present`, data);
		},
	},
	{
		id: 'sel.classmap',
		group: 'selectors',
		title: 'What Steam really has (attached to failures)',
		run: (c) => {
			const list: Array<Record<string, string>> = g().MILLENNIUM_API?.classMapList ?? [];
			const failed: string[] = c.shared.failedBags ?? [];
			const near = failed.slice(0, 12).map((id) => {
				const want = bagKeys(id as BagId);
				const best = list
					.map((m) => ({ have: want.filter((k) => typeof m?.[k] === 'string' && m[k]), size: Object.keys(m ?? {}).length }))
					.sort((a, b) => b.have.length - a.have.length)
					.slice(0, 3);
				return { id, wanted: want, best: best.map((b) => ({ has_keys: b.have, of: want.length, map_keys: b.size })) };
			});
			const files = { 'data/selectors.json': JSON.stringify({ class_maps: list.length, failed_groups: near, live_class_tokens: classTokens(40), resolved: selectorStatus() }, null, 1) };
			return { ...I(`${list.length} class maps in Millennium's list; ${failed.length} group(s) unresolved`, { class_maps: list.length, failed: failed.length }), files };
		},
	},
	{
		id: 'menu.context',
		group: 'selectors',
		title: 'Context-menu classes',
		run: () => (getSteamBag('ctxMenu') ? P('the context-menu class group resolves') : F('the context-menu class group does not resolve: our entries in Steam’s game menu cannot be styled', 'frontend/nativeMenu.tsx, steamSelectors SPECS.ctxMenu')),
	},
	{
		id: 'dlg.api',
		group: 'selectors',
		title: 'Steam window functions exist',
		run: () => {
			const s = g().SteamClient;
			const need: Record<string, unknown> = { 'System.OpenFileDialog': s?.System?.OpenFileDialog, 'System.OpenLocalDirectoryInSystemExplorer': s?.System?.OpenLocalDirectoryInSystemExplorer, 'Apps.AddShortcut': s?.Apps?.AddShortcut, 'Apps.RemoveShortcut': s?.Apps?.RemoveShortcut, 'Apps.SetShortcutName': s?.Apps?.SetShortcutName, 'URL.ExecuteSteamURL': s?.URL?.ExecuteSteamURL };
			const missing = Object.keys(need).filter((k) => typeof need[k] !== 'function');
			return missing.length ? F('missing in this Steam: ' + missing.join(', '), 'Steam removed or renamed a SteamClient function; callers: backupFolder.tsx, importer.ts', { missing }) : P('all present', { checked: Object.keys(need).length });
		},
	},
	{
		id: 'loc.labels',
		group: 'selectors',
		title: 'Steam text tokens resolve in this language',
		run: () => {
			const loc = g().LocalizationManager;
			if (typeof loc?.LocalizeString !== 'function') return S('LocalizationManager is not there');
			const tokens = [...new Set(['#AppProperties_Dlc_DateAdded', '#AppOverlay_Toolbar_Achievements', '#GameAction_BrowseLocalFiles', '#GameAction_CreateDesktopShortcut', '#GameAction_AddToHidden', '#LaunchApp_ShowGameArgs_Title', '#AppDetails_Links_Store', ...Object.values(STEAM_LABELS).map((l) => l[0])])];
			const bad = tokens.filter((t) => {
				try {
					const v = loc.LocalizeString(t);
					return typeof v !== 'string' || !v || v.startsWith('#');
				} catch {
					return true;
				}
			});
			return bad.length ? F('no text for: ' + bad.join(', '), 'Steam renamed a localisation token; users of the plugin see the English fallback or a raw token', { bad, checked: tokens.length }) : P(`${tokens.length} tokens resolve`, { checked: tokens.length });
		},
	},
);
