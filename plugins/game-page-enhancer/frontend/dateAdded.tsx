import { steamLocales } from './steamWords';
import { asJson } from './bridge';
import { registerStat } from './playbarHost';
import { box } from './playbarPlaytime';

/**
 * "Added <date>" in the play bar: when a game entered the library. The play bar host mounts it in both stats rows (page and sticky bar),
 * orders it last and hides it from the Play bar settings.
 * - Steam games: `rt_purchased_time`.
 * - Non-Steam games: Steam keeps no such date, so we record one (backend `date_added.json`, written once per shortcut, never changed).
 *   Shortcuts that existed before recording began get an estimate: their last-played date, else the day recording began; the card's
 *   tooltip says so. New shortcuts are recorded at start-up and when their page is first opened.
 * Idea and the use of Steam's own label from the "Date added" plugin (MIT).
 */

declare const backend: any;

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
type Rec = { t: number; est?: boolean };

const uid = (appid: number) => String(appid >>> 0);
const overviewOf = (appid: number) => (window as any).appStore?.GetAppOverviewByAppID?.(appid);
const isShortcut = (ov: any) => (typeof ov?.BIsShortcut === 'function' ? !!ov.BIsShortcut() : false);

let records: Record<string, Rec> | null = null;
let loading: Promise<Record<string, Rec>> | null = null;

/** Every shortcut Steam knows that has no date yet gets one: an estimate on the very first run, today's date afterwards. */
async function recordMissing(): Promise<Record<string, Rec>> {
	const r = asJson<{ ok: boolean; ids?: Record<string, Rec>; seeded?: boolean }>(await backend.dateadded_get());
	if (!r.ok) throw new Error('date_added.json unreadable');
	const ids: Record<string, Rec> = r.ids && !Array.isArray(r.ids) ? r.ids : {}; // Lua writes an empty table as []
	const now = Math.floor(Date.now() / 1000);
	const add: Record<string, Rec> = {};
	for (const ov of ((window as any).appStore?.allApps ?? []) as any[]) {
		if (!isShortcut(ov) || ids[uid(ov.appid)]) continue;
		const last = Number(ov.rt_last_time_played) || 0;
		add[uid(ov.appid)] = r.seeded ? { t: now } : { t: last > 0 ? last : now, est: true };
	}
	if (Object.keys(add).length || !r.seeded) {
		const w = asJson<{ ok: boolean; error?: string }>(await backend.dateadded_record(JSON.stringify(add), true));
		if (!w.ok) throw new Error('date_added.json not written: ' + (w.error ?? '?')); // retried on the next page, the estimate stays intact
		Object.assign(ids, add);
	}
	return ids;
}

function load(): Promise<Record<string, Rec>> {
	loading ??= recordMissing()
		.then((ids) => (records = ids))
		.catch((e) => {
			console.log('[GamePageEnhancer] date added: ' + String(e));
			loading = null; // try again on the next page
			return {};
		});
	return loading;
}

/** Records one shortcut added since start-up (one write per shortcut, even when several renders ask at once). */
const pending = new Map<string, Promise<void>>();
function recordOne(appid: number): Promise<void> {
	const id = uid(appid);
	let p = pending.get(id);
	if (!p) {
		const rec: Rec = { t: Math.floor(Date.now() / 1000) };
		p = Promise.resolve(backend.dateadded_record(JSON.stringify({ [id]: rec }), false))
			.then((res) => {
				if (asJson<{ ok: boolean }>(res).ok && records) records[id] ??= rec;
			})
			.catch((e) => console.log('[GamePageEnhancer] date added: ' + String(e)))
			.finally(() => pending.delete(id));
		pending.set(id, p);
	}
	return p;
}

const fmt = (t: number) => new Date(t * 1000).toLocaleDateString(steamLocales(), { year: 'numeric', month: 'short', day: 'numeric' });

async function addedAt(appid: number): Promise<Info | null> {
	if ((window as any).PLUGIN_LIST?.['date-added']) return null; // the stand-alone plugin already shows it
	const ov = overviewOf(appid);
	if (!isShortcut(ov)) {
		const t = ov?.rt_purchased_time;
		if (typeof t !== 'number' || t <= 0) return null;
		return { text: fmt(t), tip: new Date(t * 1000).toLocaleString() };
	}
	const ids = await load();
	if (!ids[uid(appid)] && records) await recordOne(appid); // a shortcut added since start-up
	const rec = ids[uid(appid)];
	if (!rec) return null;
	return { text: fmt(rec.t), tip: rec.est ? `Estimated (${fmt(rec.t)}): this game was in your library before dates were recorded` : new Date(rec.t * 1000).toLocaleString() };
}

registerStat<Info>({
	id: 'dateadded',
	label: 'Date added',
	scopes: ['steam', 'nonsteam'],
	build: (doc, info) => box(doc, label(), ICON, info),
	compute: (appid) => addedAt(appid),
});

/** Start-up: record the shortcuts added while Steam was closed (and, on the first run, estimate the existing ones). */
export function startDateAdded() {
	setTimeout((): void => void load(), 15_000);
}

// debugging aid (CDP): `await __gpeDateAdded.at(appid)`, `__gpeDateAdded.records()`
(globalThis as any).__gpeDateAdded = { at: addedAt, records: () => records };
