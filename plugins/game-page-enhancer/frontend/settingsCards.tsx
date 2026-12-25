import { useEffect, useState, type ReactNode } from 'react';
import { isScanning, lastScan, onEmulatorData, scanLibrary } from './emulators';
import { EngineChips } from './launchChips';
import { EmuGamesPage, setGamesFilter } from './emuPages';
import { EmuProfilePage } from './emuProfile';
import { AboutPage } from './aboutPage';
import { BackupsPage } from './backupsPage';
import { getLastFreeScan, onFreeChanged } from './freeGames';
import { useHealth } from './libraryHealth';
import { PlaybarCard } from './playbarSettings';
import * as P from './prefs';
import { notifyPrefChanged } from './prefBus';
import { useExampleGame } from './exampleGame';
import { backupSettingsNow, listSettingsBackups } from './settingsBackup';
import { GamesTab } from './settings';
import { MyLinks } from './myLinks';
import { type GameKind, gameKind, KIND_NAMES } from './gameType';
import { loadImportRecords } from './importer';
import { needsMatch, needsMatchCount } from './needsMatch';
import { coverOf, Fan, Img } from './coverFan';
import { getOverride, onMatchesChanged } from './matchStore';
import { ActBtn, useNav, useUi } from './settingsKit';
import { Glyph, KIND_COLOR } from './storeGlyphs';
import { resetRow, rowChanged, type Area, type Card } from './settingsModel';
import { StylizerCard } from './stylizerSettings';
import { ModulesCard } from './modulesCard';
import { DevToolsCard } from './diag/devTools';
import { Fold } from './ui';
import { SYMBOLS } from './symbols';

/**
 * The cards that are not a plain list of rows. Some are new (the Overview); the rest wrap the panels the Millennium settings page already
 * has (play bar list, links list, match list, emulator profile / overview, Stylizer, backups), so every setting is reachable in the new
 * window from day one. They get the window's card frame and title now and their own redesign in the polish pass.
 */

let areas: () => Area[] = () => [];
/** The schema hands its page list over here (the Overview reads it; the schema imports this file, not the other way round). */
export const bindAreas = (f: () => Area[]) => (areas = f);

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

/** Up to four games that need a match, for the fan beside that row. */
function needIds(): number[] {
	const out: number[] = [];
	try {
		for (const a of (globalThis as any).appStore?.allApps ?? []) {
			const id = a.appid >>> 0;
			if (a.app_type === 1073741824 && a.custom_images_found && needsMatch(id)) out.push(id);
			if (out.length >= 4) break;
		}
	} catch {
		/* not ready */
	}
	return out;
}
const freeImgs = (): string[] => (getLastFreeScan()?.items ?? []).filter((i: any) => !i.owned && i.img).slice(0, 4).map((i: any) => i.img as string);

const unowned = () => getLastFreeScan()?.items?.filter((i: any) => !i.owned).length ?? 0;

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
export const tilesCard: Card = { id: 'tiles', title: 'Your games at a glance', custom: Hero, headless: true, keywords: 'overview games standalone gog itch epic kinds steam page' };

/** One thing worth a look: a big number, what it is, and the button that handles it. */
const TILE: Record<string, string> = {
	cog: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19 12l2-1.5-2-3.500-2.400.7a7 7 0 0 0-1.600-.9L14.500 4h-4l-.5 2.800a7 7 0 0 0-1.600.9L6 7 4 10.500 6 12a7 7 0 0 0 0 1.800L4 15.500 6 19l2.400-.7c.5.4 1 .7 1.600.9l.5 2.800h4l.5-2.800c.6-.2 1.100-.5 1.600-.9l2.400.7 2-3.500-2-1.500c.1-.6.1-1.200 0-1.800z',
	page: 'M7 3h8l4 4v14H7zM15 3v4h4M10 12h6M10 16h6',
	link: 'M10 14a4 4 0 0 0 5.500.4l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.500-.4l-3 3a4 4 0 0 0 5.700 5.700l1-1',
	gift: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-2-3-5-3-5-1s3 1 5 1zM12 7c2-3 5-3 5-1s-3 1-5 1z',
};
/** What a row without games shows on its left: small glyph tiles, as in the concept. */
export function Tiles({ ids }: { ids: string[] }) {
	return (
		<span className="gwf gwf-ic" aria-hidden="true">
			{ids.map((i) => (
				<svg key={i} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
					<path d={TILE[i]} />
				</svg>
			))}
		</span>
	);
}

