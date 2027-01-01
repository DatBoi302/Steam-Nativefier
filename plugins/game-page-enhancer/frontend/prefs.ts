import { notifyPrefChanged } from './prefBus';
import { breaks } from './diag/breaks';
/**
 * Small client-side UI preferences (localStorage, not the Lua backend -- these
 * are pure presentation settings, not data worth backing up or syncing).
 * Link-opening preference lives in openLink.ts.
 */

/** What our own news list holds. It stands in where Steam's Activity can't be drawn. */
export type NewsMode = 'updates' | 'news' | 'all';
/** What Activity shows on a non-Steam page, each on its own: friends' events, patch notes, the developer's other posts, articles of other sites. */
export type FeedKind = 'friends' | 'updates' | 'news' | 'press';
export const FEED_DEFAULT: FeedKind[] = ['friends', 'updates', 'news'];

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
		notifyPrefChanged();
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

export function getFeed(): FeedKind[] {
	const v = read('gpe-activity-shows');
	if (v !== null) return v.split(',').filter(Boolean) as FeedKind[];
	if (read('gpe-activity') !== 'list') return FEED_DEFAULT;
	// one of the three news lists was chosen before these were check boxes (between v0.5.5 and the next version)
	const was = read(KEY_NEWS_MODE);
	return was === 'all' ? ['updates', 'news', 'press'] : was === 'news' ? ['updates', 'news'] : ['updates'];
}
export const setFeed = (kind: FeedKind, on: boolean): void => {
	const now = new Set(getFeed());
	if (on) now.add(kind);
	else now.delete(kind);
	write('gpe-activity-shows', [...now].join());
};
export const getListMode = (): NewsMode => ((f) => (f.includes('press') ? 'all' : f.includes('news') ? 'news' : 'updates'))(getFeed());

export function getNewsCount(): number {
	const n = Number(read(KEY_NEWS_COUNT));
	return Number.isFinite(n) && n >= 1 && n <= 50 ? Math.round(n) : 15;
}

export type NewsBadge = 'viewed' | 'click' | 'time';
/** Which game pages have the NEW chip. Up to v0.5.5 "never show" was one of the NewsBadge choices. */
export type NewsBadgeWho = 'off' | 'steam' | 'nonsteam' | 'all';
export const getNewsBadgeWho = (): NewsBadgeWho => (read('gpe-news-badge-who') as NewsBadgeWho | null) ?? (read(KEY_NEWS_BADGE) === 'off' ? 'off' : 'all');
export const setNewsBadgeWho = (v: NewsBadgeWho) => write('gpe-news-badge-who', v);
/** Null: no chip on this kind of page. */
export const newsBadgeOn = (shortcut: boolean): NewsBadge | null => (['all', shortcut ? 'nonsteam' : 'steam'].includes(getNewsBadgeWho()) ? getNewsBadge() : null);
const KEY_NEWS_BADGE = 'gpe-news-badge';
const KEY_NEWS_SEEN = 'gpe-news-seen';

/** When the NEW chip on the News header goes away: after the game page was viewed, only when clicked, or by age alone (14 days). */
export const getNewsBadge = (): NewsBadge => {
	const v = read(KEY_NEWS_BADGE);
	return v === 'click' || v === 'time' ? v : 'viewed';
};
export const setNewsBadge = (v: NewsBadge) => write(KEY_NEWS_BADGE, v);

function seenMap(): Record<string, number> {
	try {
		const m = JSON.parse(read(KEY_NEWS_SEEN) ?? '{}');
		return m && typeof m === 'object' ? m : {};
	} catch {
		return {};
	}
}
/** Date (epoch seconds) of the newest news post the user has already seen for a game; 0 = none. */
export const getNewsSeen = (appid: number): number => Number(seenMap()[String(appid)]) || 0;
export function setNewsSeen(appid: number, newest: number) {
	const m = seenMap();
	if ((m[String(appid)] ?? 0) >= newest) return;
	m[String(appid)] = newest;
	write(KEY_NEWS_SEEN, JSON.stringify(m));
}

const KEY_ACH_NOTIFY = 'gpe-ach-notify';
const KEY_ACH_SOUND = 'gpe-ach-notify-sound';

/** Steam-style toast when a matched non-Steam game unlocks an achievement while it runs. On by default. */
export const getAchNotifyEnabled = () => read(KEY_ACH_NOTIFY) !== 'false';
export const setAchNotifyEnabled = (on: boolean) => write(KEY_ACH_NOTIFY, String(on));

const KEY_FS_TOASTS_ALL = 'gpe-fullscreen-toasts-all';

/** Steam's OWN toasts (friends, downloads, native game achievements) are shown over a borderless fullscreen game too, like the Fullscreen Notifications Fix plugin. Off by default. */
/** A friend who comes online again and again is announced once. */
export const getFriendsOnce = () => read('gpe-friends-once') === 'true';
export const setFriendsOnce = (on: boolean) => write('gpe-friends-once', String(on));
/** When each friend was last announced (`friendToasts.ts`). */
export const getFriendsSeen = () => read('gpe-friends-seen');
export const setFriendsSeen = (times: string) => write('gpe-friends-seen', times);
export const getFullscreenToastsAll = () => read(KEY_FS_TOASTS_ALL) === 'true';
export const setFullscreenToastsAll = (on: boolean) => write(KEY_FS_TOASTS_ALL, String(on));

const KEY_TOAST_FS = 'gpe-toast-fs-mode';

/**
 * What our notifications do while a game fills the main monitor: 'wait' (default): the sound plays at once and the notification appears when
 * the game is left; 'now': it is shown over the game right away (a window on top of a game can push it out of fullscreen).
 */
export type ToastFsMode = 'wait' | 'now';
export const getToastFsMode = (): ToastFsMode => (read(KEY_TOAST_FS) === 'now' ? 'now' : 'wait');
export const setToastFsMode = (m: ToastFsMode) => write(KEY_TOAST_FS, m);
export const getToastOverTracked = () => getToastFsMode() === 'now';

/** The monitor a game opens on ('' = where Windows puts it): the monitor's rectangle "l,t,r,b". */
export const getGameMonitor = (appid: number): string => read('gpe-gamemon-' + appid) ?? '';
export const setGameMonitor = (appid: number, key: string) => (key ? write('gpe-gamemon-' + appid, key) : localStorage.removeItem('gpe-gamemon-' + appid));

const KEY_ACH_SOUND_VOL = 'gpe-ach-sound-volume';
const KEY_ACH_SOUND_CHOICE = 'gpe-ach-sound-choice';
/** The folder the emulator snapshots (steam_settings copies) are kept in: empty = the plugin's own folder. */
export const getEmuRoot = (): string => read('gpe-emu-snap-root') ?? '';
export const setEmuRoot = (v: string) => write('gpe-emu-snap-root', v);

/** The sound of a free-game notification: 'native' (Steam's own, default), 'same' (the achievement sound), 'none', or a built-in / custom_sounds file. */
export const getFreeSound = (): string => read('gpe-free-sound') ?? 'native';
export const setFreeSound = (v: string) => write('gpe-free-sound', v);

const KEY_NOTIF_SCOPE = 'gpe-notif-sound-scope';

/** Volume of a custom sound, 0-100 (default 70). Steam's own sound has no volume control. */
export const getAchSoundVolume = () => {
	const raw = read(KEY_ACH_SOUND_VOL);
	const n = Number(raw);
	return raw !== null && Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 70;
};
export const setAchSoundVolume = (v: number) => write(KEY_ACH_SOUND_VOL, String(Math.round(v)));


/** 'native' (Steam's sound), 'none' (silent) or the file name of a sound in the custom_sounds folder. */
export const getAchSoundChoice = (): string => read(KEY_ACH_SOUND_CHOICE) ?? (read(KEY_ACH_SOUND) === 'false' ? 'none' : 'native');
export const setAchSoundChoice = (v: string) => write(KEY_ACH_SOUND_CHOICE, v);

export type SoundTier = 'rare' | 'ultra';
/**
 * The sound of a rare / ultra rare unlock: 'same' (the sound above, default), 'native' (Steam's), 'none', or a built-in / custom_sounds file
 * like `getAchSoundChoice`.
 */
