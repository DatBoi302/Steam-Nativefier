import { showTestAchievementToast } from './achievementNotify';
import { asJson } from './bridge';
import { openFolder, pickFolder } from './backupFolder';
import { changeSnapshotFolder } from './emulatorSnapshot';
import { notifyPrefChanged } from './prefBus';
import { clearBrowserHistory } from './browserHistory';
import { BUILTIN_SOUNDS } from './builtinSounds';
import { scanFreeGames, showSampleFreeToast } from './freeGames';
import { FreeOffers } from './freeGamesPanel';
import { applyFullscreenToastsSetting } from './fullscreenToasts';
import { applyInstallDimming, captureIconsNow, getCachedIconCount, refreshInstallStatus } from './libraryList';
import { collectionChoices, pauseAllDownloads, resumeAllDownloads } from './libraryTools';
import { clearAchievementCache } from './matchStore';
import { applyMenuItems } from './menuItems';
import { playChoice, openSoundsFolder, scanSounds } from './notifySound';
import { getPreferredOpenMethod, openInBrowser, setPreferredOpenMethod, type OpenMethod } from './openLink';
import { KEY_PAGES } from './apiKeys';
import { applyTidyButtons } from './pageButtons';
import { updatePageFlags } from './pageFlags';
import { refreshCurrentPage } from './pageWatcher';
import { getPlaytimeTracking, importOtherPlaytimes, lastImport, setPlaytimeTracking } from './playtime';
import * as P from './prefs';
import { DownloadLocation, ImportFolders, ImportList } from './importCard';
import { StoreAccounts } from './storeAccounts';
import { renamedCount, getSortFollows, setSortFollows } from './renamer';
import { getSgdbKey, setSgdbKey, testSgdbKey } from './sgdb';
import { getSteamKey, setSteamKey } from './steamKey';
import { cachedRelease, testSteamKey } from './emulators';
import { setValveFlags } from './steamTweaks';
import { syncStoreMeta } from './storeMeta';
import { featureScope, ownScope, perKind, val } from './settingsBind';
import * as C from './settingsCards';
import type { Area, Card, Kind, Opt, Row } from './settingsModel';

/**
 * Every setting of the plugin, declared ONCE. The settings window (settingsWindow.tsx) turns this into its pages, search, tooltips,
 * "changed from default" marks and Steam / Non-Steam / All controls. Each row names the real pref it reads and writes (see
 * Docs/Settings-Port-Map.md for how the mock-up's keys map to them), so there is no copy of any value here.
 * Wording is the mock-up's draft; the writing pass (humanizer + unslop) comes after the build.
 */

// ---- icons (24x24 strokes) ------------------------------------------------------------------------------------------------------------

export const ICONS: Record<string, string> = {
	home: '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z"/>',
	page: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 9v11"/>',
	clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
	link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
	trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3"/>',
	chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
	lib: '<path d="M4 4v16M9 4v16M14 6l5 14"/>',
	plus: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M12 8v8M8 12h8"/>',
	steam: '<path d="M4 6h16M4 12h16M4 18h10"/>',
	shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
};

// ---- dynamic option lists ---------------------------------------------------------------------------------------------------------------

/** Sound files in the user's sounds folder; filled when the window opens and by the Scan button. */
const dyn = { sounds: [] as string[], dirs: '' };
export async function loadDynamic() {
	try {
		dyn.sounds = (await scanSounds()).files.map((f) => f.name);
	} catch {
		/* no backend yet */
	}
	try {
		const c = asJson<{ folders?: string[] }>(await (backend as any).get_achievement_config());
		dyn.dirs = (c.folders ?? []).join('\n');
		notifyPrefChanged();
	} catch {
		/* the backend is not ready */
	}
}

/** The choices of a sound list: Steam's own, (the other kind's sound), none, the built-ins, the user's files, and a file that has gone missing. */
function soundOpts(extra: Opt[], cur: string | number): Opt[] {
	const c = String(cur);
	const out: Opt[] = [...extra, { v: 'none', l: 'None' }, ...BUILTIN_SOUNDS.map((b) => ({ v: `builtin:${b.id}`, l: `${b.label} (built-in)` })), ...dyn.sounds.map((f) => ({ v: f, l: f.replace(/\.[^.]+$/, '') }))];
	if (!out.some((o) => o.v === c)) out.push({ v: c, l: `${c} (missing)` });
	return out;
}

const OPEN: Opt[] = [
	{ v: 'steam', l: 'In Steam' },
	{ v: 'browser', l: 'In browser' },
];
const openMethod = (kind: 'native' | 'custom' | 'news') => val<string | number>(() => getPreferredOpenMethod(kind), (v) => setPreferredOpenMethod(v as OpenMethod, kind), 'steam', undefined, true);

const kindOf = (k: Kind) => (k === 'ns' ? 'nonsteam' : 'steam') as 'steam' | 'nonsteam';
const apply = (...f: Array<() => unknown>) => () => f.forEach((x) => void x());

