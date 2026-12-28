import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Img } from './coverFan';
import { breaks } from './diag/breaks';
import { capsuleUrl, FREE_STORES, getLastFreeScan, moreItch, onFreeChanged, openFree, scanFreeGames, type FreeItem } from './freeGames';
import { usePrefTick } from './prefBus';
import { useGlide } from './glide';
import { IcBtn, Seg, Sw, useNav, useUi } from './settingsKit';
import type { Card, Row } from './settingsModel';
import { Glyph, KIND_COLOR } from './storeGlyphs';
import { Nothing } from './nothing';

/** Settings > Stores > Free Games: the list of what is free right now, of all stores or one. The games are the page; its one setting stands beside the refresh button. */

type Store = 'steam' | 'epic' | 'gog' | 'itch';
type Show = Store | 'all';
const NAMES: Record<Store, string> = { steam: 'Steam', ...FREE_STORES };
const ORDER: Store[] = ['steam', 'epic', 'gog', 'itch'];
const COLOR: Record<Store, string> = { ...KIND_COLOR, steam: '#66c0f4' };
const storeOf = (i: FreeItem): Store => i.store ?? 'steam';

type Kind = 'all' | 'game' | 'extra';
const KINDS: Record<Kind, string> = { all: 'Everything', game: 'Games', extra: 'DLC & Software' };
const kindOf = (i: FreeItem): Kind => (i.type === 'game' ? 'game' : 'extra');
const FRESH_MS = 30 * 60_000; // an older list is read again when the page opens

let lastShow: Show = 'all'; // what was looked at last, while Steam runs
let lastKind: Kind = 'all';

const when = (i: FreeItem) => {
	const d = i.ends ? new Date(i.ends) : null;
	const soon = d && +d - Date.now() < 6 * 24 * 3600_000; // a weekday alone only says something within the week
	return d && !isNaN(+d) ? `Until ${d.toLocaleDateString(undefined, soon ? { weekday: 'long' } : { month: 'long', day: 'numeric' })}, ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}` : ''; // Steam and GOG do not say
};
const ago = (t: number) => {
	const m = Math.round((Date.now() - t) / 60000);
	return m < 1 ? 'Checked just now' : m < 60 ? `Checked ${m} minute${m === 1 ? '' : 's'} ago` : `Checked ${Math.round(m / 60)} hour${m < 90 ? '' : 's'} ago`;
};

function GameRow({ i }: { i: FreeItem }) {
	const s = storeOf(i);
	const pic = i.store ? i.img : capsuleUrl(i.appid, i.img);
	const kind = i.type === 'dlc' ? 'DLC' : i.type === 'software' ? 'Software' : '';
	return (
		<li className={`gwr-it ${i.owned ? 'own' : ''}`} data-k={i.id ?? i.appid}>
			<span className="gwr-pic">
				{pic && i.store && <Img src={pic} />}
				{pic ? <Img src={pic} /> : <Glyph k={s} size={28} />}
			</span>
			<div className="gwr-tx">
				<b title={i.name}>{i.name}</b>
				<small>
					<i style={{ ['--store' as string]: COLOR[s] }}>
						<Glyph k={s} size={14} />
					</i>
					{[NAMES[s], kind].filter(Boolean).join(' · ')}
				</small>
				{when(i) && <small>{when(i)}</small>}
			</div>
			<button type="button" className={`gs-btn ${i.owned ? 'gh' : ''}`} onClick={() => openFree(i)}>
				{i.owned ? 'In Your Library' : 'Claim'}
			</button>
		</li>
	);
}

/** The page's one setting, short enough for the bar. */
function Notify({ r }: { r: Extract<Row, { t: 'sw' }> }) {
	const ui = useUi();
	const { flash } = useNav();
	usePrefTick();
	return (
		<label className={`gwr-tell ${flash === r.id ? 'gs-flash' : ''}`} data-r={r.id}>
			Notify me
			<Sw on={!!r.bind.get('ns')} label={r.label} onChange={(v) => (r.bind.set(v, 'ns'), ui.saved())} />
		</label>
	);
}

