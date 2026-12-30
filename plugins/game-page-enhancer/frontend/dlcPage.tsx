import { useState, type ComponentType } from 'react';
import { bytesText } from './installPlaces';
import { dlcFault, setDlc, waiting, wishOf, type Dlc, type Owned } from './dlc';
import type { Job } from './itchInstall';
import { steamClass } from './steamSelectors';
import { steamDate, steamWord } from './steamWords';
import { pct } from './storeUpdates';

/** The DLC page of the Game Files window: the same columns, order and ticks as Steam's Properties > DLC. */
export type Sort = 'have' | 'name' | 'added' | 'size';
export function sortDlc(list: Dlc[], by: Sort, up: boolean): Dlc[] {
	const v = (d: Dlc): number => (by === 'added' ? (d.added ?? 0) : by === 'size' ? (d.size ?? 0) : +!!(d.have || d.none));
	return [...list].sort((a, b) => (by === 'name' ? 0 : v(a) - v(b)) * (up ? 1 : -1) || a.title.localeCompare(b.title, undefined, { numeric: true }) * (by === 'name' && !up ? -1 : 1));
}
/** Steam's own checkbox, else ours. */
const SteamCheck = (globalThis as any).MILLENNIUM_API?.DialogCheckbox as ComponentType<{ checked: boolean; disabled?: boolean; controlled?: boolean; onChange: (on: boolean) => void }> | undefined;
/** Steam's own purple DLC ribbon. */
export const RIBBON = '/images/dlc_overlay.png';
const Pic = ({ d }: { d: Dlc }) => {
	const [bad, setBad] = useState(false);
	return (
		<span className="gd-pic">
			{d.pic && !bad ? <img src={d.pic} alt="" loading="lazy" onError={() => setBad(true)} /> : <em aria-hidden="true">{d.title.trim()[0]}</em>}
			<img className="gd-rib" src={RIBBON} alt="" />
		</span>
	);
};

export function DlcPage({ appid, owned, job, locked, name, toStore, pretend }: { appid: number; owned: Owned; job?: Job; locked: boolean; name: (s: string) => string; toStore: () => void; pretend?: boolean }) {
	const [find, setFind] = useState('');
	const days = owned.list.some((d) => d.added); // Epic and GOG do not tell since when it is owned
	const [by, setBy] = useState<Sort>(days ? 'added' : 'name');
	const [up, setUp] = useState(by === 'name');
	const q = find.trim().toLowerCase();
	const list = sortDlc(owned.list.map((d) => ({ ...d, title: name(d.title) })).filter((d) => !q || d.title.toLowerCase().includes(q)), by, up);
	const c = (n: string): string => steamClass('props', n);
	const sort = (s: Sort): void => (s === by ? setUp(!up) : (setBy(s), setUp(s === 'name')));
	const head = (s: Sort, text: string) => (
		<div role="columnheader" tabIndex={0} aria-sort={by === s ? (up ? 'ascending' : 'descending') : 'none'} className={`gd-h ${c('DlcHeader')}`} onClick={() => sort(s)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), sort(s))}>
			{text}
			<div className={c(by !== s ? 'TriangleHide' : up ? 'TriangleUp' : 'TriangleDown')} />
		</div>
	);
	return (
		<div className={`gd ${c('AppProperties')}`}>
			<div className="DialogBody">
				<div className={`gd-top ${c('DlcTopRow')}`}>
					<button type="button" className={`DialogButton _DialogLayout Secondary ${c('SettingsDialogButton')} ${c('ViewMore')}`} onClick={toStore}>
						{steamWord('View more in Store')}
					</button>
					<div className="DialogInput_Wrapper _DialogLayout">
						<input className="DialogInput DialogInputPlaceholder DialogTextInputBase" type="text" value={find} placeholder={steamWord('Search...')} aria-label="Search the DLC" onChange={(e) => setFind(e.target.value)} />
					</div>
				</div>
				<div className={`gd-t ${days ? '' : 'no-day'} ${c('DlcGrid')}`} role="table">
					<div className="gd-r" role="row">
						{head('have', steamWord('Install'))}
						{head('name', steamWord('Name'))}
						{days && head('added', steamWord('Added'))}
						{head('size', steamWord('Size'))}
					</div>
					{list.map((d) => {
						const w = pretend ? undefined : wishOf(appid, d.app);
						const on = !!(d.none || (w ? w.on : d.have));
						const why = d.none ? 'It has no files of its own. The game unlocks it by itself.' : d.setup ? 'Only GOG’s own installer can add this one: get it from GOG.com' : '';
						const no = !!why || locked || !!(w?.doing && !w.on);
						const tick = (v: boolean): void => (no ? undefined : setDlc(appid, d, v));
						return (
							<div key={d.app} className="gd-r" role="row" title={why}>
								<div className="gd-c gd-mid" role="cell" aria-label={d.title}>
									{SteamCheck ? <SteamCheck checked={on} disabled={no} controlled onChange={tick} /> : <input type="checkbox" className="gi-m checkbox" checked={on} disabled={no} aria-label={d.title} onChange={(e) => tick(e.target.checked)} />}
								</div>
								<div className={`gd-n ${c('HideImages')}`} role="cell" onClick={() => tick(!on)}>
									<Pic d={d} />
									<div className={c('NameText')}>{d.title}</div>
								</div>
								{days && (
									<div className="gd-c" role="cell">
										{d.added ? steamDate(d.added) : ''}
									</div>
								)}
								<div className="gd-c gd-size" role="cell">
									{w?.doing ? (job?.total ? `${pct(job)}%` : 'Starting') : w ? 'Waiting' : d.setup ? 'By hand' : d.size ? bytesText(d.size) : ''}
								</div>
							</div>
						);
					})}
				</div>
				{!list.length && <p className="gd-none">No DLC with that name.</p>}
			</div>
		</div>
	);
}
/** The line in the window's foot: a fault, what waits, or whether the list is of today. */
export function dlcNote(appid: number, owned: Owned, store: string): string {
	const more = waiting(appid);
	return dlcFault(appid) || (more ? `${more} more waiting` : owned.state === 'asking' ? `Asking ${store}…` : owned.state === 'signedOut' ? `Not up to date: sign in to ${store} in Settings > Stores` : owned.state === 'offline' ? `Not up to date: ${store} did not answer` : '');
}

