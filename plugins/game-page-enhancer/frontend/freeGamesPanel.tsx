import { useEffect, useState } from 'react';
import { capsuleUrl, FREE_STORES, getLastFreeScan, onFreeChanged, openFree, scanFreeGames, type FreeItem } from './freeGames';
import { getFreeDlc, getFreeGames } from './prefs';

const until = (i: FreeItem) => {
	const d = i.ends ? new Date(i.ends) : null;
	return d && !isNaN(+d) ? ` · until ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : '';
};

/** Settings > Steam: what is free right now (under the Free games card), each with a button to its store page. Nothing is claimed by itself. */
export function FreeOffers() {
	const [, bump] = useState(0);
	useEffect(() => onFreeChanged(() => bump((n) => n + 1)), []);
	useEffect(() => {
		if (getFreeGames() && !getLastFreeScan()) void scanFreeGames(false, false); // the list is there when the page opens
	}, []);
	const scan = getLastFreeScan();
	if (!getFreeGames()) return <div className="gs-empty">Switch Free games on to see what the store gives away.</div>;
	if (!scan) return <div className="gs-empty">Checking the store…</div>;
	if (!scan.ok) return <div className="gs-empty">{scan.error ?? 'Could not read the store.'}</div>;
	if (!scan.items.length) return <div className="gs-empty">Nothing is free right now{getFreeDlc() ? '' : ' (free DLC is left out: switch “Include DLC and software” on to see it)'}.</div>;
	return (
		<div className="gs-fo">
			{scan.items.map((i) => (
				<div className="gs-fo-i" key={i.id ?? i.appid}>
					{i.store && !i.img ? <span /> : <img src={i.store ? i.img : capsuleUrl(i.appid, i.img)} alt="" />}
					<div>
						<b>{i.name}</b>
						<small>{`${i.store ? FREE_STORES[i.store] + ' · ' : ''}${i.type === 'dlc' ? 'DLC' : i.type === 'software' ? 'Software' : 'Game'} · ${i.owned ? 'already in your library' : 'not in your library yet'}${until(i)}`}</small>
					</div>
					<button type="button" className={`gs-btn sm ${i.owned ? '' : 'pri'}`} onClick={() => openFree(i)}>
						Store page
					</button>
				</div>
			))}
		</div>
	);
}