export function FreeGames({ card }: { card: Card }) {
	const [, bump] = useState(0);
	const [busy, setBusy] = useState(false);
	const [adding, setAdding] = useState<'' | 'busy' | 'failed'>('');
	const [show, setShow] = useState<Show>(lastShow);
	const [kind, setKind] = useState<Kind>(lastKind);
	const list = useRef<HTMLUListElement>(null);
	useEffect(() => {
		const was = getLastFreeScan();
		if (!was || Date.now() - was.at > FRESH_MS) void scanFreeGames(false, false);
	}, []);
	useLayoutEffect(() => void (list.current && (list.current.scrollTop = 0)), [show, kind]);

	const scan = getLastFreeScan();
	const all = (scan?.items ?? []).filter((i) => kind === 'all' || kindOf(i) === kind);
	const left = (x: Show) => all.filter((i) => !i.owned && (x === 'all' || storeOf(i) === x)).length;
	const items = all
		.filter((i) => show === 'all' || breaks.freepage || storeOf(i) === show)
		// what can still be claimed first, then store by store
		.sort((x, y) => Number(x.owned) - Number(y.owned) || ORDER.indexOf(storeOf(x)) - ORDER.indexOf(storeOf(y)));
	const shot = useGlide(list, items.map((i) => i.id ?? i.appid).join() + show + kind);
	const shoot = useRef(shot);
	shoot.current = shot;
	useEffect(() => onFreeChanged(() => (shoot.current(), bump((n) => n + 1))), []);
	const itchMore = !!scan?.more && kind !== 'extra'; // itch.io lists games only
	const more = itchMore && (show === 'all' || show === 'itch');
	const silent = (scan?.failed ?? []).filter((x) => show === 'all' || x === show).map((x) => NAMES[x as Store]);

	const check = async () => {
		setBusy(true);
		await scanFreeGames(true, false).finally(() => setBusy(false));
	};
	const load = async () => {
		setAdding('busy');
		setAdding((await moreItch()) ? '' : 'failed');
	};
	const count = (x: Show) => (scan ? `${left(x)}${itchMore && (x === 'all' || x === 'itch') ? '+' : ''}` : '');
	const empty = !scan ? 'Checking the stores…' : silent.length ? `${silent.join(', ')} did not answer. It is asked again in a few minutes.` : `No free ${kind === 'extra' ? 'DLC or software' : 'games'}${show === 'all' ? '' : ` on ${NAMES[show]}`} right now.`;
	return (
		<div className="gwr">
			<div className="gwr-bar">
				<Seg view cls={`gwr-by ${breaks.freeshift ? 'loose' : ''}`} label="Store" value={show} onChange={(v) => (shot(), (lastShow = v as Show), setShow(v as Show), setAdding(''))} opts={(['all', ...ORDER] as Show[]).map((x) => ({ v: x, l: x === 'all' ? 'All' : NAMES[x], n: count(x) }))} />
				<Seg view cls="gwr-kind" label="Kind" value={kind} onChange={(v) => (shot(), (lastKind = v as Kind), setKind(v as Kind))} opts={(Object.keys(KINDS) as Kind[]).map((k) => ({ v: k, l: KINDS[k] }))} />
				<span role="status">{busy || !scan ? 'Checking the stores…' : silent.length && items.length ? `No answer from ${silent.join(', ')}` : ago(scan.at)}</span>
				<IcBtn icon="refresh" label="Check now" disabled={busy || !scan} onClick={() => void check()} />
				<Notify r={card.rows![0] as Extract<Row, { t: 'sw' }>} />
			</div>
			<ul className="gwr-list" ref={list}>
				{items.map((i) => (
					<GameRow key={i.id ?? i.appid} i={i} />
				))}
				{!items.length && (
					<li className="gwr-none" data-k={`none ${show} ${kind}`}>
						{scan && !silent.length ? <Nothing>{empty}</Nothing> : <p>{empty}</p>}
					</li>
				)}
				{more && (
					<li className="gwr-more" data-k="more">
						<button type="button" className="gs-btn" disabled={adding === 'busy'} onClick={() => void load()}>
							{adding === 'busy' ? 'Loading…' : adding === 'failed' ? 'No Answer, Try Again' : 'More From itch.io'}
						</button>
					</li>
				)}
			</ul>
		</div>
	);
}
