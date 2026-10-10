/**
 * Small client-side UI preferences (localStorage, not the Lua backend -- these
 * are pure presentation settings, not data worth backing up or syncing).
 * Link-opening preference lives in openLink.ts.
 */

export type NewsMode = 'updates' | 'news' | 'all';

const KEY_NEWS_ENABLED = 'gpe-news-enabled';
const KEY_NEWS_MODE = 'gpe-news-mode';
const KEY_NEWS_COUNT = 'gpe-news-count';

function read(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function write(key: string, value: string) {
	try {
		localStorage.setItem(key, value);
	} catch (e) {
		console.warn('[GamePageEnhancer] could not persist ' + key + ': ' + String(e));
	}
}

export function getNewsEnabled(): boolean {
	return read(KEY_NEWS_ENABLED) !== 'false';
}

export function setNewsEnabled(enabled: boolean) {
	write(KEY_NEWS_ENABLED, String(enabled));
}

export function getNewsMode(): NewsMode {
	const v = read(KEY_NEWS_MODE);
	return v === 'news' || v === 'all' ? v : 'updates';
}

export function setNewsMode(mode: NewsMode) {
	write(KEY_NEWS_MODE, mode);
}

export function getNewsCount(): number {
	const n = Number(read(KEY_NEWS_COUNT));
	return Number.isFinite(n) && n >= 1 && n <= 20 ? Math.round(n) : 5;
}

export function setNewsCount(count: number) {
	write(KEY_NEWS_COUNT, String(count));
}

const KEY_ACH_NOTIFY = 'gpe-ach-notify';
const KEY_ACH_SOUND = 'gpe-ach-notify-sound';

/** Steam-style toast when a matched non-Steam game unlocks an achievement while it runs. On by default. */
export const getAchNotifyEnabled = () => read(KEY_ACH_NOTIFY) !== 'false';
export const setAchNotifyEnabled = (on: boolean) => write(KEY_ACH_NOTIFY, String(on));
export const getAchNotifySound = () => read(KEY_ACH_SOUND) !== 'false';
export const setAchNotifySound = (on: boolean) => write(KEY_ACH_SOUND, String(on));

const KEY_ACH_SOUND_FILE = 'gpe-ach-sound-file';
const KEY_ACH_SOUND_VOL = 'gpe-ach-sound-volume';

/** Path of a user-chosen sound file played instead of Steam's notification sound ('' = Steam's). */
export const getAchSoundFile = () => read(KEY_ACH_SOUND_FILE) ?? '';
export const setAchSoundFile = (path: string) => write(KEY_ACH_SOUND_FILE, path.trim());
/** Volume of that custom sound, 0-100 (default 70). */
export const getAchSoundVolume = () => {
	const n = Number(read(KEY_ACH_SOUND_VOL));
	return Number.isFinite(n) && read(KEY_ACH_SOUND_VOL) !== null ? Math.max(0, Math.min(100, n)) : 70;
};
export const setAchSoundVolume = (v: number) => write(KEY_ACH_SOUND_VOL, String(Math.round(v)));

const KEY_STORE_META = 'gpe-store-meta-on';

/** Give matched non-Steam games the Steam tags / feature categories of their match, so Steam's own library filters include them. On by default. */
export const getStoreMetaEnabled = () => read(KEY_STORE_META) !== 'false';
export const setStoreMetaEnabled = (on: boolean) => write(KEY_STORE_META, String(on));

const KEY_LOGO_SCALE = 'gpe-logo-scale';

/** The taller header normally leaves the logo at the size it had; on = it grows with the header (what a real game's logo does). */
export const getLogoScale = () => read(KEY_LOGO_SCALE) === 'true';
export const setLogoScale = (on: boolean) => write(KEY_LOGO_SCALE, String(on));

const KEY_HEADER_ON = 'gpe-header-boost-on';
const KEY_HEADER_K = 'gpe-header-boost';

/** Taller artwork header on non-Steam game pages (Steam gives them a shorter one than real games). On by default. */
export const getHeaderBoostEnabled = () => read(KEY_HEADER_ON) !== 'false';
export const setHeaderBoostEnabled = (on: boolean) => write(KEY_HEADER_ON, String(on));
/** -100..100: 0 = Steam's own non-Steam header height, 100 = exactly a real game's header height (the max), negative = shorter. */
export function getHeaderBoost(): number {
	const raw = read(KEY_HEADER_K);
	const n = Number(raw);
	return raw !== null && Number.isFinite(n) ? Math.max(-100, Math.min(100, Math.round(n))) : 100;
}
export const setHeaderBoost = (n: number) => write(KEY_HEADER_K, String(n));

const KEY_HIDE_NOTICE = 'gpe-hide-native-notice';
const KEY_LINK_COLUMNS = 'gpe-link-columns';

/** Hide Steam's own "information is unavailable because it is a non-Steam game" box (default on). */
export function getHideNativeNotice(): boolean {
	return read(KEY_HIDE_NOTICE) !== 'false';
}

export function setHideNativeNotice(hide: boolean) {
	write(KEY_HIDE_NOTICE, String(hide));
}

/** Columns in the right-column Links grid. */
export function getLinkColumns(): number {
	const n = Number(read(KEY_LINK_COLUMNS));
	return n === 2 || n === 3 || n === 4 ? n : 3;
}

export function setLinkColumns(n: number) {
	write(KEY_LINK_COLUMNS, String(n));
}

export type LinksScope = 'all' | 'nonsteam' | 'steam';
const KEY_LINKS_SCOPE = 'gpe-links-scope';
const KEY_ABOUT_OPEN = 'gpe-about-open-default';

/** Which game pages get the right-column Links box (the extra links: Nexus, SteamDB, ...). */
export function getLinksScope(): LinksScope {
	const v = read(KEY_LINKS_SCOPE);
	return v === 'nonsteam' || v === 'steam' ? v : 'all';
}

export function setLinksScope(scope: LinksScope) {
	write(KEY_LINKS_SCOPE, scope);
}

export function getAboutOpenDefault(): boolean {
	return read(KEY_ABOUT_OPEN) === 'true';
}

export function setAboutOpenDefault(open: boolean) {
	write(KEY_ABOUT_OPEN, String(open));
}

const KEY_ACHIEVEMENTS = 'gpe-achievements';

/** Show the Achievements section (read from emulator save files) for matched non-Steam games (default on; only appears when a save exists). */
export function getAchievementsEnabled(): boolean {
	return read(KEY_ACHIEVEMENTS) !== 'false';
}

export function setAchievementsEnabled(on: boolean) {
	write(KEY_ACHIEVEMENTS, String(on));
}

const KEY_ACH_COLUMN = 'gpe-ach-column';
export type AchievementColumn = 'right' | 'left';

/** Which column the Achievements section sits in: the right one like Steam's own (default), or the left. */
export function getAchievementColumn(): AchievementColumn {
	return read(KEY_ACH_COLUMN) === 'left' ? 'left' : 'right';
}

export function setAchievementColumn(c: AchievementColumn) {
	write(KEY_ACH_COLUMN, c);
}

const KEY_DIM_MISSING = 'gpe-dim-missing';

/** Grey out non-Steam games in the library list whose exe is gone, like Steam does for uninstalled games (default on). */
export function getDimMissing(): boolean {
	return read(KEY_DIM_MISSING) !== 'false';
}

export function setDimMissing(on: boolean) {
	write(KEY_DIM_MISSING, String(on));
}

export const PLUGIN_VERSION = '0.2.0';

/** Forgets every UI preference this plugin stores in localStorage (`gpe-*`). Presets, AppID matches and backups live in the backend and are untouched. */
export function resetPrefs() {
	try {
		Object.keys(localStorage)
			.filter((k) => k.startsWith('gpe-'))
			.forEach((k) => localStorage.removeItem(k));
	} catch (e) {
		console.warn('[GamePageEnhancer] could not reset preferences: ' + String(e));
	}
}
