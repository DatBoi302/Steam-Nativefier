/**
 * Steam's visible words, looked up by localisation token instead of matched as English text. Steam writes its menu items and headings in
 * the user's language, so a plugin that tests `/browse local files/i` only works on English Steam (and stops when Valve rewords a label).
 * Every label the plugin recognises is declared here once: the English fallback is used only when the token is missing, and Run
 * diagnostics (`loc.labels`) checks every token below, so a renamed token shows up there instead of as a feature that quietly vanished.
 */

export const STEAM_LABELS = {
	libraryTab: ['#Menu_Library', 'Library'],
	browseLocalFiles: ['#GameAction_BrowseLocalFiles', 'Browse local files'],
	desktopShortcut: ['#GameAction_CreateDesktopShortcut', 'Add desktop shortcut'],
	hideGame: ['#GameAction_AddToHidden', 'Hide this game'],
	install: ['#GameAction_Install', 'Install'],
	adjustLogo: ['#CustomArt_EditLogoPosition', 'Adjust Logo Position'],
	clearBackground: ['#CustomArt_ClearCustomBackground', 'Clear Custom Background'],
	clearLogo: ['#CustomArt_ClearCustomLogo', 'Clear Custom Logo'],
	setBackground: ['#CustomArt_SetCustomBackground', 'Set Custom Background'],
	setLogo: ['#CustomArt_SetCustomLogo', 'Set Custom Logo'],
	activity: ['#AppDetails_SectionTitle_Activity', 'Activity'],
	featured: ['#AppActivity_FeaturedEvent', 'Featured'],
} as const satisfies Record<string, readonly [string, string]>;

export type SteamLabel = keyof typeof STEAM_LABELS;

/** Steam's text for a token in the current language, or `fallback` when the token does not resolve. */
export function localized(token: string, fallback: string): string {
	try {
		const t = (globalThis as any).LocalizationManager?.LocalizeString?.(token);
		return typeof t === 'string' && t && !t.startsWith('#') ? t : fallback;
	} catch {
		return fallback;
	}
}

/** The words Steam shows for one of our labels (the English words when the token is missing). */
export function labelText(key: SteamLabel): string {
	const [token, fallback] = STEAM_LABELS[key];
	return localized(token, fallback);
}

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

/** True when the element's text is exactly Steam's words for the label (or the English ones, so a token that fails still works on English Steam). */
export function isLabel(el: Element | null | undefined, key: SteamLabel): boolean {
	const text = norm(el?.textContent);
	return !!text && (text === norm(labelText(key)) || text === norm(STEAM_LABELS[key][1]));
}

/** The first of `items` whose text is one of the labels. */
export function findByLabel<T extends Element>(items: readonly T[], ...keys: SteamLabel[]): T | undefined {
	return items.find((i) => keys.some((k) => isLabel(i, k)));
}

/** Does any element's text contain one of the labels (a menu holding "Clear Custom Logo" and so on)? */
export function textHasLabel(el: Element | null | undefined, ...keys: SteamLabel[]): boolean {
	const text = norm(el?.textContent);
	return !!text && keys.some((k) => text.includes(norm(labelText(k))) || text.includes(norm(STEAM_LABELS[k][1])));
}