// ---- cards ----------------------------------------------------------------------------------------------------------------------------

const headerLogo: Card = {
	id: 'hdr',
	title: 'Header & logo',
	rows: [
		{ id: 'hideNotice', t: 'sw', label: 'Hide Steam’s “non-Steam game” notice', tip: 'Replaces the “details unavailable” box with this plugin’s own sections.', bind: val(P.getHideNativeNotice, P.setHideNativeNotice, true, refreshCurrentPage) },
		{ id: 'tall', t: 'sw', label: 'Taller header', tip: 'Non-Steam pages get a shorter header than Steam games. This gives them the same height.', bind: val(P.getHeaderBoostEnabled, P.setHeaderBoostEnabled, true, updatePageFlags) },
		{
			id: 'hdrH',
			t: 'rng',
			label: 'Header height',
			tip: '0 is Steam’s height for non-Steam games. 100 matches a Steam game. Below 0 is shorter.',
			min: -100,
			max: 100,
			step: 5,
			fmt: (v) => (v === 100 ? 'Max' : v === 0 ? 'Default' : String(v)),
			child: true,
			enabled: () => P.getHeaderBoostEnabled(),
			bind: val(P.getHeaderBoost, P.setHeaderBoost, 100, updatePageFlags),
		},
		{ id: 'logoGrow', t: 'sw', label: 'Logo grows with the header', tip: 'Off keeps the logo at the size it had before the header grew.', child: true, enabled: () => P.getHeaderBoostEnabled(), bind: val(P.getLogoScale, P.setLogoScale, false, updatePageFlags) },
		{
			id: 'logoSize',
			t: 'seg',
			stack: true,
			label: 'Custom logo size',
			tip: 'Default size for custom logos, from SteamGridDB or your own file, on pages without a saved logo position.',
			opts: P.LOGO_FACTORS.map((f) => ({ v: f, l: f ? `${f}×` : 'Off' })),
			bind: perKind<string | number>((k) => P.getLogoDefault(kindOf(k)), (v, k) => P.setLogoDefault(kindOf(k), +v), 0, 0, updatePageFlags),
		},
	],
};

const widgets: Card = {
	id: 'widgets',
	title: 'Buttons & widgets',
	rows: [
		{ id: 'tidy', t: 'sw', label: 'Tidy page buttons', tip: 'Puts the page buttons in a fixed order: fold all, About, favourite, Manage. Extra buttons move into Manage.', bind: val(P.getTidyButtons, P.setTidyButtons, true, applyTidyButtons), applies: featureScope('tidy', applyTidyButtons) },
		{ id: 'fold', t: 'scopeonly', label: 'Foldable widgets', tip: 'Click a widget’s title, or the button next to the heart, to fold it. Choose which pages get this.', applies: featureScope('fold', refreshCurrentPage) },
		{
			id: 'foldAnim',
			t: 'seg',
			label: 'Fold animation',
			tip: 'Slide is the safest. Fade can flash black on some setups.',
			opts: [
				{ v: 'slide', l: 'Slide' },
				{ v: 'fade', l: 'Fade' },
				{ v: 'instant', l: 'Instant' },
			],
			bind: val<string | number>(P.getFoldStyle, (v) => P.setFoldStyle(v as P.FoldStyle), 'slide'),
		},
		{ id: 'foldMem', t: 'sw', label: 'Remember folded widgets', tip: 'Each game remembers which widgets you folded. Turn it off and every visit starts with all widgets open. A game can override this from its gear menu.', bind: val(P.getCollapsePersist, P.setCollapsePersist, true) },
		{ id: 'community', t: 'sw', label: 'Community content widget', tip: 'Steam’s community screenshots, videos, artwork and guides at the bottom of matched non-Steam pages.', bind: val(P.getCommunityHubEnabled, P.setCommunityHubEnabled, true, refreshCurrentPage) },
		{ id: 'aboutOpen', t: 'sw', label: 'Open the About panel by default', tip: 'The panel with the game’s description, developer and features. “About” in the links row toggles it.', bind: val(P.getAboutOpenDefault, P.setAboutOpenDefault, false, refreshCurrentPage) },
		{ id: 'nativeInfo', t: 'sw', label: 'Use Steam’s own Game Info panel', tip: 'Matched non-Steam pages show the About panel with Steam’s own Game Info drawer. If Steam’s drawer does not appear, the plugin’s own panel is used.', bind: val(P.getNativeGameInfo, P.setNativeGameInfo, true, refreshCurrentPage) },
		{ id: 'nativeSummary', t: 'sw', label: 'Post-game summary on non-Steam games', tip: 'Steam’s own summary of your last session’s screenshots and clips, at the top of a non-Steam game’s page.', bind: val(P.getNativeSummary, P.setNativeSummary, true, refreshCurrentPage) },
	],
};

