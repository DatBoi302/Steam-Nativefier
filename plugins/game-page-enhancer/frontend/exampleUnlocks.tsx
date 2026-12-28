import { useEffect, useState } from 'react';
import { gamesWithPictures } from './exampleGame';
import { achGame, getAchievements, type Achievement } from './matchStore';
import { Sym } from './symbols';

/**
 * Three achievements for the pictures (a common, a rare and an ultra rare one): the example game's own, with their real pictures and numbers, else those of
 * another game of yours. Nothing known = a trophy and made-up words.
 */
export type Unlock = { name: string; icon?: string; pct: string };
const SAMPLE: Unlock[] = [{ name: 'Night shift', pct: '12' }, { name: 'Hundred boxes', pct: '6' }, { name: 'No brakes', pct: '0.8' }];
const TIERS: Array<(p: number) => boolean> = [(p) => p >= 10, (p) => p >= 2 && p < 10, (p) => p < 2];

const found = new Map<number, Promise<Unlock[] | null>>();
function unlocksOf(id: number): Promise<Unlock[] | null> {
	let p = found.get(id);
	if (!p) {
		const real = achGame(id);
		p = real === undefined ? Promise.resolve(null) : getAchievements(real, id).then((d) => pick(d.list ?? []), () => null);
		found.set(id, p);
	}
	return p;
}

/** One per tier. A tier the game has nothing for keeps the sample's words and takes a spare picture. Pure. */
export function pick(list: Achievement[]): Unlock[] | null {
	const good = list.filter((a) => a.icon && /\p{L}{3}/u.test(a.name) && a.name.length < 26 && !a.hidden);
	if (good.length < 3) return null;
	const used = new Set<Achievement>();
	const own = TIERS.map((fits) => {
		const a = good.find((x) => x.percent !== undefined && fits(x.percent) && !used.has(x));
		if (a) used.add(a);
		return a;
	});
	return own.map((a, i) => {
		if (a) return { name: a.name, icon: a.icon, pct: a.percent! < 10 ? String(Math.max(0.1, Math.round(a.percent! * 10) / 10)) : String(Math.round(a.percent!)) };
		const spare = good.find((x) => !used.has(x));
		if (spare) used.add(spare);
		return { ...SAMPLE[i], icon: spare?.icon };
	});
}

export function useUnlocks(id: number): Unlock[] {
	const [u, setU] = useState<Unlock[]>(SAMPLE);
	useEffect(() => {
		let dead = false;
		void (async () => {
			const others = gamesWithPictures().map((g) => g.appid).filter((x) => x !== id && achGame(x) !== undefined);
			let part: Unlock[] | null = null;
			for (const g of [id, ...others.slice(0, 5)]) {
				const got = g ? await unlocksOf(g) : null;
				if (dead) return;
				if (got && got.every((x, i) => x.name !== SAMPLE[i].name)) return setU(got); // all three tiers are real
				part ??= got;
			}
			if (part) setU(part);
		})();
		return () => void (dead = true);
	}, [id]);
	return u;
}

/** An achievement's picture; a trophy while there is none. */
export function AchPic({ u, cls = '' }: { u: Unlock; cls?: string }) {
	const [bad, setBad] = useState('');
	return <i className={`gwv-ap ${cls}`}>{u.icon && bad !== u.icon ? <img src={u.icon} alt="" draggable={false} onError={() => setBad(u.icon!)} /> : <Sym name="trophy" size={16} />}</i>;
}
