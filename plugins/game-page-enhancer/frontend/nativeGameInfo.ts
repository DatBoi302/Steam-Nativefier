import { isAboutOpen, subscribeAbout } from './aboutStore';
import { getAboutClasses, getLibraryDocument } from './dom';
import type { AppInfo } from './matchStore';
import { pageOf, patchSections, provideSection, rerenderPage, SHORTCUT_MIN } from './nativeSections';
import { makeLinkHandlers } from './openLink';
import { getCurrentAppid } from './pageWatcher';
import { getNativeGameInfo } from './prefs';

/**
 * Steam's own Game Info drawer (the `info` section) on a matched non-Steam page. The facts from the matched game's store page are put
 * where Steam's component reads them (`appDetailsStore` descriptions / associations, the overview's release date and store categories),
 * the section is added through nativeSections, and Steam's drawer -- only it -- gets a copy of the overview that says it is not a
 * shortcut (otherwise it draws "detailed information is unavailable"). Our own panel (aboutPanel.tsx) is used whenever any step fails.
 * Open / closed stays owned by aboutStore (our info button and the "About" link); it is copied into the page's `bShowGameInfo` state.
 * The approach is adapted from Steam Cartridges (MIT), surfaces/game-info.
 */

const MARK = '__gpeInfo';
const EXTRA = 'gpe-infoextra';
const wanted = new Set<number>();
let broken = '';
let subscribed = false;
let Container: any;

type Seeded = { sig: string; descriptions: any; had: { descriptionsData: any; associationData: any }; added: number[]; release: number | undefined };
const seeded = new Map<number, Seeded>();

const note = (m: string) => console.log('[GamePageEnhancer] native game info: ' + m);
const detailsStore = () => (globalThis as any).appDetailsStore;
const overviewOf = (appid: number) => (globalThis as any).appStore?.GetAppOverviewByAppID?.(appid);

// ---- the overview Steam's drawer sees ------------------------------------------------------------------------------------------------

/** Store categories that are Steam's services (Cloud, cards, Workshop, Remote Play, Family Sharing, VAC...): not true of a non-Steam copy. */
const STEAM_ONLY = new Set([8, 14, 15, 16, 17, 23, 29, 30, 41, 42, 43, 44, 51, 62]);

const proxies = new WeakMap<object, any>();
function proxyOf(overview: any): any {
	let p = proxies.get(overview);
	if (!p) {
		p = new Proxy(overview, {
			get(target, prop) {
				if (prop === 'BIsModOrShortcut') return () => false;
				if (prop === 'BHasStoreCategory') return (id: number) => !STEAM_ONLY.has(id) && !!target.m_setStoreCategories?.has(id);
				if (prop === 'GetGameID') return () => target.m_gameid ?? String(target.appid); // a shortcut's game id is not its appid
				const v = Reflect.get(target, prop, target);
				return typeof v === 'function' && prop !== 'constructor' ? v.bind(target) : v;
			},
		});
		proxies.set(overview, p);
	}
	return p;
}

/** Hooks the drawer's container class once: its `props` carry the copy for the shortcuts we fill, and are Steam's own for everything else. */
function patchContainer(): boolean {
	if (Container) return true;
	const api = (window as any).MILLENNIUM_API;
	const C = api?.findModuleExport?.((e: any) => ['onCollapseStarted', 'onCollapseComplete', 'setBoxHeight'].every((m) => typeof e?.prototype?.[m] === 'function'));
	if (!C) return false;
	const proto = C.prototype;
	// a hot reload wraps Steam's own descriptor (if it ever has one) again, never our previous one
	const base: PropertyDescriptor | undefined = C.__gpeBaseProps !== undefined ? C.__gpeBaseProps || undefined : Object.getOwnPropertyDescriptor(proto, 'props');
	C.__gpeBaseProps = base ?? null;
	Object.defineProperty(proto, 'props', {
		configurable: true,
		get(this: any) {
			const raw = base?.get ? base.get.call(this) : this.__gpeRawProps;
			try {
				const o = raw?.overview;
				if (!o || !wanted.has(o.appid)) return raw;
				if (this.__gpePatched?.raw !== raw) this.__gpePatched = { raw, out: { ...raw, overview: proxyOf(o) } };
				return this.__gpePatched.out;
			} catch {
				return raw;
			}
		},
		set(this: any, v: any) {
			if (base?.set) base.set.call(this, v);
			else this.__gpeRawProps = v;
		},
	});
	Container = C;
	return true;
}

