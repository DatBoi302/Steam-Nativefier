import { EmulatorSection } from './emulatorPanel';
import { applyChanges, differences, planFor, scanGame } from './emulators';
import { bringIntoView, getLibraryDocument, mountInLeftColumn, removeHosts } from './dom';
import { isShortcutApp } from './matchStore';
import { getCurrentAppid, onAppPage } from './pageWatcher';
import { setPageSettingsOpen } from './pageSettingsStore';
import { getEmuAuto, getEmuAutoExtras, getEmuAutoFields, getEmuProfile, profileOnly } from './prefs';

/**
 * Puts the Emulator widget into the left column of a non-Steam game page that has an emulator, and -- only when the user switched
 * "Apply automatically" on -- brings its files in line with the profile once per visit (backups first).
 */

export const EMU_MARKER = 'data-gpe-emu';

const autoDone = new Map<number, number>();

async function autoApply(appid: number, row: NonNullable<Awaited<ReturnType<typeof scanGame>>>) {
	// "Apply Automatically" brings in the whole profile; otherwise only the items marked "Always replace"
	const profile = getEmuAuto() ? undefined : profileOnly(getEmuProfile(), getEmuAutoFields());
	if (!row.installs.some((i) => differences(i, profile).length)) return;
	const last = autoDone.get(appid) ?? 0;
	if (Date.now() < last + 60_000) return; // once a minute at most per game: a file the game rewrites must not make this loop
	autoDone.set(appid, Date.now());
	const items = (await planFor(row.dir, undefined, profile)).filter((p) => p.changes.length);
	const res = await applyChanges(items.flatMap((p) => p.changes));
	console.log('[GamePageEnhancer] emulator profile applied automatically to ' + row.name + ': ' + res.written.length + ' file(s)');
	const after = await scanGame(appid);
	// a game that cannot be satisfied (a write failed, the file keeps its own value) is left alone for an hour instead of retried on every visit
	if (res.failed.length || after?.installs.some((i) => differences(i, profile).length)) autoDone.set(appid, Date.now() + 60 * 60_000);
}

/** "Steam Emulator Settings…" in the Manage menu: opens the page settings (the Emulator widget unfolds with them) and scrolls to the widget. */
export function showEmulatorSection() {
	setPageSettingsOpen(true);
	setTimeout(() => {
		const el = getLibraryDocument().querySelector(`[${EMU_MARKER}]`) as HTMLElement | null;
		bringIntoView(el, 'start');
	}, 320);
}

export function startEmulatorSection() {
	onAppPage(async (appid) => {
		const doc = getLibraryDocument();
		removeHosts(doc, EMU_MARKER);
		if (!isShortcutApp(appid)) return;
		const row = await scanGame(appid);
		if (getCurrentAppid() !== appid || !row) return;
		mountInLeftColumn({ doc, marker: EMU_MARKER, appid, order: 12, render: () => <EmulatorSection appid={appid} /> });
		if (getEmuAuto() || getEmuAutoFields().length || getEmuAutoExtras().length) void autoApply(appid, row);
	});
}