export type SoundKind = 'steam' | 'nonsteam';
/** Per kind of game: non-Steam games keep the original keys; Steam games have their own (until set they follow the old shared value). */
export const getTierSound = (tier: SoundTier, kind: SoundKind = 'nonsteam'): string =>
	kind === 'steam' ? read(`gpe-ach-sound-${tier}-steam`) ?? read('gpe-ach-sound-' + tier) ?? 'same' : read('gpe-ach-sound-' + tier) ?? 'same';
export const setTierSound = (tier: SoundTier, v: string, kind: SoundKind = 'nonsteam') => write(kind === 'steam' ? `gpe-ach-sound-${tier}-steam` : 'gpe-ach-sound-' + tier, v);

/** 'steam' (its own), 'same' (the achievement sound), 'none', or a built-in / custom_sounds file. */
export type NotifScope = string;
/** What Steam's OTHER notification toasts (friends, downloads...) sound like. */
export const getNotifScope = (): NotifScope => read(KEY_NOTIF_SCOPE) || 'steam';
export const setNotifScope = (v: NotifScope) => write(KEY_NOTIF_SCOPE, v);

const KEY_NATIVE_ACH_SOUND = 'gpe-ach-sound-native';

/**
 * Sound of the achievement toasts of games from Steam's store (Steam draws those itself; non-Steam games use the sound above):
 * `native` (Steam's own), `none` or a built-in / custom_sounds file like `getAchSoundChoice`.
 * Until it is chosen it follows "Other Steam Notifications", which used to cover these toasts, so nothing changes on update.
 */
export const getNativeAchSound = (): string => {
	const v = read(KEY_NATIVE_ACH_SOUND) || getNotifScope();
	// 'same' was a choice of its own once: it reads as the sound it stood for
	return v === 'same' ? getAchSoundChoice() : v === 'steam' ? 'native' : v;
};
export const setNativeAchSound = (v: string) => write(KEY_NATIVE_ACH_SOUND, v);

const KEY_SAVE_MENU = 'gpe-save-menu';

/** "Open save location" in Steam's game menu (right-click / gear -> Manage). On by default. */
export const getSaveMenuEnabled = () => read(KEY_SAVE_MENU) !== 'false';
export const setSaveMenuEnabled = (on: boolean) => write(KEY_SAVE_MENU, String(on));

const KEY_KEEP_ICONS = 'gpe-keep-icons';

/** Remember each non-Steam game's list icon while its exe exists, and keep showing it after the exe is gone. On by default. */
export const getKeepIcons = () => read(KEY_KEEP_ICONS) !== 'false';
export const setKeepIcons = (on: boolean) => write(KEY_KEEP_ICONS, String(on));

const KEY_STORE_META = 'gpe-store-meta-on';

/** Give matched non-Steam games the Steam tags / feature categories of their match, so Steam's own library filters include them. On by default. */
export const getStoreMetaEnabled = () => read(KEY_STORE_META) !== 'false';
export const setStoreMetaEnabled = (on: boolean) => write(KEY_STORE_META, String(on));

const KEY_LOGO_SCALE = 'gpe-logo-scale';

/** The taller header normally leaves the logo at the size it had; on = it grows with the header (what a real game's logo does). */
export const getLogoScale = () => read(KEY_LOGO_SCALE) === 'true';
export const setLogoScale = (on: boolean) => write(KEY_LOGO_SCALE, String(on));

/** A default size for custom logos (the ones from SteamGridDB or your own file) on pages without their own logo position: 0 = off, else the factor. Steam games and non-Steam games separately. */
export const LOGO_FACTORS = [0, 1.25, 1.5, 1.75, 2] as const;
export const getLogoDefault = (scope: 'steam' | 'nonsteam'): number => {
	const v = Number(read(`gpe-logo-default-${scope}`));
	return (LOGO_FACTORS as readonly number[]).includes(v) ? v : 0;
};
export const setLogoDefault = (scope: 'steam' | 'nonsteam', v: number) => write(`gpe-logo-default-${scope}`, String(v));

const KEY_HEADER_ON = 'gpe-header-boost-on';
const KEY_HEADER_K = 'gpe-header-boost';

/** Which game pages get our header height. Was an on / off switch for non-Steam pages up to v0.5.5 (KEY_HEADER_ON). */
export type HeaderWho = 'off' | 'steam' | 'nonsteam' | 'all';
export const getHeaderWho = (): HeaderWho => (read('gpe-header-who') as HeaderWho | null) ?? (read(KEY_HEADER_ON) === 'false' ? 'off' : 'nonsteam');
export const setHeaderWho = (v: HeaderWho) => write('gpe-header-who', v);
/** 50..200 % of a Steam game's header in this theme. Up to v0.5.5 it was -100..100 (KEY_HEADER_K), where 100 was a Steam game's and 0 roughly 60 % of it. */
export function getHeaderPct(): number {
	const now = read('gpe-header-pct');
	const old = read(KEY_HEADER_K);
	const n = now !== null ? Number(now) : old !== null ? Math.round((100 - (100 - Number(old)) * 0.4) / 5) * 5 : 100;
	return Number.isFinite(n) ? Math.max(50, Math.min(200, Math.round(n))) : 100;
}
export const setHeaderPct = (n: number) => write('gpe-header-pct', String(n));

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

/** The picture of its site before each link (default off: showing them asks the sites for it). */
export const getLinkIcons = (): boolean => read('gpe-link-icons') === 'true';
export const setLinkIcons = (on: boolean) => write('gpe-link-icons', String(on));

export type LinksScope = 'all' | 'nonsteam' | 'steam';
const KEY_LINKS_SCOPE = 'gpe-links-scope';
const KEY_ABOUT_OPEN = 'gpe-about-open-default';

/** Which game pages get the right-column Links box (the extra links: Nexus, SteamDB, ...). */
export function getLinksScope(): LinksScope | 'off' {
	const v = read(KEY_LINKS_SCOPE);
	return v === 'nonsteam' || v === 'steam' || v === 'off' ? v : 'all';
}

export function setLinksScope(scope: LinksScope | 'off') {
	write(KEY_LINKS_SCOPE, scope);
}

/** Which pages open the About panel by themselves. 'true' is what the on/off switch before this wrote: every page. */
export function getAboutScope(): ScopeOrOff {
	const v = read(KEY_ABOUT_OPEN);
	return v === 'true' || v === 'all' ? 'all' : v === 'steam' || v === 'nonsteam' ? v : 'off';
}

export function setAboutScope(scope: ScopeOrOff) {
	write(KEY_ABOUT_OPEN, scope);
}

export const getAboutOpenDefault = (shortcut: boolean): boolean => {
	const s = getAboutScope();
	return s === 'all' || s === (shortcut ? 'nonsteam' : 'steam');
};

const KEY_STORE_LOOKUP = 'gpe-store-lookup';

/** Look non-Steam games up online by their store id (GOG id / Epic app name, sent to GOG's games database and api.gog.com): Steam match, store page, page facts. */
export function getStoreLookup(): boolean {
	return read(KEY_STORE_LOOKUP) !== 'false';
}

export function setStoreLookup(on: boolean) {
	write(KEY_STORE_LOOKUP, String(on));
}

/** Importer: games it adds go into a collection per store ("GOG", "Epic Games"). On by default. */
/** Which console a game is for (the achievement site's number, 0 = not known), by shortcut: for its mark, also without an account there. */
const consoleSys = (): Record<string, number> => {
	try {
		return JSON.parse(read('gpe-console-sys') || '{}') ?? {};
	} catch {
		return {};
	}
};
const sysHeard = new Set<() => void>();
export const onConsoleSys = (f: () => void): void => void sysHeard.add(f);
export const getConsoleSys = (appid: number): number | undefined => consoleSys()[String(appid >>> 0)];
export const setConsoleSys = (appid: number, sys: number | null): void => {
	const all = consoleSys();
	if (sys === null) delete all[String(appid >>> 0)];
	else all[String(appid >>> 0)] = sys;
	write('gpe-console-sys', JSON.stringify(all));
	sysHeard.forEach((f) => f());
};
export const getImportCollections = () => read('gpe-import-collections') !== 'false';
export const setImportCollections = (on: boolean) => write('gpe-import-collections', String(on));
export const getGogDirect = () => read('gpe-gog-direct') === 'true';
export const setGogDirect = (on: boolean) => {
	write('gpe-gog-direct', String(on));
	void backend.comet_module(on ? 'direct_on' : 'direct_off'); // the launcher reads it from a file
};

