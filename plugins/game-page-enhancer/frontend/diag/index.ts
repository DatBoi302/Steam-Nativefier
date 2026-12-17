import { ringLines } from './ring';
import './breaks';
import { CHECKS, control, runDiagnostics } from './checks';

/** Debug / test handle: `await __gpeDiag.run()` runs everything and returns the result; `__gpeDiag.progress` is the live state. */
(globalThis as any).__gpeDiag = {
	run: () => runDiagnostics((p) => ((globalThis as any).__gpeDiag.progress = p)),
	cancel: () => (control.cancel = true),
	ring: () => ringLines(),
	ids: () => CHECKS.map((c) => c.id),
	progress: null,
};
export { CHECKS, control, runDiagnostics };
