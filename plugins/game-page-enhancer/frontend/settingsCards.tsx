import { ArtBackupCard, SettingsBackupCard } from './settingsPanels';
import { useEffect, useState, type ReactNode } from 'react';
import { backupInfo } from './artBackup';
import { getRows, isScanning, lastScan, onEmulatorData, rowDifferences, scanLibrary } from './emulators';
import { blockersOf } from './emulatorHealth';
import { EngineChips } from './launchChips';
import { ProfileAvatar } from './emulatorProfileWindow';
import { Releases } from './emulatorsTab';
import { getLastFreeScan, onFreeChanged } from './freeGames';
import { LibraryHealth, useHealth } from './libraryHealth';
import { PlaybarCard } from './playbarSettings';
import * as P from './prefs';
import { notifyPrefChanged } from './prefBus';
import { backupSettingsNow } from './settingsBackup';
import { GamesTab, LinkButtonsTab } from './settings';
import { ActBtn, useNav, useUi } from './settingsKit';
import { masterChanged, resetRow, rowChanged, type Area, type Card } from './settingsModel';
import { StylizerCard } from './stylizerSettings';
import { ModulesCard } from './modulesCard';
import { DevToolsCard, DiagnosticsCard } from './diag/devTools';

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

const when = (t: number) => (t ? new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'never');

// ---- Overview ---------------------------------------------------------------------------------------------------------------------------

const unowned = () => getLastFreeScan()?.items?.filter((i: any) => !i.owned).length ?? 0;

/** The four numbers at the top of the Overview; each one opens where it is handled. */
function Tiles() {
	const nav = useNav();
	const { groups, loading } = useHealth();
	const [free, setFree] = useState(unowned);
	const [, tick] = useState(0);
	useEffect(() => onFreeChanged(() => setFree(unowned())), []);
	useEffect(() => onEmulatorData(() => tick((n) => n + 1)), []);
	const scanned = lastScan() > 0;
	const nomatch = groups.find((g) => g.id === 'nomatch')?.items.length ?? 0;
	const last = P.getSetBackupLastRun();
	const today = !!last && new Date(last).toDateString() === new Date().toDateString();
	const tile = (n: ReactNode, label: string, go: () => void, warn = false) => (
		<button type="button" className={`gs-tile ${warn ? 'w' : ''}`} onClick={go}>
			<b>{n}</b>
			<span>{label}</span>
		</button>
	);
	return (
		<div className="gs-tiles gs-ov-tiles">
			{tile(scanned ? getRows().filter((r) => r.installs.length).length : '—', scanned ? 'games with an emulator' : 'emulators not scanned', () => nav.go('emu', 'Games with an emulator'))}
			{tile(loading ? '…' : nomatch, 'without a Steam match', () => nav.go('lib', 'Non-Steam games'), nomatch > 0)}
			{tile(free, free === 1 ? 'free game to claim' : 'free games to claim', () => nav.go('steam', 'free'), free > 0)}
			{tile(last ? (today ? 'Today' : new Date(last).toLocaleDateString([], { month: 'short', day: 'numeric' })) : 'Never', 'last settings backup', () => nav.go('data', 'Settings backup'), !last)}
		</div>
	);
}
export const tilesCard: Card = { id: 'tiles', title: 'At a glance', custom: Tiles, headless: true, keywords: 'overview numbers emulator match free backup' };

