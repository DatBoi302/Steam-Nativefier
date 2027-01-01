import { useEffect, useMemo, useState } from 'react';
import { fillAdded } from './autoArt';
import { breaks } from './diag/breaks';
import { addGame, copiesOf, extraKind, importRecords, type ImportGame } from './importer';
import { useLiveSearch } from './liveSearch';
import { getAllMatches, getAppInfo, parseAppId, refreshOverrideCache } from './matchStore';
import { pickFile } from './profileRows';

/**
 * Add Games: what is typed in the search is looked up on Steam too. A game found there has no program yet: the user picks it, and its name, artwork and
 * Steam page come from the game that was chosen instead of being guessed from the program.
 */

type Hit = { appid: number; name: string };
export type Found = { x: ImportGame; /** why it may not be wanted */ has?: string };

/** The search's hits that are not in the list of games already. Pure but for `has`. */
export function newOnes(hits: Hit[], listed: Array<{ title: string; steam?: number }>, key: (t: string) => string, has: (appid: number) => string | undefined): Found[] {
	const ids = new Set(listed.map((l) => l.steam).filter(Boolean));
	const names = new Set(listed.map((l) => key(l.title)));
	const out = new Map<number, Found>();
	for (const h of hits)
		if (h.appid && h.name && extraKind(h.name) !== 'tool' && !ids.has(h.appid) && !names.has(key(h.name)) && !out.has(h.appid))
			out.set(h.appid, { x: { store: 'folder', id: `steam:${h.appid}`, title: h.name.replace(/[™®©]/g, '').trim(), installed: false, steam: h.appid }, has: has(h.appid) });
	return [...out.values()].slice(0, 12);
}

const hasIt = (appid: number): string | undefined => {
	const app = (id: number): unknown => (globalThis as any).appStore?.GetAppOverviewByAppID?.(id);
	if (app(appid)) return 'You own it on Steam';
	return getAllMatches().some(([id, real]) => real === appid && app(id)) ? 'This game is in your library' : undefined;
};

/** What Steam has for the typed name, link or AppID. */
export function useSteamHits(text: string, on: boolean): { hits: Hit[]; loading: boolean } {
	const live = useLiveSearch(text, on && !breaks.addname);
	const id = on && !breaks.addname ? parseAppId(text) : null;
	const [one, setOne] = useState<Hit | null>(null);
	useEffect(() => {
		let gone = false;
		setOne(null);
		const t = id ? setTimeout((): void => void getAppInfo(id).then((i) => !gone && i?.ok && i.name && setOne({ appid: id, name: i.name })).catch((): void => undefined), 300) : undefined;
		return () => ((gone = true), clearTimeout(t));
	}, [id]);
	const hits = useMemo(() => [...(one ? [one] : []), ...live.results], [one, live.results]);
	return { hits, loading: live.loading };
}

export const foundNow = (hits: Hit[], listed: Array<{ title: string; steam?: number }>, key: (t: string) => string): Found[] =>
	newOnes(hits, listed, key, hasIt).map((f) => ({ ...f, x: { ...f.x, shortcut: copiesOf(f.x)[0] } }));

export const pickProgram = (title: string): Promise<string> => pickFile(`Which program starts ${title}?`, [{ strFileTypeName: 'Programs', rgExtensions: ['exe', 'bat', 'cmd'] }]);

/** Adds it with this program. */
export async function addFound(x: ImportGame, file: string): Promise<number> {
	const dir = file.replace(/[\\/][^\\/]*$/, '');
	return addGame({ ...x, installed: true, exe: file, workdir: dir, folder: dir }, async (appid) => {
		await backend.set_override(appid, x.steam!, x.title);
		await refreshOverrideCache();
		await fillAdded(appid, x.steam!, () => !!importRecords()[String(appid)]);
	});
}
(globalThis as any).__gpeAddByName = { add: addFound };