const playTime: Card = {
	id: 'ptime',
	title: 'Play time',
	rows: [
		{ id: 'ptTrack', t: 'sw', label: 'Count play time for non-Steam games', badge: 'Non-Steam', tip: 'Steam keeps no play time for these games. The plugin counts it from launch to quit and feeds Steam’s own Play time and Last played boxes.', bind: val(getPlaytimeTracking, setPlaytimeTracking, true, undefined, true) },
		{
			id: 'ptImp',
			t: 'btns',
			label: 'Import earlier play times',
			tip: 'Reads play times recorded before this plugin. You can run it again safely, because imported time replaces the old value instead of adding to it.',
			sub: () => {
				const l = lastImport();
				if (!l) return 'Not run yet';
				if (l.error) return `Last import failed: ${l.error}`;
				return `Last import: ${l.imported} games · ${l.unmatched?.length ?? 0} names matched no game`;
			},
			acts: [{ label: 'Import', run: async () => (await importOtherPlaytimes(), 'Play times imported') }],
		},
	],
};

const linksBox: Card = {
	id: 'lkbox',
	title: 'Links box',
	rows: [
		{ id: 'lkShow', t: 'scopeonly', label: 'Show on', tip: 'Which game pages get the Links box in the right column. Switch single links off in the list below, or per game from the page gear.', applies: ownScope(P.getLinksScope, P.setLinksScope, refreshCurrentPage) },
		{
			id: 'lkCols',
			t: 'seg',
			label: 'Columns',
			tip: 'How many columns the Links box uses.',
			opts: [2, 3, 4].map((n) => ({ v: n, l: String(n) })),
			bind: val<string | number>(P.getLinkColumns, (v) => P.setLinkColumns(+v), 3, refreshCurrentPage),
		},
	],
};

const whenIClick: Card = {
	id: 'click',
	title: 'When I click',
	rows: [
		{ id: 'clkStore', t: 'seg', label: 'Steam page buttons', tip: 'What a left click on Store Page, DLC, Community Hub or Guides does. Right-click a button for every option.', opts: OPEN, bind: openMethod('native') },
		{ id: 'clkLink', t: 'seg', label: 'Link buttons', tip: 'Left click on your own links: SteamDB, PCGamingWiki, Nexus, anything you added.', opts: OPEN, bind: openMethod('custom') },
		{ id: 'clkNews', t: 'seg', label: 'News posts', tip: 'Left click on a post in News & updates, and its “All news” link.', opts: OPEN, bind: openMethod('news') },
	],
};

const news: Card = {
	id: 'news',
	title: 'News & updates',
	master: { id: 'newsOn', bind: val(P.getNewsEnabled, P.setNewsEnabled, true, refreshCurrentPage) },
	rows: [
		{
			id: 'newsContent',
			t: 'sel',
			label: 'Content',
			tip: '“Update history” shows patch notes and update-like official posts. With none, the latest official announcements show instead.',
			enabled: () => P.getNewsEnabled(),
			opts: [
				{ v: 'all', l: 'Everything (incl. press & third-party)' },
				{ v: 'news', l: 'Official posts only' },
				{ v: 'updates', l: 'Update history' },
			],
			bind: val<string | number>(P.getNewsMode, (v) => P.setNewsMode(v as P.NewsMode), 'updates', refreshCurrentPage),
		},
		{
			id: 'newsChip',
			t: 'sel',
			label: 'NEW chip',
			tip: 'Shows on the News header for posts from the last 14 days that you haven’t seen.',
			enabled: () => P.getNewsEnabled(),
			opts: [
				{ v: 'viewed', l: 'Clear after I view the game' },
				{ v: 'click', l: 'Clear when I click it' },
				{ v: 'time', l: 'Last 14 days, never clear' },
				{ v: 'off', l: 'Never show' },
			],
			bind: val<string | number>(P.getNewsBadge, (v) => P.setNewsBadge(v as P.NewsBadge), 'viewed', refreshCurrentPage),
		},
		{ id: 'newsMax', t: 'rng', label: 'Posts to list', tip: 'The first 5 show. “Load more” shows the rest.', enabled: () => P.getNewsEnabled(), min: 5, max: 50, step: 5, bind: val(P.getNewsCount, P.setNewsCount, 15, refreshCurrentPage) },
	],
};

