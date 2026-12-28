import { useEffect, useState } from 'react';

/**
 * Screenshots of a game for the sample page: small ones, from the game's own page on Steam (only the ones Steam shows to everybody). Asked once per game while
 * Steam runs. No answer = none, and the page shows parts of the game's own artwork instead.
 */
const got = new Map<number, Promise<string[]>>();
const HOST = 'https://shared.steamstatic.com/store_item_assets/';

export function shotsOf(real: number): Promise<string[]> {
	if (!(real > 0)) return Promise.resolve([]);
	let p = got.get(real);
	if (!p) {
		p = (async () => {
			const input = { ids: [{ appid: real }], context: { language: 'english', country_code: 'US' }, data_request: { include_screenshots: true } };
			const r = await fetch('https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=' + encodeURIComponent(JSON.stringify(input)), { signal: AbortSignal.timeout(6000) });
			if (!r.ok) throw new Error('HTTP ' + r.status);
			const list: Array<{ filename?: string }> = (await r.json())?.response?.store_items?.[0]?.screenshots?.all_ages_screenshots ?? [];
			return list.map((x) => String(x.filename ?? '')).filter((f) => /^steam\/apps\/[\w/.-]+\.jpg(\?|$)/.test(f)).map((f) => HOST + f.replace('.jpg', '.600x338.jpg'));
		})().catch(() => {
			got.delete(real); // offline now, perhaps not later
			return [];
		});
		got.set(real, p);
	}
	return p;
}

/** Loads the first ones ahead, so the sample page has them when it is opened. */
export async function warmShots(real: number): Promise<void> {
	for (const u of (await shotsOf(real)).slice(0, SHOTS)) new Image().src = u;
}
/** What the sample page needs: three in the summary, three from the community, two in the news. */
export const SHOTS = 8;

/** `null` while Steam is asked. */
export function useShots(real: number): string[] | null {
	const [s, set] = useState<{ real: number; list: string[] } | null>(null);
	useEffect(() => {
		let on = true;
		void shotsOf(real).then((list) => on && set({ real, list }));
		return () => void (on = false);
	}, [real]);
	return s?.real === real ? s.list : null;
}
