import { startAchievementMemory } from './achievementMemory';
import { definePlugin } from 'millennium';
import { startNativeAchievements } from './nativeAchievements';
import { startLaunchFix } from './launchFix';
import { startLibraryLinksFeature } from './libraryLinks';
import { startLibraryListFeature } from './libraryList';
import { startAchievementNotifications } from './achievementNotify';
import { startArtBackupAuto } from './artBackup';
import { startSettingsBackupAuto } from './settingsBackup';
import { startMenuItems } from './menuItems';
import { startSteamTweaks } from './steamTweaks';
import { startLaunchGlobal } from './launchGlobal';
import { startBrowserHistory } from './browserHistory';
import { startFreeGames } from './freeGames';
import { releaseAllCovers } from './stylizer';
import { startOpenOnMonitor } from './gameWindow';
import { startSetupFirstRun } from './setupWindow';
import { getSetupSeen } from './prefs';
import { applyFullscreenToastsSetting } from './fullscreenToasts';
import { startEmulatorSection } from './emulatorMount';
import { startGameInfoSection } from './gameInfoMount';
import { startNotOnSteamCard } from './notOnSteamCard';
import { startNativeAbout } from './nativeAbout';
import { startPageBurger } from './pageBurger';
import { startNativeNewsChip } from './nativeNewsChip';
import { startPageButtons } from './pageButtons';
import { startPostTransition } from './postTransition';
import { startPageFlags } from './pageFlags';
import { startSaveLocationMenu } from './saveLocation';
import { startScrollMemory } from './scrollMemory';
import { startStatsHarmony } from './statsHarmony';
import { startPlaybarHost } from './playbarHost';
import { startPlaytime } from './playtime';
import './playbarVersion';
import './playbarPlaytime';
import './playbarPlayers';
import './playbarSize';
import './dateAdded';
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
import { refreshCurrentPage, startPageWatcher } from './pageWatcher';
import { SettingsStub } from './settingsStub';

/**
 * Millennium's own loader REQUIRES `icon` (checked explicitly:
 * `void 0!==a.title&&void 0!==a.icon&&void 0!==a.content`, confirmed by
 * reading `non-steam-playtimes`'s compiled output) -- without it, it
 * console.warns and silently never mounts the plugin's settings panel at
 * all. Simple inline SVG, no icon asset pipeline needed.
 */
const PluginIcon = () => (
	<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
		<path d="M3.9 12a5 5 0 0 1 5-5h4v2h-4a3 3 0 1 0 0 6h4v2h-4a5 5 0 0 1-5-5zm7-1h6v2h-6v-2zm3-4h4a5 5 0 0 1 0 10h-4v-2h4a3 3 0 1 0 0-6h-4V7z" />
	</svg>
);

/**
 * What this plugin does and where each piece lives: see README.md (module map). One shared route watcher
 * (pageWatcher.ts) drives the per-page features; the Notes hyperlink preview is wired in through the chunk patch in
 * backend/main.lua.
 */
async function initializePlugin() {
	console.log('[GamePageEnhancer] frontend initialized');
	// @ts-expect-error -- deliberate global: called from the chunk-patched
	// Notes-preview component (real Steam compiled JS, not our own code), so
	// this one bridge can't be a normal import.
	window.__notesEnhancerRenderPreview = renderNotePreview;

	startLibraryLinksFeature();
	startLinkButtonsFeature();
	startLibraryListFeature();
	startTooltips();
	// Start watching routes only once the caches the handlers read are loaded
	// (otherwise an already-open game page could be treated as "no override
	// yet" and trigger a pointless re-guess).
	Promise.all([loadOverridesWithRetry(refreshCurrentPage), loadPresetsWithRetry(refreshCurrentPage)]).then(() => {
		startPageFlags();
		startAchievementNotifications();
		startAchievementMemory(); // once a day: every matched game's achievement list into the permanent memory
		startNativeAchievements(); // Steam's own achievements section / play bar stat for non-Steam games
		startLaunchFix();
startArtBackupAuto();
startSettingsBackupAuto();
startMenuItems();
startSteamTweaks();
startLaunchGlobal();
startBrowserHistory();
startFreeGames();
setTimeout((): void => void releaseAllCovers(), 20_000); // cover copies a crashed art studio left in the grid folder
startOpenOnMonitor();
startSetupFirstRun(getSetupSeen);
applyFullscreenToastsSetting();
		startSaveLocationMenu();
		startStatsHarmony();
		startWidgetCollapse();
		startPageButtons();
		startPageBurger();
		startNativeNewsChip();
		startNativeAbout();
		startEmulatorSection();
		startGameInfoSection();
		startNotOnSteamCard();
		startPostTransition();
		startScrollMemory();
		startPageWatcher();
		startStoreMeta();
		startRenamer();
		startPlaybarHost();
		startPlaytime();
		startNativeMenu(); // our entries in Steam's game context menu (served-code patch in backend/main.lua)
		startOverlayAchievements(); // Shift+Tab: Achievements and Game Overview for non-Steam games
	});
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
		},
	};
});
