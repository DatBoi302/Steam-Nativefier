import { asJson } from './bridge';
import { breaks } from './diag/breaks';
import { getOverride, isShortcutApp, retryLoad } from './matchStore';
import type { LinkDescriptor } from './openLink';
import { foldAccents } from './plainText';

/**
 * Link-button presets + per-game on/off state (module-level cache, loaded at
 * startup and after every change so rendering can stay synchronous).
 */

export type Preset = { name: string; url_template: string; enabled_by_default?: boolean; default?: boolean };
type GameState = { preset_overrides?: Record<string, boolean>; slug_override?: string };

let presetCache: Preset[] = [];
let gameStateCache: Record<string, GameState> = {};

/** What a preset is called on screen. The stored name stays the key (saved choices and the back-end migration match on it). */
export const presetLabel = (name: string): string => (name === 'CS.RIN.RU' ? 'Community forum' : name);

export function getPresetCache(): Preset[] {
	return presetCache;
}

function loadPresets(): Promise<boolean> {
	return backend
		.get_all_preset_data()
		.then(asJson<{ presets: Preset[]; game_state: Record<string, GameState> }>)
		.then((data) => {
			presetCache = Array.isArray(data.presets) ? data.presets : [];
			gameStateCache = data.game_state && !Array.isArray(data.game_state) ? data.game_state : {};
			return true;
		})
		.catch((e: unknown) => {
			console.error('[GamePageEnhancer] get_all_preset_data FAILED: ' + String(e));
			return false;
		});
}

export function refreshPresetCache(): Promise<void> {
	return loadPresets().then(() => void window.dispatchEvent(new Event('gpe-links'))); // the Links box on the page draws itself again
}

/** Start-up load: if the backend does not answer, tries again in the background and calls `onRecovered` once it worked. Always resolves. */
export function loadPresetsWithRetry(onRecovered?: () => void): Promise<void> {
	return loadPresets().then((ok) => {
		if (!ok) retryLoad(loadPresets, onRecovered);
	});
}

