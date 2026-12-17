/** Every check, in the order they run. A new group = a new file here. */
import './env';
import './selectors';
import './misc';
import './more';
import './pages';
import './dialogs';
import './extra';
import { leakAfter, leakBefore } from './extra';
import { CHECKS } from '../runner';

CHECKS.unshift(leakBefore); // the two ends of the page-visit cycle
CHECKS.push(leakAfter);
export { CHECKS, runDiagnostics, control, refuseReason } from '../runner';
