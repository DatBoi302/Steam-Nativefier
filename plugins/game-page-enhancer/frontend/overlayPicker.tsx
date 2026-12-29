/**
 * The small window in which an overlay is picked, the same one everywhere: for one kind of picture of a store (Settings), for one game (its
 * Artwork tab, the games list) and for several (Your games). Also `Shot`: a game's picture with its mark, for our own windows.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { getLibraryDocument } from './dom';
import { GamePic } from './gamePic';
import { escFor, openLayer } from './layers';
import { currentIconSrc } from './libraryList';
import { getOverride } from './matchStore';
import { logoPath, LOOKS, type Mark, picsFor, type Slot, SLOT_KEYS, SLOT_NAMES, CONSOLE_KEYS, STORE_KEYS, STORES } from './overlayArt';
import { type Choice, choiceFor, classOf, loadOwn, markFor, markOf, onOverlays, overlays, ownFolder, ownPictures, ownStore, setGames, setOverlays, storeFor } from './overlays';
import { themed } from './themeColors';

const SHORTCUT_MIN = 0x80000000;

/** Redraws with every change of the overlay settings. */
export function useOverlays() {
	const [, tick] = useState(0);
	useEffect(() => onOverlays(() => tick((n) => n + 1)), []);
	return overlays();
}

export const iconOf = (appid: number): string | undefined => {
	const icon = currentIconSrc(appid);
	const hash = (globalThis as any).appStore?.GetAppOverviewByAppID?.(appid)?.icon_hash;
	return icon ?? (hash ? `https://steamloopback.host/assets/${appid}/${hash}.jpg` : undefined);
};

/** A game's picture as Steam cuts it, with a mark on it (left out: the one it has now). */
export function Shot({ appid, slot, mark }: { appid: number; slot: Slot; mark?: Mark | null }) {
	const m = mark === undefined ? markFor(appid, slot) : mark;
	const cls = m ? classOf(m) : '';
	return (
		<span className={`ov-shot ${slot}`}>
			{slot === 'icon' ? <img src={iconOf(appid)} alt="" draggable={false} /> : <GamePic appid={appid} real={appid < SHORTCUT_MIN ? appid : (getOverride(appid) ?? 0)} kind={slot} />}
			{cls && <i className={`${cls} solo`} />}
		</span>
	);
}

export const Chip = ({ k, size = 22 }: { k: string; size?: number }) => (
	<span className="ov-chip" style={{ width: size, height: size, background: STORES[k].bg }}>
		<svg viewBox="0 0 24 24" width={size * 0.62} height={size * 0.62} aria-hidden="true">
			<path d={logoPath(k)} fill={STORES[k].fg} />
		</svg>
	</span>
);

export const choiceName = (c: Choice | undefined, unset: string): string =>
	!c ? unset : c === 'none' ? 'None' : c.startsWith('own:') ? c.slice(4).replace(/\.\w+$/, '') : c.startsWith('pic:') ? (STORE_KEYS.flatMap((k) => SLOT_KEYS.flatMap((s) => picsFor(k, s))).find((p) => p.id === c.slice(4))?.name ?? unset) : (LOOKS.find(([l]) => l === c)?.[1] ?? unset);

/** What is picked for: a store's kind of picture, or some games. */
export type For = { store: string; slot: Slot; sample: number } | { games: number[] };

