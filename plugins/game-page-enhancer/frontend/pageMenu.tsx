import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { GamePic, useArtStamp } from './gamePic';
import { bringIntoView, getLibraryDocument, placeRow, releaseRow } from './dom';
import { getRow } from './emulators';
import { EmulatorSection } from './emulatorPanel';
import { gameKind, KIND_NAMES, onKindsChanged } from './gameType';
import { getAchievementsEnabled } from './prefs';
import { DetailsCard, SteamPageCard } from './pageMenuGame';
import { PopupsCard, SourceCard } from './pageMenuAch';
import { breaks } from './diag/breaks';
import { getDisplayName, getOverride, isShortcutApp } from './matchStore';
import { LaunchOptions } from './launchOptionsPanel';
import { LogoButtons, ManagePanel, type MenuPart } from './linksSection';
import { isPageSettingsOpen, setPageSettingsOpen, subscribePageSettings } from './pageSettingsStore';
import { ArtworkEditor } from './artworkPanel';
import { OverlayButton } from './overlayPicker';
import { consoleName, ownStore } from './overlays';
import { logoPath, STORES } from './overlayArt';
import { Glyph } from './storeGlyphs';
import { Grow, useSlider } from './motion';
import { keepPictures } from './pics';
import { Collapse, InfoDot } from './ui';
import { PAGE_MENU_CSS } from './pageMenuCss';
import { themed } from './themeColors';
import { Sym, type SymbolName } from './symbols';
import { addLinkFor } from './myLinks';

/**
 * The page menu behind the hamburger on a game page (round 4A): a row right under the tabs with the game's cover, name and type, "All settings",
 * and tabs for Game (its Steam page, achievements, details, launch), Artwork, Steam Emulator and This Page. It holds every control of the old panels (they are the same components,
 * placed by what they are about) and opens and closes with the one animation of `Collapse`, so nothing else on the page jumps. A tab with nothing
 * to set for this game (Steam games have no emulator, no unlock folder) is not shown.
 */

type Tab = 'game' | 'art' | 'emu' | 'page';

const ICON: Record<Tab, SymbolName> = { game: 'game', art: 'art', emu: 'emulator', page: 'page' };
const TITLE: Record<Tab, string> = { game: 'Game', art: 'Artwork', emu: 'Steam Emulator', page: 'This Page' };

const Card = ({ title, status, note, children }: { title: string; status?: string; note?: ReactNode; children: ReactNode }) => (
	<div className="gm-card">
		<h3>
			{title}
			{status && <span className="gm-ok">✓ {status}</span>}
			{note}
		</h3>
		{children}
	</div>
);

/** Where the game is from, as the mark of its store or console (the ones the overlays draw); a game from nowhere has the plain pad. */
function KindMark({ appid }: { appid: number }) {
	const kind = isShortcutApp(appid) ? gameKind(appid) : null;
	const key = kind ? ownStore(appid) : 'steam';
	const name = kind ? consoleName(appid) || KIND_NAMES[kind] : 'Steam';
	const d = key ? logoPath(key) : '';
	return (
		<b className={`gm-kind ${key || 'standalone'}`} role="img" aria-label={name} title={name} style={key && STORES[key] ? { color: STORES[key].dot } : undefined}>
			<Glyph k={d ? key : 'standalone'} path={d} size={18} />
		</b>
	);
}

let lastTab: Tab = 'game';
const redraws = new Set<() => void>();
/** The page was played again for a changed setting: the open menu draws itself anew, in place. */
export const redrawPageMenu = (): void => redraws.forEach((f) => f());