const achMain: Card = {
	id: 'ach',
	title: 'Achievements',
	master: { id: 'achOn', bind: val(P.getAchievementsEnabled, P.setAchievementsEnabled, true, refreshCurrentPage) },
	rows: [
		{
			id: 'achCol',
			t: 'seg',
			label: 'Column',
			tip: 'Puts the section in the right column, like Steam’s own, or in the left one. You can also change it from the page gear.',
			enabled: () => P.getAchievementsEnabled(),
			opts: [
				{ v: 'left', l: 'Left' },
				{ v: 'right', l: 'Right' },
			],
			bind: val<string | number>(P.getAchievementColumn, (v) => P.setAchievementColumn(v as P.AchievementColumn), 'right', refreshCurrentPage),
		},
		{
			id: 'achAutoLists',
			t: 'sw',
			label: 'Add achievement lists by themselves',
			tip: 'A game set up for achievements but missing its list gets it once its Steam match is sure (set by you, or a near-certain guess). Correcting a match replaces a list the plugin wrote; the old files are kept.',
			enabled: () => P.getAchievementsEnabled(),
			bind: val(P.getAutoAchLists, P.setAutoAchLists, true),
		},
		{
			id: 'achDirs',
			t: 'area',
			label: 'Extra save folders',
			tip: 'More folders to search for achievement saves, one per line, for every game. A single game’s folder can be set from its page gear.',
			enabled: () => P.getAchievementsEnabled(),
			btn: () => {
				const n = dyn.dirs.split('\n').filter((x) => x.trim()).length;
				return n ? `${n} folder${n === 1 ? '' : 's'}` : 'Add folders';
			},
			saveLabel: 'Save folders',
			bind: val(
				() => dyn.dirs,
				(v: string) => {
					dyn.dirs = v;
					void (backend as any).set_achievement_folders(v);
					clearAchievementCache();
					refreshCurrentPage();
				},
				'',
				undefined,
				true,
			),
		},
	],
};

const achNotify: Card = {
	id: 'notify',
	title: 'Notifications',
	acts: [{ label: 'Test toast', run: () => void showTestAchievementToast() }],
	rows: [
		{ id: 'toast', t: 'sw', label: 'Show unlock toasts', badge: 'Non-Steam', tip: 'A Steam-style “Achievement unlocked” toast when a matched non-Steam game unlocks something. Steam draws its own toast for store games.', bind: val(P.getAchNotifyEnabled, P.setAchNotifyEnabled, true) },
		{
			id: 'fs',
			t: 'seg',
			label: 'When a game is fullscreen',
			tip: 'A toast over a fullscreen game can knock some games out of fullscreen. Wait plays the sound now and shows the toast when you leave.',
			opts: [
				{ v: 'wait', l: 'Wait until I leave' },
				{ v: 'now', l: 'Show right away' },
			],
			bind: val<string | number>(P.getToastFsMode, (v) => P.setToastFsMode(v as P.ToastFsMode), 'wait'),
		},
		{ id: 'steamFs', t: 'sw', label: 'Steam’s own toasts over fullscreen games', tip: 'Friends, downloads and achievements. Works in borderless fullscreen only, and some games minimise when it happens.', bind: val(P.getFullscreenToastsAll, P.setFullscreenToastsAll, false, applyFullscreenToastsSetting) },
		{
			id: 'otherSnd',
			t: 'sel',
			label: 'Sound of other Steam notifications',
			tip: 'Friend messages, downloads and the like.',
			opts: [
				{ v: 'steam', l: 'Steam’s own' },
				{ v: 'same', l: 'Same as achievements' },
				{ v: 'none', l: 'Silent' },
			],
			bind: val<string | number>(P.getNotifScope, (v) => P.setNotifScope(v as P.NotifScope), 'steam'),
		},
	],
};

const play = (v: string | number): void => void playChoice(String(v));
const achSounds: Card = {
	id: 'sounds',
	title: 'Sounds',
	scope: 3,
	scopeDef: 'ns',
	rows: [
		{
			id: 'snd',
			t: 'sel',
			label: 'Unlock sound',
			tip: 'Non-Steam games use the plugin’s sounds. Steam plays its own for store games unless you choose another.',
			play,
			opts: (kind, cur) => soundOpts(kind === 'steam' ? [{ v: 'native', l: 'Steam’s own' }, { v: 'same', l: 'Same as non-Steam games' }] : [{ v: 'native', l: 'Steam’s own' }], cur),
			bind: perKind<string | number>((k) => (k === 'ns' ? P.getAchSoundChoice() : P.getNativeAchSound()), (v, k) => (k === 'ns' ? P.setAchSoundChoice(String(v)) : P.setNativeAchSound(String(v))), 'native', 'native'),
		},
		{
			id: 'sndRare',
			t: 'sel',
			label: 'Rare unlock',
			tip: 'For achievements under 10 % of players. “Same as above” uses the unlock sound.',
			play,
			opts: (_k, cur) => soundOpts([{ v: 'same', l: 'Same as above' }, { v: 'native', l: 'Steam’s own' }], cur),
			bind: perKind<string | number>((k) => P.getTierSound('rare', kindOf(k)), (v, k) => P.setTierSound('rare', String(v), kindOf(k)), 'same', 'same'),
		},
		{
			id: 'sndUltra',
			t: 'sel',
			label: 'Ultra rare unlock',
			tip: 'For the rarest unlocks, under 2 % of players.',
			play,
			opts: (_k, cur) => soundOpts([{ v: 'same', l: 'Same as above' }, { v: 'native', l: 'Steam’s own' }], cur),
			bind: perKind<string | number>((k) => P.getTierSound('ultra', kindOf(k)), (v, k) => P.setTierSound('ultra', String(v), kindOf(k)), 'same', 'same'),
		},
		{
			id: 'sndScan',
			t: 'btns',
			label: 'Your own sounds',
			tip: 'Drop sound files into the sounds folder, then press Scan. They show up in the lists above.',
			sub: () => (dyn.sounds.length ? `${dyn.sounds.length} found in the sounds folder` : 'None in the sounds folder yet'),
			acts: [
				{ label: 'Scan', run: async () => (await loadDynamic(), `${dyn.sounds.length} sound${dyn.sounds.length === 1 ? '' : 's'} found`) },
				{ label: 'Open folder', run: () => void openSoundsFolder() },
			],
		},
		{ id: 'vol', t: 'rng', label: 'Volume', tip: 'Custom sounds only. Steam’s own sound has no volume setting.', min: 0, max: 100, step: 5, fmt: (v) => v + ' %', bind: val(P.getAchSoundVolume, P.setAchSoundVolume, 70) },
	],
};