function Todo({ n, title, text, act, k, fan }: { n?: ReactNode; title: string; text: string; act: ReactNode; k?: 'w' | 'i'; fan?: ReactNode }) {
	return (
		<div className={`gw-todo ${k ?? ''}`}>
			{fan ?? <span className="gwf" />}
			<em>{n ?? ''}</em>
			<div>
				<b>{title}</b>
				<small>{text}</small>
			</div>
			{act}
		</div>
	);
}

/** Only what needs doing: a thing with nothing to do is left out, and an unscanned library keeps its "Scan games" row. */
function Worth() {
	const nav = useNav();
	const { groups } = useHealth();
	const [free, setFree] = useState(unowned);
	const [, tick] = useState(0);
	const [bk, setBk] = useState<{ n: number; at?: Date } | null>(null);
	const loadBk = (): void =>
		void listSettingsBackups().then((l) => {
			const m = /(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/.exec(l.files[0]?.name ?? '');
			setBk({ n: l.files.length, at: m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : undefined });
		});
	useEffect(loadBk, []);
	useEffect(() => onFreeChanged(() => setFree(unowned())), []);
	useEffect(() => onEmulatorData(() => tick((n) => n + 1)), []);
	const n = (id: string) => groups.find((g) => g.id === id)?.items.length ?? 0;
	const scanned = lastScan() > 0;
	const scanning = isScanning();
	const go = (label: string, to: string, target?: string, pri = false) => (
		<button type="button" className={`gs-btn sm ${pri ? 'pri' : ''}`} onClick={() => nav.go(to, target)}>
			{label}
		</button>
	);
	const rows: ReactNode[] = [];
	if (!scanned)
		rows.push(
			<Todo
				key="scan"
				fan={<Tiles ids={['cog']} />}
				k="i"
				title="Steam emulator games not scanned yet"
				text="A scan finds games whose emulator files look wrong and builds that can be updated."
				act={
					<button type="button" className="gs-btn sm pri" disabled={scanning} onClick={() => void scanLibrary()}>
						{scanning ? 'Scanning…' : 'Scan Games'}
					</button>
				}
			/>,
		);
	else if (n('issues'))
		rows.push(<Todo key="iss" k="w" fan={<Tiles ids={['cog']} />} n={n('issues')} title="Steam emulator problems" text="No achievement list, Steam’s DLL still in place, or a protected exe." act={<button type="button" className="gs-btn sm pri" onClick={() => (setGamesFilter('fix'), nav.go('emu.egames'))}>Review And Fix</button>} />);
	if (needsMatchCount()) rows.push(<Todo key="nm" k="w" n={needsMatchCount()} fan={<Fan srcs={needIds().map(coverOf)} />} title="Standalone games without a Steam match" text="No Store links, news or achievements yet." act={go('Match Games', 'lib.games', 'Non-Steam games', true)} />);
	if (scanned && n('older')) rows.push(<Todo key="old" k="i" fan={<Tiles ids={['cog']} />} n={n('older')} title="Older emulator build" text="Built before the newest emulator release." act={go('Open', 'data.mods', 'mod-gbe')} />);
	if (free) rows.push(<Todo key="free" k="i" n={free} fan={<Fan srcs={freeImgs()} />} title={free === 1 ? 'Free game right now' : 'Free games right now'} text="Store offers you can claim." act={go('Open', 'stores.free')} />);
	const old = bk?.at ? Date.now() - bk.at.getTime() > 30 * 86400_000 : false;
	if (bk && (!bk.n || old))
		rows.push(
			<Todo
				key="bk"
				fan={<Tiles ids={['page', 'link', 'cog']} />}
				title={bk.n ? 'Your last settings backup is old' : 'No settings backup yet'}
				text={bk.n && bk.at ? `The newest copy is from ${bk.at.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}.` : 'One file with every setting, link and match.'}
				act={<ActBtn a={{ label: 'Back up', run: async () => ((await backupSettingsNow(false)), loadBk(), 'Settings backed up') }} />}
			/>,
		);
	if (!rows.length)
		return (
			<div className="gw-ok">
				<svg viewBox="0 0 24 24" aria-hidden="true">
					<path d={SYMBOLS.check} />
				</svg>
				All good: nothing needs a look.
			</div>
		);
	return <div className="gw-todos">{rows}</div>;
}
export const worthCard: Card = { id: 'attn', title: 'Worth A Look', custom: Worth, keywords: 'emulator problems no match older build free games backup scan' };

const CHANGED_CAP = 5;

type ChangedItem = { id: string; label: string; where: string; spec: string; undo: () => void };
/** Every row that differs from its default, in page order (keys and folders are left out: a reset never touches them). */
export function changedItems(): ChangedItem[] {
	const items: ChangedItem[] = [];
	for (const a of areas()) {
		if (a.id === 'home') continue;
		for (const t of a.tabs)
			for (const c of t.cards)
				for (const r of c.rows ?? []) if (!r.keep && rowChanged(r)) items.push({ id: r.id, label: r.label, where: a.tabs.length > 1 ? `${a.title}, ${t.title}` : a.title, spec: `${a.id}.${t.id}`, undo: () => resetRow(r) });
	}
	return items;
}

function Changed() {
	const nav = useNav();
	const ui = useUi();
	const [, bump] = useState(0);
	const [all, setAll] = useState(false);
	const items = changedItems();
	if (!items.length) return <div className="gw-ok gw-ok-q">Everything is on its default.</div>;
	const shown = all ? items : items.slice(0, CHANGED_CAP);
	const resetAll = async () => {
		if (!(await ui.ask({ title: `Reset ${items.length} settings?`, text: 'Every setting listed here goes back to its default. API keys, backup folders, your matches, links, notes and artwork are not touched.', ok: 'Reset all', danger: true }))) return;
		for (const x of items) x.undo();
		notifyPrefChanged();
		bump((k) => k + 1);
		ui.saved('Back to defaults');
	};
	return (
		<>
			{shown.map((x) => (
				<div className="gs-row gw-chl" key={x.spec + x.id}>
					<div className="gs-lab">
						<b className="t">{x.label}</b>
						<p className="gs-dd">{x.where}</p>
					</div>
					<div className="gs-ctl">
						<button type="button" className="gs-btn sm gh" onClick={() => nav.go(x.spec, x.id)}>
							Show
						</button>
						<button type="button" className="gs-btn sm" onClick={() => (x.undo(), notifyPrefChanged(), bump((k) => k + 1))}>
							Reset
						</button>
					</div>
				</div>
			))}
			<div className="gs-row gw-more">
				{items.length > CHANGED_CAP ? (
					<button type="button" className="gs-btn sm gh" aria-expanded={all} onClick={() => setAll(!all)}>
						{all ? 'Show Fewer' : `Show All ${items.length}`}
					</button>
				) : (
					<span />
				)}
				<span className="gs-sp" />
				<button type="button" className="gs-btn sm gh" onClick={() => void resetAll()}>
					Reset All…
				</button>
			</div>
		</>
	);
}
export const changedCard: Card = { id: 'changed', title: 'Changed From Default', custom: Changed, keywords: 'changed default reset' };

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
