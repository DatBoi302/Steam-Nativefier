import { useEffect, useRef, useState } from 'react';
import { attention } from './attention';
import { cloudMenuOn, CLOUD_ICONS, onCloud, setCloudWindow } from './cloudSaves';
import { CloudMenu, CW_CSS } from './cloudWindows';
import { dlcOf, loadDlc, onDlc } from './dlc';
import { DLC_CSS } from './dlcPage';
import { GF_CSS, GameFiles } from './gameFiles';
import { GamePic } from './gamePic';
import { openGameWindow, setGameWindow, type GamePage, type GameWindowAt } from './gameWindowOpen';
import { careTitle } from './importer';
import { closeItchInstall, Glyph, openCard, setWorkWindow, XGlyph } from './itchInstall';
import { usePageMove } from './glide';
import { gameLabel, getOverride, isShortcutApp } from './matchStore';
import { forgetSavesAhead, GK_CSS, ICON, readSavesAhead, Saves } from './saveCopies';
import { useSlider } from './motion';
import { saveMenuOn } from './saveLocation';
import { steamWord } from './steamWords';
import { SYMBOLS } from './symbols';
import { CARE_ICONS, keeper, onCare, setCareWindow } from './storeUpdates';

/**
 * One window for everything about a game's files, built like Steam's Properties: pages on the left, one of them open. The pages are
 * gameFiles.tsx (Updates, Installed Files, DLC), saveCopies.tsx (Saves) and cloudWindows.tsx (Cloud Saves). A question that stops the user
 * (which save, before playing) stays a small card of its own.
 */

const PAGE: Record<GamePage, { name: string; icon: string }> = {
	updates: { name: 'Updates', icon: CARE_ICONS.sync },
	files: { name: 'Installed Files', icon: SYMBOLS.folder },
	dlc: { name: 'DLC', icon: SYMBOLS.plus },
	saves: { name: 'Saves', icon: ICON.past },
	cloud: { name: 'Cloud Saves', icon: CLOUD_ICONS.ok },
};
const ALL: GamePage[] = ['updates', 'files', 'dlc', 'saves', 'cloud'];

/** The pages this game has. */
export function pagesOf(appid: number, o: GameWindowAt = {}): GamePage[] {
	const made = !!(o.files || o.cloud);
	const who = o.files ? (o.files.by ?? 'here') : made ? undefined : keeper(appid);
	const has: Record<GamePage, boolean> = {
		updates: !!who,
		files: !!who,
		dlc: (!who || who === 'here') && !!(o.files ? o.files.dlc?.length : dlcOf(appid)?.list.length),
		saves: !made && saveMenuOn(appid),
		cloud: !!o.cloud || (!made && cloudMenuOn(appid)),
	};
	return ALL.filter((p) => has[p] || (o.page === p && (p === 'saves' || p === 'cloud')));
}

function GameWindow({ appid, o }: { appid: number; o: GameWindowAt }) {
	const [, tick] = useState(0);
	useEffect(() => {
		const f = (): void => tick((n) => n + 1);
		const off = [onDlc(f), onCare(f), onCloud(f)];
		if (!o.files && !o.cloud && keeper(appid) === 'here') void loadDlc(appid);
		return () => off.forEach((x) => x());
	}, []);
	const real = isShortcutApp(appid) ? getOverride(appid) ?? 0 : appid;
	const title = o.files?.d?.title ?? o.cloud?.title ?? careTitle(appid) ?? gameLabel(appid, real);
	const pages = pagesOf(appid, o);
	const [at, setAt] = useState<GamePage | undefined>(o.page);
	const on = at && pages.includes(at) ? at : pages[0];
	const [want, setWant] = useState<GamePage | undefined>(undefined); // the mark follows the click at once, the page may still be read
	const marked = want && pages.includes(want) ? want : on;
	const { box, bar } = useSlider(undefined, true);
	const pane = useRef<HTMLElement>(null);
	const leave = usePageMove(pane, String(on));
	const aim = useRef<GamePage | undefined>(undefined);
	const ahead = useRef<Promise<void> | undefined>(undefined);
	const now = useRef(on);
	now.current = on;
	useEffect(() => {
		if (pages.includes('saves') && !o.at) ahead.current = readSavesAhead(appid, title);
		return () => ((aim.current = undefined), forgetSavesAhead(appid));
	}, []);
	const open = async (p: GamePage): Promise<void> => {
		aim.current = p;
		setWant(p);
		if (p === now.current) return;
		// clicked before its saves were read: the page waits for them a moment, or it would move in empty
		if (p === 'saves' && ahead.current) await Promise.race([ahead.current, new Promise((r) => setTimeout(r, 400))]);
		if (aim.current !== p || p === now.current) return;
		leave({ x: 0, y: Math.sign(pages.indexOf(p) - pages.indexOf(now.current)) });
		setAt(p);
	};
	const calls = o.files || o.cloud ? [] : attention(appid).map((x) => x.page);
	return (
		<div className="gi gk gwn" role="dialog" aria-label={title}>
			<nav className="gwn-sd" ref={box as any}>
				<i className="gwn-on" ref={bar as any} />
				<span className="gi-art">
					<em aria-hidden="true">{title.trim()[0]}</em>
					<GamePic appid={appid} real={real} kind="wide" />
				</span>
				<b title={title}>{title}</b>
				{pages.map((p) => (
					<button key={p} type="button" className={p === marked ? 'on' : ''} aria-current={p === on ? 'page' : undefined} onClick={() => void open(p)}>
						<Glyph d={PAGE[p].icon} />
						<span>{p === 'files' ? steamWord('Installed Files') : PAGE[p].name}</span>
						{calls.includes(p) && <i className="gwn-dot" aria-label="Needs you" />}
					</button>
				))}
			</nav>
			<section className="gwn-pg" ref={pane}>
				{on === 'saves' ? (
					<Saves appid={appid} title={title} at={o.at} />
				) : on === 'cloud' ? (
					<CloudMenu appid={appid} pretend={o.cloud} />
				) : (
					on && <GameFiles appid={appid} pretend={o.files} page={on} />
				)}
			</section>
			<button type="button" className="gi-x gpe-x gwn-x" aria-label="Close" onClick={() => closeItchInstall()}>
				<XGlyph />
			</button>
		</div>
	);
}