/** Only what needs doing: a row with nothing to do is left out, and an unscanned library keeps its "Scan games" row. */
function Attn() {
	const nav = useNav();
	const { groups, loading } = useHealth();
	const [free, setFree] = useState(unowned);
	const [, tick] = useState(0);
	useEffect(() => onFreeChanged(() => setFree(unowned())), []);
	useEffect(() => onEmulatorData(() => tick((n) => n + 1)), []);
	const n = (id: string) => groups.find((g) => g.id === id)?.items.length ?? 0;
	const scanned = lastScan() > 0;
	const scanning = isScanning();
	const rows: ReactNode[] = [];
	if (!scanned)
		rows.push(
			<Status
				key="scan"
				k="i"
				title="Emulators not scanned yet"
				text="A scan finds games whose emulator files look wrong and builds that can be updated."
				act={
					<button type="button" className="gs-btn sm pri" disabled={scanning} onClick={() => void scanLibrary()}>
						{scanning ? 'Scanning…' : 'Scan games'}
					</button>
				}
			/>,
		);
	else if (n('issues'))
		rows.push(<Status key="iss" k="w" title="Emulator problems" text="No achievement list, Steam’s DLL still in place, or a protected exe." n={n('issues')} act={<button type="button" className="gs-btn sm pri" onClick={() => nav.profile('check')}>Review and fix</button>} />);
	if (!loading && n('nomatch'))
		rows.push(<Status key="nm" k="w" title="No Steam match" text="Non-Steam games without a store page linked: no Store links, news or achievements." n={n('nomatch')} act={<button type="button" className="gs-btn sm" onClick={() => nav.go('lib', 'Non-Steam games')}>Open</button>} />);
	if (scanned && n('older'))
		rows.push(<Status key="old" k="i" title="Older emulator build" text="Built before the newest emulator release." n={n('older')} act={<button type="button" className="gs-btn sm" onClick={() => nav.go('emu', 'Emulator updates')}>Open</button>} />);
	if (free) rows.push(<Status key="free" k="i" title="Free right now" text="Store offers you can claim." n={free} act={<button type="button" className="gs-btn sm" onClick={() => nav.go('steam', 'free')}>Open</button>} />);
	if (!rows.length)
		return (
			<div className="gs-ov-ok">
				<svg viewBox="0 0 24 24" aria-hidden="true">
					<path d="M5 12.5l4.5 4.5L19 7.5" />
				</svg>
				All good: nothing needs a look.
			</div>
		);
	return <div className="gs-card-b gs-flush">{rows}</div>;
}
export const attnCard: Card = { id: 'attn', title: 'Needs a look', custom: Attn, keywords: 'emulator problems no match older build free games' };

const CHANGED_CAP = 5;

function Changed() {
	const nav = useNav();
	const ui = useUi();
	const [, bump] = useState(0);
	const [all, setAll] = useState(false);
	const items: Array<{ id: string; label: string; area: Area; undo: () => void }> = [];
	for (const a of areas()) {
		if (a.id === 'home') continue;
		for (const c of a.cards) {
			if (c.master && masterChanged(c)) items.push({ id: c.title, label: c.title, area: a, undo: () => c.master!.bind.set(c.master!.bind.def, 'steam') });
			for (const r of c.rows ?? []) if (rowChanged(r)) items.push({ id: r.id, label: r.label, area: a, undo: () => resetRow(r) });
		}
	}
	if (!items.length) return <div className="gs-empty">Everything is on its default.</div>;
	const shown = all ? items : items.slice(0, CHANGED_CAP);
	const resetAll = async () => {
		if (!(await ui.ask({ title: `Reset ${items.length} settings?`, text: 'Every setting listed here goes back to its default. Your matches, links, notes and artwork are not touched.', ok: 'Reset all', danger: true }))) return;
		for (const x of items) x.undo();
		notifyPrefChanged();
		bump((k) => k + 1);
		ui.saved('Back to defaults');
	};
	return (
		<div className="gs-card-b gs-flush">
			{shown.map((x) => (
				<div className="gs-chl" key={x.area.id + x.id}>
					<i className="gs-dot on" />
					<div>
						<b>{x.label}</b>
						<small>{x.area.title}</small>
					</div>
					<button type="button" className="gs-btn sm gh" onClick={() => nav.go(x.area.id, x.id)}>
						Show
					</button>
					<button type="button" className="gs-btn sm" onClick={() => (x.undo(), notifyPrefChanged(), bump((k) => k + 1))}>
						Reset
					</button>
				</div>
			))}
			<div className="gs-ov-more">
				{items.length > CHANGED_CAP ? (
					<button type="button" className="gs-btn sm gh" aria-expanded={all} onClick={() => setAll(!all)}>
						{all ? 'Show fewer' : `Show all ${items.length}`}
					</button>
				) : (
					<span />
				)}
				<button type="button" className="gs-btn sm gh" onClick={() => void resetAll()}>
					Reset all…
				</button>
			</div>
		</div>
	);
}
export const changedCard: Card = { id: 'changed', title: 'Changed from default', custom: Changed, keywords: 'changed default reset' };

