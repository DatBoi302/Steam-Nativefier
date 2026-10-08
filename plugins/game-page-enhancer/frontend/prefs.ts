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
const KEY_OFFICIAL_NAMES = 'gpe-official-names';
const KEY_ABOUT_OPEN = 'gpe-about-open-default';
const KEY_NO_OFFICIAL_NAME = 'gpe-no-official-name'; // per-game opt-outs, JSON number[]

/** Which game pages get the right-column Links box (the extra links: Nexus, SteamDB, ...). */
export function getLinksScope(): LinksScope {
	const v = read(KEY_LINKS_SCOPE);
	return v === 'nonsteam' || v === 'steam' ? v : 'all';
}

export function setLinksScope(scope: LinksScope) {
	write(KEY_LINKS_SCOPE, scope);
}

/** Show a matched non-Steam game's official Steam title in place of its shortcut name (default on; per-game opt-out from the page's gear). */
export function getOfficialNames(): boolean {
	return read(KEY_OFFICIAL_NAMES) !== 'false';
}

export function setOfficialNames(on: boolean) {
	write(KEY_OFFICIAL_NAMES, String(on));
}

export function getAboutOpenDefault(): boolean {
	return read(KEY_ABOUT_OPEN) === 'true';
}

export function setAboutOpenDefault(open: boolean) {
	write(KEY_ABOUT_OPEN, String(open));
}

export function getOfficialNameOptOuts(): number[] {
	try {
		const parsed = JSON.parse(read(KEY_NO_OFFICIAL_NAME) ?? '[]');
		return Array.isArray(parsed) ? parsed.filter((n): n is number => typeof n === 'number') : [];
	} catch {
		return [];
	}
}

export function setOfficialNameOptOut(appid: number, optOut: boolean) {
	const set = new Set(getOfficialNameOptOuts());
	if (optOut) set.add(appid);
	else set.delete(appid);
	write(KEY_NO_OFFICIAL_NAME, JSON.stringify(Array.from(set)));
}
