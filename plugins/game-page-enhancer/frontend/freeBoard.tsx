import { useEffect, useState } from 'react';
import { capsuleUrl, FREE_STORES, getLastFreeScan, onFreeChanged, openFree, scanFreeGames, showSampleFreeToast, type FreeItem } from './freeGames';
import { usePrefTick } from './prefBus';
import { Glyph } from './storeGlyphs';
import { Sw } from './settingsKit';
import type { Bind } from './settingsModel';
import { Img } from './coverFan';

/**
 * Free games, one card per store. "Notify me" is mapped onto the settings that exist: Steam = "Tell me about free games" (the master),
 * Epic Games and GOG = "Other stores too" (one switch for both), itch.io = none (its giveaways are only listed, never notified).
 */

type Store = 'steam' | 'epic' | 'gog' | 'itch';
const K = 'steam' as const;
const NAMES: Record<Store, string> = { steam: 'Steam', ...FREE_STORES };
const ORDER: Store[] = ['steam', 'epic', 'gog', 'itch'];

const when = (i: FreeItem) => {
	const d = i.ends ? new Date(i.ends) : null;
	const soon = d && +d - Date.now() < 6 * 24 * 3600_000; // a weekday alone only says something within the week
	return d && !isNaN(+d) ? `Until ${d.toLocaleDateString(undefined, soon ? { weekday: 'long' } : { month: 'long', day: 'numeric' })}, ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}` : 'No end date';
};
const ago = (t: number) => {
	const m = Math.round((Date.now() - t) / 60000);
	return m < 1 ? 'Checked just now' : m < 60 ? `Checked ${m} minute${m === 1 ? '' : 's'} ago` : `Checked ${Math.round(m / 60)} hour${m < 90 ? '' : 's'} ago`;
};

export function FreeBoard({ on, stores, dlc }: { on: Bind<boolean>; stores: Bind<boolean>; dlc: Bind<boolean> }) {
	const [, bump] = useState(0);
	const [busy, setBusy] = useState(false);
	useEffect(() => {
		return onFreeChanged(() => bump((n) => n + 1));
	}, []);
	usePrefTick();
	useEffect(() => {
		if (on.get(K) && !getLastFreeScan()) void scanFreeGames(false, false); // the cards are filled when the page opens
	}, []);
	const scan = getLastFreeScan();
	const master = on.get(K);
	const set = (b: Bind<boolean>, v: boolean) => (b.set(v, K), bump((n) => n + 1));
	const check = async () => {
		setBusy(true);
		try {
			await scanFreeGames(true, false);
		} finally {
			setBusy(false);
		}
	};
	const notify = (s: Store): { on: boolean; set: (v: boolean) => void; off?: boolean } | null =>
		s === 'steam'
			? { on: master, set: (v) => (set(on, v), v && void scanFreeGames(false, false)) }
			: s === 'itch'
				? null
				: { on: master && stores.get(K), set: (v) => set(stores, v), off: !master };
	return (
		<div className="gwr">
			<div className="gwr-bar">
				<span className="gwr-when">{!master ? 'Free games are off' : busy ? 'Checking the store…' : scan ? ago(scan.at) : 'Checking the store…'}</span>
				<button type="button" className="gwi-link" disabled={!master || busy} onClick={() => void check()}>
					Check now
				</button>
				<button type="button" className="gwi-link" onClick={() => void showSampleFreeToast()}>
					Show a sample pop-up
				</button>
				<i className="gs-sp" />
				<label className="gwr-dlc">
					Include DLC and software
					<Sw on={dlc.get(K)} onChange={(v) => set(dlc, v)} label="Include DLC and software" />
				</label>
			</div>
			{!master && <p className="gwr-msg">Switch “Notify me” on a card to start. Nothing is claimed by itself.</p>}
			{master && scan && !scan.ok && <p className="gwr-msg">{scan.error ?? 'Could not read the stores.'}</p>}
			<div className="gwr-grid">
				{ORDER.map((s) => {
					const items = (scan?.items ?? []).filter((i) => (i.store ?? 'steam') === s);
					const n = notify(s);
					return (
						<section key={s} className="gw-sf gwr-card" data-store={s}>
							<header>
								<Glyph k={s as any} size={18} />
								<b>{NAMES[s]}</b>
								<i className="gs-sp" />
								{n ? (
									<label className={n.off ? 'off' : ''} data-tip={s === 'steam' ? 'Tell me about free games' : 'Epic Games and GOG share one switch: “Other stores too”'}>
										Notify me
										<Sw on={n.on} onChange={n.set} label={`Notify me about free games on ${NAMES[s]}`} />
									</label>
								) : (
									<small data-tip="itch.io giveaways are only listed here, without a notification: there are many">Listed only</small>
								)}
							</header>
							{!items.length ? (
								<p className="gwr-none">{!scan ? 'Checking…' : !master ? 'Off.' : s !== 'steam' && !stores.get(K) ? 'Switched off.' : scan.failed.includes(s) ? `${NAMES[s]} did not answer. Try “Check now” in a while.` : 'Nothing free right now.'}</p>
							) : (
								<div className="gwr-list">{items.map((i) => (
									<div key={i.id ?? i.appid} className="gwr-it">
										{(i.store ? i.img : capsuleUrl(i.appid, i.img)) ? <Img src={(i.store ? i.img : capsuleUrl(i.appid, i.img)) as string} /> : <span className="gwr-ph"><Glyph k={s as any} size={22} /></span>}
										<div>
											<b>{i.name}</b>
											<small>
												{when(i)}
												{i.type === 'dlc' ? ' · DLC' : i.type === 'software' ? ' · Software' : ''}
												{i.owned ? ' · in your library' : ''}
											</small>
										</div>
										<button type="button" className="gs-btn sm" onClick={() => openFree(i)}>
											{i.owned ? 'Store page' : 'Claim'}
										</button>
									</div>
								))}</div>
							)}
						</section>
					);
				})}
			</div>
		</div>
	);
}