function Backups() {
	const nav = useNav();
	const [art, setArt] = useState('');
	useEffect(() => {
		void backupInfo(P.getArtBackupFolder())
			.then((i: any) => setArt(i?.exists ? `${when(i.last)} · ${i.files} files` : 'No backup yet'))
			.catch(() => setArt(''));
	}, []);
	return (
		<div className="gs-card-b gs-flush">
			<Status k="" title="Settings" text={`${when(P.getSetBackupLastRun())}${P.getSetBackupAuto() ? ' · automatic, daily' : ' · automatic backups are off'}`} act={<ActBtn a={{ label: 'Back up now', run: async () => (await backupSettingsNow(false), 'Settings backed up') }} />} />
			<Status k="" title="Artwork" text={art || '…'} act={<button type="button" className="gs-btn sm" onClick={() => nav.go('data', 'Artwork backup')}>Open</button>} />
		</div>
	);
}
export const backupsCard: Card = { id: 'homebk', title: 'Backups', custom: Backups, keywords: 'backup restore' };

// ---- wrapped panels ---------------------------------------------------------------------------------------------------------------------

const wrap = (id: string, title: string, C: () => ReactNode, keywords: string): Card => ({ id, title, custom: () => <>{C()}</>, keywords });

export const playbarCard: Card = wrap('pbitems', 'Play bar items', () => <PlaybarCard />, 'play bar items order cloud last played play time achievements version size players');
export const myLinksCard: Card = wrap('mylinks', 'My links', () => <LinkButtonsTab embedded />, 'links steamdb pcgamingwiki add link test reorder');
export const healthCard: Card = wrap('health', 'Library check', () => <LibraryHealth />, 'library check not installed no match excluded');
export const stylizerCard: Card = wrap('stylizer', 'Stylizer', () => <StylizerCard />, 'stylizer vhs covers drafts install remove');
export const diagnosticsCard: Card = wrap('diag', 'Diagnostics', () => <DiagnosticsCard />, 'diagnostics report bug problem support help send log doctor');
export const devToolsCard: Card = { ...wrap('devtools', 'Developer tools', () => <DevToolsCard />, 'developer tools pretend fresh no modules break test diagnostics'), fold: true, shut: true };
export const modulesCard: Card = wrap('modules', 'Modules', () => <ModulesCard />, 'modules add-ons downloads install remove uninstall stylizer emulator steamless pretend fresh test');
export const settingsBackupCard: Card = wrap('setbk', 'Settings backup', () => <SettingsBackupCard />, 'settings backup restore folder automatic copy');
export const artBackupCard: Card = wrap('artbk', 'Artwork backup', () => <ArtBackupCard />, 'artwork backup restore folder automatic pictures');
export const emuUpdatesCard: Card = wrap('emuupd', 'Emulator updates', () => <Releases embedded />, 'emulator release download update dll');

