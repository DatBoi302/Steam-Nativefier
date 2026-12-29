import { isAboutOpen, subscribeAbout } from './aboutStore';
import { steamPart } from './steamParts';
import { resolveStoreUrls } from './artwork';
import { getAboutClasses, getLibraryDocument } from './dom';
import type { AppInfo } from './matchStore';
import { pageOf, patchSections, provideSection, rerenderPage, SHORTCUT_MIN } from './nativeSections';
import { getCurrentAppid } from './pageWatcher';
import { getNativeGameInfo } from './prefs';
import { makeLinkHandlers } from './openLink';
import { steamSel } from './steamSelectors';
import { registerSteamPart } from './steamParts';
import { onStoreOrigin, storeDetails, storeLabel, storeLink, storeOrigin, storeShown, type StoreDetails } from './storeOrigin';

/**
 * Steam's own Game Info drawer (the `info` section) on a matched non-Steam page. The facts from the matched game's store page are put
 * where Steam's component reads them (`appDetailsStore` descriptions / associations, the overview's release date and store categories),
 * the section is added through nativeSections, and Steam's drawer -- only it -- gets a copy of the overview that says it is not a
 * shortcut (otherwise it draws "detailed information is unavailable"). Our own panel (aboutPanel.tsx) is used whenever any step fails.
 * Open / closed stays owned by aboutStore (our info button and the "About" link); it is copied into the page's `bShowGameInfo` state.
 * The approach is adapted from Steam Cartridges (MIT), surfaces/game-info.
 */

