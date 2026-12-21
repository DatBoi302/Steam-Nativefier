/**
 * Shows a changed game icon without restarting Steam.
 *
 * Steam's library reads icons from the app overview (`appStore.m_mapApps`): a shortcut's picture is `icon_data` itself (Steam sends it once, at
 * start), a Steam game's is a cached file whose URL ends in `?c=<local_cache_version>`. So a COPY of the overview with the new value is put into the
 * store (observers see a new object and redraw), and the value is kept when Steam rewrites that overview (`InitFromProto`) or sets a new one.
 * Everything is undone on unload; the files on disk are not touched here. Idea from SteamGridDB-Millennium; the code is our own.
 */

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

function refresh(appid: number, changes: Changes): boolean {
	try {
		const store = (globalThis as any).appStore;
		const overview = store?.GetAppOverviewByAppID?.(appid);
		if (!overview || typeof store.m_mapApps?.set !== 'function') return false;
		wanted.set(appid, { ...wanted.get(appid), ...changes });
		guard(store.m_mapApps);
		const copy = Object.assign(Object.create(Object.getPrototypeOf(overview)), overview);
		delete copy.InitFromProto; // an own wrapper copied from the old object: `keep` installs a fresh one
		(globalThis as any).__gpePtApply?.([copy]); // the copy starts without playtime.ts' protection of our play time
		store.m_mapApps.set(appid, copy);
		return true;
	} catch (e) {
		console.warn('[GamePageEnhancer] could not refresh the icon: ' + String(e));
		return false;
	}
}

/** Makes Steam draw everything about a game again (after a change to values it does not watch, such as its install state). */
export const redrawApp = (appid: number): boolean => refresh(appid, {});

/** A shortcut's new icon, as a `data:image/...;base64,` URL. */
export function refreshShortcutIcon(appid: number, dataUrl: string): boolean {
	const m = /^data:image\/([\w+-]+);base64,(.+)$/.exec(dataUrl);
	if (!m) return false;
	return refresh(appid, { icon_data: m[2], icon_data_format: m[1] === 'jpeg' ? 'jpg' : m[1] });
}

/**
 * A Steam game whose cached icon file was just rewritten: a new number in its URL makes Steam load it again. `local_cache_version` is also a
 * BITMASK of which pictures are cached (`version & 1 << assetType`), so the low 16 bits must stay as they are: a plain timestamp made the icon
 * disappear (checked live).
 */
export function refreshSteamIcon(appid: number): boolean {
	const version = (globalThis as any).appStore?.GetAppOverviewByAppID?.(appid)?.local_cache_version;
	if (typeof version !== 'number') return false;
	return refresh(appid, { local_cache_version: (version + 0x10000) >>> 0 });
}

export function restoreAppOverviews() {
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
	restore: restoreAppOverviews,
};
