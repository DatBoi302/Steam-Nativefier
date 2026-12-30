/**
 * Words that also stand on Steam's own pages, in the language Steam runs in: Steam's own texts are asked for them, so there is nothing to
 * translate and nothing to keep up to date. A word Steam no longer has stays English.
 */
import { breaks } from './diag/breaks';
const TOKENS: Record<string, string> = {
	'Store Page': 'AppDetails_Links_Store',
	DLC: 'AppDetails_Links_DLC',
	'Community Hub': 'AppDetails_Links_Community',
	'Points Shop': 'AppDetails_Links_PointsShop',
	Discussions: 'AppDetails_Link_Discussions',
	Guides: 'AppDetails_Link_Guides',
	Workshop: 'AppDetails_Link_Workshop',
	Market: 'AppDetails_Link_Market',
	Support: 'AppDetails_Link_Support',
	'Size on Disk': 'Library_SortBySizeOnDisk',
	Players: 'RemotePlay_Players',
	Today: 'Time_Today',
	Yesterday: 'Time_Yesterday',
	'View DLC In Store': 'AppDetails_ViewStoreDLC',
	'View more in Store': 'AppProperties_Dlc_ViewInStore',
	'Search...': 'AppProperties_Dlc_Search',
	Install: 'AppProperties_Dlc_Installed',
	Name: 'AppProperties_Dlc_Name',
	Added: 'AppProperties_Dlc_DateAdded',
	Size: 'AppProperties_Dlc_SizeDisk',
	'Installed Files': 'AppProperties_LocalFilesPage',
	News: 'Menu_News',
	Links: 'AppDetails_SectionTitle_Links',
	Achievements: 'AppDetails_SectionTitle_Achievements',
	'Locked Achievements': 'AppDetails_Achievements_Locked',
	'View My Achievements': 'AppDetails_ViewAllAchievements',
	"You've unlocked %1$s/%2$s": 'AppDetails_PlayerUnlockedPercent',
};

export function steamWord(english: string, ...args: Array<string | number>): string {
	const fill = (s: string) => s.replace(/%(\d)\$s/g, (_m, n) => String(args[Number(n) - 1] ?? ''));
	try {
		const t = TOKENS[english] && (globalThis as any).LocalizationManager?.LocalizeString?.('#' + TOKENS[english]);
		if (typeof t === 'string' && t && !t.startsWith('#') && args.every((_a, i) => t.includes(`%${i + 1}$s`))) return fill(t);
	} catch {
		/* English then */
	}
	return fill(english);
}

/** The language Steam's own dates are in (its setting, not the PC's). */
export function steamLocales(): string[] | undefined {
	try {
		const l = !breaks.dates && (globalThis as any).LocalizationManager?.GetPreferredLocales?.();
		return Array.isArray(l) && l.length ? l : undefined;
	} catch {
		return undefined;
	}
}

/** A day the way Steam writes it: "Dec 7", with `long` "December 7"; another year is always short, "Feb 26, 2025". */
export function steamDate(epoch: number, long = false, now = new Date()): string {
	const d = new Date(epoch * 1000);
	if (isNaN(+d)) return '';
	const same = d.getFullYear() === now.getFullYear();
	return d.toLocaleDateString(steamLocales(), { month: long && same ? 'long' : 'short', day: 'numeric', ...(same ? {} : { year: 'numeric' }) });
}

/** For Run diagnostics: the words Steam does not know any more. */
export const lostWords = (): string[] =>
	Object.entries(TOKENS)
		.filter(([, t]) => {
			const s = (globalThis as any).LocalizationManager?.LocalizeString?.('#' + t);
			return !s || String(s).startsWith('#');
		})
		.map(([w]) => w);