const emuDirBind = val(P.getEmuRoot, (v: string) => void changeSnapshotFolder(v), '');
const emuAuto: Card = {
	id: 'emuauto',
	title: 'Automation',
	rows: [
		{ id: 'emuApply', t: 'sw', label: 'Apply my profile automatically', tip: 'Brings a game’s emulator files in line with your profile when its page opens or it gets linked. Each file is backed up first. Items set to “Always replace” still apply when this is off.', bind: val(P.getEmuAuto, P.setEmuAuto, false) },
		{ id: 'emuSnap', t: 'sw', label: 'Keep a copy of each game’s emulator files', tip: 'If a game update removes or changes them, the widget says so and can restore them.', bind: val(P.getEmuSnapshots, P.setEmuSnapshots, true) },
		{ id: 'emuAuto', t: 'sw', label: 'Set games up automatically', tip: 'Does a game’s waiting setup steps when its widget shows: save path, achievement list, stats, your profile, old unlocks. Each step is backed up.', bind: val(P.getEmuAutoSetup, P.setEmuAutoSetup, false) },
		{ id: 'emuWidget', t: 'sw', label: 'Show the emulator widget on game pages', tip: 'When off, the widget only opens from the page settings. Each game can override this.', bind: val(P.getEmuShowDefault, P.setEmuShowDefault, false) },
	],
};

const emuCopies: Card = {
	id: 'emubk',
	title: 'Emulator file copies',
	rows: [
		{
			id: 'emuDir',
			t: 'inp',
			label: 'Copies folder',
			tip: 'Where the copies are kept. A folder on another drive survives a Steam reinstall. Existing copies are copied over when you change it.',
			ph: 'Default: the plugin’s folder',
			wide: true,
			bind: emuDirBind,
			browse: async () => {
				const p = await pickFolder('Folder for the emulator copies', P.getEmuRoot());
				if (p) emuDirBind.set(p, 'steam');
			},
			open: () => P.getEmuRoot() && openFolder(P.getEmuRoot()),
		},
	],
};

const statsKey: Card = {
	id: 'statskey',
	title: 'Stats list key',
	rows: [
		{
			id: 'keySteam',
			t: 'inp',
			label: 'Steam Web API key',
			tip: 'Optional. The plugin uses it for one thing, reading a game’s stats list, which counter achievements need. Get one free at steamcommunity.com/dev/apikey with any domain name. It stays on this PC and only goes to Steam.',
			pw: true,
			ph: 'Paste your key',
			bind: val(getSteamKey, setSteamKey, ''),
			acts: [{ label: 'Get a key', ghost: true, run: () => openInBrowser({}, KEY_PAGES.steam) }, { label: 'Test', run: async () => (await testSteamKey(getSteamKey(), '')) as any }],
		},
	],
};

const libList: Card = {
	id: 'liblist',
	title: 'Library list',
	rows: [
		{ id: 'missing', t: 'sw', label: 'Treat missing non-Steam games as uninstalled', tip: 'Dims games whose exe is gone, hides them from the “Installed” filter and marks their page “Not installed”. Checked at Steam start and when a page opens.', bind: val(P.getDimMissing, P.setDimMissing, true, apply(applyInstallDimming, updatePageFlags)), acts: [{ label: 'Check now', run: async () => (await refreshInstallStatus(), 'Checked') }] },
		{ id: 'icons', t: 'sw', label: 'Remember game icons', tip: 'Keeps a non-Steam game’s list icon after its exe is gone, instead of Steam’s grey square.', sub: () => `${getCachedIconCount()} remembered so far`, bind: val(P.getKeepIcons, P.setKeepIcons, true, applyInstallDimming), acts: [{ label: 'Capture now', run: async () => (await captureIconsNow(), 'Icons captured') }] },
		{ id: 'storeLookup', t: 'sw', label: 'Look up games by store id and name', badge: 'Non-Steam', tip: 'For a GOG or Epic Games Store copy, its store id is sent to GOG’s games database. A game that still has no Steam match is looked up by name on PCGamingWiki. Each game is asked once and the answer is kept. This finds the exact Steam match, and the description, developer and cover of games not on Steam. Off: only answers already kept are used.', bind: val(P.getStoreLookup, P.setStoreLookup, true, refreshCurrentPage), keywords: 'gog epic store id online lookup match' },
		{ id: 'tags', t: 'sw', label: 'Steam tags & features for matched games', tip: 'Gives matched games their Steam tags and features, such as single-player or co-op, so Steam’s filters and collections include them.', bind: val(P.getStoreMetaEnabled, P.setStoreMetaEnabled, true, () => void syncStoreMeta()) },
		{ id: 'sortNew', t: 'sw', label: 'Renamed games sort by their new name', tip: 'With this on, the library list is ordered by the names you gave in a game’s page settings.', sub: () => `${renamedCount()} renamed`, bind: val(getSortFollows, setSortFollows, true, undefined, true) },
	],
};

