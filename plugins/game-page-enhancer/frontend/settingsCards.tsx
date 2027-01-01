import { useState, type ReactNode } from 'react';
import { ENGINE_CHIPS, GENERIC_CHIPS, hasChip, toggleChip, type ChipSet } from './launchOptions';
import { Chip, openLine } from './settingsGroup';
import { EmuGamesPage } from './emuPages';
import { EmuProfilePage } from './emuProfile';
import { AboutPage } from './aboutPage';
import { BackupsPage } from './backupsPage';
import { SavesPage } from './savesPage';
import { LibraryStats } from './libraryStats';
import * as P from './prefs';
import { notifyPrefChanged, usePrefTick } from './prefBus';
import { MyLinks } from './myLinks';
import { Sel, useUi } from './settingsKit';
import { type Card } from './settingsModel';
import { StylizerCard } from './stylizerSettings';
import { ModulesCard } from './modulesCard';
import { DevToolsCard } from './diag/devTools';

/**
 * The cards that are not a plain list of rows. Some are new (the Overview); the rest wrap the panels the Millennium settings page already
 * has (play bar list, links list, match list, emulator profile / overview, Stylizer, backups), so every setting is reachable in the new
 * window from day one. They get the window's card frame and title now and their own redesign in the polish pass.
 */

// ---- Overview ---------------------------------------------------------------------------------------------------------------------------



export const tilesCard: Card = { id: 'tiles', title: 'Your games at a glance', custom: LibraryStats, headless: true, nosearch: true, keywords: 'overview games library stats hours played installed achievements standalone gog itch epic xbox steam' };

// ---- wrapped panels ---------------------------------------------------------------------------------------------------------------------

const wrap = (id: string, title: string, C: () => ReactNode, keywords: string): Card => ({ id, title, custom: () => <>{C()}</>, keywords });

export const myLinksCard: Card = wrap('mylinks', 'My links', () => <MyLinks />, 'links steamdb pcgamingwiki add link test reorder');
export const stylizerCard: Card = wrap('stylizer', 'Stylizer', () => <StylizerCard />, 'stylizer vhs covers drafts install remove');
export const devDiagCard: Card = wrap('devdiag', 'Diagnostics', () => <DevToolsCard part="diag" />, 'diagnostics run report last send bug');
export const devOddCard: Card = wrap('devodd', 'Testing', () => <DevToolsCard part="odd" />, 'act strangely on purpose pretend no modules break class names folder window test purpose');
export const modulesCard: Card = wrap('modules', 'Modules', () => <ModulesCard />, 'modules add-ons downloads install remove uninstall stylizer emulator steamless pretend fresh test');
export const backupsCard: Card = wrap('backups', 'Backups', () => <BackupsPage />, 'backups backup settings artwork emulator copies restore main folder automatic daily');
export const savesCard: Card = wrap('saves', 'Saved Games', () => <SavesPage />, 'saved games saves copies earlier restore after playing room per game folder cloud sync synced epic gog progress another pc');
export const aboutCard: Card = wrap('aboutpage', 'About', () => <AboutPage />, 'about version github release notes bug first setup settings menu artwork random example game most played overview pointer spotlight effects');

export const profileCard: Card = { id: 'profile', title: 'Steam emulator profile', custom: EmuProfilePage, keywords: 'emulator profile name language overlay offline avatar steam id always replace popups save folder topic' };
export const emuGamesCard: Card = wrap('emugames', 'Games with the Steam emulator', () => <EmuGamesPage />, 'games with an emulator scan review fix cannot save unlocks older build update dll differ profile apply');

// ---- rows that need a component -----------------------------------------------------------------------------------------------------------

/** Quick launch-option flags: the same engine chips the game page uses, working on the "every game" text. */
/** Options most games know, or those of one engine. Which engine is only a view, it is saved nowhere. */
const FLAG_SETS: ChipSet[] = [GENERIC_CHIPS, ...Object.values(ENGINE_CHIPS)];
let flagSet = GENERIC_CHIPS.id;
/** How many of the shown options are in the text: the chips may be folded away. */
export const flagTally = (): string => {
	const now = P.getLaunchGlobal();
	const n = new Set(FLAG_SETS.flatMap((s) => s.chips.filter((c) => hasChip(now, c)).map((c) => c.label))).size;
	return n ? `${n} on` : '';
};
export function FlagEngine() {
	const [, tick] = useState(0);
	return <Sel label="Options of" value={flagSet} opts={FLAG_SETS.map((s) => ({ v: s.id, l: s.id === GENERIC_CHIPS.id ? 'Most Games' : s.name }))} onChange={(v) => ((flagSet = String(v)), tick((n) => n + 1), openLine('loChips'), notifyPrefChanged())} />;
}
export function FlagChips() {
	usePrefTick();
	const ui = useUi();
	const now = P.getLaunchGlobal();
	const set = FLAG_SETS.find((s) => s.id === flagSet) ?? GENERIC_CHIPS;
	const rows = Math.ceil(Math.max(...FLAG_SETS.map((s) => s.chips.length)) / 4);
	return (
		<div className="gw-chips" style={{ minHeight: rows * 38 + 8, alignContent: 'start' }}>
			{set.chips.map((c) => (
				<Chip key={c.label} id="loChips" label={c.label} on={hasChip(now, c)} onClick={() => (P.setLaunchGlobal(toggleChip(now, c, set.chips)), notifyPrefChanged(), ui.saved())} />
			))}
		</div>
	);
}
