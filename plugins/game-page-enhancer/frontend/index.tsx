import './rpcQueue'; // FIRST: routes every backend call through the priority queue
import { BrandGlyph } from './brandIcon';
import './diag'; // Run diagnostics: starts the log ring buffer at load and exposes __gpeDiag
import './storeBrowser'; // the store browser panel (GOG, itch.io, Epic): __gpeStoreBrowser
import { startDiagJanitor } from './diag/sandbox';
import { startTrail } from './diag/trail';
import { startStalls } from './stalls';
import './diag/kitSheet';
import { beginBoot, checkRenderError, endBoot, run } from './safety';
import { startAchievementMemory } from './achievementMemory';
import { startAchievementLists } from './achievementLists';
import { definePlugin } from 'millennium';
import { startBigPicture } from './bigPicture';
import { startAchievementSort, stopAchievementSort } from './achievementSort';
import { startNativeAchievements } from './nativeAchievements';
import { startLaunchFix } from './launchFix';
import { startLaunchAsk } from './launchAsk';
import { startLibraryLinksFeature } from './libraryLinks';
import { startLibraryListFeature } from './libraryList';
import { startAchievementNotifications } from './achievementNotify';
import { startArtBackupAuto } from './artBackup';
import { startSettingsBackupAuto } from './settingsBackup';
import { startMenuItems } from './menuItems';
import { startOverlays } from './overlays';
import { startHomebrew } from './homebrewWindow';
import { startStoreBar } from './storeBar';
import { startEpicAchievements } from './epicAchievements';
import { startStoreAdd } from './storeAdd';
import { startSteamTweaks } from './steamTweaks';
import { startLaunchGlobal } from './launchGlobal';
import { startBrowserHistory } from './browserHistory';
import { startFreeGames } from './freeGames';
import { startUpdateChecks } from './updates';
import { startAutoArt } from './autoArt';
import { startCopyCheck } from './copyCheck';
import { releaseAllCovers } from './stylizer';
import { startOpenOnMonitor } from './gameWindow';
import './setupWindow'; // opened from About and the emulator panel; it no longer opens by itself
import { startFirstRun } from './firstRun';
import { applyFriendsOnce } from './friendToasts';
import { applyFullscreenToastsSetting } from './fullscreenToasts';
import { startEmulatorSection } from './emulatorMount';
import { startGameInfoSection } from './gameInfoMount';
import { startNotOnSteamCard } from './notOnSteamCard';
import { startStoreOrigin } from './storeOrigin';
import { startImporter } from './importer';
import { startAccounts } from './accounts';
import { startNativeAbout } from './nativeAbout';
import { startPageBurger } from './pageBurger';
import { startNativeLinkMenu } from './nativeLinkMenu';
import { startNativeNewsChip } from './nativeNewsChip';
import { startPageButtons } from './pageButtons';
import { startPostTransition } from './postTransition';
import { startPageFlags } from './pageFlags';
import { startSaveLocationMenu } from './saveLocation';
import { startCloudWindows } from './cloudWindows';
import { startCloudSaves } from './cloudSaves';
import { startSaveCopies } from './saveCopies';
import { startScrollMemory } from './scrollMemory';
import { startStatsHarmony } from './statsHarmony';
import { startPlaybarHost } from './playbarHost';
import { startPlaytime } from './playtime';
import './playbarVersion';
import { startGameWindow } from './gameShell';
import { startStoreButton } from './storeButton';
import './playbarPlaytime';
import './playbarPlayers';
import './playbarSize';
import { startDateAdded } from './dateAdded';
import { restoreAppOverviews } from './appOverviewRefresh';
import { startNativeMenu, stopNativeMenu } from './nativeMenu';
import { startOverlayAchievements, stopOverlayAchievements } from './overlayAchievements';
import { startRenamer } from './renamer';
import { startStoreMeta } from './storeMeta';
import { startTooltips } from './tooltip';
import { startWidgetCollapse } from './widgetCollapse';
import { startLinkButtonsFeature } from './linkButtons';
import { loadOverridesWithRetry } from './matchStore';
import { loadPresetsWithRetry } from './presetStore';
import { renderNotePreview } from './notePreview';
import { onAppPage, refreshCurrentPage, startPageWatcher } from './pageWatcher';
import { getLibraryDocument } from './dom';
import { SettingsStub } from './settingsStub';

/**
 * Millennium's own loader REQUIRES `icon` (checked explicitly:
 * `void 0!==a.title&&void 0!==a.icon&&void 0!==a.content`, confirmed by
 * reading `non-steam-playtimes`'s compiled output) -- without it, it
 * console.warns and silently never mounts the plugin's settings panel at
 * all. Simple inline SVG, no icon asset pipeline needed.
 */
const PluginIcon = BrandGlyph;

/**
 * What this plugin does and where each piece lives: see README.md (module map). One shared route watcher
 * (pageWatcher.ts) drives the per-page features; the Notes hyperlink preview is wired in through the chunk patch in
 * backend/main.lua.
 */