/** Counts first (the same ones as the Library check), the full match list opens under them. */
function Match() {
	const [open, setOpen] = useState(false);
	const { groups, loading } = useHealth();
	const n = (id: string) => (loading ? '…' : groups.find((g) => g.id === id)?.items.length ?? 0);
	const act = (
		<button type="button" className="gs-btn sm pri" aria-expanded={open} onClick={() => setOpen(!open)}>
			{open ? 'Close the list' : 'Open match list'}
		</button>
	);
	return (
		<>
			<div className="gs-card-b gs-flush">
				<Status k={n('nomatch') ? 'w' : 'i'} title="No Steam match" text="Without a match a game has no Store links, news or achievements. Match it by name or by its store link." n={n('nomatch')} act={act} />
				<Status k="" title="Not on Steam" text="Marked as not on Steam (itch.io, standalone): no guessing; artwork from SteamGridDB still works by name." n={n('excluded')} />
			</div>
			{open && (
				<div style={{ paddingTop: 8 }}>
					<GamesTab />
				</div>
			)}
		</>
	);
}
export const matchCard: Card = wrap('match', 'Non-Steam games', () => <Match />, 'match list games steam store link guess exclude unmatch');

function ProfileSummary() {
	const nav = useNav();
	const p = P.getEmuProfile();
	const rows = getRows().filter((r) => r.installs.length);
	const differ = rows.filter((r) => rowDifferences(r, p) > 0).length;
	const scanned = lastScan() > 0;
	const kv = (k: string, v: string) => (
		<div>
			<small>{k}</small>
			<b>{v || 'Leave as is'}</b>
		</div>
	);
	return (
		<>
			<div className="gs-prof">
				<ProfileAvatar p={p} />
				<div className="gs-prof-kv">
					{kv('Name', p.username)}
					{kv('Language', p.language === 'keep' ? '' : p.language)}
					{kv('Overlay', p.overlay === 'keep' ? '' : p.overlay)}
					{kv('Offline', p.offline === 'keep' ? '' : p.offline)}
				</div>
				<button type="button" className="gs-btn pri" onClick={() => nav.profile('profile')}>
					Edit profile…
				</button>
			</div>
			<div className="gs-card-b gs-flush">
				<Status k={differ ? 'w' : 'i'} title="Games that differ" text="Their emulator files don’t match this profile." n={scanned ? differ : '—'} act={<button type="button" className="gs-btn sm" onClick={() => nav.profile('diff')}>Review</button>} />
			</div>
		</>
	);
}
export const profileCard: Card = wrap('profile', 'Emulator profile', () => <ProfileSummary />, 'emulator profile name language overlay offline avatar steam id always replace');

function EmuGames() {
	const nav = useNav();
	const [, tick] = useState(0);
	const rows = getRows().filter((r) => r.installs.length);
	const bad = rows.filter((r) => blockersOf(r).length > 0).length;
	const scanned = lastScan() > 0;
	useEffect(() => onEmulatorData(() => tick((n) => n + 1)), []);
	return (
		<>
			{scanned && (
				<div className="gs-head-card">
					<b>{rows.length}</b>
					<span>games with an emulator</span>
				</div>
			)}
			<Status k={bad ? 'w' : 'i'} title={scanned ? 'Can’t save unlocks yet' : 'Not scanned yet'} text={scanned ? 'Steam’s DLL still in place, no achievement list, template save path, or a protected exe.' : 'A scan finds the games with an emulator and checks that each can save its unlocks.'} n={scanned ? bad : undefined} act={<button type="button" className="gs-btn sm pri" disabled={isScanning()} onClick={() => (scanned ? nav.profile('check') : void scanLibrary())}>{scanned ? 'Review and fix' : isScanning() ? 'Scanning…' : 'Scan games'}</button>} />
		</>
	);
}
export const emuGamesCard: Card = wrap('emugames', 'Games with an emulator', () => <EmuGames />, 'games with an emulator scan review fix cannot save unlocks older build update dll');

// ---- rows that need a component -----------------------------------------------------------------------------------------------------------

/** Quick launch-option flags: the same engine chips the game page uses, working on the "every game" text. */
export function QuickFlagsRow() {
	P.getLaunchGlobal();
	return <EngineChips value={P.getLaunchGlobal()} onChange={(v) => (P.setLaunchGlobal(v), notifyPrefChanged())} label="Flags of" none="Choose an engine…" />;
}