// ---- Steam's stores ------------------------------------------------------------------------------------------------------------------

/** "21 Oct, 2021" -> epoch seconds; undefined for "Coming soon", "Q4 2025" and the like. */
function releaseSeconds(text: string | undefined): number | undefined {
	if (!text || !/[A-Za-z]{3}/.test(text) || !/\b\d{1,2}\b/.test(text) || !/\b\d{4}\b/.test(text)) return undefined;
	const t = Date.parse(text);
	return Number.isFinite(t) && t > 0 ? Math.floor(t / 1000) : undefined;
}

const people = (kind: 'developer' | 'publisher', names: string[] | undefined) =>
	(names ?? []).map((name) => ({ strName: name, strURL: `https://store.steampowered.com/${kind}/${encodeURIComponent(name)}` }));

const signature = (info: AppInfo) => JSON.stringify([info.short_description, info.developers, info.publishers, info.release_date, info.category_ids]);

/** Fills what the drawer reads. Never called from a render. */
function seed(appid: number, info: AppInfo): boolean {
	const data = detailsStore()?.GetAppData?.(appid);
	const overview = overviewOf(appid);
	if (!data || !overview) return false;
	const old = seeded.get(appid);
	const had = old?.had ?? { descriptionsData: data.descriptionsData, associationData: data.associationData };
	let descriptions = old?.descriptions;
	if (!descriptions || data.descriptionsData !== descriptions) {
		const text = info.short_description ?? '';
		descriptions = { [MARK]: 1, strSnippet: text, strFullDescription: text };
		data.descriptionsData = descriptions;
		data.associationData = { [MARK]: 1, rgDevelopers: people('developer', info.developers), rgPublishers: people('publisher', info.publishers), rgFranchises: [] };
	}
	// Steam rebuilds an overview's fields when the app changes, so these are checked on every visit
	if (typeof overview.m_setStoreCategories?.add !== 'function') overview.m_setStoreCategories = new Set<number>();
	const added = old?.added ?? [];
	for (const id of info.category_ids ?? []) {
		if (STEAM_ONLY.has(id) || overview.m_setStoreCategories.has(id)) continue; // library filters read this set too
		overview.m_setStoreCategories.add(id);
		if (!added.includes(id)) added.push(id);
	}
	let release = old?.release;
	const secs = releaseSeconds(info.release_date);
	if (secs && !overview.rt_original_release_date) {
		release ??= overview.rt_original_release_date ?? 0;
		overview.rt_original_release_date = secs;
	}
	seeded.set(appid, { sig: signature(info), descriptions, had, added, release });
	return true;
}

function unseed(appid: number) {
	const s = seeded.get(appid);
	if (!s) return;
	seeded.delete(appid);
	try {
		const data = detailsStore()?.GetAppData?.(appid);
		if (data?.descriptionsData === s.descriptions) {
			data.descriptionsData = s.had.descriptionsData;
			data.associationData = s.had.associationData;
		}
		const overview = overviewOf(appid);
		if (overview) {
			s.added.forEach((id) => overview.m_setStoreCategories?.delete(id));
			if (s.release !== undefined) overview.rt_original_release_date = s.release;
		}
	} catch (e) {
		note('revert failed: ' + String(e));
	}
}

// ---- open / closed -------------------------------------------------------------------------------------------------------------------