const MARK = '__gpeInfo';
const PORTRAIT = 'gpe-infoportrait';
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
				if (prop === 'BHasStoreCategory') return (id: number) => !!target.m_setStoreCategories?.has(id); // the matched game's full list, as its own page shows it (owner, 2026-12-10: 1:1 with native)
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
const collapsePart = steamPart('collapsible section', 'Game Info section on non-Steam pages', (e) => ['onCollapseStarted', 'onCollapseComplete', 'setBoxHeight'].every((m) => typeof e?.prototype?.[m] === 'function'));
function patchContainer(): boolean {
	if (Container) return true;
	const C = collapsePart();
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

const signature = (info: AppInfo, resolved: number) => JSON.stringify([resolved, info.short_description, info.developers, info.publishers, info.release_date, info.category_ids]);

type Named = { name: string; creator_clan_account_id?: number };
type StoreFacts = { developers?: Named[]; publishers?: Named[]; franchises?: Named[] };
const facts = new Map<number, StoreFacts>();

/**
 * The matched game's developers / publishers / franchises from Steam's own StoreItemCache (what a real game's drawer is built from),
 * so the Franchise row exists and the names link to their store pages. {} when the cache can't answer within 4 s.
 */
async function storeFacts(resolved: number): Promise<StoreFacts> {
	const hit = facts.get(resolved);
	if (hit) return hit;
	let out: StoreFacts = {};
	try {
		const mod = (window as any).MILLENNIUM_API?.findModuleExport?.((e: any) => typeof e?.Get === 'function' && typeof e.Get()?.QueueAppRequest === 'function');
		const cache = mod?.Get?.();
		if (cache) {
			await Promise.race([cache.QueueAppRequest(resolved, { include_basic_info: true }), new Promise((r) => setTimeout(r, 4000))]);
			const item = cache.GetApp?.(resolved);
			const b = item?.m_BasicInfo ?? item?.GetBasicInfo?.();
			if (b) {
				out = { developers: b.developers, publishers: b.publishers, franchises: b.franchises };
				facts.set(resolved, out); // also an answer without names: no 4 s wait on the next visit
			}
		}
	} catch (e) {
		note('store facts: ' + String(e));
	}
	return out;
}

/** Store-page link for a developer / publisher / franchise: its curator page when Steam gave the clan id (where the store links to). */
const linkOf = (kind: 'developer' | 'publisher' | 'franchise', n: Named) => ({
	strName: n.name,
	strURL: n.creator_clan_account_id
		? `https://store.steampowered.com/curator/${n.creator_clan_account_id}`
		: `https://store.steampowered.com/search/?${kind}=${encodeURIComponent(n.name)}`,
});
const named = (names: string[] | undefined): Named[] => (names ?? []).map((name) => ({ name }));

/** Fills what the drawer reads. Never called from a render. */
function seed(appid: number, info: AppInfo, resolved: number, sf: StoreFacts): boolean {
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
		data.associationData = {
			[MARK]: 1,
			rgDevelopers: (sf.developers?.length ? sf.developers : named(info.developers)).map((n) => linkOf('developer', n)),
			rgPublishers: (sf.publishers?.length ? sf.publishers : named(info.publishers)).map((n) => linkOf('publisher', n)),
			rgFranchises: (sf.franchises ?? []).map((n) => linkOf('franchise', n)),
		};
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
	seeded.set(appid, { sig: signature(info, resolved), descriptions, had, added, release });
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

// ---- the portrait: the matched game's official cover, as a real game's drawer (and our own panel) shows -------------------------------

let portraitObs: MutationObserver | undefined;

/** Steam's drawer on this page (ours has the data-gpe-about host). */
function drawer(doc: Document): HTMLElement | null {
	const cls = getAboutClasses().AppGameInfoContainer.split(' ')[0];
	return Array.from(doc.getElementsByClassName(cls)).find((e) => !e.closest('[data-gpe-about]')) as HTMLElement | null ?? null;
}

/** The user's own grid portrait for a library entry (Steam's custom-image list), as Steam's addresses relative to the library page. */
export function gridPortrait(appid: number): string[] {
	try {
		const ov = overviewOf(appid);
		const list = ov ? (globalThis as any).appStore?.GetCustomVerticalCapsuleURLs?.(ov) : undefined;
		return Array.isArray(list) ? list.filter((u): u is string => typeof u === 'string' && !!u) : [];
	} catch {
		return [];
	}
}

/** True when `url` really loads (tested on a detached image, so a failure never reaches Steam's own img and its error placeholder). */
function loads(url: string): Promise<boolean> {
	return new Promise((done) => {
		const i = new Image();
		const t = setTimeout(() => done(false), 15_000);
		i.onload = () => (clearTimeout(t), done(i.naturalWidth > 0));
		i.onerror = () => (clearTimeout(t), done(false));
		i.src = url;
	});
}

/**
 * Steam draws the shortcut's own grid portrait (the user's grid art), as it does for a real game: that one is kept whenever it loads.
 * Only a shortcut without a working portrait gets the matched game's official cover, from the paths Steam lists for it (newer games
 * keep theirs in a hash folder, where the fixed path 404s) and the fixed paths after them. A candidate is swapped in only once it has
 * loaded, so Steam's img never sees a failed address (that showed its blue placeholder square).
 */
function setPortrait(box: Element, appid: number, resolved: number, cover?: () => Promise<string | null>) {
	const img = box.querySelector(`${steamSel('libraryItem', 'PortraitImage')} img`) as HTMLImageElement | null;
	if (!img) return;
	const mark = String(resolved || 'page');
	if (img.dataset.gpePortrait === mark) {
		// already decided; Steam re-rendering the img with its own address again gets the chosen cover back
		const chosen = img.dataset.gpeSrc;
		if (chosen && img.getAttribute('src') !== chosen && img.getAttribute('src') === img.dataset.gpeOwn) img.setAttribute('src', chosen);
		return;
	}
	img.dataset.gpePortrait = mark;
	delete img.dataset.gpeSrc;
	const own = img.getAttribute('src') ?? '';
	img.dataset.gpeOwn = own;
	const changed = () => !img.isConnected || (img.getAttribute('src') ?? '') !== own;
	void (async () => {
		// Steam's own placeholder (a drawn svg) is not a portrait: the cover replaces it
		if (own && !own.startsWith('data:image/svg') && (await loads(own))) return;
		// a game with no Steam match: the store's cover (storePage.ts) instead of a Steam game's
		const store = resolved ? [] : [(await cover?.()) ?? ''].filter(Boolean);
		const listed = [...gridPortrait(appid), ...(resolved ? ((await resolveStoreUrls(resolved)).capsule ?? []) : store)];
		const fixed = resolved ? ['library_600x900_2x.jpg', 'library_600x900.jpg'].map((f) => `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${resolved}/${f}`) : [];
		for (const url of [...new Set([...listed, ...fixed])]) {
			if (changed()) break;
			if (await loads(url)) {
				if (changed()) break;
				img.classList.add(PORTRAIT);
				img.dataset.gpeSrc = url;
				img.setAttribute('src', url);
				return;
			}
		}
		if (changed()) delete img.dataset.gpePortrait; // Steam drew it again meanwhile: the observer decides afresh
	})();
}

// ---- the store line ("Store: GOG") -------------------------------------------------------------------------------------------------------

const STORE_ROW = 'data-gpe-store';
const storeInfo = new Map<number, StoreDetails>();
let storeOff: (() => void) | undefined;

/**
 * "Store: GOG" under Developer / Publisher, for a copy whose store is known (storeOrigin.ts): a copy of Steam's own association row, so
 * it is themed the same; its name opens the store's page (right click: the link menu). Taken off when the store is no longer known.
 */
function setStoreRow(box: Element, appid: number): void {
	const o = storeOrigin(appid);
	const have = box.querySelector(`[${STORE_ROW}]`);
	const key = storeShown(o) ? `${o?.store}:${o?.id ?? ''}:${storeShown(o)}` : '';
	if (!key || !o) {
		have?.remove();
		return;
	}
	if (have?.getAttribute(STORE_ROW) === key) return;
	const lists = Array.from(box.querySelectorAll(steamSel('assoc', 'AssociationList'))).filter((l) => !l.hasAttribute(STORE_ROW));
	const model = lists[lists.length - 1];
	if (!model) return;
	const row = model.cloneNode(true) as HTMLElement;
	row.setAttribute(STORE_ROW, key);
	const label = row.querySelector(steamSel('assoc', 'Label'));
	if (label) label.textContent = 'Store:';
	Array.from(row.querySelectorAll(steamSel('assoc', 'Association'))).slice(1).forEach((a) => a.remove());
	const name = row.querySelector(steamSel('assoc', 'Name')) as HTMLElement | null;
	if (!name) return;
	name.textContent = storeLabel(o);
	name.removeAttribute('href');
	if (o.reason) name.title = `Recognised from: ${o.reason}`;
	if (!storeInfo.has(appid)) void storeDetails(o).then((d) => storeInfo.set(appid, d));
	const link = () => storeLink(appid, storeOrigin(appid), storeInfo.get(appid));
	name.addEventListener('click', (e) => {
		e.preventDefault();
		e.stopPropagation();
		const l = link();
		if (l) makeLinkHandlers(l, 'native').onClick(e as any);
	});
	name.addEventListener('contextmenu', (e) => {
		e.preventDefault();
		e.stopPropagation();
		const l = link();
		if (l) makeLinkHandlers(l, 'native').onContextMenu(e as any);
	});
	have?.remove();
	model.after(row);
}

function stopPortrait() {
	portraitObs?.disconnect();
	portraitObs = undefined;
	storeOff?.();
	storeOff = undefined;
}

/** Steam may draw the drawer again (an overview update): the cover is put back each time. */
function keepPortrait(doc: Document, appid: number, box: Element, resolved: number, cover?: () => Promise<string | null>) {
	stopPortrait();
	setPortrait(box, appid, resolved, cover);
	setStoreRow(box, appid);
	storeOff = onStoreOrigin(() => box.isConnected && getCurrentAppid() === appid && setStoreRow(box, appid));
	const View = (doc.defaultView as any)?.MutationObserver as typeof MutationObserver | undefined;
	if (!View) return;
	portraitObs = new View(() => {
		if (!box.isConnected || getCurrentAppid() !== appid) return stopPortrait();
		setPortrait(box, appid, resolved, cover);
		setStoreRow(box, appid);
	});
	portraitObs.observe(box, { childList: true, subtree: true });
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

class SlowDrawer extends Error {}
let slow = 0;

/**
 * Hands the page's Game Info to Steam and checks that Steam drew our text. False (and nothing left changed) when it can't: the caller
 * then mounts our own panel. `resolved` 0 = a game with no Steam match (facts from its store page, `cover` = its store cover).
 */
export async function showNativeGameInfo(appid: number, resolved: number, info: AppInfo, cover?: () => Promise<string | null>): Promise<boolean> {
	const probe = (info.short_description || info.developers?.[0] || '').slice(0, 30).trim();
	if (broken || !getNativeGameInfo() || appid < SHORTCUT_MIN || !info.ok || !probe) {
		hideNativeGameInfo(appid);
		return false;
	}
	const doc = getLibraryDocument();
	try {
		// matched to another game since: take the drawer off first, so it is drawn again with the new facts
		const old = seeded.get(appid);
		if (old && old.sig !== signature(info, resolved)) {
			hideNativeGameInfo(appid);
			await new Promise((r) => setTimeout(r, 100));
		}
		const sf = resolved ? await storeFacts(resolved) : {};
		if (getCurrentAppid() !== appid) return true;
		if (!patchSections() || !patchContainer() || !seed(appid, info, resolved, sf)) throw new Error('Steam’s drawer or stores were not found');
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
					keepPortrait(doc, appid, box, resolved, cover);
					slow = 0;
					return true;
				}
				adoptMounted(box);
			} else if (i === 10) rerenderPage(appid);
			await new Promise((r) => setTimeout(r, 100));
		}
		throw new SlowDrawer('Steam’s drawer did not show the description');
	} catch (e) {
		// a slow drawer (Steam busy after a reload) only costs this visit; three in a row, or Steam's parts missing, switch it off
		if (!(e instanceof SlowDrawer) || ++slow >= 3) broken = String(e);
		note(String(e) + ' (' + appid + ')');
		hideNativeGameInfo(appid);
		return false;
	}
}

