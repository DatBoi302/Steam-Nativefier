/** Every check, in the order they run. A new group = a new file here. */
import './env';
import './selectors';
import './misc';
import './more';
import './pages';
import './dialogs';
import './extra';
import './storebrowser';
import './gametypes';
import './settingspages';
import './layers';
import './emuprofile';
import './round5';
import './steamdl';
import './round6';
import './feel';
import './smooth';
import { leakAfter, leakBefore } from './extra';
import { CHECKS } from '../runner';

/**
 * Rules in our own code and style sheets: they give the same answer on every PC, so they belong in the run made before a release (`__gpeDiag.run(true)`,
 * dev.py), not in the one a user waits for. Anything that depends on the skin, the language, the scale, the library, Windows or the network stays in both.
 */
const DEV = `ui.frames ui.feel ui.rows ui.search ui.pictures ui.fold ui.preview.still ui.focus ui.strip ui.links.hover ui.example ui.match ui.pagemenu.tabs art.peek sgdb.slot sgdb.fit
	stylizer.pool stylizer.sizes stylizer.made stylizer.still emu.ready emu.options kind.rule links.plain itch.login-route itch.key itch.view art.fresh art.icon.official art.match
	achievements.allhidden diag.ids sb.fallbacks shortcut.names set.fresh module.fresh fresh.folders acct.fresh`.split(/\s+/);
/** These make things fail on purpose. */
const PROVOKES = 'itch.key sb.fallbacks backend.mistakes files.names diag.hears itch.names install.names'.split(' ');
/** Quick, and what a report is read for first: never dropped when the time is up. */
const ALWAYS = 'env.versions diag.hears page.errors steam.parts steam.globals err.recent leak.after'.split(' ');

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