const readList = (key: string): string[] => {
	try {
		const v = JSON.parse(read(key) ?? '[]');
		return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
	} catch {
		return [];
	}
};
/** Importer: folders whose sub-folders are games (itch.io downloads, DRM-free copies...). None by default. */
/** Scan for games: one list for PC and console games. Up to v0.5.5 console games had a list of their own (`gpe-console-folders`): it is read along until the first change. */
export const getImportFolders = (): string[] => {
	const flat = (f: string) => f.replace(/[\\/]+$/, '').toLowerCase();
	const all = [...readList('gpe-import-folders'), ...readList('gpe-console-folders')];
	return all.filter((f, i) => all.findIndex((x) => flat(x) === flat(f)) === i);
};
export const setImportFolders = (v: string[]) => {
	write('gpe-import-folders', JSON.stringify(v));
	write('gpe-console-folders', '[]');
};
/** Games are looked for where games are installed to, as well. */
export const getScanInstalls = (): boolean => read('gpe-scan-installs') !== 'false';
export const setScanInstalls = (on: boolean) => write('gpe-scan-installs', String(on));
/** Emulators the user hid: they are not used, and their folders are not looked in. */
export const getHiddenEmulators = () => readList('gpe-console-hidden');
export const setHiddenEmulators = (v: string[]) => write('gpe-console-hidden', JSON.stringify(v));
/** Folders the user does not want suggested under Scan for games. */
export const getHiddenSuggestions = () => readList('gpe-suggest-hidden');
export const setHiddenSuggestions = (v: string[]) => write('gpe-suggest-hidden', JSON.stringify(v));
/** Add games leaves these out of its lists and of "Add all": demo, test, tool. Nothing by default. */
export const getImportWithout = () => readList('gpe-import-without');
export const setImportWithout = (v: string[]) => write('gpe-import-without', JSON.stringify(v));
/** Console games the user said a shortcut of theirs already starts: { game id: shortcut }. */
export const getConsoleUse = (): Record<string, number> => {
	try {
		const v = JSON.parse(read('gpe-console-use') ?? '{}');
		return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
	} catch {
		return {};
	}
};
export const setConsoleUse = (game: string, appid: number | null) => {
	const all = getConsoleUse();
	if (appid) all[game] = appid >>> 0;
	else delete all[game];
	write('gpe-console-use', JSON.stringify(all));
};
/** Console games: emulators and folders the user added to what is found by itself. */
export const getConsolePrograms = () => readList('gpe-console-programs');
export const setConsolePrograms = (v: string[]) => write('gpe-console-programs', JSON.stringify(v));
/** The folder downloaded games go into (each in its own sub-folder); '' = automatic (the game folder with the most games). */
export const getDownloadFolder = () => {
	try {
		return localStorage.getItem('gpe-download-folder') ?? '';
	} catch {
		return '';
	}
};
export const setDownloadFolder = (v: string) => write('gpe-download-folder', v);
const samePath = (a: string, b: string) => a.replace(/[\\/]+$/, '').toLowerCase() === b.replace(/[\\/]+$/, '').toLowerCase();
/**
 * Install locations the user added (Settings > Add games). The default one (`getDownloadFolder`, '' = automatic) is always among them, so a
 * folder chosen before this list existed carries over by itself.
 */
export const getInstallLocations = (): string[] => {
	const out = readList('gpe-install-locations');
	const d = getDownloadFolder();
	if (d && !out.some((p) => samePath(p, d))) out.unshift(d);
	return out;
};
export const addInstallLocation = (p: string) => {
	const path = p.replace(/[\\/]+$/, '');
	const cur = getInstallLocations();
	if (path && !cur.some((x) => samePath(x, path))) write('gpe-install-locations', JSON.stringify([...cur, path]));
};
/** Takes a location off the list only; files are never touched. Removing the default falls back to the automatic folder. */
export const removeInstallLocation = (p: string) => {
	write('gpe-install-locations', JSON.stringify(getInstallLocations().filter((x) => !samePath(x, p))));
	if (samePath(getDownloadFolder(), p)) setDownloadFolder('');
};
/** The folder a GOG game was in when it was uninstalled (its saved games stay there; installing again goes back into it): "gog:id" -> folder. */
export const getKeptFolder = (key: string): string => {
	try {
		const v = JSON.parse(read('gpe-kept-folders') ?? '{}');
		return v && typeof v === 'object' && typeof v[key] === 'string' ? v[key] : '';
	} catch {
		return '';
	}
};
export const setKeptFolder = (key: string, folder: string) => {
	let v: Record<string, string> = {};
	try {
		const p = JSON.parse(read('gpe-kept-folders') ?? '{}');
		if (p && typeof p === 'object' && !Array.isArray(p)) v = p;
	} catch {
		/* start again */
	}
	if (folder) v[key] = folder;
	else delete v[key];
	write('gpe-kept-folders', JSON.stringify(v));
};
/** Importer: entries the user hid ("store:id"): a folder that is not a game. */
export const getImportHidden = () => readList('gpe-import-hidden');
export const setImportHidden = (v: string[]) => write('gpe-import-hidden', JSON.stringify(v));

const KEY_NATIVE_INFO = 'gpe-native-gameinfo';

/** Steam's own Game Info drawer on matched non-Steam pages (ours is used when this is off or Steam's does not appear). */
export function getNativeGameInfo(): boolean {
	return read(KEY_NATIVE_INFO) !== 'false';
}

export function setNativeGameInfo(on: boolean) {
	write(KEY_NATIVE_INFO, String(on));
}

const KEY_NATIVE_SUMMARY = 'gpe-native-summary';

/** Steam's Post-Game Summary on non-Steam pages. */
export function getNativeSummary(): boolean {
	return read(KEY_NATIVE_SUMMARY) !== 'false';
}

export function setNativeSummary(on: boolean) {
	write(KEY_NATIVE_SUMMARY, String(on));
}

/**
 * Which kind of game page a feature runs on: `all` (default, how every feature behaved before the switch existed), `steam` (games from Steam's
 * store only) or `nonsteam` (shortcuts only). Same vocabulary as the Links box (`LinksScope`).
 */
export type Scope = LinksScope;
/** A scope that can also be switched off altogether. */
export type ScopeOrOff = Scope | 'off';
export type ScopeFeature = 'fold' | 'tidy' | 'savemenu' | 'tiersound' | 'activity' | 'friends' | 'about';
const KEY_SCOPE = 'gpe-scope-';

export function getScope(feature: ScopeFeature): Scope {
	const v = read(KEY_SCOPE + feature);
	return v === 'nonsteam' || v === 'steam' ? v : 'all';
}

export function setScope(feature: ScopeFeature, scope: Scope) {
	write(KEY_SCOPE + feature, scope);
}

const KEY_FEATURE_GAME = 'gpe-feature-game';

/** One game's own choice for a feature, over the Steam / Non-Steam / Both default: `on`, `off`, or `default`. */
export function getFeatureOverride(appid: number, feature: ScopeFeature): 'default' | 'on' | 'off' {
	try {
		const v = (JSON.parse(read(KEY_FEATURE_GAME) ?? '{}') as Record<string, Record<string, string>>)[String(appid)]?.[feature];
		return v === 'on' || v === 'off' ? v : 'default';
	} catch {
		return 'default';
	}
}