async function initializePlugin() {
	console.log('[GamePageEnhancer] frontend initialized');
	beginBoot();
	// @ts-expect-error -- deliberate global: called from the chunk-patched
	// Notes-preview component (real Steam compiled JS, not our own code), so
	// this one bridge can't be a normal import.
	window.__notesEnhancerRenderPreview = renderNotePreview;

	run('diagJanitor', startDiagJanitor); // a diagnostics run that did not finish (Steam closed mid-run): removes its test shortcut and folder
	run('storeOrigin', startStoreOrigin); // which store each non-Steam shortcut came from (store line + link)
	run('accounts', startAccounts); // store sign-ins: renewed at start and every few hours so they last
	run('importer', startImporter); // games from other stores: install state of imported ones, then a watcher for new installs (every 15 min)
	run('libraryLinksFeature', startLibraryLinksFeature);
	run('linkButtonsFeature', startLinkButtonsFeature);
	run('libraryListFeature', startLibraryListFeature);
	run('tooltips', startTooltips);
	run('autoArt', startAutoArt); // before the match list loads: the first list it hears of is what was matched already
	// Start watching routes only once the caches the handlers read are loaded
	// (otherwise an already-open game page could be treated as "no override
	// yet" and trigger a pointless re-guess).
	Promise.all([loadOverridesWithRetry(refreshCurrentPage), loadPresetsWithRetry(refreshCurrentPage)]).then(() => {
		run('pageFlags', startPageFlags);
		run('achievementNotifications', startAchievementNotifications);
		run('achievementMemory', startAchievementMemory, { heavy: true }); // once a day: every matched game's achievement list into the permanent memory
		run('bigPicture', startBigPicture); // the same data on Big Picture's game pages
		run('nativeAchievements', startNativeAchievements); // Steam's own achievements section / play bar stat for non-Steam games
		run('achievementSort', startAchievementSort); // the library's sort by achievement percentage knows them too
		run('achievementLists', startAchievementLists, { heavy: true }); // a matched game's emulator gets its achievement list; a corrected match gets the right one
		run('launchAsk', startLaunchAsk);
		run('launchFix', startLaunchFix);
run('artBackupAuto', startArtBackupAuto, { heavy: true });
run('settingsBackupAuto', startSettingsBackupAuto);
run('menuItems', startMenuItems);
run('epicAchievements', startEpicAchievements); // unlocks of Epic games from the signed-in account
run('storeAdd', startStoreAdd); // Add to Steam, on the game pages of the Epic, GOG and itch.io shops
run('overlays', startOverlays); // the store's mark on a game's pictures
run('homebrew', startHomebrew); // the Plugins & themes window comes back after a reload it caused
run('storeBar', startStoreBar); // the address bar of Steam's store view: "Add" on a shop's game page (storeAdd.ts)
run('steamTweaks', startSteamTweaks);
run('launchGlobal', startLaunchGlobal);
run('browserHistory', startBrowserHistory);
run('freeGames', startFreeGames, { heavy: true });
run('copyCheck', startCopyCheck);
run('trail', startTrail);
run('stalls', startStalls); // who makes Steam stand still
run('updateChecks', startUpdateChecks); // first look after 90 s, then every 6 h; toast + Settings > Modules & backup
run('releaseCovers', () => setTimeout((): void => void releaseAllCovers(), 20_000)); // cover copies a crashed art studio left in the grid folder
run('openOnMonitor', startOpenOnMonitor);
run('fullscreenToasts', applyFullscreenToastsSetting);
run('friendsOnce', () => applyFriendsOnce());
run('firstRun', startFirstRun, { heavy: true }); // installs the modules the installer asked for (backend/firstrun.lua)
		run('saveLocationMenu', startSaveLocationMenu);
		run('saveCopies', startSaveCopies);
		run('cloudWindows', startCloudWindows);
		run('gameWindow', startGameWindow);
		run('storeButton', startStoreButton);
		run('cloudSaves', startCloudSaves);
		run('statsHarmony', startStatsHarmony);
		run('widgetCollapse', startWidgetCollapse);
		run('pageButtons', startPageButtons);
		run('pageBurger', startPageBurger);
		run('nativeLinkMenu', startNativeLinkMenu);
		run('nativeNewsChip', startNativeNewsChip);
		run('nativeAbout', startNativeAbout);
		run('emulatorSection', startEmulatorSection);
		run('gameInfoSection', startGameInfoSection);
		run('notOnSteamCard', startNotOnSteamCard);
		run('postTransition', startPostTransition);
		run('scrollMemory', startScrollMemory);
		run('pageWatcher', startPageWatcher);
		run('storeMeta', startStoreMeta, { heavy: true });
		run('renamer', startRenamer);
		run('playbarHost', startPlaybarHost);
		run('playtime', startPlaytime);
		run('nativeMenu', startNativeMenu); // our entries in Steam's game context menu (served-code patch in backend/main.lua)
		run('overlayAchievements', startOverlayAchievements); // Shift+Tab: Achievements and Game Overview for non-Steam games
		run('dateAdded', startDateAdded); // records when each non-Steam game entered the library
		onAppPage((appid) => checkRenderError(appid, getLibraryDocument));
	}).finally(endBoot); // also when a start-up load fails: the mark must not outlive a start that did not hang
}

export default definePlugin(() => {
	initializePlugin();

	return {
		title: 'Steam Nativefier',
		icon: <PluginIcon />,
		content: <SettingsStub />,
		onDismount() {
			restoreAppOverviews();
			stopOverlayAchievements();
			stopNativeMenu();
			stopAchievementSort();
		},
	};
});
