import { useEffect, useState } from 'react';
import { capsuleUrl, FREE_STORES, getLastFreeScan, moreItch, onFreeChanged, openFree, scanFreeGames, showSampleFreeToast, type FreeItem } from './freeGames';
import { usePrefTick } from './prefBus';
import { Glyph } from './storeGlyphs';
import { Seg, Sw } from './settingsKit';
import type { Bind } from './settingsModel';
import { Img } from './coverFan';

/**
 * Free games, one store at a time (the selector counts what is left to claim). "Notify me" is mapped onto the settings that exist: Steam = "Tell me about free games" (the master),
 * Epic Games and GOG = "Other stores too" (one switch for both), itch.io = none (its giveaways are only listed, never notified).
 */

type Store = 'steam' | 'epic' | 'gog' | 'itch';
const K = 'steam' as const;
const NAMES: Record<Store, string> = { steam: 'Steam', ...FREE_STORES };
const ORDER: Store[] = ['steam', 'epic', 'gog', 'itch'];

let lastStore: Store | null = null; // the store looked at last, while Steam runs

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
	const [adding, setAdding] = useState<'' | 'busy' | 'failed'>('');
	useEffect(() => {
		return onFreeChanged(() => bump((n) => n + 1));
	}, []);
	const [picked, setPicked] = useState<Store | null>(lastStore);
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
	const of = (s: Store) => (scan?.items ?? []).filter((i) => (i.store ?? 'steam') === s);
	const left = (s: Store) => of(s).filter((i) => !i.owned).length;
	const s = picked ?? ORDER.find((x) => left(x) > 0) ?? 'steam';
	const items = of(s);
	const n = notify(s);
	const failed = !!scan?.failed.includes(s);
	const pic = (i: FreeItem) => (i.store ? i.img : capsuleUrl(i.appid, i.img));
	return (
		<div className="gwr">
			<div className="gwr-bar">
				<Seg opts={ORDER.map((x) => ({ v: x, l: `${NAMES[x]} ${left(x)}${x === 'itch' && scan?.more ? '+' : ''}` }))} value={s} onChange={(v) => ((lastStore = v as Store), setPicked(lastStore), setAdding(''))} label="Store" />
				<i className="gs-sp" />
				<span className="gwr-when">{!master ? 'Free games are off' : busy || !scan ? 'Checking the stores…' : ago(scan.at)}</span>
				<button type="button" className="gs-btn" disabled={!master || busy} onClick={() => void check()}>
					Check Now
				</button>
			</div>
			<div className="gwr-bar sub">
				{n ? (
					<label className={n.off ? 'off' : ''} data-tip={s === 'steam' ? 'Looks for free games on every store, and tells you about new ones on Steam' : 'Epic Games and GOG share this switch. Off also hides the lists of the other stores'}>
						<Sw on={n.on} onChange={n.set} label={`Notify me about free games on ${NAMES[s]}`} />
						Notify me
					</label>
				) : (
					<span>Listed without a notification: there are too many of them.</span>
				)}
				{s === 'steam' && (
					<label>
						<Sw on={dlc.get(K)} onChange={(v) => set(dlc, v)} label="Include DLC and software" />
						Include DLC and software
					</label>
				)}
				<i className="gs-sp" />
				{n && (
					<button type="button" className="gs-btn gh sm" onClick={() => void showSampleFreeToast()}>
						Show A Sample Pop-Up
					</button>
				)}
			</div>
			{!master && <p className="gwr-msg">Switch on “Notify me” under Steam to start. Nothing is claimed by itself.</p>}
			{failed && items.length > 0 && <p className="gwr-msg">{NAMES[s]} could not be read just now. These are from the last time and still running.</p>}
			{!items.length ? (
				<p className="gwr-none">
					{!master
						? 'Off.'
						: !scan
							? 'Checking…'
							: s !== 'steam' && !stores.get(K)
								? 'The other stores are switched off.'
								: failed
									? `${NAMES[s]} could not be read.${s === 'steam' ? '' : ' It is asked again by itself in a few minutes.'}`
									: `Nothing free on ${NAMES[s]} right now.`}
				</p>
			) : (
				<div className="gwr-grid" data-store={s}>
					{items.map((i) => (
						<div key={i.id ?? i.appid} className={`gwr-it ${i.owned ? 'own' : ''}`}>
							<span className="gwr-pic">{pic(i) ? <Img src={pic(i) as string} /> : <Glyph k={s as any} size={28} />}</span>
							<b title={i.name}>{i.name}</b>
							<small>
								{when(i)}
								{i.type === 'dlc' ? ' · DLC' : i.type === 'software' ? ' · Software' : ''}
							</small>
							<button type="button" className={`gs-btn sm ${i.owned ? 'gh' : ''}`} onClick={() => openFree(i)}>
								{i.owned ? 'In Your Library' : 'Claim'}
							</button>
						</div>
					))}
				</div>
			)}
			{s === 'itch' && !!scan?.more && items.length > 0 && (
				<div className="gwr-more">
					<button type="button" className="gs-btn" disabled={adding === 'busy'} onClick={() => (setAdding('busy'), void moreItch().then((ok) => setAdding(ok ? '' : 'failed')))}>
						{adding === 'busy' ? 'Looking…' : 'Show More'}
					</button>
					{adding === 'failed' && <small>That did not work. Try once more.</small>}
				</div>
			)}
		</div>
	);
}
