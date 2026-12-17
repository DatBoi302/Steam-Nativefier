import { asJson } from '../../bridge';
import { pickFailed, pickFolder } from '../../backupFolder';
import { register } from '../runner';
import { F, P, S, W, type Ctx, type Result } from '../types';

declare const backend: any;
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * Opens the REAL folder window the plugin uses (`pickFolder`) under a title that is unique to this run, and a hidden helper closes the window that
 * carries exactly that title. Nothing else is ever touched. PASS = a window with that title was seen.
 */
async function folderWindow(c: Ctx, tag: string, initial: string): Promise<Result> {
	const title = `gpe diag ${c.runid} ${tag}`;
	const pick = pickFolder(title, initial).then((p) => p ?? '');
	const helper = asJson<any>(await backend.diag_close_window(title, 7000));
	const settled = await Promise.race([pick.then(() => true, () => true), wait(3000).then(() => false)]);
	const why = pickFailed;
	if (!helper?.ok) return S('the window helper could not run: ' + (helper?.error ?? 'no answer'));
	if (helper.seen && helper.closed && settled) return P('Steam opened the folder window; the helper closed it and the answer came back', { start_folder: initial ? 'given' : 'none' });
	if (helper.seen && !settled) return W('the folder window opened but its answer never came back after it was closed', 'frontend/backupFolder.tsx pickFolder: the promise from OpenFileDialog did not settle', { start_folder: initial ? 'given' : 'none' });
	if (helper.seen) return W('the folder window opened but the helper could not close it', 'backend/diagnostics.lua close_window', { start_folder: initial ? 'given' : 'none' });
	return F(`Steam did not open its folder window${initial ? '' : ' without a start folder'}${why ? ' (' + why + ')' : ''}`, 'frontend/backupFolder.tsx:41: strInitialFile must be left out, never set to undefined; users with no game folder yet see a button that does nothing', { start_folder: initial ? 'given' : 'none', pick_failed: why || null });
}

register(
	{
		id: 'dlg.folder.empty',
		group: 'dialogs',
		title: 'Folder window opens with no start folder',
		limitMs: 25_000,
		run: (c) => folderWindow(c, 'empty', ''),
	},
	{
		id: 'dlg.folder.set',
		group: 'dialogs',
		title: 'Folder window opens with a start folder',
		limitMs: 25_000,
		run: async (c) => folderWindow(c, 'set', String((await c.env()).data_path ?? '').replace(/\//g, '\\')),
	},
);
