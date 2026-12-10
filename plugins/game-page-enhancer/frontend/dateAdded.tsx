import { registerStat } from './playbarHost';
import { box } from './playbarPlaytime';

/**
 * "Added <date>" in the play bar of a Steam game: when it entered the library (`rt_purchased_time`). The play bar host mounts it in both stats
 * rows (page and sticky bar), orders it last and hides it from the Play bar settings. Non-Steam games have no such date anywhere
 * (`rt_purchased_time` is 0 and shortcuts.vdf stores none), so they get no card rather than a guessed one.
 * Idea and the use of Steam's own label from the "Date added" plugin (MIT).
 */

const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4M12 12.5v5M9.5 15h5"/></svg>';
const TOKEN = '#AppProperties_Dlc_DateAdded';

function label(): string {
	try {
		const t = (window as any).LocalizationManager?.LocalizeString?.(TOKEN);
		return typeof t === 'string' && t && !t.startsWith('#') ? t : 'Added';
	} catch {
		return 'Added';
	}
}

type Info = { text: string; tip: string };

function addedAt(appid: number): Info | null {
	if ((window as any).PLUGIN_LIST?.['date-added']) return null; // the stand-alone plugin already shows it
	const t = (window as any).appStore?.GetAppOverviewByAppID?.(appid)?.rt_purchased_time;
	if (typeof t !== 'number' || t <= 0) return null;
	const d = new Date(t * 1000);
	return { text: d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }), tip: d.toLocaleString() };
}

registerStat<Info>({
	id: 'dateadded',
	label: 'Date added',
	scopes: ['steam'],
	build: (doc, info) => box(doc, label(), ICON, info),
	compute: async (appid) => addedAt(appid),
});

// debugging aid (CDP): `__gpeDateAdded(appid)`
(globalThis as any).__gpeDateAdded = addedAt;
