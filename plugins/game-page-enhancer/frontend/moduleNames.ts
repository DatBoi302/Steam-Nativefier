/**
 * The one place the optional modules are named and sized for people: Settings → Modules, the update rows and toasts, the first-run
 * toasts. The installer's Modules page uses the same wording (installer/SteamNativefier.iss). Sizes are never typed in: they come from
 * each module's live release data (download) and from the disk once installed, so a new release can never leave a stale number.
 */

export type ModuleId = 'stylizer' | 'gbe' | 'steamless';
/** legendary has its own download path (epicModule.ts) and no update check, so it is not a ModuleId of the update rows */
export const LEGENDARY_NAME = 'Epic installs: legendary';

export const MODULE_NAMES: Record<ModuleId, string> = {
	stylizer: 'VHS Stylizer',
	gbe: 'Emulator module: Steam API',
	steamless: 'Emulator module: exe unpacker',
};

/** "132 MB", "<1 MB", or '' when unknown. */
export const mb = (b?: number) => (b ? (b < 1048576 ? '<1 MB' : `${Math.round(b / 1048576)} MB`) : '');

/** "132 MB download, 261 MB on disk" from whatever is known ('' when nothing is). */
export function sizeLine(download?: number, onDisk?: number): string {
	return [download ? `${mb(download)} download` : '', onDisk ? `${mb(onDisk)} on disk` : ''].filter(Boolean).join(', ');
}