export function openFolder(): void {
	void ownFolder().then((p) => (globalThis as any).SteamClient.System.OpenLocalDirectoryInSystemExplorer(p.replace(/\//g, '\\')));
}

function Tile({ on, label, pick, children }: { on: boolean; label: string; pick: () => void; children: React.ReactNode }) {
	return (
		<button type="button" className={on ? 'on' : ''} aria-pressed={on} title={label} onClick={pick}>
			{children}
			<em>{label}</em>
		</button>
	);
}

function Body({ of, close }: { of: For; close: () => void }) {
	const c = useOverlays();
	const [, tick] = useState(0);
	useEffect(() => void loadOwn(true).then(() => tick((n) => n + 1), () => undefined), []);
	const foot = (
		<footer>
			<span>Your own: transparent PNGs in a folder.</span>
			<button type="button" className="ovp-l" onClick={openFolder}>
				Open Folder
			</button>
		</footer>
	);
	if ('store' in of) {
		const { store, slot, sample } = of;
		const id = `${store}:${slot}`;
		const now = c.pick[id] ?? '';
		const set = (v: Choice): void => {
			const pick = { ...c.pick };
			if (v) pick[id] = v;
			else delete pick[id];
			setOverlays({ pick });
			close();
		};
		const bare = { ...c, pick: { ...c.pick, [id]: '' } };
		const tile = (v: Choice, label: string) => (
			<Tile key={v} on={now === v} label={label} pick={() => set(v)}>
				<Shot appid={sample} slot={slot} mark={markOf(store, slot, v, bare)} />
			</Tile>
		);
		const made = picsFor(store, slot);
		const mine = ownPictures().filter((o) => o.slot === slot);
		return (
			<>
				<h5>
					{STORES[store].name}: {SLOT_NAMES[slot].toLowerCase()}
				</h5>
				<div className={`ovp-g ${slot}`}>
					{tile('', 'As above')}
					{LOOKS.map(([l, n]) => tile(l, n))}
					{tile('none', 'None')}
				</div>
				{made.length + mine.length > 0 && <h5>Pictures</h5>}
				{made.length + mine.length > 0 && (
					<div className={`ovp-g ${slot}`}>
						{made.map((p) => tile(`pic:${p.id}`, p.name))}
						{mine.map((o) => tile(`own:${o.file}`, choiceName(`own:${o.file}`, '')))}
					</div>
				)}
				{slot !== 'icon' && foot}
			</>
		);
	}
	const ids = of.games;
	const first = ids[0];
	const same = <T,>(f: (id: number) => T): T | undefined => (ids.every((id) => f(id) === f(first)) ? f(first) : undefined);
	const s = same((id) => c.games[String(id)]?.s ?? '');
	const l = same((id) => c.games[String(id)]?.l ?? '');
	const has = ids.some((id) => c.auto && ownStore(id));
	const change = (v: { s?: string; l?: Choice }): void => {
		// each game keeps what is not being changed
		const games = { ...c.games };
		for (const id of ids) {
			const r = { ...games[String(id)], ...v };
			if (r.s || r.l) games[String(id)] = { ...(r.s && { s: r.s }), ...(r.l && { l: r.l }) };
			else delete games[String(id)];
		}
		setOverlays({ games });
	};
	const k = storeFor(first, c) || (s === 'none' ? '' : 'steam');
	const shown = !!storeFor(first, c);
	const mine = ownPictures();
	const look = (v: Choice, label: string, slot: Slot = 'cover') => (
		<Tile key={v || 'set'} on={l === v} label={label} pick={() => change({ l: v })}>
			<Shot appid={first} slot={slot} mark={markOf(k, slot, v || (c.pick[`${k}:${slot}`] ?? ''), c)} />
		</Tile>
	);
	return (
		<>
			<h5>{ids.length > 1 ? `Store, for ${ids.length} games` : 'Store'}</h5>
			<div className="ovp-s">
				<button type="button" className={s === '' ? 'on' : ''} aria-pressed={s === ''} onClick={() => change({ s: '' })} title={has ? 'The store it was added from' : 'None: it was not added from a store'}>
					Automatic
				</button>
				<button type="button" className={s === 'none' ? 'on' : ''} aria-pressed={s === 'none'} onClick={() => change({ s: 'none' })}>
					None
				</button>
				{[...STORE_KEYS, ...CONSOLE_KEYS].map((x) => (
					<button type="button" key={x} className={s === x ? 'on' : ''} aria-pressed={s === x} onClick={() => change({ s: x })}>
						<Chip k={x} size={18} />
						{STORES[x].name}
					</button>
				))}
			</div>
			<div className={shown || l?.startsWith('own:') || mine.length ? '' : 'ovp-off'}>
				<h5>Look</h5>
				<div className="ovp-g cover">
					{look('', 'As set')}
					{LOOKS.map(([v, n]) => look(v, n))}
					{picsFor(k, 'cover').map((p) => look(`pic:${p.id}`, p.name))}
					{mine.map((o) => look(`own:${o.file}`, choiceName(`own:${o.file}`, ''), o.slot))}
				</div>
			</div>
			{foot}
		</>
	);
}

let open: { host: HTMLElement; root: Root; key: (e: KeyboardEvent) => void } | null = null;
export function closeOverlayPicker(): void {
	if (!open) return;
	const { host, root, key } = open;
	open = null;
	host.ownerDocument.removeEventListener('keydown', key, true);
	host.classList.add('leaving');
	setTimeout(() => (root.unmount(), host.remove()), 140);
}

/** Opens at a button; a second press of it, a press beside it or Escape closes it. */
export function openOverlayPicker(anchor: HTMLElement, of: For): void {
	closeOverlayPicker();
	const doc = anchor.ownerDocument ?? getLibraryDocument();
	const host = doc.createElement('div');
	host.className = 'ovp-host';
	const st = doc.createElement('style');
	st.textContent = themed(CSS);
	const box = doc.createElement('div');
	host.append(st, box);
	host.addEventListener('pointerdown', (e) => (e.target === host || e.target === box) && closeOverlayPicker());
	openLayer(host);
	const key = (e: KeyboardEvent): void => {
		if (e.key !== 'Escape' || !escFor(host, e)) return;
		e.stopPropagation();
		closeOverlayPicker();
		anchor.focus({ preventScroll: true });
	};
	doc.addEventListener('keydown', key, true);
	const root = createRoot(box);
	open = { host, root, key };
	root.render(<Frame anchor={anchor} of={of} />);
}

function Frame({ anchor, of }: { anchor: HTMLElement; of: For }) {
	const el = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		const m = el.current!;
		const win = m.ownerDocument.defaultView as any;
		const place = (): void => {
			const q = anchor.getBoundingClientRect();
			const below = win.innerHeight - q.bottom - 14;
			const up = m.offsetHeight > below && q.top > below;
			m.style.left = `${Math.max(10, Math.min(q.left, win.innerWidth - m.offsetWidth - 10))}px`;
			m.style.top = up ? 'auto' : `${q.bottom + 6}px`;
			m.style.bottom = up ? `${win.innerHeight - q.top + 6}px` : 'auto';
			m.style.maxHeight = `${(up ? q.top : win.innerHeight - q.bottom) - 14}px`;
			m.style.transformOrigin = up ? '20% 100%' : '20% 0';
		};
		place();
		m.querySelector<HTMLElement>('button.on, button')?.focus({ preventScroll: true });
		const ro = new win.ResizeObserver(place); // own pictures arrive a moment later
		ro.observe(m);
		return () => ro.disconnect();
	}, [anchor]);
	return (
		<div className="ovp" ref={el} role="dialog" aria-label="Pick an overlay">
			<Body of={of} close={closeOverlayPicker} />
		</div>
	);
}

/** The button for a game (or several) that opens it: says what is on now. */
export function OverlayButton({ ids, className }: { ids: number[]; className: string }) {
	const c = useOverlays();
	if (!c.on || !ids.length) return null;
	const k = storeFor(ids[0], c);
	const same = ids.every((id) => storeFor(id, c) === k);
	return (
		<button type="button" className={className} aria-haspopup="dialog" title="The store’s mark on the pictures" onClick={(e) => openOverlayPicker(e.currentTarget, { games: ids })}>
			Overlay{ids.length > 1 && !same ? '' : `: ${k ? STORES[k].name : 'none'}`}
		</button>
	);
}
export const lookName = (appid: number): string => choiceName(overlays().games[String(appid)]?.l ?? choiceFor(appid, 'cover', storeFor(appid)), 'As set');
export { setGames };

const CSS = `
.ovp-host { position: fixed; inset: 0; font: 13px/1.35 var(--gpe-font, "Motiva Sans", "Segoe UI", Arial, sans-serif); color: #e8eaed; --acc: var(--gpe-accent, #df600c); }
.ovp-host *, .ovp-host *::after { box-sizing: border-box; }
.ovp-host.leaving { pointer-events: none; }
.ovp { position: fixed; width: 392px; overflow: hidden auto; padding: 12px; border-radius: var(--gpe-win-r, 8px); background: #202024; box-shadow: 0 0 0 1px rgba(255,255,255,.13), 0 18px 50px rgba(0,0,0,.65); animation: ovp-in 150ms cubic-bezier(.2,0,0,1); transition: opacity 130ms ease-out, translate 130ms ease-out; }
.leaving .ovp { opacity: 0; translate: 0 -4px; }
@keyframes ovp-in { from { opacity: 0; scale: .97; translate: 0 -4px; } }
.ovp h5 { margin: 2px 2px 7px; font-size: 12px; font-weight: 600; color: #a0a6ae; text-transform: none; letter-spacing: 0; }
.ovp * + h5, .ovp div + div h5 { margin-top: 12px; }
.ovp button { font: inherit; color: inherit; border: 0; background: none; cursor: pointer; }
.ovp button:focus-visible { outline: 2px solid var(--acc); outline-offset: 1px; }
.ovp-g { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 5px; }
.ovp-g.wide, .ovp-g.hero { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.ovp-g button { min-width: 0; padding: 4px; border-radius: 8px; text-align: center; transition: background-color 120ms ease-out; }
.ovp-g button:hover, .ovp-s button:hover { background: rgba(255,255,255,.08); }
.ovp-g button.on, .ovp-s button.on { box-shadow: inset 0 0 0 1.5px var(--acc); background: color-mix(in srgb, var(--acc) 14%, transparent); }
.ovp-g em { display: block; margin-top: 4px; overflow: hidden; font-size: 11px; font-style: normal; color: #a0a6ae; text-overflow: ellipsis; white-space: nowrap; }
.ovp-g .on em { color: #fff; }
.ovp-g .icon { width: 32px; margin: 4px auto; }
.ovp-g.cover .ov-shot:not(.cover) { margin: 14px 0; }
.ovp-s { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px; }
.ovp-s button { display: flex; align-items: center; gap: 7px; height: 30px; padding: 0 8px; border-radius: 8px; background: rgba(255,255,255,.04); font-size: 12px; white-space: nowrap; }
.ovp-off { opacity: .35; pointer-events: none; }
.ovp > div { transition: opacity 150ms ease-out; }
.ovp footer { display: flex; align-items: center; justify-content: space-between; margin-top: 10px; padding: 9px 2px 0; border-top: 1px solid rgba(255,255,255,.08); font-size: 12px; color: #a0a6ae; }
.ovp .ovp-l { padding: 2px 4px; color: #e8eaed; font-weight: 600; }
.ovp .ovp-l:hover { text-decoration: underline; }
@media (prefers-reduced-motion: reduce) { .ovp, .ovp * { animation: none !important; transition: none !important; } }
`;
