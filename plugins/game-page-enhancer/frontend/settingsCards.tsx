import { useEffect, useState, type ReactNode } from 'react';
import { EngineChips } from './launchChips';
import { EmuGamesPage } from './emuPages';
import { EmuProfilePage } from './emuProfile';
import { AboutPage } from './aboutPage';
import { BackupsPage } from './backupsPage';
import { useHealth } from './libraryHealth';
import { PlaybarCard } from './playbarSettings';
import * as P from './prefs';
import { notifyPrefChanged } from './prefBus';
import { useExampleGame } from './exampleGame';
import { GamesTab } from './settings';
import { MyLinks } from './myLinks';
import { type GameKind, gameKind, KIND_NAMES } from './gameType';
import { loadImportRecords } from './importer';
import { Img } from './coverFan';
import { getOverride, onMatchesChanged } from './matchStore';
import { useNav } from './settingsKit';
import { Glyph, KIND_COLOR } from './storeGlyphs';
import { type Card } from './settingsModel';
import { StylizerCard } from './stylizerSettings';
import { ModulesCard } from './modulesCard';
import { DevToolsCard } from './diag/devTools';
import { Fold } from './ui';

/**
 * The cards that are not a plain list of rows. Some are new (the Overview); the rest wrap the panels the Millennium settings page already
 * has (play bar list, links list, match list, emulator profile / overview, Stylizer, backups), so every setting is reachable in the new
 * window from day one. They get the window's card frame and title now and their own redesign in the polish pass.
 */

const Dot = ({ k }: { k: '' | 'w' | 'i' }) => <i className={`gs-st-d ${k}`} />;

/** One status line: a dot, what it is, a number and what to do about it. */
function Status({ k, title, text, n, act }: { k: '' | 'w' | 'i'; title: string; text: string; n?: ReactNode; act?: ReactNode }) {
	return (
		<div className="gs-st">
			<Dot k={k} />
			<div>
				<b>{title}</b>
				<small>{text}</small>
			</div>
			<span className="n">{n ?? ''}</span>
			{act ?? <span />}
		</div>
	);
}

// ---- Overview ---------------------------------------------------------------------------------------------------------------------------



/** The top of the Overview: how many non-Steam games there are, how they split by kind, how many have a page. */
function Hero() {
	const nav = useNav();
	const ex = useExampleGame();
	const [, tick] = useState(0);
	useEffect(() => {
		let dead = false;
		void loadImportRecords().then(() => !dead && tick((n) => n + 1));
		const off = onMatchesChanged(() => !dead && tick((n) => n + 1));
		const t = setTimeout(() => !dead && tick((n) => n + 1), 1500);
		return () => {
			dead = true;
			off();
			clearTimeout(t);
		};
	}, []);
	const games: number[] = [];
	try {
		for (const a of (globalThis as any).appStore?.allApps ?? []) if (a.app_type === 1073741824) games.push(a.appid >>> 0);
	} catch {
		/* the list is not ready: shown as none */
	}
	const by: Record<GameKind, number> = { standalone: 0, gog: 0, itch: 0, epic: 0, xbox: 0 };
	let linked = 0;
	let own = 0;
	for (const id of games) {
		const k = gameKind(id);
		by[k]++;
		if (getOverride(id)) linked++;
		else if (k !== 'standalone') own++;
	}
	const order: GameKind[] = ['standalone', 'gog', 'itch', 'epic', 'xbox'];
	return (
		<div className="gw-hero">
			{ex ? <Img className="gw-hero-bg" src={`https://steamloopback.host/customimages/${ex}_hero.png`} fallback={`https://steamloopback.host/customimages/${ex}_hero.jpg`} /> : null}
			<div className="gw-hero-t">
				<h2>{games.length ? `${games.length} Games Beside Your Steam Ones` : 'No Non-Steam Games Yet'}</h2>
				{games.length > 0 && (
					<p>
						{linked} {linked === 1 ? 'has' : 'have'} {linked === 1 ? 'its' : 'their'} Steam page{own ? `, ${own} use${own === 1 ? 's' : ''} their store’s own` : ''}.
					</p>
				)}
				{games.length > 0 && (
					<>
						<div className="gw-split" aria-hidden="true">
							{order.filter((k) => by[k]).map((k) => (
								<i key={k} style={{ ['--c' as string]: KIND_COLOR[k], flex: `${by[k]} 0 5px` }} />
							))}
						</div>
						<div className="gw-legend">
							{order.map((k) => (
								<button key={k} type="button" className="gw-leg gwg-st" style={{ ['--c' as string]: KIND_COLOR[k] }} onClick={() => nav.go('lib.games')}>
									<Glyph k={k} />
									{KIND_NAMES[k]} <b>{by[k]}</b>
								</button>
							))}
						</div>
					</>
				)}
			</div>
		</div>
	);
}
export const tilesCard: Card = { id: 'tiles', title: 'Your games at a glance', custom: Hero, headless: true, nosearch: true, keywords: 'overview games standalone gog itch epic kinds steam page' };

