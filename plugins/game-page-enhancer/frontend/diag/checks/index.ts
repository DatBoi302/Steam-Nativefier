/** Every check, in the order they run. A new group = a new file here. */
import './env';
import './selectors';
import './misc';
import './more';
import './pages';
import './dialogs';
export { CHECKS, runDiagnostics, control, refuseReason } from '../runner';
