import { onAccounts } from './accounts';
import { asJson } from './bridge';
import { breaks } from './diag/breaks';
import { importRecords, ownsOnSteam, STORE_NAMES, syncOwned } from './importer';
import { getOverride, isShortcutApp } from './matchStore';
import { openInSteam } from './openLink';
import { getStoreLookup } from './prefs';
import { gameStorePage, openStorefront } from './storefront';
import { openGamePage } from './windowFront';

/**
 * The stores a linked game is owned on (backend/ownedon.lua), for the line "Also on" of the game window (alsoOn.tsx). A click opens the copy that is
 * in the library already, else the game's page in that store.
 */

export type On = { s: string; id?: string; title?: string; page?: string; /** the library page of that copy, when it is another one than this */ go?: number };
/** `from`: the store this copy was added from does not say it is owned (Xbox: Game Pass) */
export type OwnedInfo = { on: On[]; from?: boolean };
type Answer = { ok: boolean; on?: Array<{ store: string; id: string; title?: string; page?: string }> };

const ORDER = ['steam', 'gog', 'epic', 'xbox', 'itch'];
/** The stores' own colours. Epic's logo is a shield of its own. */
export const BACK: Record<string, string> = { steam: '#2a475e', gog: '#7b3fc4', xbox: '#107c10', itch: '#e0474c', epic: 'none' };
export const nameOf = (s: string): string => (s === 'steam' ? 'Steam' : STORE_NAMES[s] ?? s);

/** Pure: what the backend found, Steam itself and the store this copy came from, as one row. null: nothing to say. */
export function merge(x: { shortcut: boolean; real: number; steam: boolean; found: On[]; own?: On }): OwnedInfo | null {
	const on = [...x.found];
	if (x.own && x.own.s !== 'xbox' && !on.some((o) => o.s === x.own!.s)) on.push(x.own);
	if (x.steam) on.push({ s: 'steam', go: x.shortcut ? x.real : undefined });
	if (!on.length) return x.own ? { on: [x.own], from: true } : null;
	if (!breaks.ownedself && !x.shortcut && !on.some((o) => o.s !== 'steam')) return null;
	return { on: on.sort((a, b) => ORDER.indexOf(a.s) - ORDER.indexOf(b.s)) };
}

/** The copy of that store game which stands in the library. */
const copyOf = (o: On, not: number): number | undefined => {
	const store = (globalThis as any).appStore;
	const hit = Object.entries(importRecords()).find(([a, r]) => r.store === o.s && String(r.id).toLowerCase() === o.id?.toLowerCase() && Number(a) !== not && store?.GetAppOverviewByAppID?.(Number(a)));
	return hit && Number(hit[0]);
};

export async function ownedOn(appid: number): Promise<OwnedInfo | null> {
	const shortcut = isShortcutApp(appid);
	const real = (shortcut ? getOverride(appid) : appid) || 0;
	const rec = shortcut ? importRecords()[String(appid)] : undefined;
	void lookAgain();
	const a = real ? asJson<Answer>(await backend.owned_on(real, getStoreLookup())) : null;
	const found = (Array.isArray(a?.on) ? a.on : []).map((o): On => ({ s: o.store, id: o.id, title: o.title, page: o.page }));
	for (const o of found) o.go = copyOf(o, appid);
	return merge({ shortcut, real, steam: !!real && ownsOnSteam(real), found, own: rec && STORE_NAMES[rec.store] && ORDER.includes(rec.store) ? { s: rec.store, id: rec.id, title: rec.title, page: rec.page } : undefined });
}

export function openOn(e: MouseEvent, o: On, title: string, appid: number): void {
	if (o.go) return openGamePage(o.go);
	if (o.s === 'steam') return openInSteam(e as any, { label: 'Store Page', steamUrl: `steam://store/${appid}` } as any);
	const page = gameStorePage(o.s, o.title || title, o.page);
	if (page) void openStorefront(o.s as any, page);
}

/** What is owned changes seldom: the lists are read again once per Steam session (they answer at once while they are fresh), a while after the first page. */
let looked = false;
async function lookAgain(): Promise<void> {
	if (looked) return;
	looked = true;
	await new Promise((r) => setTimeout(r, 30_000));
	if (await syncOwned()) void backend.owned_on_fresh();
}
onAccounts(() => void backend.owned_on_fresh());