export function setFeatureOverride(appid: number, feature: ScopeFeature, v: 'default' | 'on' | 'off') {
	let all: Record<string, Record<string, string>> = {};
	try {
		all = JSON.parse(read(KEY_FEATURE_GAME) ?? '{}') ?? {};
	} catch {
		all = {};
	}
	const g = (all[String(appid)] ??= {});
	if (v === 'default') delete g[feature];
	else g[feature] = v;
	if (!Object.keys(g).length) delete all[String(appid)];
	write(KEY_FEATURE_GAME, JSON.stringify(all));
}

/** Folding can be off altogether, which `getScope` (Steam / Non-Steam / Both) does not know. */
export const getFoldScope = (): ScopeOrOff => (read(KEY_SCOPE + 'fold') === 'off' ? 'off' : getScope('fold'));
export const setFoldScope = (scope: ScopeOrOff) => write(KEY_SCOPE + 'fold', scope);

/** Which pages get our additions to the play bar (and the tidy page buttons) at all. Play time is counted either way. */
export const getPlaybarFeatures = (): ScopeOrOff => {
	const v = read('gpe-playbar-on');
	return v === 'false' || v === 'off' ? 'off' : v === 'steam' || v === 'nonsteam' ? v : 'all';
};
export const setPlaybarFeatures = (scope: ScopeOrOff) => write('gpe-playbar-on', scope);
const covers = (scope: ScopeOrOff, shortcut: boolean): boolean => breaks.masters || scope === 'all' || scope === (shortcut ? 'nonsteam' : 'steam');
export const playbarFor = (shortcut: boolean): boolean => covers(getPlaybarFeatures(), shortcut);

/** The pages the click defaults are meant for. On the others a left click opens links in Steam, like Steam's own. */
export const getLinkHandling = (): ScopeOrOff => {
	const v = read('gpe-link-handling');
	return v === 'off' || v === 'steam' || v === 'nonsteam' ? v : 'all';
};
export const setLinkHandling = (scope: ScopeOrOff) => write('gpe-link-handling', scope);
export const linkHandlingFor = (shortcut: boolean): boolean => covers(getLinkHandling(), shortcut);

/** Off: none of our sections on non-Steam pages, whatever their own switches say (those keep their value). */
export const getNonSteamWidgets = (): boolean => breaks.masters || read('gpe-nonsteam-widgets') !== 'false';
export const setNonSteamWidgets = (on: boolean) => write('gpe-nonsteam-widgets', String(on));

/** The global Steam / Non-Steam / Both choice alone (what a game's `default` means). */
export const scopeApplies = (feature: ScopeFeature, shortcut: boolean): boolean => {
	if (feature === 'activity') return shortcut && getNewsEnabled();
	if (feature === 'friends') return shortcut && getFriendsBox();
	if (feature === 'about') return getAboutOpenDefault(shortcut);
	if (read(KEY_SCOPE + feature) === 'off') return false;
	const s = getScope(feature);
	return s === 'all' || (s === 'nonsteam') === shortcut;
};