const CSS = `
.gk.gwn { position: relative; display: grid; grid-template-columns: 204px minmax(0, 1fr); width: min(920px, 100%); height: min(600px, calc(100vh - 48px)); }
.gwn-sd { position: relative; display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: 20px 12px; background: var(--gk-card); box-shadow: inset -1px 0 0 var(--gi-line); }
.gwn-sd .gi-art { width: 100%; height: auto; aspect-ratio: 460 / 215; }
.gwn-sd > b { flex: none; margin: 12px 12px 14px; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; font-size: 16px; line-height: 1.3; font-weight: 600; color: var(--gi-fg); }
.gwn-sd button { position: relative; z-index: 1; display: flex; align-items: center; gap: 11px; flex: none; height: 40px; padding: 0 12px; border: var(--gpe-pg-ew, 0) solid transparent; border-radius: var(--gpe-pg-r, 6px); background: none; color: var(--gi-mut); font: inherit; font-size: 14px; font-weight: 600; text-align: left; cursor: pointer; transition: color .15s, background-color .15s; }
.gwn-sd button:hover { background: var(--gi-soft); color: var(--gi-fg); }
/* the picked page's surface slides from one to the next, like in the settings */
.gwn-on { position: absolute; left: 12px; right: 12px; top: 0; height: 40px; box-sizing: border-box; border: var(--gpe-pg-ew, 0) var(--gpe-pg-es, solid) var(--gpe-pg-ec, transparent); border-radius: var(--gpe-pg-r, 6px); background: var(--gpe-pg, color-mix(in srgb, var(--gi-acc) 16%, transparent)); box-shadow: var(--gpe-pg-shadow, none); } .gwn-on.off { opacity: 0; }
.gwn-sd button.on { background: none; color: var(--gpe-pg-ink, var(--gi-fg)); }
.gwn-sd button svg { width: 18px; height: 18px; flex: none; } .gwn-sd button.on svg { color: var(--gpe-pg-ic, var(--gi-acc)); }
.gwn-sd button span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gwn-dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--gi-acc); }
.gwn-pg { display: flex; min-width: 0; min-height: 0; } .gwn-pg[data-gpe-moving] { overflow: hidden; } .gwn-pg[data-gpe-moving] .gi-body { overflow: hidden; } .gwn-in { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; }
.gwn .gwn-in > .gi-body { flex: 1 1 0; min-height: 0; overflow-y: auto; }
.gwn .gk-hd p { min-height: 20px; }
/* the copies of a save are cards like everything else in this window */
.gwn .gk-list { gap: 8px; margin: 0; border: 0; } .gwn .gk-row { padding: 12px 18px; border: 0; border-radius: calc(var(--gi-radius, 3px) * 2.4); background: var(--gk-card); box-shadow: inset 0 0 0 1px var(--gi-line); }
/* a folder's path gets a line of its own, the buttons stand under it */
.gwn .gk-ft > div:has(bdi) { flex: 1 0 100%; } .gwn .gk-ft > div:has(bdi) + .gi-b { margin-left: auto; }
.gwn-x { position: absolute; z-index: 3; right: 18px; top: 20px; width: 36px; height: 36px; } .gwn-x svg { width: 20px; height: 20px; }
.gwn button:focus-visible { outline: 2px solid var(--gi-fg, #fff); outline-offset: -2px; }
@media (max-width: 760px) { .gk.gwn { grid-template-columns: 60px minmax(0, 1fr); } .gwn-sd .gi-art, .gwn-sd > b, .gwn-sd button span { display: none; } .gwn-sd button { padding: 0 9px; } .gwn-dot { position: absolute; right: 2px; top: 4px; } }
@media (prefers-reduced-motion: reduce) { .gwn-sd button { transition: none; } }
`;

/** At start, not while the modules load: they import each other. */
export function startGameWindow(): void {
	setGameWindow((appid, o) => openCard(<GameWindow appid={appid} o={o} />, GK_CSS + GF_CSS + DLC_CSS + CW_CSS + CSS));
	setCareWindow((appid) => openGameWindow(appid, { page: 'updates' }));
	setWorkWindow((appid) => openGameWindow(appid, { page: 'updates' }));
	setCloudWindow((appid) => openGameWindow(appid, { page: 'cloud' }));
	(globalThis as any).__gpeGame = { open: openGameWindow, pages: pagesOf };
}