const artwork: Card = {
	id: 'artwork',
	title: 'Artwork',
	rows: [
		{ id: 'slimArt', t: 'sw', label: 'Make big artwork lighter', tip: 'Pictures over 8 MB (big animated heroes) are saved as a lighter WebP that looks the same, so game pages open fast. The artwork panel can also do this for pictures you already have.', bind: val(P.getSlimArt, P.setSlimArt, true) },
		{ id: 'keepArt', t: 'sw', label: 'Keep official artwork current', tip: 'When a page opens, swaps in Steam’s newer official pictures. Your own artwork is never touched.', bind: val(P.getArtAutoUpdate, P.setArtAutoUpdate, false) },
		{
			id: 'keySgdb',
			t: 'inp',
			label: 'SteamGridDB key',
			tip: 'Optional: the artwork browser works without one. A key lifts SteamGridDB\'s rate limit. Get one free from your SteamGridDB account, under Preferences › API. It stays on this PC.',
			pw: true,
			ph: 'Paste your key',
			bind: val(getSgdbKey, setSgdbKey, ''),
			acts: [{ label: 'Get a key', ghost: true, run: () => openInBrowser({}, KEY_PAGES.sgdb) }, { label: 'Test', run: async () => (await testSgdbKey(getSgdbKey())) as any }],
		},
	],
};

const menus: Card = {
	id: 'menus',
	title: 'Menus',
	rows: [
		{ id: 'mStore', t: 'sw', label: 'Plugins, Themes and Free Games in the Store menu', tip: 'Three extra entries in the Store tab’s drop-down, and a one-click Install button in the address bar on each plugin’s or theme’s page.', bind: val(P.getStoreMenuLinks, P.setStoreMenuLinks, true, applyMenuItems) },
		{ id: 'mShops', t: 'sw', label: 'Epic Games, GOG and itch.io in the Store menu', tip: 'Opens each store inside Steam. Epic Games and GOG open signed in when you are signed in under Add games. A game’s page gets an “Add to Steam” button at the top.', bind: val(P.getStorefrontMenu, P.setStorefrontMenu, true, applyMenuItems) },
		{ id: 'mNativefier', t: 'sw', label: 'Steam Nativefier in the Steam menu', tip: 'Opens these settings, right under “Millennium Library Manager”.', bind: val(P.getNativefierMenu, P.setNativefierMenu, true, applyMenuItems) },
		{ id: 'mRestart', t: 'sw', label: 'Restart and Reload in the Steam menu', tip: '“Restart Steam” and “Reload UI” above “Exit”.', bind: val(P.getSteamMenuItems, P.setSteamMenuItems, true, applyMenuItems) },
		{ id: 'devRestart', t: 'sw', child: true, enabled: () => P.getSteamMenuItems(), label: 'Restart in Dev Mode', tip: '“Restart in Dev Mode” in the Steam menu: restarts Steam with -dev (developer tools, F12). If Steam doesn’t come back, start it yourself.', bind: val(P.getDevRestartMenu, P.setDevRestartMenu, true, applyMenuItems) },
		{ id: 'mRandom', t: 'sw', label: 'Random game in the Library menu', tip: 'Opens the page of a random installed game.', bind: val(P.getRandomMenu, P.setRandomMenu, true, applyMenuItems) },
		{
			id: 'mFrom',
			t: 'sel',
			label: 'Random game comes from',
			tip: 'All installed games, or one collection.',
			child: true,
			enabled: () => P.getRandomMenu(),
			opts: (_k, cur) => {
				const o: Opt[] = [{ v: '', l: 'All installed games' }];
				try {
					for (const c of collectionChoices()) o.push({ v: c.id, l: c.name });
				} catch {
					/* collections not loaded */
				}
				if (cur && !o.some((x) => x.v === cur)) o.push({ v: cur, l: String(cur) });
				return o;
			},
			bind: val<string | number>(P.getRandomFrom, (v) => P.setRandomFrom(String(v)), '', applyMenuItems),
		},
		{
			id: 'mDl',
			t: 'sw',
			label: 'Pause and resume downloads',
			tip: 'Two entries that pause or resume every download.',
			bind: val(P.getDownloadMenu, P.setDownloadMenu, false, applyMenuItems),
			acts: [
				{ label: 'Pause all', run: () => void pauseAllDownloads(), ghost: true },
				{ label: 'Resume all', run: () => void resumeAllDownloads(), ghost: true },
			],
		},
		{ id: 'saveMenu', t: 'sw', label: 'Open save location in the game menu', tip: 'Adds “Open save location” to Steam’s game menu. Only save folders that exist on this PC are offered.', bind: val(P.getSaveMenuEnabled, P.setSaveMenuEnabled, true), applies: featureScope('savemenu') },
	],
};

