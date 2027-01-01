import { addedGames, removeAdded } from './consoleGames';
import { MOVES, PACES } from './aboutPage';
import { ArtAside, GamesPage, overlayLines, ovlOn, StorePage } from './artPage';
import { applyOverlays } from './steamOverlay';
import { YourGames } from './yourGames';
import { setRowReader } from './pictures';
import { GameAside } from './myLinks';
import { DiagAside, MenusAside, NotifAside, OptionsAside } from './pictures4';
import { showTestAchievementToast } from './achievementNotify';
import { asJson } from './bridge';
import { BigNow, BigPage } from './bigArtPage';
import { bigShown, lookForBig } from './heavyArt';
import { openFolder, pickFolder } from './backupFolder';
import { changeSnapshotFolder } from './emulatorSnapshot';
import { notifyPrefChanged, usePrefTick } from './prefBus';
import { clearBrowserHistory } from './browserHistory';
import { BUILTIN_SOUNDS } from './builtinSounds';
import { startTelling } from './freeGames';
import { applyFriendsOnce } from './friendToasts';
import { applyFullscreenToastsSetting } from './fullscreenToasts';
import { applyInstallDimming, captureIconsNow, getCachedIconCount, refreshInstallStatus } from './libraryList';
import { collectionChoices, pauseAllDownloads, resumeAllDownloads } from './libraryTools';
import { clearAchievementCache } from './matchStore';
import { applyMenuItems } from './menuItems';
import { playChoice, openSoundsFolder, scanSounds } from './notifySound';
import { getPreferredOpenMethod, openInBrowser, setPreferredOpenMethod, type OpenMethod } from './openLink';
import { KEY_PAGES } from './apiKeys';
import { redoNewsChip } from './nativeNewsChip';
import { applyTidyButtons } from './pageButtons';
import { updatePageFlags } from './pageFlags';
import { refreshCurrentPage } from './pageWatcher';
import { getPlaytimeTracking, importOtherPlaytimes, lastImport, setPlaytimeTracking } from './playtime';
import { forgetStoreFriends } from './storeFriends';
import * as P from './prefs';
import { forgetAllLooks, looksCount } from './stylizer';
import { AddGames } from './addGames';
import { ConsoleSetup } from './consoleTab';
import { FreeGames } from './freeBoard';
import { KeyAccountCards, StoreAccountCards } from './storeAccounts';
import { FolderCount, InstallPlaces, LookFolders, scanInstalls } from './installLocations';
import { InstallsAside, UpdatesNow, UpdatesPage } from './installsPage';
import { renamedCount, getSortFollows, setSortFollows } from './renamer';
import { getSgdbKey, setSgdbKey, testSgdbKey } from './sgdb';
import { getSteamKey, setSteamKey } from './steamKey';
import { getRetroKey, getRetroUser, RETRO_KEY_PAGE, setRetroKey, setRetroUser, testRetro } from './retro';
import { cachedRelease, getRows, lastScan, testSteamKey } from './emulators';
import { setValveFlags } from './steamTweaks';
import { syncStoreMeta } from './storeMeta';
import { featureScope, ownScope, perKind, val } from './settingsBind';
import * as C from './settingsCards';
import { refreshDlc, refreshSocial, refreshAchievementsSection } from './libraryLinks';
import { applyPlaybarLayout } from './playbarHost';
import { PlaybarChips, PlaybarScope, playbarTally } from './playbarSettings';
import { lineCard, oneChoice } from './settingsGroup';
import { useNav, useUi } from './settingsKit';
import type { Area, Card, Kind, Opt, Row, ScopeSel } from './settingsModel';
import { SYMBOLS } from './symbols';
import { forgetAbout } from './aboutStore';

/**
 * Every setting of the plugin, declared ONCE. The settings window (settingsWindow.tsx) turns this into its pages, search, tooltips,
 * "changed from default" marks and Steam / Non-Steam / All controls. Each row names the real pref it
 * reads and writes, so there is no copy of any value here.
 */

// ---- icons (24x24 strokes) ------------------------------------------------------------------------------------------------------------

export const ICONS: Record<string, string> = {
	home: '<path d="' + SYMBOLS.home + '"/>',
	page: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 9v11"/>',
	clock: '<path d="' + SYMBOLS.clock + '"/>',
	link: '<path d="' + SYMBOLS.link + '"/>',
	trophy: '<path d="' + SYMBOLS.trophy + '"/>',
	pad: '<path d="' + SYMBOLS.game + '"/>',
	chip: '<path d="' + SYMBOLS.emulator + '"/>',
	lib: '<path d="' + SYMBOLS.library + '"/>',
	art: '<path d="' + SYMBOLS.art + '"/>',
	plus: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M12 8v8M8 12h8"/>',
	steam: '<path d="' + SYMBOLS.menu + '"/>',
	play: '<path d="' + SYMBOLS.play + '"/>',
	shield: '<path d="' + SYMBOLS.shield + '"/>',
	bag: '<path d="' + SYMBOLS.store + '"/>',
	drive: '<path d="' + SYMBOLS.drive + '"/>',
	bell: '<path d="' + SYMBOLS.bell + '"/>',
	info: '<path d="' + SYMBOLS.info + '"/>',
	code: '<path d="' + SYMBOLS.code + '"/>',
};

// ---- dynamic option lists ---------------------------------------------------------------------------------------------------------------

/** Sound files in the user's sounds folder; filled when the window opens and by the Scan button. */
const dyn = { sounds: [] as string[], dirs: '' };
export async function loadDynamic() {
	void lookForBig().catch(() => undefined);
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
	const out: Opt[] = [...extra, { v: 'none', l: 'No Sound' }, ...BUILTIN_SOUNDS.map((b) => ({ v: `builtin:${b.id}`, l: b.label })), ...dyn.sounds.map((f) => ({ v: f, l: `${f.replace(/\.[^.]+$/, '')} (custom)` }))];
	if (!out.some((o) => o.v === c)) out.push({ v: c, l: `${c} (missing)` });
	return out;
}

const OPEN: Opt[] = [
	{ v: 'steam', l: 'In Steam' },
	{ v: 'browser', l: 'In Browser' },
];
const openMethod = (kind: 'native' | 'custom' | 'news') => val<string | number>(() => getPreferredOpenMethod(kind), (v) => setPreferredOpenMethod(v as OpenMethod, kind), 'steam', undefined, true);

const kindOf = (k: Kind) => (k === 'ns' ? 'nonsteam' : 'steam') as 'steam' | 'nonsteam';
const apply = (...f: Array<() => unknown>) => () => f.forEach((x) => void x());

// ---- cards ----------------------------------------------------------------------------------------------------------------------------