function syncOpen(appid: number) {
	const page = pageOf(appid);
	if (!page?.state || page.__gpeInfoFor !== appid) return;
	const open = isAboutOpen(appid);
	if (page.state.bShowGameInfo !== open) page.setState({ bShowGameInfo: open, suppressTransition: false });
}

/** Steam starts a shortcut's page with the drawer open: our state is copied in first (outside the render), then the section is listed. */
function adopt(page: any, appid: number) {
	page.__gpeInfoPending = undefined;
	if (!wanted.has(appid) || Number(page.props?.overview?.appid) !== appid) return;
	try {
		page.setState({ bShowGameInfo: isAboutOpen(appid), suppressTransition: true }, () => {
			page.__gpeInfoFor = appid;
			page.forceUpdate();
		});
	} catch {
		/* page gone */
	}
}

provideSection('info', (appid, page) => {
	if (!wanted.has(appid)) {
		page.__gpeInfoFor = undefined;
		return false;
	}
	if (page.__gpeInfoFor === appid) return true;
	if (page.__gpeInfoPending !== appid) {
		page.__gpeInfoPending = appid;
		setTimeout(() => adopt(page, appid), 0);
	}
	return false;
});

// ---- what Steam's drawer has no row for (genre, reviews, Metacritic): added to its facts column in its own markup -------------------

let extraObs: MutationObserver | undefined;

/** Steam's drawer on this page (ours has the data-gpe-about host). */
function drawer(doc: Document): HTMLElement | null {
	const cls = getAboutClasses().AppGameInfoContainer.split(' ')[0];
	return Array.from(doc.getElementsByClassName(cls)).find((e) => !e.closest('[data-gpe-about]')) as HTMLElement | null ?? null;
}

function addRows(doc: Document, box: Element, info: AppInfo) {
	const c = getAboutClasses();
	const stats = box.getElementsByClassName(c.Stats.split(' ')[0])[0];
	if (!stats || stats.querySelector('.' + EXTRA)) return;
	const row = (label: string, values: { text: string; url?: string }[]) => {
		const el = doc.createElement('div');
		el.className = `${c.AssociationList} ${EXTRA}`;
		const head = el.appendChild(doc.createElement('div'));
		head.className = c.Label;
		head.textContent = label;
		const list = el.appendChild(doc.createElement('div'));
		list.className = c.Association;
		values.forEach((v) => {
			const a = list.appendChild(doc.createElement(v.url ? 'a' : 'span'));
			a.className = c.Name;
			a.textContent = v.text;
			if (v.url) {
				const url = v.url;
				a.setAttribute('role', 'link');
				a.setAttribute('tabindex', '0');
				(a as HTMLElement).style.cursor = 'pointer';
				const h = makeLinkHandlers({ label: v.text, httpUrl: url, steamUrl: `steam://openurl/${url}` }, 'native') as any;
				a.addEventListener('click', (e) => h.onClick(e));
				a.addEventListener('contextmenu', (e) => h.onContextMenu(e));
				a.addEventListener('keydown', (e) => h.onKeyDown(e));
			}
		});
		stats.appendChild(el);
	};
	if (info.genres?.length) row('Genre:', info.genres.map((g) => ({ text: g, url: `https://store.steampowered.com/genre/${encodeURIComponent(g)}/` })));
	if (info.reviews) row('Reviews:', [{ text: `${info.reviews.desc} (${info.reviews.percent}% of ${info.reviews.total.toLocaleString()})` }]);
	if (info.metacritic) row('Metacritic:', [{ text: String(info.metacritic) }]);
}

function stopRows(doc: Document) {
	extraObs?.disconnect();
	extraObs = undefined;
	doc.querySelectorAll('.' + EXTRA).forEach((n) => n.remove());
}