/** Does `feature` apply to this page? A game's own On / Off wins; otherwise the Steam / Non-Steam / Both choice. (`shortcut` = a non-Steam game.) */
export function inScope(feature: ScopeFeature, shortcut: boolean, appid?: number | null): boolean {
	if (appid) {
		const o = getFeatureOverride(appid, feature);
		if (o !== 'default') return o === 'on';
	}
	return scopeApplies(feature, shortcut);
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

const KEY_COMMUNITY_HUB = 'gpe-community-hub';

/** The Community Content widget (Steam's own, from the matched game's community hub) on matched non-Steam pages (default on). */
export function getCommunityHubEnabled(): boolean {
	return read(KEY_COMMUNITY_HUB) !== 'false';
}

export function setCommunityHubEnabled(on: boolean) {
	write(KEY_COMMUNITY_HUB, String(on));
}

/** The box in Steam's Activity to write to friends about the game (default on). */
export const getStatusBox = (): boolean => read('gpe-status-box') !== 'false';
export const setStatusBox = (on: boolean) => write('gpe-status-box', String(on));
/** Steam's "Friends who play" on matched non-Steam pages (default on). */
export const getFriendsBox = (): boolean => read('gpe-friends-box') !== 'false';
export const setFriendsBox = (on: boolean) => write('gpe-friends-box', String(on));
/** Friends of which signed-in stores stand in that box too (default: all). */
export const getFriendStores = (): Array<'xbox' | 'epic' | 'gog'> => (['xbox', 'epic', 'gog'] as const).filter((s) => read('gpe-friends-' + s) !== 'false');
export const setFriendStore = (s: 'xbox' | 'epic' | 'gog', on: boolean) => write('gpe-friends-' + s, String(on));
/** Steam's Workshop box there, for a game that has a Workshop (default on). */
export const getWorkshopBox = (): boolean => read('gpe-workshop-box') !== 'false';
export const setWorkshopBox = (on: boolean) => write('gpe-workshop-box', String(on));
/** Steam's Trading cards and My review there: off unless switched on, both only do something for the Steam copy of a game. */
export const OWNER_BOXES = false;
export const getReviewBox = (): boolean => (read('gpe-review-box') ?? String(OWNER_BOXES)) === 'true';
export const setReviewBox = (on: boolean) => write('gpe-review-box', String(on));
/** Steam's Featured post on top of a matched page, and the owner's own unlocks between the news in Activity. */
export const getFeaturedBox = (): boolean => read('gpe-featured-box') !== 'false';
export const setFeaturedBox = (on: boolean) => write('gpe-featured-box', String(on));
export const getOwnUnlocks = (): boolean => read('gpe-own-unlocks') !== 'false';
export const setOwnUnlocks = (on: boolean) => write('gpe-own-unlocks', String(on));
/** Steam's own DLC box for a store game installed from here (dlcBox.tsx). */
export const getDlcBox = (): boolean => read('gpe-dlc-box') !== 'false';
export const setDlcBox = (on: boolean) => write('gpe-dlc-box', String(on));
export const getCardsBox = (): boolean => (read('gpe-cards-box') ?? String(OWNER_BOXES)) === 'true';
export const setCardsBox = (on: boolean) => write('gpe-cards-box', String(on));

const KEY_TIDY_BUTTONS = 'gpe-tidy-buttons';

/** Game page button row in a fixed order, other plugins' buttons (SG, C+) moved into the Manage menu (default on). */
export function getTidyButtons(): boolean {
	return read(KEY_TIDY_BUTTONS) !== 'false';
}

export function setTidyButtons(on: boolean) {
	write(KEY_TIDY_BUTTONS, String(on));
}

const KEY_EMU_PROFILE = 'gpe-emu-profile';
const KEY_EMU_AUTO = 'gpe-emu-auto';

/**
 * The user's emulator profile: what name, SteamID, language, overlay, ... every emulator should end up with. `keep` / empty leaves a
 * setting alone. Defaults change nothing.
 */
export type EmuProfile = {
	username: string;
	steamidMode: 'keep' | 'mine' | 'custom';
	steamidCustom: string;
	language: string; // 'keep' | 'steam' (Steam's own) | a Steam language name
	overlay: 'keep' | 'on' | 'off';
	offline: 'keep' | 'on' | 'off';
	popups: 'keep' | 'on' | 'off'; // the emulator's own achievement popups
	saves: string; // gbe save folder name ('' = keep)
	avatarMode: 'keep' | 'steam' | 'file'; // the in-game avatar of gbe games: the user's Steam picture, or a picture file
	avatarFile: string;
	/** Any other key of an emulator's ini files, by `family|file|section|key`. A key that is not here is left as each game has it. */
	extra: Record<string, string>;
};

export const EMU_PROFILE_DEFAULT: EmuProfile = { username: '', steamidMode: 'keep', steamidCustom: '', language: 'keep', overlay: 'keep', offline: 'keep', popups: 'keep', saves: '', avatarMode: 'keep', avatarFile: '', extra: {} };

export function getEmuProfile(): EmuProfile {
	try {
		return { ...EMU_PROFILE_DEFAULT, ...(JSON.parse(read(KEY_EMU_PROFILE) ?? '{}') as Partial<EmuProfile>) };
	} catch {
		return { ...EMU_PROFILE_DEFAULT };
	}
}

export function setEmuProfile(p: EmuProfile) {
	write(KEY_EMU_PROFILE, JSON.stringify(p));
}

/** Apply the profile to a game automatically when its page is opened / it gets linked (default off). */
export function getEmuAuto(): boolean {
	return read(KEY_EMU_AUTO) === 'true';
}

export function setEmuAuto(on: boolean) {
	write(KEY_EMU_AUTO, String(on));
}

/** Profile items that are put right on every visit even while "Apply Automatically" is off (a name you always want, a setting you never touch). */
export const EMU_FIELDS = ['username', 'steamid', 'language', 'overlay', 'offline', 'popups', 'saves', 'avatar'] as const;
export type EmuField = (typeof EMU_FIELDS)[number];
export function getEmuAutoFields(): EmuField[] {
	try {
		const v = JSON.parse(read('gpe-emu-auto-fields') ?? '[]');
		return Array.isArray(v) ? EMU_FIELDS.filter((f) => v.includes(f)) : [];
	} catch {
		return [];
	}
}
export function setEmuAutoField(f: EmuField, on: boolean) {
	const cur = new Set(getEmuAutoFields());
	if (on) cur.add(f);
	else cur.delete(f);
	write('gpe-emu-auto-fields', JSON.stringify([...cur]));
}
/** The extra settings (EmuProfile.extra) that are always replaced, by id. */
export function getEmuAutoExtras(): string[] {
	try {
		const v = JSON.parse(read('gpe-emu-auto-extras') ?? '[]');
		return Array.isArray(v) ? v.map(String) : [];
	} catch {
		return [];
	}
}
export function setEmuAutoExtra(id: string, on: boolean) {
	const cur = new Set(getEmuAutoExtras());
	if (on) cur.add(id);
	else cur.delete(id);
	write('gpe-emu-auto-extras', JSON.stringify([...cur]));
}
/** The profile with every item NOT in `fields` set to "keep" (so a plan / difference check only looks at those). */
export function profileOnly(p: EmuProfile, fields: EmuField[]): EmuProfile {
	const k = new Set<string>(fields);
	const autoX = new Set(getEmuAutoExtras());
	return {
		username: k.has('username') ? p.username : '',
		steamidMode: k.has('steamid') ? p.steamidMode : 'keep',
		steamidCustom: p.steamidCustom,
		language: k.has('language') ? p.language : 'keep',
		overlay: k.has('overlay') ? p.overlay : 'keep',
		offline: k.has('offline') ? p.offline : 'keep',
		popups: k.has('popups') ? p.popups : 'keep',
		saves: k.has('saves') ? p.saves : '',
		avatarMode: k.has('avatar') ? p.avatarMode : 'keep',
		avatarFile: p.avatarFile,
		extra: Object.fromEntries(Object.entries(p.extra ?? {}).filter(([id]) => autoX.has(id))),
	};
}

/** "Plugins" and "Themes" entries in Steam's Store menu (default on). */
export const getStoreMenuLinks = (): boolean => read('gpe-store-menu') !== 'false';
/** "Epic Games Store", "GOG" and "itch.io" in the Store menu. */
export const getStorefrontMenu = (): boolean => read('gpe-storefront-menu') !== 'false';
export const setStorefrontMenu = (on: boolean) => write('gpe-storefront-menu', String(on));
export const setStoreMenuLinks = (on: boolean) => write('gpe-store-menu', String(on));

/** Missing achievement lists added (and lists for a corrected match replaced) by themselves, for sure matches only (default on). */
export const getAutoAchLists = (): boolean => read('gpe-auto-ach-lists') !== 'false';
export const setAutoAchLists = (on: boolean) => write('gpe-auto-ach-lists', String(on));

/** "Restart Steam", "Reload UI" and "Restart in Dev Mode" in the Steam menu (default on). */
export const getSteamMenuItems = (): boolean => read('gpe-steam-menu') !== 'false';
export const setSteamMenuItems = (on: boolean) => write('gpe-steam-menu', String(on));

/** "Steam Nativefier" (opens these settings) in the Steam menu, under "Millennium Library Manager" (default on). */
export const getNativefierMenu = (): boolean => read('gpe-nativefier-menu') !== 'false';
export const setNativefierMenu = (on: boolean) => write('gpe-nativefier-menu', String(on));

/** "Restart in Dev Mode" in the Steam menu (default on: it closes Steam and a helper outside Steam's process tree starts it again with -dev). */
export const getDevRestartMenu = (): boolean => read('gpe-devrestart-menu') !== 'false';
export const setDevRestartMenu = (on: boolean) => write('gpe-devrestart-menu', String(on));

/** Steam's hidden Valve Internal menu (default off). */
export const getValveInternal = (): boolean => read('gpe-valve-internal') === 'true';
export const setValveInternal = (on: boolean) => write('gpe-valve-internal', String(on));

/** Press "Continue" by itself on Steam's "Launch Game with custom arguments" question (default off). */
export const getAutoAcceptArgs = (): boolean => read('gpe-autoaccept-args') === 'true';
export const setAutoAcceptArgs = (on: boolean) => write('gpe-autoaccept-args', String(on));

/** History of the pages opened in Steam's own browser: on or off (default on), whether it survives a restart of Steam (default on), the pages. */
export type HistoryItem = { url: string; at: number; own?: boolean };
export const getBrowserHistory = (): boolean => read('gpe-bhistory') !== 'false';
export const setBrowserHistory = (on: boolean) => write('gpe-bhistory', String(on));
/** What a left click on the address does: copy the page's link (default; the right click then opens the history) or open the history. */
export const getBrowserHistoryClick = (): 'copy' | 'menu' => (read('gpe-bhistory-click') === 'menu' ? 'menu' : 'copy');
export const setBrowserHistoryClick = (v: 'copy' | 'menu') => write('gpe-bhistory-click', v);
export const getBrowserHistoryKeep = (): boolean => read('gpe-bhistory-keep') !== 'false';
export const setBrowserHistoryKeep = (on: boolean) => write('gpe-bhistory-keep', String(on));
export const getBrowserHistoryList = (): HistoryItem[] => {
	try {
		const v = JSON.parse(read('gpe-bhistory-list') ?? '[]');
		return Array.isArray(v) ? v.filter((i) => i && typeof i.url === 'string') : [];
	} catch {
		return [];
	}
};
export const setBrowserHistoryList = (items: HistoryItem[]) => write('gpe-bhistory-list', JSON.stringify(items));

/** Library menu extras: "Random Game" (default on) with an optional collection to draw from ('' = every installed game), "Pause / Resume Downloads" (default off). */
export const getRandomMenu = (): boolean => read('gpe-random-menu') !== 'false';
export const setRandomMenu = (on: boolean) => write('gpe-random-menu', String(on));
export const getRandomFrom = (): string => read('gpe-random-from') ?? '';
export const setRandomFrom = (id: string) => write('gpe-random-from', id);
export const getDownloadMenu = (): boolean => read('gpe-dl-menu') === 'true';
export const setDownloadMenu = (on: boolean) => write('gpe-dl-menu', String(on));

/** Free games of the store: look for them (default off), include DLC and software (default off), the games already announced (appid -> time). */
/** Your Games: as covers or as a tight list. */
export const getGamesView = (): 'covers' | 'list' => (read('gpe-games-view') === 'list' ? 'list' : 'covers');
export const setGamesView = (v: 'covers' | 'list') => write('gpe-games-view', v);
export const getFreeGames = (): boolean => read('gpe-free-on') === 'true';
export const setFreeGames = (on: boolean) => write('gpe-free-on', String(on));
/** A pop-up for each new one; off = they are only listed. */
/** Epic, GOG and itch.io give-aways too. */
export const getFreeSeen = (): Record<string, number> => {
	try {
		const v = JSON.parse(read('gpe-free-seen') ?? '{}');
		return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
	} catch {
		return {};
	}
};
export const setFreeSeen = (v: Record<string, number>) => write('gpe-free-seen', JSON.stringify(v));

/** Launch options added to every game while it launches: the text, which games ('all' | 'nonsteam' | 'steam'), the games left out, and the original text of a game whose launch is under way (put back at start-up if Steam quit meanwhile). */
export type LaunchScope = 'all' | 'nonsteam' | 'steam';
export const getLaunchGlobal = (): string => read('gpe-launch-global') ?? '';
export const setLaunchGlobal = (v: string) => write('gpe-launch-global', v.trim());
export const getLaunchGlobalScope = (): LaunchScope => {
	const v = read('gpe-launch-global-scope');
	return v === 'nonsteam' || v === 'steam' ? v : 'all';
};
export const setLaunchGlobalScope = (v: LaunchScope) => write('gpe-launch-global-scope', v);
export const getLaunchGlobalOff = (): number[] => {
	try {
		const v = JSON.parse(read('gpe-launch-global-off') ?? '[]');
		return Array.isArray(v) ? v.map(Number).filter((n) => Number.isFinite(n)) : [];
	} catch {
		return [];
	}
};
export const setLaunchGlobalOff = (list: number[]) => write('gpe-launch-global-off', JSON.stringify(list));
export const getLaunchPending = (): Record<string, string> => {
	try {
		const v = JSON.parse(read('gpe-launch-pending') ?? '{}');
		return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
	} catch {
		return {};
	}
};
export const setLaunchPending = (v: Record<string, string>) => write('gpe-launch-pending', JSON.stringify(v));

/** Artwork backup: where it goes ('' = the default folder in the plugin folder), the daily automatic run (default off), when it last ran. */
export const getArtBackupFolder = (): string => read('gpe-artbackup-folder') ?? '';
export const setArtBackupFolder = (v: string) => write('gpe-artbackup-folder', v.trim());
export const getArtBackupAuto = (): boolean => read('gpe-artbackup-auto') === 'true';
export const setArtBackupAuto = (on: boolean) => write('gpe-artbackup-auto', String(on));
export const getArtBackupLastRun = (): number => Number(read('gpe-artbackup-last')) || 0;
export const setArtBackupLastRun = (t: number) => write('gpe-artbackup-last', String(t));

/** Settings backup (the JSON of the Backup section): where the automatic copies go ('' = the default folder), the daily run (default off), when it last ran, and a hash of what was written last. */
/** Earlier saves: a copy after playing (on unless switched off, as Steam's cloud does it), and the room for automatic copies per save folder in MB (0 = no limit). */
/** itch.io's own dark theme in the store browser. */
export const getItchDark = (): boolean => read('gpe-itch-dark') === 'true';
export const setItchDark = (on: boolean) => write('gpe-itch-dark', String(on));
/** How far the shops are zoomed (Ctrl + wheel in them), 1 = 100 %. */
export const getStoreZoom = (): number => Number(read('gpe-store-zoom')) || 1;
export const setStoreZoom = (z: number) => write('gpe-store-zoom', String(z));
/** Steam's overlay in the games of each store: the default, put into Steam's own switch of every game (steamOverlay.ts). */
export const OVERLAY_STORES = ['epic', 'gog', 'itch', 'xbox'] as const;
export type OverlayStore = (typeof OVERLAY_STORES)[number];
const ovlKey = (s: OverlayStore): string => (s === 'xbox' ? 'gpe-xbox-layer' : 'gpe-steamovl-' + s);
export const getOverlayAll = (): boolean => read('gpe-steamovl') !== 'false';
export const setOverlayAll = (on: boolean) => write('gpe-steamovl', String(on));
export const getOverlayStore = (s: OverlayStore): boolean => read(ovlKey(s)) !== 'false';
export const setOverlayStore = (s: OverlayStore, on: boolean) => write(ovlKey(s), String(on));
export const getOverlayFor = (s: OverlayStore): boolean => getOverlayAll() && getOverlayStore(s);
export const getUpdatesLook = (): boolean => read('gpe-upd-look') !== 'false';
export const setUpdatesLook = (on: boolean) => write('gpe-upd-look', String(on));
export const getUpdatesAuto = (): boolean => read('gpe-upd-auto') === 'true';
export const setUpdatesAuto = (on: boolean) => write('gpe-upd-auto', String(on));
/** Whose saves are copied after playing. Before there was a choice it was one switch (`gpe-saves-auto`), which still says on or off. */
export type SaveWho = 'off' | 'steam' | 'ns' | 'all';
export const getSaveWho = (): SaveWho => {
	const v = read('gpe-saves-who');
	return v === 'off' || v === 'steam' || v === 'ns' || v === 'all' ? v : read('gpe-saves-auto') === 'false' ? 'off' : 'all';
};
export const setSaveWho = (v: SaveWho): void => (write('gpe-saves-who', v), write('gpe-saves-auto', String(v !== 'off')));
export const getSaveCopiesAuto = (): boolean => getSaveWho() !== 'off';
/** What one game does instead of the global default. */
export type SaveRule = { auto?: boolean; cap?: number };
export const getSaveRules = (): Record<string, SaveRule> => {
	try {
		return JSON.parse(read('gpe-saves-game') ?? '{}') ?? {};
	} catch {
		return {};
	}
};
export function setSaveRule(ids: number[], patch: SaveRule): void {
	const all = getSaveRules();
	for (const id of ids) {
		const r = { ...all[id], ...patch };
		if (r.auto === undefined && r.cap === undefined) delete all[id];
		else all[id] = r;
	}
	write('gpe-saves-game', JSON.stringify(all));
}
/** One folder for all backups, each kind in a folder of its own inside it (backupHome.ts). */
export const getBackupHome = (): string => read('gpe-backup-home') ?? '';
export const setBackupHome = (v: string) => write('gpe-backup-home', v.trim());
export const getSaveCopiesCap = (): number => {
	const n = Number(read('gpe-saves-cap') ?? 2048);
	return Number.isFinite(n) && n >= 0 ? n : 2048;
};
export const setSaveCopiesCap = (mb: number) => write('gpe-saves-cap', String(mb));
export const getSetBackupFolder = (): string => read('gpe-setbackup-folder') ?? '';
export const setSetBackupFolder = (v: string) => write('gpe-setbackup-folder', v.trim());
export const getSetBackupAuto = (): boolean => read('gpe-setbackup-auto') === 'true';
export const setSetBackupAuto = (on: boolean) => write('gpe-setbackup-auto', String(on));
export const getSetBackupLastRun = (): number => Number(read('gpe-setbackup-last')) || 0;
export const setSetBackupLastRun = (t: number) => write('gpe-setbackup-last', String(t));
export const getSetBackupHash = (): string => read('gpe-setbackup-hash') ?? '';
export const setSetBackupHash = (h: string) => write('gpe-setbackup-hash', h);

/** Keep a copy of every gbe install's steam_settings in the plugin folder and offer to put missing / changed files back (default on). */
export function getEmuSnapshots(): boolean {
	return read('gpe-emu-snapshots') !== 'false';
}

export function setEmuSnapshots(on: boolean) {
	write('gpe-emu-snapshots', String(on));
}

/** Run the "Set up" steps of a game's emulator widget by themselves when the widget is shown (default off): the optional DLL update never runs on its own. */
export function getEmuAutoSetup(): boolean {
	return read('gpe-emu-autosetup') === 'true';
}

export function setEmuAutoSetup(on: boolean) {
	write('gpe-emu-autosetup', String(on));
}

const KEY_FOLD_STYLE = 'gpe-fold-style';
export type FoldStyle = 'slide' | 'fade' | 'instant';

/**
 * How a widget folds: `slide` (default) only moves the height, `fade` also fades the content, `instant` has no animation.
 * Fading a widget layer under Steam's backdrop blur can paint black on some GPUs / page colours, so the safe one is the default.
 */
export function getFoldStyle(): FoldStyle {
	const v = read(KEY_FOLD_STYLE);
	return v === 'fade' || v === 'instant' ? v : 'slide';
}

export function setFoldStyle(v: FoldStyle) {
	write(KEY_FOLD_STYLE, v);
}

const KEY_VER_STAT = 'gpe-version-stat';
const KEY_VER_ONLINE = 'gpe-version-online';

// ---- play bar: order + hidden items per scope (Steam games / non-Steam games), never per game ----------------------------------------
export type StatScope = 'steam' | 'nonsteam';
const KEY_PB_ORDER = (scope: StatScope) => `gpe-pb-order-${scope}`;
const KEY_PB_HIDDEN = (scope: StatScope) => `gpe-pb-hidden-${scope}`;
const KEY_PB_MIGRATED = 'gpe-pb-migrated';
const stringList = (key: string): string[] | null => {
	const v = readJson<unknown>(key, null);
	return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null;
};

/** Saved order of the play bar items (null: the default order). */
export const getPlaybarOrder = (scope: StatScope): string[] | null => stringList(KEY_PB_ORDER(scope));
export const setPlaybarOrder = (scope: StatScope, ids: string[]) => write(KEY_PB_ORDER(scope), JSON.stringify(ids));

/** Ids of the play bar items the user switched off. The old "Version stat" switch (off) counts as `version` hidden, once, then lives in these lists. */
export function getPlaybarHidden(scope: StatScope): string[] {
	if (read(KEY_PB_MIGRATED) !== '1') {
		write(KEY_PB_MIGRATED, '1');
		if (read(KEY_VER_STAT) === 'false') {
			for (const s of ['steam', 'nonsteam'] as StatScope[]) write(KEY_PB_HIDDEN(s), JSON.stringify([...new Set([...(stringList(KEY_PB_HIDDEN(s)) ?? []), 'version'])]));
		}
	}
	return stringList(KEY_PB_HIDDEN(scope)) ?? [];
}
export const setPlaybarHidden = (scope: StatScope, ids: string[]) => write(KEY_PB_HIDDEN(scope), JSON.stringify(ids));

/** Ask api.steamcmd.net for the newest public build of a Steam game (only the AppID is sent). On by default. */
export const getVersionOnline = (): boolean => read(KEY_VER_ONLINE) !== 'false';

// ---- the Version stat's looks ----------------------------------------------------------------------------------------------
/** "Build 4710954" (on) or just "4710954". */
export const getVersionPrefix = (): boolean => read('gpe-ver-prefix') !== 'false';

/** The soft light that follows the pointer in the settings and profile windows. Off by default; a new key so
 *  everyone who had the old default-on value starts with it off. */
export const getSpotlight = (): boolean => read('gpe-spotlight-on') === 'true';
export const setSpotlight = (v: boolean) => write('gpe-spotlight-on', String(v));
/** The game's artwork, blurred, under the sidebar and the top bar of the settings window. On by default. */
/** How a page of the settings turns into the next one (moves.ts), and how fast. */
export type PageMove = 'deal' | 'slide' | 'cube';
export type MovePace = 'slow' | 'normal' | 'fast';
const oneOf = <T extends string>(all: readonly T[], v: string | null): T => (all.includes(v as T) ? (v as T) : all[0]);
export const getPageMove = (): PageMove => oneOf(['deal', 'slide', 'cube'], read('gpe-page-move'));
export const setPageMove = (v: PageMove) => write('gpe-page-move', v);
export const getMovePace = (): MovePace => oneOf(['normal', 'slow', 'fast'], read('gpe-move-pace'));
export const setMovePace = (v: MovePace) => write('gpe-move-pace', v);

export const getBackdrop = (): boolean => read('gpe-backdrop') !== 'false';
export const setBackdrop = (v: boolean) => write('gpe-backdrop', String(v));
/** The "latest" / "update" note after a Steam game's build number (on by default; its colour stays either way). */
export const getVersionNote = (): boolean => read('gpe-ver-note') !== 'false';
/** A long value wraps onto a second line (default) or is cut with an ellipsis (the full text stays in the tooltip). */
export const getVersionLong = (): 'wrap' | 'cut' => (read('gpe-ver-long') === 'cut' ? 'cut' : 'wrap');

/** A version the user typed for one non-Steam game (beats every detection). */
export const getManualVersion = (appid: number): string => readJson<Record<string, string>>('gpe-ver-manual', {})[String(appid)] ?? '';
export function setManualVersion(appid: number, text: string) {
	const m = readJson<Record<string, string>>('gpe-ver-manual', {});
	if (text.trim()) m[String(appid)] = text.trim().slice(0, 40);
	else delete m[String(appid)];
	write('gpe-ver-manual', JSON.stringify(m));
}

const KEY_SIZE_FEED = 'gpe-size-feed';

/** Switched off for good: our own Size on Disk stat replaced the other plugin. The code and its settings row stay (commented out in settings.tsx) in case it is ever wanted again. */
const SIZE_FEED_AVAILABLE = false;

/** Hand the Size on Disk plugin the folder of every non-Steam game it does not know yet (so its size shows up reliably). Needs SIZE_FEED_AVAILABLE. */
export const getSizeFeed = (): boolean => SIZE_FEED_AVAILABLE && read(KEY_SIZE_FEED) !== 'false';

const KEY_ART_AUTO = 'gpe-art-auto-update';

/** When a game page opens, refresh the official artwork this plugin applied if Steam's picture changed since (never touches custom art). Off by default. */
/** Big artwork (over 8 MB, mostly animated) is saved lighter (slimArt.ts) before Steam stores it: on unless switched off. */
export const getSlimArt = (): boolean => read('gpe-art-slim') !== 'false';
export const setSlimArt = (on: boolean) => write('gpe-art-slim', String(on));
const KEY_ART_MATCH = 'gpe-art-on-match';
/** Official artwork for the empty slots of a non-Steam game the moment it is matched (autoArt.ts). */
export const getArtOnMatch = (): boolean => read(KEY_ART_MATCH) === 'true';
export const setArtOnMatch = (v: boolean) => write(KEY_ART_MATCH, String(v));

/** Where artwork for many games comes from, and which pictures it may replace (autoArt.ts). All off: Steam's pictures, empty places only. */
const artFlag = (key: string) => ({ get: (): boolean => read(key) === 'true', set: (v: boolean) => write(key, String(v)) });
export const artPreferSgdb = artFlag('gpe-art-prefer-sgdb');
/** On: only the preferred source; what it does not have stays empty. */
export const artNoFallback = artFlag('gpe-art-no-fallback');
/** On: the settings window wears the artwork of the game the Overview's box tells about, whatever is picked in About (overviewArt.ts). */
export const influenceArt = artFlag('gpe-overview-art');
/** The box at the right of the Overview's banner is folded away, so its picture shows. */
const folded = artFlag('gpe-overview-folded');
export const overviewFolded = {
	/** A check tries it out here: one that is cut off half-way must not leave the owner's box open. */
	trial: undefined as boolean | undefined,
	get: (): boolean => overviewFolded.trial ?? folded.get(),
	set: (v: boolean): void => void (overviewFolded.trial === undefined ? folded.set(v) : (overviewFolded.trial = v)),
};
/** Which card that box shows (libraryCards.ts); '' = another one each time the window opens. */
export const overviewCard = { get: (): string => read('gpe-overview-card') ?? '', set: (v: string) => write('gpe-overview-card', v) };
/** The year whose Steam anniversary was shown with confetti already (anniversary.tsx). */
export const anniversarySeen = { get: (): string => read('gpe-anniversary-seen') ?? '', set: (v: string) => write('gpe-anniversary-seen', v) };
export const artReplaceOfficial = artFlag('gpe-art-replace-official');
export const artReplaceCustom = artFlag('gpe-art-replace-custom');
export const artReplaceStylized = artFlag('gpe-art-replace-stylized');

const KEY_LOGO_OURS = 'gpe-logo-ours';
/** Our logo editor and the positions saved with it; off = Steam's own "Adjust Logo Position" (the saved positions are kept for later). */
export const getOwnLogo = (): boolean => read(KEY_LOGO_OURS) !== 'false';
export const setOwnLogo = (v: boolean) => write(KEY_LOGO_OURS, String(v));

export const getArtAutoUpdate = (): boolean => read(KEY_ART_AUTO) === 'true';
export const setArtAutoUpdate = (v: boolean) => write(KEY_ART_AUTO, String(v));

const KEY_ICON_LOCKS = 'gpe-icon-locks';

/** Games whose list icon is locked ("do not replace"): the saved icon is always what the list shows (libraryList.ts). */
export function getIconLocks(): Record<string, true> {
	try {
		const raw = JSON.parse(read(KEY_ICON_LOCKS) ?? '{}');
		return raw && typeof raw === 'object' ? raw : {};
	} catch {
		return {};
	}
}

export const isIconLocked = (appid: number) => !!getIconLocks()[String(appid)];

export function setIconLocked(appid: number, on: boolean) {
	const locks = getIconLocks();
	if (on) locks[String(appid)] = true;
	else delete locks[String(appid)];
	write(KEY_ICON_LOCKS, JSON.stringify(locks));
}

// ---- collapsible widgets ----------------------------------------------------------------------------------------------

export type PagePersist = 'default' | 'on' | 'off';
const KEY_COLLAPSE_PERSIST = 'gpe-collapse-persist';
const KEY_COLLAPSE_PAGE = 'gpe-collapse-page';
const KEY_COLLAPSE_STATE = 'gpe-collapse-state';

function readJson<T>(key: string, fallback: T): T {
	try {
		const raw = read(key);
		return raw ? (JSON.parse(raw) as T) : fallback;
	} catch {
		return fallback;
	}
}

/** The global default: do collapsed widgets stay collapsed the next time a game page opens? (default on) */
export function getCollapsePersist(): boolean {
	return read(KEY_COLLAPSE_PERSIST) !== 'false';
}

export function setCollapsePersist(on: boolean) {
	write(KEY_COLLAPSE_PERSIST, String(on));
}

/** Per-game override of that default. */
export function getPagePersist(appid: number): PagePersist {
	const v = readJson<Record<string, PagePersist>>(KEY_COLLAPSE_PAGE, {})[String(appid)];
	return v === 'on' || v === 'off' ? v : 'default';
}

export function setPagePersist(appid: number, v: PagePersist) {
	const all = readJson<Record<string, PagePersist>>(KEY_COLLAPSE_PAGE, {});
	if (v === 'default') delete all[String(appid)];
	else all[String(appid)] = v;
	write(KEY_COLLAPSE_PAGE, JSON.stringify(all));
}

const KEY_TOAST_GAME = 'gpe-toast-game';

/**
 * Per-game choice for unlock toasts (game page menu > Game): `now` shows them at once whatever the screen holds, `close` keeps every
 * toast of this game back until it closes (for a game that drops out of fullscreen even when the fullscreen check misses it), `default`
 * follows the setting "When a game is fullscreen".
 */
export type GameToastMode = 'default' | 'now' | 'close';

export function getGameToastMode(appid: number): GameToastMode {
	const v = readJson<Record<string, GameToastMode>>(KEY_TOAST_GAME, {})[String(appid)];
	return v === 'now' || v === 'close' ? v : 'default';
}

export function setGameToastMode(appid: number, v: GameToastMode) {
	const all = readJson<Record<string, GameToastMode>>(KEY_TOAST_GAME, {});
	if (v === 'default') delete all[String(appid)];
	else all[String(appid)] = v;
	write(KEY_TOAST_GAME, JSON.stringify(all));
}

const KEY_EMU_SHOW = 'gpe-emu-show';
const KEY_EMU_SHOW_DEFAULT = 'gpe-emu-show-default';

/** Show the Emulator widget on the game page all the time (else it only unfolds together with the page settings). Off unless chosen. */
export const getEmuShowDefault = (): boolean => read(KEY_EMU_SHOW_DEFAULT) === 'true';
export const setEmuShowDefault = (v: boolean) => write(KEY_EMU_SHOW_DEFAULT, String(v));

/** Per-game override of that default. */
export function getEmuShow(appid: number): PagePersist {
	const v = readJson<Record<string, PagePersist>>(KEY_EMU_SHOW, {})[String(appid)];
	return v === 'on' || v === 'off' ? v : 'default';
}

export function setEmuShow(appid: number, v: PagePersist) {
	const all = readJson<Record<string, PagePersist>>(KEY_EMU_SHOW, {});
	if (v === 'default') delete all[String(appid)];
	else all[String(appid)] = v;
	write(KEY_EMU_SHOW, JSON.stringify(all));
}

export function emuAlwaysShown(appid: number): boolean {
	const v = getEmuShow(appid);
	return v === 'default' ? getEmuShowDefault() && getNonSteamWidgets() : v === 'on';
}

/** Whether this game page remembers which widgets are collapsed. */
export function pagePersists(appid: number): boolean {
	const v = getPagePersist(appid);
	return v === 'default' ? getCollapsePersist() : v === 'on';
}

/** Saved collapsed widgets of one game page (section key -> true). */
export function getCollapsedSections(appid: number): Record<string, true> {
	return readJson<Record<string, Record<string, true>>>(KEY_COLLAPSE_STATE, {})[String(appid)] ?? {};
}

export function setCollapsedSections(appid: number, sections: Record<string, true>) {
	const all = readJson<Record<string, Record<string, true>>>(KEY_COLLAPSE_STATE, {});
	if (Object.keys(sections).length) all[String(appid)] = sections;
	else delete all[String(appid)];
	write(KEY_COLLAPSE_STATE, JSON.stringify(all));
}

export { PLUGIN_VERSION } from './appversion'; // generated from millennium.toml

/** Things that are the user's data or remembered work, not display preferences: saved icons / locks, the missing-exe cache, which news were seen, per-game fold memory and the emulator profile survive "Reset Preferences". */
const KEEP_ON_RESET = ['gpe-icon-', 'gpe-art-applied', 'gpe-renames', 'gpe-feature-game', 'gpe-missing-cache', 'gpe-news-seen', 'gpe-collapse-state', 'gpe-collapse-page', 'gpe-emu-show', 'gpe-emu-profile', 'gpe-steamovl-done'];

/** Forgets every UI preference this plugin stores in localStorage (`gpe-*`). Presets, AppID matches and backups live in the backend and are untouched. */
export function resetPrefs() {
	try {
		Object.keys(localStorage)
			.filter((k) => k.startsWith('gpe-') && !KEEP_ON_RESET.some((p) => k === p || k.startsWith(p)))
			.forEach((k) => localStorage.removeItem(k));
	} catch (e) {
		console.warn('[GamePageEnhancer] could not reset preferences: ' + String(e));
	}
}

/** The Setup window has been shown (it opens by itself once). */
export const setSetupSeen = () => write('gpe-setup-seen', 'true');

// ---- update checks (updates.ts) ----
const KEY_UPD_CHECKS = 'gpe-upd-checks';
const KEY_UPD_SKIP = 'gpe-upd-skip';

/** Look for newer versions of the plugin and its modules (at start and every 6 h). Default on. */
export const getUpdateChecks = (): boolean => read(KEY_UPD_CHECKS) !== 'false';
export const setUpdateChecks = (on: boolean) => write(KEY_UPD_CHECKS, String(on));

function idMap(key: string): Record<string, string> {
	try {
		const m = JSON.parse(read(key) ?? '{}');
		return m && typeof m === 'object' ? m : {};
	} catch {
		return {};
	}
}
/** The version the user chose to skip, per item id ('plugin', 'stylizer', 'gbe'). */
export const getUpdateSkipped = (): Record<string, string> => idMap(KEY_UPD_SKIP);
export function setUpdateSkipped(id: string, version: string | null) {
	const m = idMap(KEY_UPD_SKIP);
	if (version) m[id] = version;
	else delete m[id];
	write(KEY_UPD_SKIP, JSON.stringify(m));
}
/** An update that is installed on disk but not running yet (Steam has to restart): the version, per item id. Cleared once the running plugin reports it. */
const KEY_UPD_PENDING = 'gpe-upd-pending';
export const getUpdatePending = (): Record<string, string> => idMap(KEY_UPD_PENDING);
export function setUpdatePending(id: string, version: string | null) {
	const m = idMap(KEY_UPD_PENDING);
	if (version) m[id] = version;
	else delete m[id];
	write(KEY_UPD_PENDING, JSON.stringify(m));
}