// ---- wrapped panels ---------------------------------------------------------------------------------------------------------------------

const wrap = (id: string, title: string, C: () => ReactNode, keywords: string): Card => ({ id, title, custom: () => <>{C()}</>, keywords });

export const playbarCard: Card = wrap('pbitems', 'Play Bar Items', () => <PlaybarCard />, 'play bar items order cloud last played play time achievements version size players');
export const myLinksCard: Card = wrap('mylinks', 'My links', () => <MyLinks />, 'links steamdb pcgamingwiki add link test reorder');
export const stylizerCard: Card = wrap('stylizer', 'Stylizer', () => <StylizerCard />, 'stylizer vhs covers drafts install remove');
export const devDiagCard: Card = wrap('devdiag', 'Diagnostics', () => <DevToolsCard part="diag" />, 'diagnostics run report last send bug');
export const devOddCard: Card = wrap('devodd', 'Act Strangely On Purpose', () => <DevToolsCard part="odd" />, 'pretend no modules break class names folder window test purpose');
export const modulesCard: Card = wrap('modules', 'Modules', () => <ModulesCard />, 'modules add-ons downloads install remove uninstall stylizer emulator steamless pretend fresh test');
export const backupsCard: Card = wrap('backups', 'Backups', () => <BackupsPage />, 'backups settings artwork emulator copies restore folder automatic daily');
export const aboutCard: Card = wrap('aboutpage', 'About', () => <AboutPage />, 'about version github release notes bug first setup artwork random example game');

/** Counts first (the same ones as the Library check), the full match list opens under them. */
function Match() {
	const [open, setOpen] = useState(false);
	const { groups, loading } = useHealth();
	const n = (id: string) => (loading ? '…' : groups.find((g) => g.id === id)?.items.length ?? 0);
	const act = (
		<button type="button" className="gs-btn sm pri" aria-expanded={open} onClick={() => setOpen(!open)}>
			{open ? 'Close The List' : 'Open Match List'}
		</button>
	);
	return (
		<>
			<div className="gs-card-b gs-flush">
				<Status k={n('nomatch') ? 'w' : 'i'} title="No Steam match" text="Without a match a game has no Store links, news or achievements. Match it by name or by its store link." n={n('nomatch')} act={act} />
				<Status k="" title="Not on Steam" text="Marked as not on Steam (itch.io, standalone): no guessing; artwork from SteamGridDB still works by name." n={n('excluded')} />
			</div>
			<Fold>
				{open && (
					<div style={{ paddingTop: 8 }}>
						<GamesTab />
					</div>
				)}
			</Fold>
		</>
	);
}
export const matchCard: Card = wrap('match', 'Non-Steam games', () => <Match />, 'match list games steam store link guess exclude unmatch');

export const profileCard: Card = wrap('profile', 'Steam emulator profile', () => <EmuProfilePage />, 'emulator profile name language overlay offline avatar steam id always replace popups save folder topic');
export const emuGamesCard: Card = wrap('emugames', 'Games with the Steam emulator', () => <EmuGamesPage />, 'games with an emulator scan review fix cannot save unlocks older build update dll differ profile apply');

// ---- rows that need a component -----------------------------------------------------------------------------------------------------------

/** Quick launch-option flags: the same engine chips the game page uses, working on the "every game" text. */
export function QuickFlagsRow() {
	P.getLaunchGlobal();
	return <EngineChips value={P.getLaunchGlobal()} onChange={(v) => (P.setLaunchGlobal(v), notifyPrefChanged())} label="Flags of" none="Choose an engine…" />;
}