const launch: Card = {
	id: 'launch',
	title: 'Launch options for every game',
	rows: [
		{ id: 'loOpts', t: 'inp', label: 'Options added to every game', tip: 'Added while a game launches, removed afterwards. A game can opt out in its page settings.', ph: 'e.g. -windowed -novid', wide: true, bind: val(P.getLaunchGlobal, P.setLaunchGlobal, '') },
		{ id: 'loChips', t: 'custom', label: 'Quick flags', tip: 'Click a flag to add or remove it. Pick an engine to see its flags. “Common” works for most games, and a game page offers the right set for its engine by itself.', render: C.QuickFlagsRow, keywords: 'unity unreal source godot electron flags' },
		{ id: 'loWhich', t: 'scopeonly', label: 'Which games', tip: 'Non-Steam games, Steam games, or both.', applies: ownScope(P.getLaunchGlobalScope, P.setLaunchGlobalScope) },
		{ id: 'loAccept', t: 'sw', label: 'Accept the custom arguments question', tip: 'Presses “Continue” when Steam asks about launching with custom arguments.', bind: val(P.getAutoAcceptArgs, P.setAutoAcceptArgs, false) },
	],
};

const freeGames: Card = {
	id: 'free',
	title: 'Free games',
	master: { id: 'freeOn', bind: val(P.getFreeGames, P.setFreeGames, false, () => P.getFreeGames() && void scanFreeGames(false, false)) },
	rows: [
		{
			id: 'freeSnd',
			t: 'sel',
			label: 'Notification sound',
			tip: 'What plays with the notification.',
			enabled: () => P.getFreeGames(),
			play,
			opts: (_k, cur) => soundOpts([{ v: 'native', l: 'Steam’s own' }, { v: 'same', l: 'Same as achievements' }], cur),
			bind: val<string | number>(P.getFreeSound, (v) => P.setFreeSound(String(v)), 'native'),
		},
		{ id: 'freeStores', t: 'sw', label: 'Other stores too', tip: 'What Epic Games, GOG and itch.io give away. itch.io’s are only listed, without a notification: there are many.', enabled: () => P.getFreeGames(), bind: val(P.getFreeStores, P.setFreeStores, true, () => void scanFreeGames(true, false)) },
		{ id: 'freeDlc', t: 'sw', label: 'Include DLC and software', tip: 'When off, you only hear about games.', enabled: () => P.getFreeGames(), bind: val(P.getFreeDlc, P.setFreeDlc, false, () => void scanFreeGames(true, false)) },
	],
};

const freeList: Card = {
	id: 'freelist',
	title: 'Free right now',
	custom: FreeOffers,
	keywords: 'free games offers store claim giveaway check sample',
	acts: [
		{ label: 'Check now', run: async () => (await scanFreeGames(true, false), 'Checked') },
		{ label: 'Show a sample', run: () => void showSampleFreeToast() },
	],
};

const browser: Card = {
	id: 'browser',
	title: 'Store & community browser',
	rows: [
		{ id: 'bhOn', t: 'sw', label: 'Browser history', tip: 'Right-click the address at the top of a store page to see the last 20 pages. Ctrl+Shift+H shows them too.', bind: val(P.getBrowserHistory, P.setBrowserHistory, true), acts: [{ label: 'Clear', ghost: true, run: () => (clearBrowserHistory(), 'History cleared'), confirm: { title: 'Clear the browser history?', text: 'Forgets the last 20 store and community pages the list remembers.', ok: 'Clear' } }] },
		{
			id: 'bhClick',
			t: 'seg',
			label: 'Left click on the address',
			tip: 'What a left click does. The right click does the other one.',
			child: true,
			enabled: () => P.getBrowserHistory(),
			opts: [
				{ v: 'copy', l: 'Copy link' },
				{ v: 'menu', l: 'Show history' },
			],
			bind: val<string | number>(P.getBrowserHistoryClick, (v) => P.setBrowserHistoryClick(v as any), 'copy'),
		},
		{ id: 'bhKeep', t: 'sw', label: 'Keep history after Steam restarts', tip: 'Keeps the 20 newest pages. When off, the list starts empty each time.', child: true, enabled: () => P.getBrowserHistory(), bind: val(P.getBrowserHistoryKeep, P.setBrowserHistoryKeep, true) },
	],
};

