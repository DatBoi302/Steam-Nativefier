import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { asJson } from './bridge';
import { cloudStat, isOn, known, onCloud, openCloud, STORE, turn, type Info, type Known } from './cloudSaves';
import { menuView } from './cloudWindows';
import { cloudGames } from './importer';
import { iconOf } from './overlayPicker';
import { Sw } from './settingsKit';

/** Every game added as Epic or GOG, and whether its saves are synced (Settings > Stores > Cloud saves). Pages instead of a scroll bar. */
const ROW = 72;
const fits = (h: number) => Math.min(10, Math.max(4, Math.floor(h / ROW)));
export type CloudRow = { id: number; title: string; store: 'epic' | 'gog'; here?: boolean };
export type PretendList = { games: CloudRow[]; info: (id: number) => Info; known: (id: number) => Known };

/** What waits for the user first, then what is synced, then what is installed. Only sorted when the page opens: a row never moves away from under the mouse. */
export function sortCloud(l: CloudRow[], on: (id: number) => boolean, asks: (id: number) => boolean): CloudRow[] {
	const rank = (g: CloudRow): number => (on(g.id) ? (asks(g.id) ? 0 : 1) : g.here ? 2 : 3);
	return l.slice().sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title));
}

/** The game's own icon; one without has its place, so the names stay in line. */
const GameIcon = ({ id }: { id: number }) => {
	const src = iconOf(id);
	return <span className="gwu-ic">{src && <img src={src} alt="" draggable={false} onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />}</span>;
};

export function CloudList({ pretend }: { pretend?: PretendList }) {
	const [, tick] = useState(0);
	const [page, setPage] = useState(0);
	const [infos, setInfos] = useState<Record<number, Info>>({});
	const on = (id: number): boolean => (pretend ? pretend.info(id).on : isOn(id));
	const know = (id: number): Known => (pretend ? pretend.known(id) : known(id));
	const [list] = useState(() => sortCloud(pretend?.games ?? cloudGames(), on, (id) => !!know(id).ask));
	const [round, setRound] = useState(0);
	const [PER, setPer] = useState(6);
	const box = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		// what is left of the window under the first row: more games on a big screen, never a scroll bar
		const page = box.current?.closest('.gw-body')?.getBoundingClientRect();
		if (page && box.current) setPer(fits(page.bottom - box.current.getBoundingClientRect().top - 36));
	}, []);
	useEffect(() => onCloud(() => (tick((n) => n + 1), setRound((n) => n + 1))), []);
	const pages = Math.max(1, Math.ceil(list.length / PER));
	const show = list.slice(page * PER, page * PER + PER);
	useEffect(() => {
		if (pretend) return undefined;
		let here = true;
		for (const g of show)
			void backend
				.cloud_info(g.id)
				.then((r) => here && setInfos((m) => ({ ...m, [g.id]: asJson<Info>(r) })))
				.catch(() => undefined);
		return () => void (here = false);
	}, [page, round]);
	const n = list.filter((g) => on(g.id)).length;
	return (
		<div className="gwu">
			<div className="gwu-head">
				<div>
					<b>{list.length ? `${n} of ${list.length} game${list.length === 1 ? '' : 's'} synced` : 'No Epic or GOG games yet'}</b>
					<span>{list.length ? 'Before you play and after you stop.' : 'Games you add as Epic or GOG appear here.'}</span>
				</div>
				{pages > 1 && (
					<>
						<span>{`${page + 1} of ${pages}`}</span>
						<button type="button" className="gs-btn" disabled={!page} onClick={() => setPage(page - 1)}>
							Back
						</button>
						<button type="button" className="gs-btn" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
							Next
						</button>
					</>
				)}
			</div>
			<div className="gwu-list tall" ref={box} style={{ height: Math.min(PER, list.length) * ROW - 8 }}>
				{show.map((g) => {
					const i = pretend ? pretend.info(g.id) : infos[g.id];
					const k = know(g.id);
					const v = i && menuView(g.title, g.store, { ...i, on: on(g.id) }, k);
					const s = cloudStat(on(g.id), k);
					const text = !v ? '' : i.why === 'notInstalled' ? 'Not installed' : !i.ok ? (v.ctl === 'yesno' && i.why === 'notSure' ? v.head : v.text) : s.tone === 'warn' && !k.ask && k.why ? v.last : s.text === 'Up To Date' && k.last ? `Up to date. ${v.last}` : s.text;
					return (
						<div key={g.id} className="gw-sf gwu-row">
							<GameIcon id={g.id} />
							<div>
								<b title={g.title}>{g.title}</b>
								<span className={i?.ok && s.tone === 'warn' ? 'bad' : ''} title={text || undefined}>{`${STORE[g.store]}${text ? `, ${text[0].toLowerCase()}${text.slice(1)}` : ''}`}</span>
							</div>
							<button type="button" className={`gs-btn ${i?.ok && on(g.id) && k.ask ? 'pri' : ''}`} onClick={() => !pretend && openCloud(g.id)}>
								{i?.ok && on(g.id) && k.ask ? 'Choose' : 'Details'}
							</button>
							<div className={`gwu-sw ${i?.ok ? '' : 'no'}`}>
								<Sw on={on(g.id)} label={`Sync the saves of ${g.title}`} onChange={(x: boolean): void => void (!pretend && turn(g.id, x))} />
							</div>
						</div>
					);
				})}
			</div>
		</div>
	);
}