function keepRows(doc: Document, appid: number, box: Element, info: AppInfo) {
	stopRows(doc);
	addRows(doc, box, info);
	const View = (doc.defaultView as any)?.MutationObserver as typeof MutationObserver | undefined;
	if (!View) return;
	extraObs = new View(() => {
		if (!box.isConnected || getCurrentAppid() !== appid) {
			extraObs?.disconnect();
			extraObs = undefined;
			return;
		}
		addRows(doc, box, info);
	});
	extraObs.observe(box, { childList: true, subtree: true });
}

// ---- show / hide ---------------------------------------------------------------------------------------------------------------------

/** A drawer instance mounted before the hook keeps its own `props` field: handed over to the hook. */
function adoptMounted(box: Element) {
	const key = Object.keys(box).find((k) => k.startsWith('__reactFiber'));
	let f = key ? (box as any)[key] : null;
	for (let i = 0; f && i < 10; i++, f = f.return) {
		const inst = f.stateNode;
		if (inst instanceof Container) {
			if (Object.prototype.hasOwnProperty.call(inst, 'props')) {
				const p = (inst as any).props;
				delete (inst as any).props;
				(inst as any).props = p;
				(inst as any).forceUpdate();
			}
			return;
		}
	}
}

/**
 * Hands the page's Game Info to Steam and checks that Steam drew our text. False (and nothing left changed) when it can't: the caller
 * then mounts our own panel.
 */
export async function showNativeGameInfo(appid: number, info: AppInfo): Promise<boolean> {
	const probe = (info.short_description || info.developers?.[0] || '').slice(0, 30).trim();
	if (broken || !getNativeGameInfo() || appid < SHORTCUT_MIN || !info.ok || !probe) {
		hideNativeGameInfo(appid);
		return false;
	}
	const doc = getLibraryDocument();
	try {
		// matched to another game since: take the drawer off first, so it is drawn again with the new facts
		const old = seeded.get(appid);
		if (old && old.sig !== signature(info)) {
			hideNativeGameInfo(appid);
			await new Promise((r) => setTimeout(r, 100));
		}
		if (!patchSections() || !patchContainer() || !seed(appid, info)) throw new Error('Steam’s drawer or stores were not found');
		if (!subscribed) {
			subscribed = true;
			subscribeAbout(() => wanted.forEach(syncOpen));
		}
		const was = wanted.has(appid);
		wanted.add(appid);
		if (!was) rerenderPage(appid);
		else syncOpen(appid);
		// a closed drawer draws its content about 0.8 s after it mounts
		for (let i = 0; i < 40; i++) {
			if (getCurrentAppid() !== appid) return true; // left the page: nothing to judge
			const box = drawer(doc);
			if (box) {
				if (box.textContent?.includes(probe)) {
					keepRows(doc, appid, box, info);
					return true;
				}
				adoptMounted(box);
			} else if (i === 10) rerenderPage(appid);
			await new Promise((r) => setTimeout(r, 100));
		}
		throw new Error('Steam’s drawer did not show the description');
	} catch (e) {
		broken = String(e);
		note(broken + ' (' + appid + ')');
		hideNativeGameInfo(appid);
		return false;
	}
}

/** The user went to another page: the pages left behind give Steam's stores back (they are filled again on the next visit). */
export function leaveNativeGameInfo(current: number) {
	[...wanted].filter((id) => id !== current).forEach(hideNativeGameInfo);
}

/** Our own panel is used for this game: Steam's drawer is taken off the page and its data restored. */
export function hideNativeGameInfo(appid: number) {
	const was = wanted.delete(appid);
	if (was) {
		stopRows(getLibraryDocument());
		rerenderPage(appid);
	}
	unseed(appid);
}

(window as any).__gpeGameInfo = {
	status: () => ({ broken, enabled: getNativeGameInfo(), wanted: [...wanted], seeded: [...seeded.keys()], hooked: !!Container }),
	/** `__gpeGameInfo.break()` forces our own panel from the next page visit; `.reset()` tries Steam's again. */
	break: () => {
		broken = 'forced';
		[...wanted].forEach(hideNativeGameInfo);
	},
	reset: () => {
		broken = '';
	},
};