const advanced: Card = {
	id: 'adv',
	title: 'Advanced',
	fold: true,
	shut: true,
	rows: [
		{ id: 'valve', t: 'sw', label: 'Valve internal menu', tip: 'Shows Steam’s hidden developer menu. Turning it off needs “Reload UI”.', bind: val(P.getValveInternal, P.setValveInternal, false, () => setValveFlags(P.getValveInternal())) },
	],
};

const about: Card = {
	id: 'about',
	title: 'About',
	rows: [
		{ id: 'ver', t: 'info', label: 'Steam Nativefier', sub: () => `Version ${P.PLUGIN_VERSION}${cachedRelease() ? ' · emulator ' + (cachedRelease() as any).tag : ''}` },
		{ id: 'spotlight', t: 'sw', label: 'Pointer spotlight', tip: 'A soft light that follows the pointer in this window and the emulator profile window.', bind: val(P.getSpotlight, P.setSpotlight, false) },
		{
			id: 'reset',
			t: 'btns',
			label: 'Reset display preferences',
			tip: 'Forgets how this window looks. Your matches, links, backups, saved icons, fold memory and emulator profile stay.',
			acts: [
				{
					label: 'Reset…',
					danger: true,
					confirm: { title: 'Reset display preferences?', text: 'Forgets how this window looks and the settings you changed. Matches, links, saved icons, fold memory and the emulator profile stay. API keys and backup folders are cleared.', ok: 'Reset', danger: true },
					run: () => (P.resetPrefs(), refreshCurrentPage(), 'Preferences reset'),
				},
			],
		},
	],
};

// ---- pages ----------------------------------------------------------------------------------------------------------------------------

const importAccounts: Card = {
	id: 'accounts',
	title: 'Store accounts',
	custom: () => <StoreAccounts />,
	keywords: 'sign in log in login account epic gog itch itch.io store token sign out',
};
const importList: Card = { id: 'importlist', title: 'Games from other stores', custom: () => <ImportList />, keywords: 'add games import gog epic other stores library install not installed' };
const importFolders: Card = {
	id: 'importfolders',
	title: 'Game folders',
	custom: () => <ImportFolders />,
	keywords: 'folder folders itch itch.io drm free scan games directory add',
};
const importDownloads: Card = {
	id: 'importdownloads',
	title: 'Install locations',
	custom: () => <DownloadLocation />,
	keywords: 'download location folder install path directory drive where games go',
};
const importOpts: Card = {
	id: 'importopts',
	title: 'When games are added',
	rows: [
		{ id: 'importCol', t: 'sw', label: 'Put added games in a collection per store', tip: 'Games added from GOG go into a “GOG” collection, from Epic into “Epic Games”. The collection is made when it is missing.', bind: val(P.getImportCollections, P.setImportCollections, true) },
		{ id: 'importNotify', t: 'sw', label: 'Tell me about new games from other stores', tip: 'When a game is installed from GOG or Epic and is not in Steam yet, a notification says so. Click it to add the game. Checked every 15 minutes.', bind: val(P.getImportNotify, P.setImportNotify, true) },
		{ id: 'importAuto', t: 'sw', label: 'Add new games by themselves', tip: 'Games newly installed from GOG or Epic are added to Steam without asking. Games you also own on Steam are never added by themselves.', bind: val(P.getImportAuto, P.setImportAuto, false) },
	],
};

export const AREAS: Area[] = [
	{ id: 'home', title: 'Overview', icon: 'home', cards: [C.tilesCard, C.attnCard, C.healthCard, C.changedCard, C.backupsCard] },
	{ id: 'layout', title: 'Page layout', icon: 'page', group: 'Game pages', cards: [headerLogo, widgets] },
	{ id: 'playbar', title: 'Play bar', icon: 'clock', group: 'Game pages', cards: [C.playbarCard, playTime] },
	{ id: 'links', title: 'Links & news', icon: 'link', group: 'Game pages', cards: [linksBox, whenIClick, C.myLinksCard, news] },
	{ id: 'ach', title: 'Achievements', icon: 'trophy', group: 'Game pages', cards: [achMain, achNotify, achSounds] },
	{ id: 'emu', title: 'Emulators', icon: 'chip', group: 'Your games', cards: [C.profileCard, C.emuGamesCard, emuAuto, C.emuUpdatesCard, statsKey] },
	{ id: 'lib', title: 'Library & artwork', icon: 'lib', group: 'Your games', cards: [C.matchCard, libList, artwork, C.stylizerCard] },
	{ id: 'import', title: 'Add games', icon: 'plus', group: 'Your games', cards: [importAccounts, importList, importFolders, importDownloads, importOpts] },
	{ id: 'steam', title: 'Steam', icon: 'steam', group: 'Steam & this plugin', cards: [menus, launch, freeGames, freeList, browser, advanced] },
	{ id: 'data', title: 'Modules & backup', icon: 'shield', group: 'Steam & this plugin', cards: [C.modulesCard, C.settingsBackupCard, C.artBackupCard, emuCopies, about, C.devToolsCard] },
];

// the Overview is derived from AREAS (it lists changed rows), so it needs them first
C.bindAreas(() => AREAS);

export type { Row };