function Body({ appid, name, tabs }: { appid: number; name: string; tabs: Tab[] }) {
	const [tab, setTab] = useState<Tab>(tabs.includes(lastTab) ? lastTab : 'game');
	const [dir, setDir] = useState(0);
	const { box, bar } = useSlider();
	const [turn, bump] = useState(0);
	const shortcut = isShortcutApp(appid);
	const real = shortcut ? getOverride(appid) ?? 0 : appid;
	useEffect(() => onKindsChanged(() => bump((n) => n + 1)), []);
	useEffect(() => {
		const f = () => bump((n) => n + 1);
		redraws.add(f);
		return () => void redraws.delete(f);
	}, []);
	useEffect(() => {
		lastTab = tab;
	}, [tab]);
	const top = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const el = top.current;
		if (!el) return undefined;
		keepPictures(el);
		// by the menu's own width: a theme can put it in a column half as wide as the window
		const see = (): void => {
			const w = el.clientWidth;
			if (w) el.dataset.w = w <= 700 ? 'xs' : w <= 980 ? 's' : w <= 1200 ? 'm' : 'l';
		};
		see();
		const ro = new (el.ownerDocument.defaultView as any).ResizeObserver(see);
		ro.observe(el);
		return () => ro.disconnect();
	}, []);
	const stamp = useArtStamp(appid);
	const cover = shortcut ? `https://steamloopback.host/customimages/${appid}p.png?v=${stamp}` : `https://shared.steamstatic.com/store_item_assets/steam/apps/${appid}/library_600x900.jpg`;
	const allSettings = () => {
		void import('./settingsWindow').then((m) => m.openSettingsWindow());
	};
	const content = useMemo(() => {
		if (tab === 'game')
			return (
				<div className="gm-grid">
					{shortcut && (
						<div className="gm-stack gm-left">
							<SteamPageCard appid={appid} name={name} shortcut={shortcut} />
							{getAchievementsEnabled() && !breaks.achbox && <SourceCard appid={appid} name={name} onChange={() => bump((n) => n + 1)} />}
						</div>
					)}
					<div className="gm-stack">
						<DetailsCard appid={appid} shortcut={shortcut} />
						{shortcut && getAchievementsEnabled() && <PopupsCard appid={appid} />}
					</div>
					<Card title="Launch">
						<LaunchOptions appid={appid} />
					</Card>
				</div>
			);
		if (tab === 'art') return <ArtPart appid={appid} real={real} shortcut={shortcut} />;
		if (tab === 'emu') return <EmulatorSection appid={appid} inMenu />;
		return (
			<div className="gm-grid two gm-side">
				<Card title="Widgets On This Page" note={<InfoDot text={'−  Global default\n✓  On\n✕  Off'} />}>
					<Part appid={appid} part="widgets" />
				</Card>
				<Card
						title="Links On This Game"
						note={
							<>
								<InfoDot text="Click to show or hide" />
								<button type="button" className="gm-btn2 gm-end" onClick={() => void import('./settingsWindow').then((m) => (addLinkFor({ appid, real: shortcut ? real || appid : appid, name }), m.openSettingsWindow('links.mylinks')))}>
									<Sym name="plus" size={14} /> Add A Link
								</button>
							</>
						}
					>
					<Part appid={appid} part="links" />
				</Card>
			</div>
		);
	}, [tab, appid, name, shortcut, real, turn]);
	return (
		<div className="gm" ref={top}>
			<div className="gm-tint" style={{ backgroundImage: `url(${cover})` }} />
			<div className="gm-head">
				<span className="gm-cover">
					<GamePic appid={appid} real={real} kind="cover" />
				</span>
				<div className="gm-name">
					<h2 title={name}>{name}</h2>
					<p>
						<KindMark appid={appid} />
						<span>Changes here are for this game only</span>
					</p>
				</div>
				<div className="gm-tabs" role="tablist" ref={box}>
					<i className="gm-tb" ref={bar} />
					{tabs.map((t) => (
						<button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => (setDir(Math.sign(tabs.indexOf(t) - tabs.indexOf(tab))), setTab(t))}>
							<Sym name={ICON[t]} className="gm-i" />
							{TITLE[t]}
						</button>
					))}
				</div>
				<button type="button" className="gm-btn" onClick={allSettings}>
					All Settings
				</button>
			</div>
			<Grow className="gm-body">
				<div className="gm-c" role="tabpanel" key={tab} style={{ ['--dir' as string]: `${dir * 18}px` }}>
					{content}
				</div>
			</Grow>
		</div>
	);
}

function Part({ appid, part }: { appid: number; part: MenuPart }) {
	const [, bump] = useState(0);
	return <ManagePanel appid={appid} part={part} onChange={() => bump((n) => n + 1)} />;
}

function ArtPart({ appid, real, shortcut }: { appid: number; real: number; shortcut: boolean }) {
	return <ArtworkEditor appid={appid} real={shortcut ? real : appid} native={!shortcut} trailing={<><LogoButtons appid={appid} /><OverlayButton ids={[appid]} className="gpe-btn gm-ovb" /></>} />;
}

export function PageMenu({ appid }: { appid: number }) {
	const [open, setOpen] = useState(isPageSettingsOpen());
	const [ever, setEver] = useState(isPageSettingsOpen());
	useEffect(
		() =>
			subscribePageSettings(() => {
				const o = isPageSettingsOpen();
				if (o) setEver(true);
				setOpen(o);
			}),
		[],
	);
	useEffect(() => {
		const doc = getLibraryDocument();
		const st = doc.getElementById('gpe-pagemenu-css') ?? doc.head.appendChild(Object.assign(doc.createElement('style'), { id: 'gpe-pagemenu-css' }));
		const css = themed(PAGE_MENU_CSS);
		if (st.textContent !== css) st.textContent = css;
	}, []);
	// Esc closes (the listener is on the library window's document, and goes when the menu is shut)
	useEffect(() => {
		if (!open) return undefined;
		const doc = getLibraryDocument();
		const k = (e: KeyboardEvent) => e.key === 'Escape' && setPageSettingsOpen(false);
		doc.addEventListener('keydown', k);
		return () => doc.removeEventListener('keydown', k);
	}, [open]);
	// opened under a tall page header, half of it would lie below the window: once it has unfolded, the page moves just far enough to show it
	const box = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!open) return undefined;
		const row = box.current?.closest<HTMLElement>('[data-gpe-order]');
		const page = row?.parentElement ?? null;
		if (row) placeRow(row);
		// the first time on a page it unfolds later than the next times: looked at again until it stands, unless the wheel was used meanwhile
		const ts = [340, 640, 1000].map((ms) => setTimeout(() => bringIntoView(box.current), ms));
		const stop = () => ts.forEach(clearTimeout);
		page?.addEventListener('wheel', stop, { once: true, passive: true });
		return () => {
			stop();
			page?.removeEventListener('wheel', stop);
			if (row) releaseRow(row, page, 420); // once it has folded
		};
	}, [open]);
	const shortcut = isShortcutApp(appid);
	const name = getDisplayName(appid) ?? (shortcut ? `Game ${appid}` : `App ${appid}`);
	const row = getRow(appid);
	const tabs = useMemo<Tab[]>(() => {
		const t: Tab[] = ['game', 'art', 'page'];
		if (shortcut && row && (row.installs.length || row.dir) && !consoleName(appid)) t.push('emu'); // last: the first three stand in the same place on every game
		return t;
	}, [shortcut, appid, row, open]); // eslint-disable-line react-hooks/exhaustive-deps
	if (!ever) return null;
	return (
		<div ref={box}>
			<Collapse open={open}>
				<Body appid={appid} name={name} tabs={tabs} />
			</Collapse>
		</div>
	);
}