const PAGES: Opt[] = [{ v: 'off', l: 'Off' }, { v: 'steam', l: 'Steam' }, { v: 'nonsteam', l: 'Non-Steam' }, { v: 'all', l: 'All' }];
const headerLogo: Card = {
	id: 'hdr',
	title: 'Header & Logo',
	rows: [
		{ id: 'hideNotice', t: 'sw', label: 'Hide Steam’s “non-Steam game” notice', tip: 'Replaces the “details unavailable” box with this plugin’s own sections.', bind: val(P.getHideNativeNotice, P.setHideNativeNotice, true, refreshCurrentPage) },
		{ id: 'tall', t: 'seg', label: 'Header height', keywords: 'taller header banner hero shorter', tip: 'Which game pages get the height you choose.', opts: PAGES, bind: val<string | number>(P.getHeaderWho, (v) => P.setHeaderWho(v as P.HeaderWho), 'nonsteam', () => updatePageFlags()) },
		{
			id: 'hdrH',
			t: 'rng',
			label: 'Adjust height',
			tip: '100 % is the height a Steam game has.',
			min: 50,
			max: 200,
			step: 5,
			fmt: (v) => `${v} %`,
			child: true,
			enabled: () => P.getHeaderWho() !== 'off',
			bind: val(P.getHeaderPct, P.setHeaderPct, 100, () => updatePageFlags()),
		},
		{ id: 'logoGrow', t: 'sw', label: 'Height influences logo', keywords: 'logo grows with the header', tip: 'On: the logo grows with the header. Off keeps the logo at the size it had before the header grew.', child: true, enabled: () => P.getHeaderWho() !== 'off', bind: val(P.getLogoScale, P.setLogoScale, false, updatePageFlags) },
		{ id: 'logoOurs', t: 'sw', label: 'Logo positioner', keywords: 'move logos freely adjust logo', tip: 'On: Steam Nativefier’s logo positioner, with free placing and sizing and Photoshop style keys. Off: Steam’s own logo positioner and its positions. Yours are kept for later.', bind: val(P.getOwnLogo, P.setOwnLogo, true, updatePageFlags) },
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
	title: 'Buttons & Widgets',
	rows: [
		{ id: 'tidy', t: 'seg', label: 'Tidy page buttons', tip: 'Puts the page buttons in a fixed order: fold all, About, favourite, Manage. Extra buttons move into Manage.', opts: PAGES, bind: val<string | number>(() => (P.getTidyButtons() ? P.getScope('tidy') : 'off'), (v) => { P.setTidyButtons(v !== 'off'); if (v !== 'off') P.setScope('tidy', v as P.Scope); }, 'all', applyTidyButtons) },
		{ id: 'fold', t: 'seg', label: 'Foldable widgets', tip: 'Click a widget’s title, or the button next to the heart, to fold it. Choose which pages get this.', opts: PAGES, bind: val<string | number>(P.getFoldScope, (v) => P.setFoldScope(v as P.ScopeOrOff), 'all', refreshCurrentPage) },
		{
			id: 'foldAnim',
			t: 'seg',
			label: 'Animation', keywords: 'fold animation',
			tip: 'Slide is the safest. Fade can flash black on some setups.',
			opts: [
				{ v: 'slide', l: 'Slide' },
				{ v: 'fade', l: 'Fade' },
				{ v: 'instant', l: 'Instant' },
			],
			bind: val<string | number>(P.getFoldStyle, (v) => P.setFoldStyle(v as P.FoldStyle), 'slide'),
		},
		{ id: 'foldMem', t: 'sw', label: 'Remember folded widgets', keywords: 'persistent default', tip: 'Each game remembers which widgets you folded. Turn it off and every visit starts with all widgets open. A game can override this from its gear menu.', bind: val(P.getCollapsePersist, P.setCollapsePersist, true) },
		{ id: 'community', t: 'sw', label: 'Community content', tip: 'Steam’s community screenshots, videos, artwork and guides at the bottom of matched non-Steam pages.', bind: val(P.getCommunityHubEnabled, P.setCommunityHubEnabled, true, refreshCurrentPage) },
		{ id: 'friendsBox', t: 'sw', label: 'Friends who play', keywords: 'friends playing own wishlist', tip: 'Steam’s own box: friends who are playing, have played, or want the matched game.', bind: val(P.getFriendsBox, P.setFriendsBox, true, refreshSocial) },
		{
			id: 'friendsFrom',
			t: 'chips',
			inline: true,
			label: 'Friends also from',
			keywords: 'xbox epic games gog galaxy friends other stores badge platform avatar who play',
			tip: 'Friends from the accounts you signed in to under Stores. A small badge on their picture tells the store. Xbox tells the hours they played, Epic their achievements, GOG the hours when their profile shows them.',
			enabled: () => P.getFriendsBox(),
			chips: ([['xbox', 'Xbox'], ['epic', 'Epic Games'], ['gog', 'GOG']] as const).map(([k, l]) => ({ l, logo: k, bind: val(() => P.getFriendStores().includes(k), (on: boolean) => P.setFriendStore(k, on), true, () => (forgetStoreFriends(), refreshSocial())) })),
		},
		{ id: 'ownUnlocks', t: 'sw', label: 'Include my unlocks', keywords: 'your unlocks in activity own achievements feed', tip: 'Your own unlocks stand between the news and your friends’ events. They are only on this PC: friends do not see them.', bind: val(P.getOwnUnlocks, P.setOwnUnlocks, true, refreshSocial) },
		{ id: 'featBox', t: 'sw', label: 'Featured', keywords: 'featured spotlight event', tip: 'The post Steam puts on top of a game’s page while it has one for you.', bind: val(P.getFeaturedBox, P.setFeaturedBox, true, refreshSocial) },
		{ id: 'workshopBox', t: 'sw', label: 'Workshop', keywords: 'mods subscribed items trending', tip: 'Steam’s own box, for games that have a Workshop: a popular item, what you subscribed to and the way there. Subscribing needs the game on Steam.', bind: val(P.getWorkshopBox, P.setWorkshopBox, true, refreshSocial) },
		{ id: 'dlcBox', t: 'sw', label: 'DLC', keywords: 'add-ons addons expansion manage', tip: 'Steam’s own box, for games installed from here: the DLC you own on Epic, GOG or Xbox. “Manage” adds and removes it.', bind: val(P.getDlcBox, P.setDlcBox, true, refreshDlc) },
		{ id: 'cardsBox', t: 'sw', label: 'Trading cards', keywords: 'badge', tip: 'Steam’s own box for the matched game. A copy that is not Steam’s earns no cards.', bind: val(P.getCardsBox, P.setCardsBox, P.OWNER_BOXES, refreshSocial) },
		{ id: 'reviewBox', t: 'sw', label: 'My review', keywords: 'recommend rating', tip: 'Steam’s own box for the matched game. Steam takes reviews only from owners.', bind: val(P.getReviewBox, P.setReviewBox, P.OWNER_BOXES, refreshSocial) },
		{ id: 'aboutOpen', t: 'seg', label: 'About starts open', keywords: 'about open by default game info panel description keep', tip: 'The panel with the game’s description, developer and features. A game can have its own choice, in its settings menu under This Page.', opts: PAGES, bind: val<string | number>(P.getAboutScope, (v) => P.setAboutScope(v as P.ScopeOrOff), 'off', () => forgetAbout()) },
		{ id: 'nativeInfo', t: 'sw', label: 'Steam’s own Game Info panel', tip: 'Matched non-Steam pages show the About panel with Steam’s own Game Info drawer. If Steam’s drawer does not appear, the plugin’s own panel is used.', bind: val(P.getNativeGameInfo, P.setNativeGameInfo, true, refreshCurrentPage) },
		{ id: 'nativeSummary', t: 'sw', label: 'Post-game summary', tip: 'Steam’s own summary of your last session’s screenshots and clips, at the top of a non-Steam game’s page.', bind: val(P.getNativeSummary, P.setNativeSummary, true, refreshCurrentPage) },
	],
};

const playTime: Card = {
	id: 'ptime',
	title: 'Play Time',
	rows: [
		{ id: 'ptTrack', t: 'sw', label: 'Record play time', keywords: 'count for non-Steam games', badge: 'Non-Steam', tip: 'Steam keeps no play time for these games. The plugin counts it from launch to quit and feeds Steam’s own Play time and Last played boxes.', bind: val(getPlaytimeTracking, setPlaytimeTracking, true, undefined, true) },
		{
			id: 'ptImp',
			t: 'btns',
			label: 'Import earlier play times',
			tip: 'Reads play times recorded before this plugin. You can run it again safely, because imported time replaces the old value instead of adding to it.',
			sub: () => {
				const l = lastImport();
				if (!l) return 'Not run yet';
				if (l.error) return `Last import failed: ${l.error}`;
				return `${l.imported} imported, ${l.unmatched?.length ?? 0} without a match`;
			},
			acts: [{ label: 'Import', run: async () => (await importOtherPlaytimes(), 'Play times imported') }],
		},
	],
};

const linksBox: Card = {
	id: 'lkbox',
	title: 'Links Box',
	rows: [
		{ id: 'lkShow', t: 'seg', label: 'Links widget', keywords: 'links box show on', tip: 'Which game pages get the Links box in the right column. Switch single links off in My Links, or per game from the page gear.', opts: PAGES, bind: val<string | number>(P.getLinksScope, (v) => P.setLinksScope(v as P.ScopeOrOff), 'all', refreshCurrentPage) },
		{
			id: 'lkCols',
			t: 'seg',
			label: 'Columns',
			tip: 'How many columns the Links box uses.',
			pick: 'cols',
			opts: [2, 3, 4].map((n) => ({ v: n, l: String(n) })),
			bind: val<string | number>(P.getLinkColumns, (v) => P.setLinkColumns(+v), 3, refreshCurrentPage),
		},
		{ id: 'lkIcons', t: 'sw', label: 'Icons', keywords: 'favicon favicons logo picture of the site program', tip: 'The site’s own small picture before each link, or the icon of the program it starts. Steam asks each site for it.', bind: val(P.getLinkIcons, P.setLinkIcons, false, refreshCurrentPage) },
	],
};

const whenIClick: Card = {
	id: 'click',
	title: 'When I Click',
	rows: [
		{ id: 'clkStore', t: 'seg', label: 'Steam top row buttons', tip: 'What a left click on Store Page, DLC, Community Hub or Guides does. Also DLC and the rest of that row. A right click always opens a menu with every choice.', opts: OPEN, bind: openMethod('native') },
		{ id: 'clkLink', t: 'seg', label: 'Links widget', keywords: 'link buttons click', tip: 'Left click on your own links: SteamDB, PCGamingWiki, Nexus, anything you added. A right click always opens a menu with both choices.', opts: OPEN, bind: openMethod('custom') },
		{ id: 'clkNews', t: 'seg', label: 'Activity and news feed', keywords: 'news posts click', tip: 'What a left click on a post in Activity or the news feed does. A right click always opens a menu with every choice.', opts: OPEN, bind: openMethod('news') },
	],
};

const news: Card = {
	id: 'news',
	title: 'Activity',
	master: { id: 'newsOn', bind: val(P.getNewsEnabled, P.setNewsEnabled, true, refreshSocial) },
	rows: [
		{
			id: 'newsContent',
			t: 'chips',
			inline: true,
			label: 'Activity shows',
			keywords: 'content news updates friends feed official posts patch notes press articles all',
			tip: 'Updates are patch notes, News the developer’s other posts. Press adds articles of other sites, which Steam’s own list does not have.',
			enabled: () => P.getNewsEnabled(),
			chips: ([['friends', 'Friends'], ['updates', 'Updates'], ['news', 'News'], ['press', 'Press']] as const).map(([k, l]) => ({ l, bind: val(() => P.getFeed().includes(k), (on: boolean) => P.setFeed(k, on), P.FEED_DEFAULT.includes(k), refreshSocial) })),
		},
		{ id: 'statusBox', t: 'sw', label: 'Activity messaging box', keywords: 'box to write to friends say something about this game status post', tip: 'Steam’s own box on top of Activity. What you post there is seen by your friends, under the Steam version of the game.', enabled: () => P.getNewsEnabled(), bind: val(P.getStatusBox, P.setStatusBox, true, refreshSocial) },
		{ id: 'newsNew', t: 'seg', label: 'NEW chip', keywords: 'news badge activity', tip: 'Shows on the News or Activity header for posts from the last 14 days that you haven’t seen.', opts: PAGES, bind: val<string | number>(P.getNewsBadgeWho, (v) => P.setNewsBadgeWho(v as P.NewsBadgeWho), 'all', redoNewsChip) },
		{
			id: 'newsChip',
			t: 'seg',
			label: 'Goes away',
			keywords: 'new chip clear',
			child: true,
			enabled: () => P.getNewsBadgeWho() !== 'off',
			opts: [
				{ v: 'viewed', l: 'After Viewing' },
				{ v: 'click', l: 'On Click' },
				{ v: 'time', l: 'After 14 Days' },
			],
			bind: val<string | number>(P.getNewsBadge, (v) => P.setNewsBadge(v as P.NewsBadge), 'viewed', redoNewsChip),
		},
	],
};

const achMain: Card = {
	id: 'ach',
	title: 'Achievements',
	master: { id: 'achOn', bind: val(P.getAchievementsEnabled, P.setAchievementsEnabled, true, refreshAchievementsSection) },
	rows: [
		{
			id: 'achCol',
			t: 'seg',
			label: 'Column',
			tip: 'Puts the section in the right column, like Steam’s own, or in the left one. You can also change it from the page gear.',
			enabled: () => P.getAchievementsEnabled(),
			pick: 'side',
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
				return n ? `${n} folder${n === 1 ? '' : 's'}` : 'Add Folders';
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
	acts: [{ label: 'Show One', icon: 'play', run: () => void showTestAchievementToast() }],
	rows: [
		{ id: 'toast', t: 'sw', label: 'Show unlock toasts', badge: 'Non-Steam', tip: 'A Steam-style “Achievement unlocked” toast when a matched non-Steam game unlocks something. Steam draws its own toast for store games.', bind: val(P.getAchNotifyEnabled, P.setAchNotifyEnabled, true) },
		{
			id: 'fs',
			t: 'seg',
			label: 'When a game is fullscreen',
			tip: 'A toast over a fullscreen game can knock some games out of fullscreen. Wait plays the sound now and shows the toast when you leave.',
			opts: [
				{ v: 'wait', l: 'Wait until I leave' },
				{ v: 'now', l: 'Show Right Away' },
			],
			bind: val<string | number>(P.getToastFsMode, (v) => P.setToastFsMode(v as P.ToastFsMode), 'wait'),
		},
		{ id: 'friendsOnce', t: 'sw', label: 'Limit friend pop-ups', keywords: 'online again repeat spam announce once status notification toast', tip: 'A friend who comes online or starts a game is announced once an hour at most. Some friends go offline and come back every few minutes.', bind: val(P.getFriendsOnce, P.setFriendsOnce, false, () => applyFriendsOnce()) },
		{ id: 'steamFs', t: 'sw', label: 'Steam’s own toasts over fullscreen games', tip: 'Friends, downloads and achievements. Works in borderless fullscreen only, and some games minimise when it happens.', bind: val(P.getFullscreenToastsAll, P.setFullscreenToastsAll, false, applyFullscreenToastsSetting) },
		{
			id: 'otherSnd',
			t: 'sel',
			label: 'Sound of other Steam notifications',
			tip: 'Friend messages, downloads and the like.',
			play: (v) => play(v),
			opts: (_k, cur) => soundOpts([{ v: 'steam', l: 'Steam Default' }, { v: 'same', l: 'Same as achievements' }], cur),
			bind: val<string | number>(P.getNotifScope, (v) => P.setNotifScope(String(v)), 'steam'),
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
			opts: (_k, cur) => soundOpts([{ v: 'native', l: 'Steam Default' }], cur),
			bind: perKind<string | number>((k) => (k === 'ns' ? P.getAchSoundChoice() : P.getNativeAchSound()), (v, k) => (k === 'ns' ? P.setAchSoundChoice(String(v)) : P.setNativeAchSound(String(v))), 'native', 'native'),
		},
		{
			id: 'sndRare',
			t: 'sel',
			label: 'Rare unlock',
			tip: 'For achievements under 10 % of players. “Same as above” uses the unlock sound.',
			play,
			opts: (_k, cur) => soundOpts([{ v: 'same', l: 'Same as above' }, { v: 'native', l: 'Steam Default' }], cur),
			bind: perKind<string | number>((k) => P.getTierSound('rare', kindOf(k)), (v, k) => P.setTierSound('rare', String(v), kindOf(k)), 'same', 'same'),
		},
		{
			id: 'sndUltra',
			t: 'sel',
			label: 'Ultra rare unlock',
			tip: 'For the rarest unlocks, under 2 % of players.',
			play,
			opts: (_k, cur) => soundOpts([{ v: 'same', l: 'Same as above' }, { v: 'native', l: 'Steam Default' }], cur),
			bind: perKind<string | number>((k) => P.getTierSound('ultra', kindOf(k)), (v, k) => P.setTierSound('ultra', String(v), kindOf(k)), 'same', 'same'),
		},
		{
			id: 'sndScan',
			t: 'btns',
			label: 'Your own sounds',
			tip: 'Drop sound files into the sounds folder, then press Scan. They show up in the lists above.',
			sub: () => (dyn.sounds.length ? `${dyn.sounds.length} found` : 'None yet'),
			acts: [
				{ label: 'Look Again', icon: 'refresh', run: async () => (await loadDynamic(), `${dyn.sounds.length} sound${dyn.sounds.length === 1 ? '' : 's'} found`) },
				{ label: 'Open Folder', icon: 'folder', run: () => void openSoundsFolder() },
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
		{ id: 'emuWidget', t: 'sw', label: 'Steam emulator box', tip: 'When off, the widget only opens from the page settings. Each game can override this.', bind: val(P.getEmuShowDefault, P.setEmuShowDefault, false) },
	],
};

const emuCopies: Card = {
	id: 'emubk',
	title: 'Steam Emulator File Copies',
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
	title: 'Stats List Key',
	rows: [
		{
			id: 'keySteam',
			t: 'inp',
			label: 'Steam Web API key',
			tip: 'Optional. The plugin uses it for one thing, reading a game’s stats list, which counter achievements need. Get one free at steamcommunity.com/dev/apikey with any domain name. It stays on this PC and only goes to Steam.',
			wide: true,
			pw: true,
			ph: 'Paste your key',
			bind: val(getSteamKey, setSteamKey, ''),
			acts: [{ label: 'Get a key', icon: 'external', run: () => openInBrowser({}, KEY_PAGES.steam) }, { label: 'Test it', icon: 'check', run: async () => (await testSteamKey(getSteamKey(), '')) as any }],
		},
	],
};

const retro: Card = {
	id: 'retro',
	title: 'Console Games',
	rows: [
		{ id: 'retroUser', t: 'inp', label: 'User name', keywords: 'retroachievements retro console', tip: 'For old console games played in an emulator. RetroAchievements is a free site that adds achievements to them. Your emulator signs in there and unlocks them; this only shows them in Steam. Games added under Console games find theirs by themselves. For others, open Page Settings on a game, press “Console Game?” and say which one it is.', ph: 'Your name there', bind: val(getRetroUser, setRetroUser, '') },
		{ id: 'keyRetro', t: 'inp', label: 'Key', keywords: 'retroachievements retro console api key', tip: 'Free, on your settings page there, under Keys (Web API key). It can only read. It stays on this PC, goes only to RetroAchievements, and is left out of automatic backups.', pw: true, ph: 'Paste your key', bind: val(getRetroKey, setRetroKey, ''), acts: [{ label: 'Get a key', icon: 'external', run: () => openInBrowser({}, RETRO_KEY_PAGE) }, { label: 'Test it', icon: 'check', run: async () => (await testRetro()) as any }] },
	],
};

const libList: Card = {
	id: 'liblist',
	title: 'Library List',
	rows: [
		{ id: 'missing', t: 'sw', label: 'Treat missing non-Steam games as uninstalled', tip: 'Dims games whose exe is gone, hides them from the “Installed” filter and marks their page “Not Installed”. Checked at Steam start and when a page opens.', bind: val(P.getDimMissing, P.setDimMissing, true, apply(applyInstallDimming, updatePageFlags)), acts: [{ label: 'Check Now', icon: 'refresh', run: async () => (await refreshInstallStatus(), 'Checked') }] },
		{ id: 'icons', t: 'sw', label: 'Keep icons of uninstalled games', tip: 'Keeps a non-Steam game’s list icon after its exe is gone, instead of Steam’s grey square.', sub: () => `${getCachedIconCount()} kept`, bind: val(P.getKeepIcons, P.setKeepIcons, true, applyInstallDimming), acts: [{ label: 'Look again now', icon: 'refresh', run: async () => (await captureIconsNow(), 'Icons captured') }] },
		{ id: 'storeLookup', t: 'sw', label: 'Look up games by store id and name', badge: 'Non-Steam', tip: 'For a GOG or Epic Games Store copy, its store id is sent to GOG’s games database. A game that still has no Steam match is looked up by name on PCGamingWiki. Each game is asked once and the answer is kept. This finds the exact Steam match, and the description, developer and cover of games not on Steam. Off: only answers already kept are used.', bind: val(P.getStoreLookup, P.setStoreLookup, true, refreshCurrentPage), keywords: 'gog epic store id online lookup match' },
		{ id: 'tags', t: 'sw', label: 'Steam tags & features for matched games', tip: 'Gives matched games their Steam tags and features, such as single-player or co-op, so Steam’s filters and collections include them.', bind: val(P.getStoreMetaEnabled, P.setStoreMetaEnabled, true, () => void syncStoreMeta()) },
		{ id: 'sortNew', t: 'sw', label: 'Renamed games sort by their new name', tip: 'With this on, the library list is ordered by the names you gave in a game’s page settings.', sub: () => (renamedCount() ? `${renamedCount()} renamed` : ''), bind: val(getSortFollows, setSortFollows, true, undefined, true) },
	],
};

const artwork: Card = {
	id: 'artwork',
	title: 'Artwork',
	rows: [
		{ id: 'slimArt', t: 'sw', label: 'Compress large images', tip: 'Pictures over 8 MB (big animated heroes) are saved as a lighter WebP that looks the same, so game pages open fast. The artwork panel can also do this for pictures you already have.', bind: val(P.getSlimArt, P.setSlimArt, true) },
		{ id: 'artMatch', t: 'sw', label: 'Get artwork automatically', tip: 'As soon as a non-Steam game gets its Steam match, its artwork is set. Games matched before stay as they are: pick them under Your games and choose Get artwork.', bind: val(P.getArtOnMatch, P.setArtOnMatch, false) },
		{ id: 'artSgdb', t: 'seg', label: 'Preferred source', tip: 'Which one is asked first. From SteamGridDB: the best rated picture, in the styles and sizes you chose in the artwork window, never animated or adult.', opts: [{ v: 'steam', l: 'Steam' }, { v: 'sgdb', l: 'SteamGridDB' }], bind: val<string | number>(() => (P.artPreferSgdb.get() ? 'sgdb' : 'steam'), (v) => P.artPreferSgdb.set(v === 'sgdb'), 'steam'), keywords: 'sgdb take artwork from steam official prefer' },
		{ id: 'artFill', t: 'sw', label: 'Fall back to the other source', tip: 'A place the preferred source has nothing for, often the logo or the hero, gets a picture from the other one.', bind: val(() => !P.artNoFallback.get(), (v) => P.artNoFallback.set(!v), true), keywords: 'fallback fill gaps only steam steamgriddb' },
		{ id: 'artRepOff', t: 'sw', label: 'Official artwork', tip: 'Pictures from Steam that were set earlier give way to the source chosen above.', bind: val(P.artReplaceOfficial.get, P.artReplaceOfficial.set, false), keywords: 'replace overwrite batch' },
		{ id: 'artRepCus', t: 'sw', label: 'Custom artwork', tip: 'Also replaces pictures you set yourself. Each one is copied to the plugin’s art_originals folder first. A locked icon always stays.', bind: val(P.artReplaceCustom.get, P.artReplaceCustom.set, false), keywords: 'replace overwrite batch own' },
		{ id: 'artRepSty', t: 'sw', label: 'Stylized covers', tip: 'Also replaces covers made with the Stylizer. Each one is copied to the plugin’s art_originals folder first.', bind: val(P.artReplaceStylized.get, P.artReplaceStylized.set, false), keywords: 'replace overwrite batch vhs stylizer' },
		{ id: 'keepArt', t: 'sw', label: 'Update official artwork', tip: 'When a page opens, swaps in Steam’s newer official pictures. Your own artwork is never touched.', bind: val(P.getArtAutoUpdate, P.setArtAutoUpdate, false) },
		{
			id: 'keySgdb',
			t: 'inp',
			label: 'SteamGridDB key',
			tip: 'Optional: the artwork browser works without one. A key lifts SteamGridDB\'s rate limit. Get one free from your SteamGridDB account, under Preferences › API. It stays on this PC.',
			pw: true,
			ph: 'Paste your key',
			bind: val(getSgdbKey, setSgdbKey, ''),
			acts: [{ label: 'Get a key', icon: 'external', run: () => openInBrowser({}, KEY_PAGES.sgdb) }, { label: 'Test it', icon: 'check', run: async () => (await testSgdbKey(getSgdbKey())) as any }],
		},
	],
};

const menus: Card = {
	id: 'menus',
	title: 'Menus',
	rows: [
		{ id: 'mStore', t: 'sw', label: 'Plugins & Themes and Free Games in the Store menu', tip: 'Two extra entries in the Store tab’s drop-down. The first opens a window with every plugin and theme on steambrew.app: look, install, update and remove without leaving Steam. Pages of steambrew.app in the Store tab get an Install button too.', bind: val(P.getStoreMenuLinks, P.setStoreMenuLinks, true, applyMenuItems) },
		{ id: 'mShops', t: 'sw', label: 'Epic Games, GOG, itch.io and Xbox in the Store menu', tip: 'Opens each store inside Steam. Epic Games and GOG open signed in when you are signed in under Accounts. A game’s page gets an “Add To Steam” button at the top.', bind: val(P.getStorefrontMenu, P.setStorefrontMenu, true, applyMenuItems) },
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
		},
		{ id: 'saveMenu', t: 'sw', label: 'Saves in the game menu', tip: 'In Steam’s game menu: “Open folder > Saves” and, under Manage, “Saves” with the earlier copies.', bind: val(P.getSaveMenuEnabled, P.setSaveMenuEnabled, true), applies: featureScope('savemenu') },
	],
};

const launchFor = ownScope(P.getLaunchGlobalScope, P.setLaunchGlobalScope);
const launch: Card = {
	id: 'launch',
	title: 'Launch Options For Every Game',
	rows: [
		{ id: 'loOpts', t: 'inp', label: 'Options added to every game', tip: 'Added while a game launches, removed afterwards. A game can opt out in its page settings.', ph: 'e.g. -windowed -novid', wide: true, bind: val(P.getLaunchGlobal, P.setLaunchGlobal, '') },
		{ id: 'loChips', t: 'custom', label: 'Common options', tip: 'Click a flag to add or remove it. Pick an engine to see its flags. “Common” works for most games, and a game page offers the right set for its engine by itself.', render: C.FlagEngine, keywords: 'quick flags unity unreal source godot electron flags' },
		{ id: 'loWhich', t: 'seg', label: 'For which games', opts: PAGES.slice(1).map((o) => (o.v === 'nonsteam' ? { ...o, v: 'ns' } : o)), bind: val<string | number>(launchFor.get, (v) => launchFor.set(v as ScopeSel), 'all') },
		{ id: 'loAccept', t: 'sw', label: 'Accept the custom arguments question', tip: 'Presses “Continue” when Steam asks about launching with custom arguments.', bind: val(P.getAutoAcceptArgs, P.setAutoAcceptArgs, false) },
	],
};

const freeGames: Card = {
	id: 'free',
	title: 'Free Games',
	master: { id: 'freeOn', bind: val(P.getFreeGames, P.setFreeGames, false, () => P.getFreeGames() && void startTelling()) },
	rows: [
		{
			id: 'freeSnd',
			t: 'sel',
			label: 'Notification sound',
			tip: 'What plays with the notification.',
			enabled: () => P.getFreeGames(),
			play,
			opts: (_k, cur) => soundOpts([{ v: 'native', l: 'Steam Default' }, { v: 'same', l: 'Same as achievements' }], cur),
			bind: val<string | number>(P.getFreeSound, (v) => P.setFreeSound(String(v)), 'native'),
		},
	],
};

const browser: Card = {
	id: 'browser',
	title: 'Store & Community Browser',
	rows: [
		{ id: 'bhOn', t: 'sw', label: 'Browser history', tip: 'Right-click the address at the top of a page to see the last 20 pages, whichever store they are from. Ctrl+Shift+H shows them too.', keywords: 'browser history', bind: val(P.getBrowserHistory, P.setBrowserHistory, true) },
		{ id: 'bhClear', t: 'btns', label: 'Forget these pages', keywords: 'clear delete browser history', child: true, enabled: () => P.getBrowserHistory(), acts: [{ label: 'Forget', icon: 'trash', run: () => (clearBrowserHistory(), 'History cleared'), confirm: { title: 'Clear The Browser History?', text: 'Forgets the last 20 store and community pages the list remembers.', ok: 'Clear' } }] },
		{
			id: 'bhClick',
			t: 'seg',
			label: 'Left click on the address',
			tip: 'What a left click does on a Store or Community page. The right click does the other one. In the Epic, GOG, itch.io and Xbox windows a left click edits the address, and a right click shows the history. A right click on a page in the history copies its address.',
			child: true,
			enabled: () => P.getBrowserHistory(),
			opts: [
				{ v: 'copy', l: 'Copy Link' },
				{ v: 'menu', l: 'Show History' },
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
		{
			id: 'devDl',
			t: 'btns',
			label: 'Every download',
			keywords: 'pause resume all downloads',
			acts: [
				{ label: 'Pause All', run: () => void pauseAllDownloads() },
				{ label: 'Resume All', run: () => void resumeAllDownloads() },
			],
		},
		{ id: 'valve', t: 'sw', label: 'Valve internal menu', tip: 'Shows Steam’s hidden developer menu. Turning it off needs “Reload UI”.', bind: val(P.getValveInternal, P.setValveInternal, false, () => setValveFlags(P.getValveInternal())) },
	],
};

const takeOut: Row = {
	id: 'takeout',
	t: 'btns',
	label: 'Remove the games it added',
	keywords: 'uninstall plugin clean up everything shortcuts collections',
	tip: 'For when you remove the plugin: every game it added leaves your Steam library, with its artwork and collection. The games on your disk, their saves and your own shortcuts stay.',
	enabled: () => addedGames().length > 0,
	acts: [
		{
			label: 'Remove…',
			danger: true,
			get confirm() {
				const n = addedGames().length;
				return { title: `Remove ${n} ${n === 1 ? 'Game' : 'Games'} From Steam?`, text: 'They leave your Steam library, with their artwork and collections. The games on your disk, their saves and your own shortcuts stay.', ok: `Remove ${n}`, danger: true };
			},
			run: removeAdded,
		},
	],
};

const about: Card = {
	id: 'about',
	title: 'About',
	rows: [
		{ id: 'ver', t: 'info', label: 'Steam Nativefier', sub: () => `Version ${P.PLUGIN_VERSION}${cachedRelease() ? ' · emulator ' + (cachedRelease() as any).tag : ''}` },
		{ id: 'backdrop', t: 'sw', label: 'Blurred artwork', keywords: 'background blur hero wash', tip: 'The colours of the artwork behind the sidebar and the top bar of this window.', bind: val(P.getBackdrop, P.setBackdrop, true) },
		{ id: 'pagemove', t: 'seg', label: 'Page moves', keywords: 'transition animation deal slide cube effect', tip: 'How one page of this window turns into the next.', opts: MOVES, bind: val<string | number>(P.getPageMove, (v) => P.setPageMove(v as P.PageMove), 'deal') },
		{ id: 'movepace', t: 'seg', label: 'Speed of page moves', keywords: 'transition animation slow fast', tip: 'How fast the pages of this window move.', opts: PACES, bind: val<string | number>(P.getMovePace, (v) => P.setMovePace(v as P.MovePace), 'normal') },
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
					confirm: { title: 'Reset Display Preferences?', text: 'Forgets how this window looks and the settings you changed. Matches, links, saved icons, fold memory and the emulator profile stay. API keys and backup folders are cleared.', ok: 'Reset', danger: true },
					run: () => (P.resetPrefs(), void applyOverlays(), refreshCurrentPage(), 'Preferences reset'),
				},
			],
		},

	],
};

// ---- pages ----------------------------------------------------------------------------------------------------------------------------

const importAccounts: Card = {
	id: 'accounts',
	title: 'Store Accounts',
	custom: () => <StoreAccountCards />,
	keywords: 'sign in log in login account epic gog itch itch.io xbox store token sign out',
};
const importList: Card = { id: 'importlist', title: 'Add Games', headless: true, fill: true, custom: AddGames, keywords: 'emulator rom iso retro console games playstation gamecube nintendo 3ds add games import gog epic itch xbox other stores library install not installed hidden' };
const overlayOn = (get: () => boolean, set: (on: boolean) => void) => val(get, (on: boolean) => { set(on); void applyOverlays(); }, true);
const xboxCard: Card = {
	id: 'xboxgames',
	title: 'Steam Overlay',
	keywords: 'overlay shift tab in-game',
	rows: [
		{ id: 'stOvl', t: 'sw', label: 'Steam overlay', bind: overlayOn(P.getOverlayAll, P.setOverlayAll) },
		...([['epic', 'Epic Games'], ['gog', 'GOG'], ['itch', 'itch.io'], ['xbox', 'Xbox']] as const).map(([s, label]): Row => ({ id: 'stOvl-' + s, t: 'sw', label, keywords: 'steam overlay shift tab ' + s + (s === 'xbox' ? ' microsoft store game pass' : ''), enabled: P.getOverlayAll, bind: overlayOn(() => P.getOverlayStore(s), (on) => P.setOverlayStore(s, on)) })),
	],
};
const careRules: Card = {
	id: 'carerules',
	title: 'Updates',
	headless: true,
	rows: [
		{ id: 'updLook', t: 'sw', label: 'Check for updates', d: 'When Steam starts, and every six hours.', tip: 'Asks Epic, GOG, itch.io and the Microsoft Store about the games this plugin installed. Nothing is downloaded by it.', bind: val(P.getUpdatesLook, P.setUpdatesLook, true) },
		{ id: 'updAuto', t: 'sw', label: 'Update by itself', d: 'Off: you press Update. On: when no game is running.', tip: 'Files you changed are copied first. GOG games always wait for you, because Windows asks for permission.', bind: val(P.getUpdatesAuto, P.setUpdatesAuto, false) },
	],
};
const importOpts: Card = {
	id: 'importopts',
	title: 'When Games Are Added',
	rows: [
		{ id: 'importCol', t: 'sw', label: 'Put added games in a collection per store', tip: 'Games added from GOG go into a “GOG” collection, from Epic into “Epic Games”. The collection is made when it is missing.', bind: val(P.getImportCollections, P.setImportCollections, true) },
		{ id: 'importExtras', t: 'sw', label: 'List demos, playtests and tools', keywords: 'soundtrack beta trial leave out', bind: val(() => !P.getImportWithout().length, (v: boolean) => P.setImportWithout(v ? [] : ['demo', 'test', 'tool']), true) },
		{ id: 'gogDirect', t: 'sw', label: 'Start GOG games without GOG Galaxy', tip: 'Off: a game installed with GOG Galaxy starts through it. On: it starts right away, like the ones installed from here. Achievements then only count in games that work with the Comet module.', bind: val(P.getGogDirect, P.setGogDirect, false) },
	],
};


// ---- the v6 places: areas > tabs > groups -------------------------------------------------------------------------------------------------
/*
 * Where a setting goes. Run diagnostics (ui.places) checks 3, 4 and 6.
 *  1. A page of the sidebar is one thing the user has (a game's page, their games, a store, an emulator), never how we built it.
 *  2. A setting lives where its effect is seen: a switch for a widget is under Widgets, whoever made the widget.
 *  3. A name means one thing. No tab is called like another page, and nothing is on two pages (a link is fine).
 *  4. A tab is a list, a tool with pictures, or at least four settings. Fewer: they join the page they belong to.
 *  5. First what one sets up once (sign in, your profile), then the lists, then the rest.
 *  6. At most six tabs, each of at most three short words.
 *  7. An address that moved stays in AREA_ALIAS: links, notes and notifications keep working.
 */

/** Every row above, by id: the pages below pick rows out of their old cards and put them in their new place. */
const ROWS = new Map<string, Row>();
for (const c of [headerLogo, widgets, playTime, linksBox, whenIClick, news, achMain, achNotify, achSounds, emuAuto, emuCopies, statsKey, retro, libList, artwork, menus, launch, freeGames, browser, advanced, about, importOpts, xboxCard, careRules])
	for (const r of c.rows ?? []) ROWS.set(r.id, r);

/** The concept's own words for a row: its label where it is shorter in its new group, and the one visible line under it. */
const CX: Record<string, [string | null, string | null]> = {
	retroUser: ['RetroAchievements user name', 'On retroachievements.org, for old console games.'],
	keyRetro: ['RetroAchievements key', 'Free, in your settings there.'],

	achAutoLists: [null, 'Once a game’s Steam page is certain.'],
	achDirs: [null, 'More places to look, for every game.'],
	keySteam: [null, 'Optional, for achievements that count something.'],
	toast: ['Achievement unlocked', 'Steam shows its own for Steam games.'],
	fs: ['While a game is fullscreen', 'Each game can have its own choice, in its page menu.'],
	steamFs: ['Steam’s own pop-ups over games', 'Borderless only. Some games minimise.'],
	snd: ['Unlock', null],
	sndRare: [null, 'Under 10 % of players.'],
	sndUltra: [null, 'Under 2 % of players.'],
	freeSnd: ['Free game', null],
	otherSnd: ['Steam’s other pop-ups', 'Friends, downloads.'],
	sndScan: [null, null],
	missing: ['Show missing games as uninstalled', null],
	icons: [null, null],
	sortNew: ['Sort renamed games by their new name', null],
	storeLookup: [null, 'GOG’s database and PCGamingWiki, once per game.'],
	tags: ['Steam tags and features', null],
	keySgdb: ['SteamGridDB key', 'Optional. Lifts the rate limit.'],
	importCol: ['A collection per store', null],
	gogDirect: [null, 'Achievements may not count then.'],
	freeOn: ['Tell me about free games', null],
	emuApply: ['Apply the profile by itself', 'When a game’s page opens. Files are backed up first.'],
	emuAuto: [null, 'Save path, achievements, stats, old unlocks.'],
	emuSnap: ['Keep a copy for each game', 'Restores them when a game update removes them.'],
	mStore: ['Plugins & Themes and Free Games', null],
	mShops: ['Epic Games, GOG, itch.io and Xbox', null],
	mRandom: ['Random game', null],
	mFrom: ['Pick it from', null],
	saveMenu: ['Saves in the game menu', null],
	mNativefier: ['Steam Nativefier', null],
	mRestart: ['Restart and Reload', null],
	devRestart: [null, 'Developer tools on F12.'],
	mDl: [null, 'Every download at once.'],
	bhOn: ['Remember pages', 'Steam’s Store and Community, and the Epic, GOG, itch.io and Xbox windows.'],
	bhKeep: [null, 'The 20 newest pages.'],
	valve: [null, 'Steam’s hidden developer menu. Turning it off needs Reload UI.'],
	spotlight: [null, 'A soft light that follows the pointer.'],
};
for (const [id, [l, d]] of Object.entries(CX)) {
	const r = ROWS.get(id);
	if (!r) continue;
	if (l) r.label = l;
	if (d) r.d = d;
}
// two small wording changes of the concept, and rows that a "Reset all" must never touch
(achNotify.rows!.find((r) => r.id === 'fs') as any).opts = [
	{ v: 'wait', l: 'Wait' },
	{ v: 'now', l: 'Show' },
];
for (const id of ['keySteam', 'keySgdb', 'emuDir']) ROWS.get(id)!.keep = true;
(ROWS.get('lkCols') as any).pick = 'cols';
(ROWS.get('achCol') as any).pick = 'side';
(achNotify.rows!.find((r) => r.id === 'toast') as any).acts = achNotify.acts;

const row = (id: string, extra?: Partial<Row>): Row => {
	const r = ROWS.get(id);
	if (!r) throw new Error('settings schema: no row ' + id);
	return extra ? ({ ...r, ...extra } as Row) : r;
};
/** A card's master switch becomes the first row of its group, its other rows the children. */
const masterRow = (c: Card, label: string, d?: string): Row => ({ id: c.master!.id, t: 'sw', label, d, tip: c.master!.tip, bind: c.master!.bind } as Row);
/** What "Replace existing artwork" says while it is folded. */
const Replaces = () => {
	usePrefTick();
	const now = [P.artReplaceOfficial.get() && 'Official', P.artReplaceCustom.get() && 'Custom', P.artReplaceStylized.get() && 'Stylized'].filter(Boolean);
	return <span className="gwo-into">{now.length === 3 ? 'Everything' : now.join(', ') || 'Nothing'}</span>;
};
const link = (id: string, label: string, d: string, go: string): Row => ({ id, t: 'go', label, d, go });

const newsOnRow = masterRow(news, 'Show news on game pages');
const achOnRow = masterRow(achMain, 'Show achievements', 'On games with a Steam page.');
const freeOnRow = masterRow(freeGames, 'Tell me about free games');
const kid = (id: string): Row => ({ ...row(id), child: true }) as Row;
const swBind = (id: string) => (ROWS.get(id) as Extract<Row, { t: 'sw' }>).bind;
/** Every key stands with the accounts: one place for all that is private. */
const keyAccounts: Card = { id: 'keys', title: 'Keys', headless: true, full: true, custom: () => <KeyAccountCards />, rows: [ROWS.get('retroUser')!, ROWS.get('keyRetro')!, ROWS.get('keySgdb')!, ROWS.get('keySteam')!] };
setRowReader((id, kind = 'ns') => {
	const r = (ROWS.get(id) ?? [newsOnRow, achOnRow, freeOnRow, ...pageRows()].find((x) => x.id === id)) as any;
	try {
		return r && (oneChoice(r) as any).bind?.get(kind);
	} catch {
		return undefined;
	}
});

const emuCount = () => (lastScan() > 0 ? getRows().filter((r) => r.installs.length).length : undefined);

/** Logo sizing is one saved size per kind of game (0 = off). The window shows it as on or off, a size, and which games. */
type Who = 'steam' | 'nonsteam' | 'all';
let lastSize = 1.5;
let lastWho: Who = 'all';
const sizeNow = (): number => P.getLogoDefault('nonsteam') || P.getLogoDefault('steam') || lastSize;
const whoNow = (): Who => {
	const st = !!P.getLogoDefault('steam');
	const ns = !!P.getLogoDefault('nonsteam');
	return st && ns ? 'all' : st ? 'steam' : ns ? 'nonsteam' : lastWho;
};
const sizingOn = (): boolean => !!(P.getLogoDefault('steam') || P.getLogoDefault('nonsteam'));
const setSizing = (on: boolean, size = sizeNow(), who = whoNow()): void => {
	[lastSize, lastWho] = [size, who];
	P.setLogoDefault('steam', on && who !== 'nonsteam' ? size : 0);
	P.setLogoDefault('nonsteam', on && who !== 'steam' ? size : 0);
};
const SIZES = P.LOGO_FACTORS.filter((f) => f > 0);
const logoSizing: Row = { id: 'logoSizeOn', t: 'sw', label: 'Logo sizing', keywords: 'custom logo size', tip: 'Makes custom logos (SteamGridDB or your own file) larger on pages without a logo position of their own.', bind: val(sizingOn, (v) => setSizing(v), false, updatePageFlags) };
const logoSizingUnder: Row[] = [
	{ id: 'logoAmount', t: 'rng', label: 'Increase size', child: true, enabled: sizingOn, min: SIZES[0], max: SIZES[SIZES.length - 1], step: 0.25, fmt: (v) => `${v}×`, bind: val(sizeNow, (v) => setSizing(true, v), 1.5, updatePageFlags) },
	{
		id: 'logoWho',
		t: 'seg',
		label: 'Affected games',
		child: true,
		enabled: sizingOn,
		opts: [{ v: 'steam', l: 'Steam' }, { v: 'nonsteam', l: 'Non-Steam' }, { v: 'all', l: 'All' }],
		bind: val<string | number>(whoNow, (v) => setSizing(true, sizeNow(), v as Who), 'all', updatePageFlags),
	},
];

const nsOn = (): boolean => P.getNonSteamWidgets();
const nsWidgets: Row = { id: 'nsWidgets', t: 'sw', label: 'Non-Steam widgets', tip: 'Off: no widgets on non-Steam game pages.', bind: val(P.getNonSteamWidgets, P.setNonSteamWidgets, true, () => { updatePageFlags(); refreshCurrentPage(); }) };
/** `hideNotice` the other way round: on shows Steam's notice. */
const showNotice: Row = { id: 'showNotice', t: 'sw', label: 'Non-Steam game notice', child: true, keywords: 'hide details unavailable box', tip: 'Steam’s “details unavailable” box on non-Steam pages. Off: this plugin’s own sections take its place.', bind: val(() => !P.getHideNativeNotice(), (v) => swBind('hideNotice').set(!v, 'ns'), false) };

const handling = (): boolean => P.getLinkHandling() !== 'off';
const linkHandling: Row = { id: 'linkHandling', t: 'seg', label: 'Link handling', keywords: 'global defaults left click open browser', tip: 'Where a left click opens a link, and on which pages. A right click always opens a menu with every choice.', opts: PAGES, bind: val<string | number>(P.getLinkHandling, (v) => P.setLinkHandling(v as P.ScopeOrOff), 'all') };
const activity: Row = { ...newsOnRow, label: 'Activity & News', keywords: 'show news on game pages updates', child: true, enabled: nsOn };
const barOn = (): boolean => P.getPlaybarFeatures() !== 'off';
const playbarOn: Row = { id: 'playbarOn', t: 'seg', label: 'Play Bar', tip: 'Which game pages get this plugin’s additions to the bar beside the Play button.', opts: PAGES, bind: val<string | number>(P.getPlaybarFeatures, (v) => P.setPlaybarFeatures(v as P.ScopeOrOff), 'all', () => { applyPlaybarLayout(); applyTidyButtons(); }) };
/** The play bar's own list of items, under a line of its own that picks Steam or non-Steam games. */
const barItems: Row = { id: 'pbItems', t: 'custom', render: PlaybarScope, label: 'Items', enabled: barOn, keywords: 'play bar items order cloud last played play time achievements version size players', tip: 'Which stats stand beside the Play button. Press one to show or hide it, drag it to move it.' };
const achRow: Row = { ...achOnRow, d: undefined, label: 'Achievements', keywords: 'show achievements on the page', tip: 'The Achievements section on non-Steam games with a Steam page.', child: true, enabled: nsOn };

/** A setting as a chip: a short title, its explanation under the mouse. */
const chip = (r: Row, label: string): Row & { t: 'sw' } => ({ ...r, label, keywords: `${r.label} ${r.keywords ?? ''}`, enabled: nsOn, child: undefined }) as Row & { t: 'sw' };
/** The same setting with a name that fits its line; the old name stays findable. */
const as = (r: Row, label: string, more?: Partial<Row>): Row => ({ ...r, label, keywords: `${r.label} ${r.keywords ?? ''}`, ...more }) as Row;

/** The rows made here rather than in the cards: the page picture reads them too. */
function pageRows(): Row[] {
	return [logoSizing, ...logoSizingUnder, nsWidgets, showNotice, linkHandling, playbarOn];
}

function BarChips() {
	useUi();
	return <PlaybarChips off={!barOn()} flash={useNav().flash} />;
}

/** Everything that can stand on a non-Steam page: one place for all of it. */
const PAGE_WIDGETS = () => [chip(activity, 'Activity'), chip(row('friendsBox'), 'Friends'), chip(achRow, 'Achievements'), chip(row('community'), 'Community'), chip(row('nativeInfo'), 'Game Info'), chip(row('nativeSummary'), 'Last Session'), chip(row('featBox'), 'Featured'), chip(row('workshopBox'), 'Workshop'), chip(row('dlcBox'), 'DLC'), chip(row('cardsBox'), 'Trading Cards'), chip(row('reviewBox'), 'My Review'), chip(row('emuWidget'), 'Emulator'), chip(showNotice, 'Steam’s Notice')];
const tally = (of: Array<Row & { t: 'sw' }>): string => `${of.filter((c) => c.bind.get('ns')).length} of ${of.length}`;

/** On a title: what stands here is the default, each game can have its own. */
const PER_GAME = 'Can be changed per game, in its settings menu.';

export const AREAS: Area[] = [
	{ id: 'home', title: 'Overview', icon: 'home', tabs: [{ id: 'home', title: 'Overview', cards: [C.tilesCard, { ...C.modulesCard, headless: true }] }] },
	{
		id: 'layout',
		title: 'Game Page',
		icon: 'page',
		group: 'Steam',
		tabs: [
			{ id: 'game', title: 'Layout', aside: GameAside, cards: [
				lineCard('hdr', 'Header & Logo', [
					{ r: row('tall'), under: [row('hdrH'), as(row('logoGrow'), 'Logo grows with it')] },
					{ r: logoSizing, under: logoSizingUnder },
					{ r: as(row('logoOurs'), 'Move logos freely') },
				]),
				lineCard('pbar', 'Play Bar', [
					{ r: barItems, tuck: true, tally: playbarTally, panel: () => <BarChips />, holds: (id) => id.startsWith('pb-') },
					{ r: row('tidy', { enabled: barOn }) },
				], playbarOn),
				lineCard('wid', 'Widgets', [
					{
						r: nsWidgets,
						tuck: true,
						tally: () => tally(PAGE_WIDGETS()),
						chips: PAGE_WIDGETS(),
						under: [
							kid('newsContent'),
							kid('ownUnlocks'),
							kid('statusBox'),
							kid('friendsFrom'),
							as(kid('achCol'), 'Achievements stand'),
						],
					},
					{ r: row('newsNew'), under: [kid('newsChip')] },
					{ r: as(row('lkShow'), 'Links box'), under: [kid('lkCols'), kid('lkIcons'), { ...link('addLinks', 'Your own links', '', 'layout.links'), child: true, goLabel: 'Edit Links' } as Row] },
					{
						r: as(linkHandling, 'Left click on links'),
						under: ([['clkLink', 'Links box'], ['clkStore', 'Store Page, Hub, Guides'], ['clkNews', 'News']] as const).map(([id, name]) => as(kid(id), name, { enabled: handling })),
					},
					{ r: row('fold'), under: [kid('foldAnim'), as(kid('foldMem'), 'Remember what is folded')] },
					{ r: row('aboutOpen') },
				]),
			] },
			{ id: 'links', title: 'Links', cards: [{ ...C.myLinksCard, headless: true, lines: true }], aside: GameAside },
		],
	},
	{
		id: 'menus',
		title: 'Menus',
		icon: 'steam',
		group: 'Steam',
		tabs: [
			{
				id: 'menus',
				title: 'Menus',
				aside: MenusAside,
				cards: [
					lineCard('menus', 'Menus', [
						// in the order of the picture: Steam, Store, Library, a game
						{ r: row('mNativefier') },
						{ r: row('mRestart') },
						{ r: row('mShops') },
						{ r: row('mStore') },
						{ r: row('mRandom'), under: [kid('mFrom')] },
						{ r: row('mDl') },
						{ r: row('saveMenu') },
					]),
					lineCard('browser', 'Browser', [{ r: row('bhOn'), under: [kid('bhClick'), kid('bhKeep'), kid('bhClear')] }]),
				],
			},
		],
	},
	{
		id: 'notif',
		title: 'Notifications',
		icon: 'bell',
		group: 'Steam',
		tabs: [
			{
				id: 'all',
				title: 'Notifications',
				aside: NotifAside,
				cards: [
					lineCard('tAch', 'Pop-Ups Global Default', [
						{ r: as(row('toast'), 'Achievement unlocked'), under: [as(kid('fs'), 'Achievement toasts when fullscreen')] },
						{ r: row('steamFs') },
						{ r: row('friendsOnce') },
					], undefined, { tip: PER_GAME }),
					lineCard('sAch', 'Achievement Sounds', [{ r: as(row('snd'), 'Any unlock') }, { r: row('sndRare') }, { r: row('sndUltra') }], undefined, { scope: 3, scopeDef: 'ns' }),
					lineCard('sElse', 'Other Sounds', [{ r: row('freeSnd') }, { r: row('otherSnd') }, { r: row('vol') }, { r: row('sndScan') }]),
				],
			},
		],
	},
	{
		id: 'launch',
		title: 'Game Options',
		icon: 'play',
		group: 'Steam',
		tabs: [
			{
				id: 'launch',
				title: 'Game Options',
				aside: OptionsAside,
				cards: [
					lineCard('launch', 'Global Launch Options', [
						{ r: row('loOpts') },
						{ r: row('loChips'), tuck: true, tally: C.flagTally, panel: () => <C.FlagChips /> },
						{ r: as(row('loWhich'), 'Affected games') },
						{ r: as(row('loAccept'), 'Automatically accept launch arguments') },
					], undefined, { tip: PER_GAME }),
					lineCard('pt', 'Play Time', [{ r: row('ptTrack'), under: [kid('ptImp')] }]),
					lineCard('startstores', 'Games From Stores', [{ r: row('gogDirect') }, { r: row('stOvl'), tight: true, under: P.OVERLAY_STORES.map((s) => kid('stOvl-' + s)) }]),
					lineCard('lbl', 'Steam’s Library List', [{ r: row('missing') }, { r: row('sortNew') }]),
					lineCard('lbl2', 'Details From Online', [{ r: row('storeLookup') }, { r: row('tags') }]),
				],
			},
		],
	},
	{
		id: 'stores',
		group: 'Library',
		title: 'Stores',
		icon: 'bag',
		tabs: [
			{ id: 'acc', title: 'Accounts', cols: 2, cards: [{ ...importAccounts, headless: true, full: true }, keyAccounts] },
			{ id: 'free', title: 'Free Games', cards: [
				{ id: 'freelist', title: 'Free Games', headless: true, fill: true, custom: FreeGames, rows: [as(freeOnRow, 'Notify me about new free games', { keywords: 'tell me look for free games notification toast popup' })], keywords: 'free games claim giveaway steam epic gog itch' },
			] },
		],
	},
	{
		id: 'inst',
		title: 'Installs & Updates',
		icon: 'drive',
		tabs: [
			{ id: 'inst', title: 'Installs & Updates', aside: InstallsAside, subs: { updates: UpdatesPage }, cards: [
				lineCard('places', 'Locations', [
					{ r: { id: 'instPlaces', t: 'custom', label: 'Install locations', keywords: 'download folder install path directory drive where games go', render: () => <FolderCount kind="install" /> }, fold: InstallPlaces },
					{ r: { id: 'lookFolders', t: 'custom', label: 'Scan for games', keywords: 'rom iso console folder folders find installed itch itch.io drm free games directory add location', render: () => <FolderCount kind="scan" /> }, fold: LookFolders, under: [{ id: 'lookInst', t: 'sw', label: 'Also search install locations', keywords: 'scan folders find installed games drives', bind: val(scanInstalls.get, scanInstalls.set, true) }] },
					{ r: { id: 'emuPlaces', t: 'custom', label: 'Emulators', keywords: 'emulator location folder choose add program console games', render: () => <FolderCount kind="emu" /> }, fold: ConsoleSetup },
				]),
				lineCard('carerules', 'Updates', [
					{ r: { id: 'updList', t: 'custom', label: 'Game updates', keywords: 'update updates new version epic gog itch patch download repair verify files dlc', render: UpdatesNow }, into: 'updates' },
					{ r: as(row('updLook'), 'Check for updates') },
					{ r: as(row('updAuto'), 'Install updates automatically') },
				]),
				lineCard('takeout', 'Before You Remove the Plugin', [{ r: takeOut }]),
			] },
		],
	},
	{
		id: 'lib',
		title: 'Non-Steam Games',
		icon: 'lib',
		tabs: [
			{ id: 'games', title: 'Games', morph: true, cards: [{ id: 'yourgames', title: 'Games', headless: true, fill: true, custom: () => <YourGames />, keywords: 'games covers filter standalone gog itch epic needs a match find on steam not on steam not installed search pick several list covers sort play time last played remove match' }] },
			{ id: 'add', title: 'Add Games', morph: true, cards: [{ ...importList, rows: [as(row('importCol'), 'Add to a collection per store'), row('importExtras')] }] },
		],
	},
	{
		id: 'art',
		title: 'Artwork',
		icon: 'art',
		tabs: [
			{ id: 'art', title: 'Artwork', aside: ArtAside, subs: { stores: StorePage, games: GamesPage, big: BigPage }, cards: [
				lineCard('artget', 'Getting Artwork', [
					{ r: row('artSgdb'), under: [row('artFill')] },
					{ r: row('artMatch') },
					{ r: { id: 'artRep', t: 'custom', label: 'Replace existing artwork', keywords: 'overwrite', render: Replaces }, tight: true, under: [row('artRepOff', { label: 'Official' }), row('artRepCus', { label: 'Custom' }), row('artRepSty', { label: 'Stylized' })] },
				]),
				lineCard('overlays', 'Overlays', overlayLines, ovlOn, { keywords: 'overlay store mark badge banner ribbon corner tag logo gog epic itch game pass ea ubisoft cover wide header icon exclude include' }),
				lineCard('art', 'Maintenance', [
					{ r: row('keepArt') },
					{ r: row('slimArt') },
					{ r: { id: 'bigArt', t: 'custom', label: 'Optimize artwork', keywords: 'very large images lighter slow heavy animated compress big', tip: 'Custom artwork over 8 MB makes its game page open slowly. This saves it much smaller, in a newer format that looks the same. The originals are kept in the plugin’s art_originals folder.', render: BigNow }, into: 'big', show: bigShown },
					{ r: row('icons') },
					{ r: { id: 'styLooks', t: 'btns', label: 'Saved Stylizer settings', keywords: 'stylizer vhs covers forget', tip: 'A game keeps the Stylizer settings of the cover you applied, so “Edit look” opens exactly that.', sub: () => `${looksCount()} game${looksCount() === 1 ? '' : 's'}`, acts: [{ label: 'Forget all', icon: 'trash', confirm: { title: 'Forget All Stylizer Settings?', text: 'The covers stay. “Edit Look” starts from the beginning for them.', ok: 'Forget', danger: true }, run: () => (forgetAllLooks(), 'Forgotten') }] }, show: () => looksCount() > 0 },
				]),
			] },
		],
	},
	{
		id: 'emu',
		title: 'Steam Emulator',
		icon: 'chip',
		tabs: [
			// each page draws its own switch; the row stays on the card so search, "Changed From Default" and reset find it
			{ id: 'prof', title: 'Profile', cards: [{ ...C.profileCard, headless: true, rows: [row('emuApply'), row('achAutoLists'), row('achDirs')] }] },
			{ id: 'egames', title: 'In Use', n: emuCount, cards: [{ ...C.emuGamesCard, headless: true, fill: true, rows: [row('emuAuto')] }] },
		],
	},
	{
		id: 'data',
		title: 'Backups',
		icon: 'shield',
		tabs: [
				{ id: 'bk', title: 'Backups', cards: [{ ...C.backupsCard, headless: true, full: true }] },
			{ id: 'saves', title: 'Saved Games', cards: [{ ...C.savesCard, headless: true, full: true, fill: true }] },
		],
	},
	{ id: 'about', title: 'About', icon: 'info', sep: true, tabs: [{ id: 'about', title: 'About', cards: [{ ...C.aboutCard, headless: true, full: true }] }] },
	{
		id: 'dev',
		title: 'Developer',
		icon: 'code',
		tabs: [{ id: 'dev', title: 'Developer', aside: DiagAside, cards: [{ ...C.devDiagCard, lines: true }, lineCard('devsteam', 'Steam', [{ r: row('devRestart', { child: undefined, label: 'Dev mode restart in the Steam menu' }) }, { r: row('valve') }, { r: row('devDl') }]), { ...C.devOddCard, lines: true }] }],
	},
];

/** Old area ids (links from menus, notes, other code) and where they live now: area or area.tab. */
export const AREA_ALIAS: Record<string, string> = {
	import: 'lib.add',
	'stores.games': 'lib.add',
	'data.mods': 'home.home',
	playbar: 'layout.game',
	'layout.header': 'layout.game',
	'layout.playbar': 'layout.game',
	'layout.widgets': 'layout.game',
	links: 'layout.links',
	'links.mylinks': 'layout.links',
	'links.linkbox': 'layout.game',
	'links.news': 'layout.game',
	'stores.console': 'lib.add',
	'console.games': 'lib.add',
	console: 'lib.add',
	ach: 'emu.prof',
	'ach.ach': 'emu.prof',
	'console.setup': 'inst.inst',
	'stores.care': 'inst.inst',
	'ach.retro': 'stores.acc',
	'stores.storage': 'inst.inst',
	'stores.updates': 'inst.inst',
	'stores.rules': 'stores.acc',
	'stores.cloud': 'data.saves',
	'data.cloud': 'data.saves',
	'emu.auto': 'emu.prof',
	steam: 'menus.menus',
	'steam.menus': 'menus.menus',
	'steam.launch': 'launch.launch',
	'steam.browser': 'menus.menus',
	'stores.browser': 'menus.menus',
	'lib.sty': 'lib.games',
	'lib.art': 'art.art',
	'lib.ovl': 'art.art',
	'art.ovl': 'art.art',
	'lib.list': 'launch.launch',
	'notif.toasts': 'notif.all',
	'notif.sounds': 'notif.all',
};

export type { Row };
