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
import './emuprofile';
import './round5';
import './steamdl';
import './round6';
import './feel';
import './smooth';
import { leakAfter, leakBefore } from './extra';
import { CHECKS } from '../runner';

CHECKS.unshift(leakBefore); // the two ends of the page-visit cycle
// the log is read LAST: page visits are what make most features look up their Steam parts, and a warning they log must be in the report
// (Steam's own parts too: Steam loads some of them only when the first game page opens)
for (const id of ['steam.parts', 'steam.globals', 'err.recent']) {
	const at = CHECKS.findIndex((c) => c.id === id);
	if (at >= 0) CHECKS.push(...CHECKS.splice(at, 1));
}
CHECKS.push(leakAfter);
export { CHECKS, runDiagnostics, control, refuseReason } from '../runner';
