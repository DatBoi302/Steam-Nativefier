import { Component, createElement, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { openEventPopover } from './activityFeed';
import { ContextBridge } from './contextBridge';
import { breaks } from './diag/breaks';
import { FriendsBox } from './friendsBox';
import { getDisplayName, type AchievementData } from './matchStore';
import { makeLinkHandlers } from './openLink';
import { holdOwnActivity, onOwnCard, openOwnList, pressLink, setOwnActivity } from './ownActivity';
import { steamPart } from './steamParts';

/**
 * Sections of a Steam game's page that Steam never shows for a non-Steam game (Featured, Activity, Friends who play, Trading cards, Workshop, My review), drawn by Steam's
 * own components for the matched game.
 *
 * Steam does not export those components, but it does export the page layout that uses them: a plain function that returns the page as
 * elements. It is asked once for the sections we want, and the component of each is read off its answer. Nothing of Steam's page is changed.
 *
 * Three things a game that is not in the library lacks:
 *  - its library entry (`GetAppOverviewByAppID`), which the sections read without looking: a stand-in answers while such a section is on
 *    screen, for that one game only, and says "a game, not in the library". An entry Steam really has always wins.
 *  - its details (`GetAppDetails`): Featured asks them for the game's DLC and fails without an answer. The stand-in says there are none to offer.
 *  - its library page: a click on a post would go there. The section gets a navigator that opens the post on the page that is open.
 */

export type SectionName = 'activityrollup' | 'activity' | 'friends' | 'cards' | 'dlc' | 'workshop' | 'review';
/** `activityrollup` is what Steam calls Featured. */
export const NAMES: SectionName[] = ['activityrollup', 'activity', 'friends', 'cards', 'dlc', 'workshop', 'review'];
const g = globalThis as any;

const pageLayout = steamPart<(p: any) => any>(
	'game page layout',
	'Steam’s Activity, Friends who play, Trading cards and My review on matched game pages',
	(e) => typeof e === 'function' && e.length === 1 && !e.prototype?.isReactComponent && /\bactivityrollup\b/.test(Function.prototype.toString.call(e)) && /\bRegisterSection\b|\bsetSections\b/.test(Function.prototype.toString.call(e)),
);

type Found = Partial<Record<SectionName, ComponentType<any>>>;
let found: Found | null = null;
let foundIn: unknown = null;
let why = '';

function read(): Found {
	const layout = breaks.steamsec ? null : pageLayout();
	if (!layout) {
		why = 'Steam’s page layout was not found';
		return {};
	}
	if (found && foundIn === layout) return found;
	const out: Found = {};
	const walk = (e: any): void => {
		if (!e || typeof e !== 'object') return;
		if (Array.isArray(e)) return e.forEach(walk);
		if (!e.props) return;
		const name = e.props.name as SectionName;
		if (NAMES.includes(name) && e.props.children?.type) out[name] = e.props.children.type;
		else walk(e.props.children);
	};
	try {
		const nothing = { appid: 0, BIsModOrShortcut: () => true };
		walk(layout({ parentComponent: {}, setSections: new Set(NAMES), overview: nothing, details: { unAppID: 0 } }));
		why = NAMES.every((n) => out[n]) ? '' : 'not in Steam’s page layout: ' + NAMES.filter((n) => !out[n]).join(', ');
	} catch (e) {
		why = 'Steam’s page layout threw: ' + String(e);
	}
	if (why) console.warn('[GamePageEnhancer] Steam sections: ' + why);
	found = out;
	foundIn = layout;
	return out;
}

/** Steam's own component for a section, or null (then the caller shows its own). */
export const steamSection = (name: SectionName): ComponentType<any> | null => read()[name] ?? null;

// ---- the stand-in for a library entry --------------------------------------------------------------------------------------------------

const held = new Map<number, { users: number; entry: any; details: any }>();
const STAND_IN = '__gpeStandIn';

/** True for the stand-in: a game Steam has no entry for. Whoever asks "is it owned?" must not take it for one. */
export const isStandIn = (entry: any): boolean => !!entry?.[STAND_IN];

function patchStore(): void {
	const store = g.appStore;
	if (!store || store.GetAppOverviewByAppID?.__gpeHeld === held) return;
	const orig = store.GetAppOverviewByAppID?.__gpeOrig ?? store.GetAppOverviewByAppID; // after a hot reload: Steam's own, never our last one
	if (typeof orig !== 'function') return;
	const ask: any = function (this: any, id: number) {
		return orig.call(store, id) ?? held.get(Number(id))?.entry ?? null;
	};
	ask.__gpeHeld = held;
	ask.__gpeOrig = orig;
	store.GetAppOverviewByAppID = ask;
	const more = g.appDetailsStore;
	const details = more?.GetAppDetails?.__gpeOrig ?? more?.GetAppDetails;
	if (typeof details !== 'function') return;
	const tell: any = function (this: any, id: number) {
		return details.call(more, id) ?? held.get(Number(id))?.details ?? null;
	};
	tell.__gpeOrig = details;
	more.GetAppDetails = tell;
}

function makeEntry(real: number, shortcut: number): any {
	const like = g.appStore?.GetAppOverviewByAppID?.(shortcut);
	if (!like) return null;
	const entry = Object.create(Object.getPrototypeOf(like)); // Steam's own methods, none of the shortcut's data
	const name = getDisplayName(shortcut) ?? '';
	const own: Record<string, unknown> = {
		[STAND_IN]: true, appid: real, display_name: name, sort_as: name, app_type: 1, visible_in_game_list: false, third_party_mod: false, subscribed_to: false,
		m_gameid: String(real), minutes_playtime_forever: like.minutes_playtime_forever || 0, minutes_playtime_last_two_weeks: 0, rt_last_time_played: 0, rt_last_time_played_or_installed: 0,
		rt_last_time_locally_played: 0, size_on_disk: '0', local_per_client_data: undefined, remote_per_client_data: [], m_setStoreTags: new Set(), m_setStoreCategories: new Set(), m_setContentDescriptors: new Set(),
	};
	for (const [k, value] of Object.entries(own)) Object.defineProperty(entry, k, { value, writable: true, configurable: true, enumerable: true });
	return entry;
}

/** While a section of the matched game is on screen: the stand-in answers for it. */
export function hold(real: number, shortcut: number): () => void {
	const h = held.get(real) ?? { users: 0, entry: breaks.standin ? null : makeEntry(real, shortcut), details: breaks.standin ? null : { [STAND_IN]: true, unAppID: real, strDisplayName: getDisplayName(shortcut) ?? '', bAvailableContentOnStore: false, vecDLC: [] } };
	h.users++;
	held.set(real, h);
	patchStore();
	return () => {
		if (!--h.users) held.delete(real);
	};
}

// ---- the section -------------------------------------------------------------------------------------------------------------------------

type Shown = { appid: number; real: number; by: 'steam' | 'ours'; why: string };
const shown = new Map<SectionName, Shown>();
/** For Run diagnostics: who drew each section last, and why it was not Steam. */
export const sectionStatus = () => ({ found: NAMES.filter((n) => !!steamSection(n)), problem: why, shown: Object.fromEntries(shown), held: [...held.keys()] });
g.__gpeSteamSections = { status: sectionStatus };

/** For a box that puts Steam's part up itself (dlcBox.tsx): who drew it, '' = Steam. */
export const noteSection = (name: SectionName, appid: number, err: string): void => void shown.set(name, { appid, real: 0, by: err ? 'ours' : 'steam', why: err });

export class Guard extends Component<{ name: SectionName; note: (err: string) => void; fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
	state = { failed: false };
	static getDerivedStateFromError() {
		return { failed: true };
	}
	componentDidCatch(e: unknown) {
		console.warn(`[GamePageEnhancer] Steam’s ${this.props.name} section failed: ` + String((e as any)?.stack ?? e).slice(0, 600));
		this.props.note(String(e).slice(0, 200));
	}
	render() {
		return this.state.failed ? this.props.fallback : this.props.children;
	}
}

/** Steam's navigator for one section: a post of the matched game opens on this page; the game's own library page exists only when it is owned. */
function navigatorFor(real: number) {
	return (value: any): any => {
		if (breaks.postnav || typeof value?.App !== 'function' || typeof value.MyAchievements !== 'function') return value;
		return Object.create(value, {
			App: {
				value: (id: number, to?: { gidPartnerEvent?: string }, ...more: unknown[]) => {
					if (Number(id) === real) {
						const article = to?.gidPartnerEvent && pressLink(to.gidPartnerEvent);
						if (article) return makeLinkHandlers({ label: '', httpUrl: article }, 'news').onClick({ preventDefault() {} } as any);
						if (to?.gidPartnerEvent) return void openEventPopover(real, to.gidPartnerEvent);
						if (isStandIn(g.appStore?.GetAppOverviewByAppID?.(real))) return undefined;
					}
					return value.App(id, to, ...more);
				},
			},
		});
	};
}

export function SteamSection({ name, appid, real, fallback = null, more, own }: { name: SectionName; appid: number; real: number; fallback?: ReactNode; more?: Record<string, unknown>; /** the owner's unlocks, for Activity */ own?: () => Promise<AchievementData> }) {
	const Native = steamSection(name);
	// held before the first render of Steam's part, let go when the section leaves
	const [release] = useState(() => hold(real, appid));
	useEffect(() => release, [release]);
	const [leave] = useState(() => (name === 'activity' ? holdOwnActivity(real) : undefined));
	useEffect(() => {
		let on = true;
		void own?.().then((d) => on && setOwnActivity(real, d), () => undefined);
		return () => {
			on = false;
			leave?.();
		};
	}, []); // eslint-disable-line react-hooks/exhaustive-deps
	const [nav] = useState(() => navigatorFor(real));
	/** One's own card: Steam would open its list of a game that is not in the library, which is empty. */
	const click = (e: { target: EventTarget; preventDefault: () => void; stopPropagation: () => void }): void => {
		if (!own || !onOwnCard(e.target as Element) || !isStandIn(g.appStore?.GetAppOverviewByAppID?.(real))) return;
		e.preventDefault();
		e.stopPropagation();
		void own().then((d) => openOwnList(appid, real, d));
	};
	const [details] = useState(() => Object.create(g.appDetailsStore?.GetAppDetails?.(appid) ?? {}, {
		unAppID: { value: real },
		// Steam's Workshop box asks these; it is only put up for a game that has a Workshop
		...(name === 'workshop' ? { bWorkshopVisible: { value: true }, strDisplayName: { value: getDisplayName(appid) ?? '' }, strStoreHeaderImage: { value: `https://shared.steamstatic.com/store_item_assets/steam/apps/${real}/header.jpg` } } : {}),
	}));
	const note = (err: string): void => void shown.set(name, { appid, real, by: 'ours', why: err });
	if (!Native) {
		note(why);
		return <>{fallback}</>;
	}
	shown.set(name, { appid, real, by: 'steam', why: '' });
	const props = name === 'activity' || name === 'activityrollup' ? { appid: real } : { details, ...(name === 'review' ? { overview: g.appStore?.GetAppOverviewByAppID?.(real) } : {}) };
	return (
		<Guard name={name} note={note} fallback={fallback}>
			{/* the bridge looks for Steam's tree from its parent upwards, so nothing of ours stands around it */}
			<ContextBridge change={nav}>
				<div className="gpe-steamsec" data-n={name} style={{ display: 'contents' }} onClickCapture={click}>
					{name === 'friends' ? <FriendsBox native={Native} props={{ ...props, ...more }} real={real} appid={appid} /> : createElement(Native, { ...props, ...more })}
				</div>
			</ContextBridge>
		</Guard>
	);
}
