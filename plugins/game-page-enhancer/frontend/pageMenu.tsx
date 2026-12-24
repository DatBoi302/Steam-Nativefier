import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { GamePic, useArtStamp } from './gamePic';
import { getLibraryDocument, placeRow, releaseRow } from './dom';
import { getRow } from './emulators';
import { EmulatorSection } from './emulatorPanel';
import { gameKind, KIND_NAMES, onKindsChanged } from './gameType';
import { getAchievementsEnabled } from './prefs';
import { DetailsCard, SteamPageCard } from './pageMenuGame';
import { PopupsCard, ProgressCard, SourceCard } from './pageMenuAch';
import { getDisplayName, getOverride, isShortcutApp } from './matchStore';
import { LaunchOptions } from './launchOptionsPanel';
import { LogoButtons, ManagePanel, type MenuPart } from './linksSection';
import { isPageSettingsOpen, setPageSettingsOpen, subscribePageSettings } from './pageSettingsStore';
import { ArtworkEditor } from './artworkPanel';
import { OverlayButton } from './overlayPicker';
import { consoleName } from './overlays';
import { Grow, useSlider } from './motion';
import { keepPictures } from './pics';
import { Collapse } from './ui';
import { PAGE_MENU_CSS } from './pageMenuCss';
import { themed } from './themeColors';

/**
 * The page menu behind the hamburger on a game page (round 4A): a row right under the tabs with the game's cover, name and type, "All settings",
 * and tabs for Game, Artwork, Achievements, Emulator and This page. It holds every control of the old panels (they are the same components,
 * placed by what they are about) and opens and closes with the one animation of `Collapse`, so nothing else on the page jumps. A tab with nothing
 * to set for this game (Steam games have no emulator, no unlock folder) is not shown.
 */

type Tab = 'game' | 'art' | 'ach' | 'emu' | 'page';

const ICON: Record<Tab, string> = {
	game: 'M4 4h16v16H4zM8 9h8M8 13h5',
	art: 'M4 5h16v14H4zM4 15l5-5 4 4 3-3 4 4',
	ach: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H4v1a3 3 0 0 0 4 3M16 6h4v1a3 3 0 0 1-4 3M12 13v4M8 20h8',
	emu: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4',
	page: 'M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1',
};
const TITLE: Record<Tab, string> = { game: 'Game', art: 'Artwork', ach: 'Achievements', emu: 'Steam emulator', page: 'This page' };

const Ico = ({ d }: { d: string }) => (
	<svg viewBox="0 0 24 24" aria-hidden="true" className="gm-i">
		<path d={d} />
	</svg>
);
const Card = ({ title, status, children }: { title: string; status?: string; children: ReactNode }) => (
	<div className="gm-card">
		<h3>
			{title}
			{status && <span className="gm-ok">✓ {status}</span>}
		</h3>
		{children}
	</div>
);

let lastTab: Tab = 'game';

function Body({ appid, name, tabs }: { appid: number; name: string; tabs: Tab[] }) {
	const [tab, setTab] = useState<Tab>(tabs.includes(lastTab) ? lastTab : 'game');
	const [dir, setDir] = useState(0);
	const { box, bar } = useSlider();
	const [, bump] = useState(0);
	const shortcut = isShortcutApp(appid);
	const real = shortcut ? getOverride(appid) ?? 0 : appid;
	const kind = shortcut ? gameKind(appid) : null;
	useEffect(() => onKindsChanged(() => bump((n) => n + 1)), []);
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
					<SteamPageCard appid={appid} name={name} shortcut={shortcut} />
					<DetailsCard appid={appid} shortcut={shortcut} />
					<Card title="Launch">
						<LaunchOptions appid={appid} />
					</Card>
				</div>
			);
		if (tab === 'art') return <ArtPart appid={appid} real={real} shortcut={shortcut} />;
		if (tab === 'ach')
			return (
				<div className="gm-grid">
					<ProgressCard appid={appid} name={name} />
					<SourceCard appid={appid} name={name} onChange={() => bump((n) => n + 1)} />
					<PopupsCard appid={appid} />
				</div>
			);
		if (tab === 'emu') return <EmulatorSection appid={appid} inMenu />;
		return (
			<div className="gm-grid two">
				<Card title="Links on this game">
					<Part appid={appid} name={name} part="links" />
				</Card>
				<Card title="Widgets on this page">
					<Part appid={appid} name={name} part="widgets" />
				</Card>
			</div>
		);
	}, [tab, appid, name, shortcut, real]);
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
						<b className={`gm-kind ${kind ?? 'steam'}`}>{kind ? consoleName(appid) || KIND_NAMES[kind] : 'Steam'}</b>
						<span>Changes here are for this game only</span>
					</p>
				</div>
				<div className="gm-tabs" role="tablist" ref={box}>
					<i className="gm-tb" ref={bar} />
					{tabs.map((t) => (
						<button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => (setDir(Math.sign(tabs.indexOf(t) - tabs.indexOf(tab))), setTab(t))}>
							<Ico d={ICON[t]} />
							{TITLE[t]}
						</button>
					))}
				</div>
				<button type="button" className="gm-btn" onClick={allSettings}>
					All settings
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

function Part({ appid, name, part }: { appid: number; name: string; part: MenuPart }) {
	const [, bump] = useState(0);
	return <ManagePanel appid={appid} displayName={name} part={part} onChange={() => bump((n) => n + 1)} />;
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
		const t = setTimeout(() => {
			const view = getLibraryDocument().defaultView;
			const still = view?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
			box.current?.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' });
		}, 340);
		return () => {
			clearTimeout(t);
			if (row) releaseRow(row, page, 420); // once it has folded
		};
	}, [open]);
	const shortcut = isShortcutApp(appid);
	const name = getDisplayName(appid) ?? (shortcut ? `Game ${appid}` : `App ${appid}`);
	const row = getRow(appid);
	const tabs = useMemo<Tab[]>(() => {
		const t: Tab[] = ['game', 'art'];
		if (shortcut && getAchievementsEnabled()) t.push('ach');
		if (shortcut && row && (row.installs.length || row.dir) && !consoleName(appid)) t.push('emu');
		t.push('page');
		return t;
	}, [shortcut, appid, row, open]); // eslint-disable-line react-hooks/exhaustive-deps
	if (!ever) return null;
	return (
		<div ref={box} style={{ scrollMargin: '48px 0 12px' }}>
			<Collapse open={open}>
				<Body appid={appid} name={name} tabs={tabs} />
			</Collapse>
		</div>
	);
}
