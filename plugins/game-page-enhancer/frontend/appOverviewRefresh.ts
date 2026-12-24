/**
 * Shows a changed game icon without restarting Steam.
 *
 * Steam's library reads icons from the app overview (`appStore.m_mapApps`): a shortcut's picture is `icon_data` itself (Steam sends it once, at
 * start), a Steam game's is a cached file whose URL ends in `?c=<local_cache_version>`. So a COPY of the overview with the new value is put into the
 * store (observers see a new object and redraw), and the value is kept when Steam rewrites that overview (`InitFromProto`) or sets a new one.
 * Everything is undone on unload; the files on disk are not touched here. Idea from SteamGridDB-Millennium; the code is our own.
 */

import { breaks } from './diag/breaks';

type Changes = Record<string, unknown>;

const WRAP = '__gpeIconWrap';
const wanted = new Map<number, Changes>();
const wrapped = new Set<any>();
let guarded: { map: any; had: boolean; set: any; ours: any } | undefined;

/** Puts our values on an overview and keeps them there through Steam's own updates of that object. */
function keep(overview: any): any {
	const changes = wanted.get(overview?.appid);
	if (!changes) return overview;
	try {
		Object.assign(overview, changes);
		if (typeof overview.InitFromProto === 'function' && !Object.prototype.hasOwnProperty.call(overview, 'InitFromProto')) {
			const original = overview.InitFromProto;
			const wrapper = function (this: any, ...args: unknown[]) {
				const result = original.apply(this, args);
				const again = wanted.get(this.appid);
				if (again) Object.assign(this, again);
				return result;
			};
			(wrapper as any)[WRAP] = true;
			overview.InitFromProto = wrapper;
			wrapped.add(overview);
		}
	} catch (e) {
		console.warn('[GamePageEnhancer] could not keep a changed icon: ' + String(e));
	}
	return overview;
}

/** Steam may also replace the whole object: values are re-applied on the way into the map. */
function guard(map: any) {
	if (guarded) return;
	const had = Object.prototype.hasOwnProperty.call(map, 'set');
	const set = map.set;
	const ours = function (this: unknown, appid: number, overview: unknown) {
		return set.call(this, appid, keep(overview));
	};
	map.set = ours;
	guarded = { map, had, set, ours };
}

/** All of them in one go: Steam works out every collection again after each change, so 40 changes one by one cost 40 times as much. */
function refresh(appids: Iterable<number>, changes: Changes): boolean {
	try {
		const store = (globalThis as any).appStore;
		const map = store?.m_mapApps;
		if (typeof map?.set !== 'function') return false;
		const copies = new Map<number, any>();
		for (const appid of appids) {
			const overview = store.GetAppOverviewByAppID?.(appid);
			if (!overview) continue;
			wanted.set(appid, { ...wanted.get(appid), ...changes });
			const copy = Object.assign(Object.create(Object.getPrototypeOf(overview)), overview);
			delete copy.InitFromProto; // an own wrapper copied from the old object: `keep` installs a fresh one
			wrapped.delete(overview); // replaced: nothing of ours may keep it in memory
			copies.set(appid, copy);
		}
		if (!copies.size) return false;
		guard(map);
		(globalThis as any).__gpePtApply?.([...copies.values()]); // a copy starts without playtime.ts' protection of our play time
		if (typeof map.merge === 'function') map.merge(copies); // (goes through `set`, in one MobX transaction)
		else copies.forEach((copy, appid) => map.set(appid, copy));
		releaseSoon();
		return true;
	} catch (e) {
		console.warn('[GamePageEnhancer] could not refresh the icon: ' + String(e));
		return false;
	}
}

/** Makes Steam draw everything about a game again (after a change to values it does not watch, such as its install state). */
export const redrawApps = (appids: Iterable<number>): boolean => refresh(appids, {});

/**
 * At every change Steam makes new collections (all games, recent games) and never lets go of the old ones: MobX values that are kept alive
 * although nobody looks at them. Each holds a list of every game (0.2 MB) and is told about every later change; a long session grew to 2 GB.
 * Letting go is safe: a value that is asked for again is worked out again.
 */
