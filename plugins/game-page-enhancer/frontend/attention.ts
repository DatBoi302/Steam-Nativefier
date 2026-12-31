import { known } from './cloudSaves';
import { breaks } from './diag/breaks';
import type { GamePage } from './gameWindowOpen';
import { downloadOf } from './itchInstall';
import { careGame, lastWork, updateFor } from './storeUpdates';
import type { Known } from './cloudSaves';
import type { Job } from './itchInstall';
import type { Result, Update } from './storeUpdates';

/** What waits for the user in a game's window: the dot on the store button (storeButton.ts) and on the window's pages. Pure. */
export type Call = { page: GamePage; text: string };
export function callsOf(i: { job?: Pick<Job, 'state' | 'error'>; update?: Update; last?: Result; cloud?: Pick<Known, 'ask'> }): Call[] {
	const out: Call[] = [];
	if (breaks.storedot) return out;
	const { job, last } = i;
	if (job) {
		if (job.state === 'paused' && job.error) out.push({ page: 'updates', text: 'A download stopped' });
	} else if (last?.state === 'error' && !last.seen) out.push({ page: 'updates', text: last.work === 'update' ? 'The update did not work' : 'Something did not work' });
	else if (i.update) out.push({ page: 'updates', text: 'An update is ready' });
	if (i.cloud?.ask) out.push({ page: 'cloud', text: 'Two saves differ' });
	return out;
}
export const attention = (appid: number): Call[] => (careGame(appid) ? callsOf({ job: downloadOf(appid), update: updateFor(appid), last: lastWork(appid), cloud: known(appid) }) : callsOf({ cloud: known(appid) }));
