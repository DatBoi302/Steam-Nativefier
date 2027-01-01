/** Every check, in the order they run. A new group = a new file here. */
import './env';
import './selectors';
import './misc';
import './more';
import './pages';
import './social';
import './dialogs';
import './extra';
import './storebrowser';
import './homebrew';
import './retro';
import './console';
import './overlays';
import './gametypes';
import './xbox';
import './settingspages';
import './theme';
import './layers';
import './emuprofile';
import './round5';
import './steamdl';
import './round6';
import './feel';
import './smooth';
import './polish';
import './reports';
import './walk';
import { leakAfter, leakBefore } from './extra';
import { CHECKS } from '../runner';

/**
 * Rules in our own code and style sheets: they give the same answer on every PC, so they belong in the run made before a release (`__gpeDiag.run(true)`,
 * dev.py), not in the one a user waits for. Anything that depends on the skin, the language, the scale, the library, Windows or the network stays in both.
 */
const DEV = `ui.party ui.influence ui.nothing ui.cast ui.backdrop ui.moves ui.acts ui.frames ui.feel ui.rows ui.search ui.pictures ui.fold ui.preview.still ui.focus ui.strip ui.links.hover ui.example ui.match ui.pagemenu.tabs art.peek sgdb.slot sgdb.fit
	stylizer.pool stylizer.sizes stylizer.made emu.ready emu.options kind.rule links.plain itch.login-route itch.key itch.view art.fresh art.icon.official art.match
	achievements.allhidden diag.ids sb.fallbacks shortcut.names set.fresh module.fresh fresh.folders acct.fresh`.split(/\s+/);
/** These make things fail on purpose. */
const PROVOKES = 'links.file itch.key sb.fallbacks backend.mistakes files.names diag.hears itch.names install.names'.split(' ');
/** Quick, and what a report is read for first: never dropped when the time is up. */
const ALWAYS = 'env.versions diag.hears page.errors steam.parts steam.globals steam.sections err.recent leak.after'.split(' ');

/**
 * What a check has on the screen while it runs, one place after the other, so a run never comes back to a place it has left. Everything that shows
 * nothing, and the game pages, come first and keep the order of the files; a new check on one of these screens lands in its place by its name.
 */
const SCREENS: Array<(c: { id: string }) => boolean> = [
	(c) => /^(ui\.pagemenu|ui\.strip|art\.peek)/.test(c.id), // the menu of the game page that is still open
	(c) => /^(ui\.(?!install|tips)|stylizer\.still)/.test(c.id), // the settings window
	(c) => /^(ui\.install|install\.(?!names)|uninstall\.(background|survives)|sgdb\.|saves\.menu)/.test(c.id), // our other windows
	(c) => /^sb\./.test(c.id), // the shops
];
const place = (c: { id: string }): number => SCREENS.findIndex((f) => f(c)) + 1;
CHECKS.sort((a, b) => place(a) - place(b)); // stable: inside a place the order stays

CHECKS.unshift(leakBefore); // the two ends of the page-visit cycle
// the log is read LAST: page visits are what make most features look up their Steam parts, and a warning they log must be in the report
// (Steam's own parts too: Steam loads some of them only when the first game page opens)
for (const id of ['steam.parts', 'steam.globals', 'err.recent']) {
	const at = CHECKS.findIndex((c) => c.id === id);
	if (at >= 0) CHECKS.push(...CHECKS.splice(at, 1));
}
CHECKS.push(leakAfter);
for (const [ids, mark] of [[DEV, 'dev'], [PROVOKES, 'provokes'], [ALWAYS, 'always']] as const) {
	for (const id of ids) {
		const c = CHECKS.find((x) => x.id === id);
		if (c) c[mark] = true;
		else console.warn(`[GamePageEnhancer] diagnostics: there is no check "${id}" (checks/index.ts)`);
	}
}
export { CHECKS, runDiagnostics, control, logSince, refuseReason } from '../runner';