function dead(): Set<any> {
	const out = new Set<any>();
	const { appStore: apps, collectionStore: groups } = globalThis as any;
	const seen = new Set<any>();
	// up the chain: what nobody looks at may itself look at another value, which then seems to be in use
	const up = (value: any): void =>
		value?.observers_?.forEach?.((o: any) => {
			if (seen.has(o)) return;
			seen.add(o);
			if (o.keepAlive_ === true && o.observers_?.size === 0 && typeof o.suspend_ === 'function') out.add(o);
			else up(o);
		});
	// the games themselves, and the stores' own values: an empty collection watches no game, only the list of all
	const own = (store: any) => store?.[Object.getOwnPropertySymbols(store).find((s) => String(s).includes('mobx administration')) ?? '']?.values_;
	for (const values of [apps?.m_mapApps?.data_, own(apps), own(groups)])
		if (typeof values?.forEach === 'function') values.forEach((b: any) => up(b));
	return out;
}
export function release(): number {
	if (breaks.watchers) return 0;
	let n = 0;
	try {
		for (let pass = 0; pass < 5; pass++) {
			const all = dead(); // one that is let go frees the one below it
			if (!all.size) break;
			for (const o of all) {
				o.keepAlive_ = false;
				try {
					o.suspend_();
				} finally {
					o.keepAlive_ = true;
				}
				n++;
			}
		}
		if (n) (globalThis as any).appStore.m_mapApps.merge?.(new Map()); // an empty change: MobX empties its waiting list only at the end of one
	} catch (e) {
		console.warn('[GamePageEnhancer] could not release old collections: ' + String(e));
	}
	return n;
}
let releasing: ReturnType<typeof setTimeout> | undefined;
/** After things have settled, at most every 10 seconds. */
export function releaseSoon(): void {
	releasing ??= setTimeout((): void => {
		releasing = undefined;
		release();
	}, 10_000);
}
/** For Run diagnostics: does it still fit Steam, and what is left over after some changes. */
export function probeRelease(): { fits: boolean; left: number; freed: number } {
	const map = (globalThis as any).appStore?.m_mapApps;
	const id = [...(map?.keys?.() ?? [])][0];
	const watchers = (): number => {
		const s = (globalThis as any).appStore;
		return s?.[Object.getOwnPropertySymbols(s).find((x) => String(x).includes('mobx administration')) ?? '']?.values_?.get?.('m_mapApps')?.observers_?.size ?? 0;
	};
	release();
	const before = watchers();
	const fits = typeof map?.data_?.forEach === 'function' && !!map.data_.get(id)?.observers_;
	for (let n = 0; n < 4; n++) redrawApps([id]);
	const freed = release();
	return { fits, left: dead().size + (watchers() - before > 4 ? watchers() - before : 0), freed };
}

/** A shortcut's new icon, as a `data:image/...;base64,` URL. */
export function refreshShortcutIcon(appid: number, dataUrl: string): boolean {
	const m = /^data:image\/([\w+-]+);base64,(.+)$/.exec(dataUrl);
	if (!m) return false;
	return refresh([appid], { icon_data: m[2], icon_data_format: m[1] === 'jpeg' ? 'jpg' : m[1] });
}

/**
 * A Steam game whose cached icon file was just rewritten: a new number in its URL makes Steam load it again. `local_cache_version` is also a
 * BITMASK of which pictures are cached (`version & 1 << assetType`), so the low 16 bits must stay as they are: a plain timestamp made the icon
 * disappear (checked live).
 */
export function refreshSteamIcon(appid: number): boolean {
	const version = (globalThis as any).appStore?.GetAppOverviewByAppID?.(appid)?.local_cache_version;
	if (typeof version !== 'number') return false;
	return refresh([appid], { local_cache_version: (version + 0x10000) >>> 0 });
}

export function restoreAppOverviews() {
	clearTimeout(releasing);
	releasing = undefined;
	if (guarded) {
		const { map, had, set, ours } = guarded;
		// only when nobody wrapped on top of us (theirs would otherwise be thrown away); ours passes through once `wanted` is empty
		if (map.set === ours) {
			if (had) map.set = set;
			else delete map.set;
		}
		guarded = undefined;
	}
	for (const o of wrapped) if (o.InitFromProto?.[WRAP]) delete o.InitFromProto;
	wrapped.clear();
	wanted.clear();
}

// debugging aid (CDP): `__gpeIconRefresh.status()`, `.shortcut(appid, dataUrl)`, `.steam(appid)`, `.restore()`
(globalThis as any).__gpeIconRefresh = {
	status: () => ({ overridden: [...wanted.keys()], wrapped: wrapped.size, guarded: !!guarded }),
	shortcut: refreshShortcutIcon,
	steam: refreshSteamIcon,
	redraw: redrawApps,
	restore: restoreAppOverviews,
};