function slugify(name: string): string {
	return foldAccents(name)
		.replace(/'/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
}

/**
 * Fills a preset template; every occurrence of a token is replaced.
 *   {query}    URL-encoded game name (spaces as %20)
 *   {plus}     URL-encoded game name with spaces as + (WordPress-style `?s=Drop+Command` searches)
 *   {slug}     hyphenated lowercase name           (wiki pages)
 *   {underscore} name with _ for spaces, case kept (Wikipedia/Fandom: /wiki/Half-Life_2)
 *   {compact}  lowercase letters+digits only
 *   {nexus}    the game's real Nexus Mods domain (looked up from Nexus's public
 *              game list by the backend -- cached below; falls back to {compact})
 *   {appid}    the game's REAL Steam AppID
 */
// name -> Nexus domain, kept between Steam starts: the right-column links wait for it, and the backend's first lookup of a session
// decodes a 1.7 MB index (~1 s, the backend answers nothing else meanwhile). A name not found is not kept (asked again next start).
const NEXUS_KEY = 'gpe-nexus-domains-v1';
const nexusDomains = new Map<string, string>(
	(() => {
		try {
			const raw = JSON.parse(localStorage.getItem(NEXUS_KEY) ?? '{}');
			return raw && typeof raw === 'object' ? (Object.entries(raw).filter(([, v]) => typeof v === 'string') as [string, string][]) : [];
		} catch {
			return [];
		}
	})(),
);
function keepNexus() {
	try {
		localStorage.setItem(NEXUS_KEY, JSON.stringify(Object.fromEntries([...nexusDomains].slice(-400))));
	} catch {
		/* a convenience copy */
	}
}

function compactName(name: string): string {
	return foldAccents(name).replace(/[^a-z0-9]/g, '');
}

export function applyTemplate(template: string, appid: number, displayName: string): string | null {
	if (!TOKEN_PATTERN.test(template)) return template; // a plain address: the same on every game
	if (!displayName) return null; // never emit a broken "search for nothing" URL
	return template
		.split('{underscore}')
		.join(encodeURIComponent(displayName.trim().replace(/\s+/g, '_')))
		.split('{slug}')
		.join(slugify(displayName))
		.split('{compact}')
		.join(compactName(displayName))
		.split('{nexus}')
		.join(nexusDomains.get(compactName(displayName)) || compactName(displayName))
		.split('{plus}')
		.join(encodeURIComponent(displayName).replace(/%20/g, '+'))
		.split('{query}')
		.join(encodeURIComponent(displayName))
		.split('{appid}')
		.join(String(appid));
}

export const TOKEN_PATTERN = /\{(query|plus|slug|underscore|compact|nexus|appid)\}/;

/** The file a link starts, null for a web address. Such a link is kept as `"C:\\path\\file.exe" arguments`. */
export const programOf = (address: string): string | null => (breaks.linkfile ? null : /^"((?:[a-z]:[\\/]|\\\\)[^"]+)"/i.exec(address)?.[1] ?? null);
export const fileName = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
/** A path as it was typed or picked, with or without quotes; what follows a program's name is what it gets told. */
function readFile(t: string): string | null {
	const [, path, args] = /^"([^"]+)"\s*(.*)$/.exec(t) ?? /^([^"]+?\.(?:exe|com|bat|cmd|lnk|ahk|jar))(?:\s+(.*))?$/i.exec(t) ?? [, t, ''];
	return path && /^(?:[a-z]:[\\/]|\\\\)[^"<>|?*]*$/i.test(path) ? `"${path.replace(/\//g, '\\')}"${args ? ` ${args}` : ''}` : null;
}

/** What was typed as a link: a file on this PC, or an address with or without {tokens}; the https:// may be left out. Null when it is neither. */
export function readLink(typed: string): string | null {
	const t = typed.trim();
	if (/^"|^[a-z]:[\\/]|^\\\\/i.test(t)) return readFile(t);
	const url = /^[a-z][a-z0-9+.-]*:/i.test(t) && !/^[\w.-]+:\d+(\/|$)/.test(t) ? t : `https://${t.replace(/^\/\//, '')}`;
	return /^https?:\/\/[^\s/]*[^\s/.][^\s]*$/i.test(url) && /^https?:\/\/([^/?#]*\.[^/?#]+|localhost|[^/?#]*\{)/i.test(url) ? url : null;
}

/** Looks up (and caches) a game's Nexus Mods domain so `{nexus}` can be filled in synchronously afterwards. Never rejects. */
export function ensureNexus(name: string): Promise<void> {
	const key = compactName(name);
	if (!key || nexusDomains.has(key)) return Promise.resolve();
	return backend
		.resolve_nexus(name)
		.then((r) => {
			const domain = (r as unknown as { domain?: string })?.domain;
			if (domain) {
				nexusDomains.set(key, domain);
				keepNexus();
			}
		})
		.catch((e: unknown) => console.warn('[GamePageEnhancer] resolve_nexus failed: ' + String(e)));
}

/** Resolve whatever async lookups the enabled templates need (currently the Nexus domain), so the synchronous renderers can use them. */
export function prepareLinks(appid: number, displayName: string): Promise<void> {
	const name = gameStateCache[String(appid)]?.slug_override || displayName;
	const needsNexus = presetCache.some((p) => p.url_template.includes('{nexus}') && isPresetEnabledFor(appid, p));
	return needsNexus ? ensureNexus(name) : Promise.resolve();
}

/** A template filled in for a sample/current game -- for live previews in the UI. */
export function previewTemplate(template: string, appid: number, name: string): Promise<string | null> {
	return (template.includes('{nexus}') ? ensureNexus(name) : Promise.resolve()).then(() => applyTemplate(template, appid, name));
}

export function isPresetEnabledFor(appid: number, p: Preset): boolean {
	return gameStateCache[String(appid)]?.preset_overrides?.[p.name] ?? p.enabled_by_default ?? false;
}

/** The links to show for a page: every preset enabled for it, filled in. A non-Steam game with no match skips `{appid}` templates (its own id is meaningless to those sites). */
/** A link that needs the game's Steam number, on a game that is matched to none: it is not on the page, whatever is chosen. */
export const needsMatch = (appid: number, template: string): boolean => isShortcutApp(appid) && getOverride(appid) === undefined && template.includes('{appid}');
export function getLinksForApp(appid: number, displayName: string): LinkDescriptor[] {
	const state = gameStateCache[String(appid)];
	const nameForTemplate = state?.slug_override || displayName;
	const matched = getOverride(appid);
	const realAppid = matched ?? appid;
	const links: LinkDescriptor[] = [];
	for (const p of presetCache) {
		if (!isPresetEnabledFor(appid, p)) continue;
		if (needsMatch(appid, p.url_template)) continue;
		if (programOf(p.url_template)) {
			links.push({ label: presetLabel(p.name), httpUrl: '', file: p });
			continue;
		}
		const httpUrl = applyTemplate(p.url_template, realAppid, nameForTemplate);
		if (httpUrl) links.push({ label: presetLabel(p.name), httpUrl, from: p });
	}
	return links;
}

/** Run diagnostics: a game's own choices as they are kept, to put them back after a test. */
export const keptLinks = (appid: number): GameState => gameStateCache[String(appid)] ?? {};
export const putLinks = (appid: number, kept: GameState): Promise<void> => backend.set_game_preset_state(String(appid), kept).then(refreshPresetCache);

/** Turn one preset on/off for one game only. */
export function setPresetForGame(appid: number, presetName: string, enabled: boolean): Promise<void> {
	const current = gameStateCache[String(appid)] ?? {};
	const record: GameState = {
		...current,
		preset_overrides: { ...(current.preset_overrides ?? {}), [presetName]: enabled },
	};
	return backend.set_game_preset_state(String(appid), record).then(refreshPresetCache);
}

/** Add a new preset. `allGames = false` makes it default-off and turns it on for just `appid`. */
export function addPreset(name: string, template: string, allGames: boolean, appid: number): Promise<void> {
	return backend
		.save_preset(name, template, allGames)
		.then(() => (allGames ? undefined : setPresetForGame(appid, name, true)))
		.then(refreshPresetCache);
}