/** The facts alone, for Big Picture: its Game Info tab is always there and reads them from Steam's stores. `hideNativeGameInfo` takes them back. */
export async function offerNativeGameInfo(appid: number, resolved: number, info: AppInfo, still: () => boolean): Promise<boolean> {
	if (broken || !getNativeGameInfo() || appid < SHORTCUT_MIN || !info.ok) return false;
	const old = seeded.get(appid);
	if (old && old.sig !== signature(info, resolved)) unseed(appid);
	const facts = resolved ? await storeFacts(resolved) : {};
	if (!still() || !patchSections() || !patchContainer() || !seed(appid, info, resolved, facts)) return false;
	wanted.add(appid);
	rerenderPage(appid);
	return true;
}

/** The user went to another page: the pages left behind give Steam's stores back (they are filled again on the next visit). */
export function leaveNativeGameInfo(current: number) {
	[...wanted].filter((id) => id !== current).forEach(hideNativeGameInfo);
}

/** Our own panel is used for this game: Steam's drawer is taken off the page and its data restored. */
export function hideNativeGameInfo(appid: number) {
	const was = wanted.delete(appid);
	if (was) {
		stopPortrait();
		rerenderPage(appid);
	}
	unseed(appid);
}

(window as any).__gpeGameInfo = {
	status: () => ({ broken, slow, enabled: getNativeGameInfo(), wanted: [...wanted], seeded: [...seeded.keys()], hooked: !!Container }),
	/** `__gpeGameInfo.break()` forces our own panel from the next page visit; `.reset()` tries Steam's again. */
	break: () => {
		broken = 'forced';
		[...wanted].forEach(hideNativeGameInfo);
	},
	reset: () => {
		broken = '';
	},
};

registerSteamPart('store item cache', 'Franchise row and developer / publisher links in Game info', () => (globalThis as any).MILLENNIUM_API?.findModuleExport?.((e: any) => { try { return typeof e?.Get === 'function' && typeof e.Get()?.QueueAppRequest === 'function'; } catch { return false; } }) ?? null, 'Game info shows developer and publisher without links or Franchise');