/** The looks are Steam's own classes (Properties > DLC), so a theme that changes that page changes this one. In `:where` only what stands in for them. */
export const DLC_CSS = `
.gf-tabs { position: absolute; right: var(--gk-pad); bottom: 14px; display: flex; gap: 4px; }
.gf-tabs button { height: 34px; padding: 0 14px; border: 0; border-radius: calc(var(--gi-radius, 3px) * 2); background: none; color: var(--gi-mut); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; transition: background-color .15s, color .15s; }
.gf-tabs button:hover { color: var(--gi-fg); } .gf-tabs button[aria-selected=true] { background: color-mix(in srgb, var(--gi-fg, #dcdedf) 12%, transparent); color: var(--gi-fg); } .gf .gk-hd:has(.gf-tabs) p { padding-right: 176px; }
.gf .gi-body > .gd { position: relative; inset: auto; display: flex; flex: none; width: auto; height: 432px; min-height: 0; margin: 0 !important; padding: 0 !important; background: none !important; color: var(--gi-mut); } .gd > .DialogBody { position: relative; display: flex; flex: 1; flex-direction: column; min-width: 0; height: auto; margin: 0 !important; padding: 0 !important; overflow: visible; }
:where(.gd-top) { display: flex; gap: 20px; } .gd-top { align-items: flex-start; } .gd .gd-top > * { height: 42px !important; min-height: 0; box-sizing: border-box; } .gd-top input { width: 100%; height: 42px !important; box-sizing: border-box; }
:where(.gd-t) { display: grid; grid-template-columns: auto 1fr auto auto; grid-auto-rows: max-content; margin-top: 20px; overflow-y: auto; border: 1px solid var(--gi-line); background: var(--gk-card); font-size: 13px; }
.gd .DialogBody .gd-t { flex: 1 1 0; min-height: 0; align-content: start; } .gd .DialogBody .gd-t.no-day { grid-template-columns: auto 1fr auto; }
.gd-r { display: contents; } .gd-c { display: flex; align-items: center; min-height: 42px; margin: 8px; white-space: nowrap; font-variant-numeric: tabular-nums; } .gd-mid { justify-content: center; } .gd-size { min-width: 62px; }
:where(.gd-h) { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; padding: 10px 8px; background: var(--gk-card); text-transform: uppercase; cursor: pointer; } .gd-h:focus-visible { outline: 2px solid var(--gi-fg, #fff); outline-offset: -2px; }
.gd-n { display: flex; align-items: center; min-width: 0; margin: 8px; color: var(--gi-fg); cursor: pointer; } .gd .DialogBody .gd-t .gd-n:hover { text-decoration: none; }
.gd-pic { position: relative; display: grid; place-items: center; flex: 0 0 90px; height: 42px; margin-right: 7px; overflow: hidden; background: color-mix(in srgb, var(--gi-fg, #dcdedf) 10%, transparent); } .gd-pic > img:not(.gd-rib) { width: 100%; height: 100%; object-fit: cover; object-position: 50% 30%; } .gd-pic em { color: var(--gi-mut); font-style: normal; font-weight: 700; }
.gd-rib { position: absolute; left: 0; top: 0; width: 100%; }
.gd-none { position: absolute; left: 16px; top: 112px; margin: 0; color: var(--gi-mut); font-size: 14px; }
`;
