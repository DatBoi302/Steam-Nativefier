import { holdAutoArt } from './autoArt';
import { asJson } from './bridge';
import { refreshOverrideCache } from './matchStore';
import { refreshPresetCache } from './presetStore';
import { refreshCurrentPage } from './pageWatcher';

/**
 * One backup file, several independent parts. Export writes only the parts that were ticked; import offers exactly the parts the file holds
 * and restores only the ones ticked. Each part is plain JSON.
 *
 *   matches : the non-Steam AppID matches (backend)
 *   links   : link presets + per-game link choices (backend)
 *   prefs   : every setting of this plugin (the Settings page, Page Settings, emulator profile, sounds...)
 *   memory  : per-game memory (folded widgets, widget persistence, emulator widget choice, news already seen)
 *   icons   : saved game icons, icon locks, which artwork this plugin applied (can be large)
 */

export type PartId = 'matches' | 'links' | 'prefs' | 'memory' | 'icons';
export const PARTS: Array<{ id: PartId; label: string; hint: string }> = [
	{ id: 'matches', label: 'Matches', hint: 'Which Steam game each non-Steam game is matched to.' },
	{ id: 'links', label: 'Links', hint: 'Your link presets and the per-game link choices.' },
	{ id: 'prefs', label: 'Settings', hint: 'All your settings, including the emulator profile and sounds.' },
	{ id: 'memory', label: 'Memory', hint: 'Folded widgets, per-game overrides, game names you changed and news you have already seen.' },
	{ id: 'icons', label: 'Icons', hint: 'Only the records: remembered list icons, icon locks and which pictures were applied. The picture files are in the Artwork Backup below.' },
];

const MEMORY_KEYS = ['gpe-collapse-state', 'gpe-collapse-page', 'gpe-emu-show', 'gpe-toast-game', 'gpe-news-seen', 'gpe-feature-game', 'gpe-renames', 'gpe-retro', 'gpe-saves-game'];
const ICON_PREFIXES = ['gpe-icon-', 'gpe-art-applied'];
const NEVER = ['gpe-missing-cache', 'gpe-gbe-release', 'gpe-artbackup-last', 'gpe-setbackup-last', 'gpe-setbackup-hash']; // caches that rebuild themselves
NEVER.push('gpe-xbox-titles'); // asked again
NEVER.push('gpe-friends-seen'); // when which friend was last announced
NEVER.push('gpe-steamovl-done'); // what was put into Steam's own switches on this PC
NEVER.push('gpe-diag-last'); // what the last diagnostics run found on this PC
NEVER.push('gpe-saves-of'); // which folder of copies is whose, found again
NEVER.push('gpe-saves-last'); // says how the last copy went on this PC only
const SECRETS = 'gpe-key-'; // API keys: never in a copy that is written without being asked for

const isMemory = (k: string) => MEMORY_KEYS.includes(k);
const isIcon = (k: string) => ICON_PREFIXES.some((p) => k.startsWith(p));

function localPart(want: (k: string) => boolean, withKeys: boolean): Record<string, string> {
	const out: Record<string, string> = {};
	for (const k of Object.keys(localStorage)) if (k.startsWith('gpe-') && !NEVER.includes(k) && (withKeys || !k.startsWith(SECRETS)) && want(k)) out[k] = localStorage.getItem(k) ?? '';
	return out;
}

/** `withKeys` false leaves the API keys out (the automatic copies); the file the user asks for keeps them, as before. */
/** The bridge hands back a JSON string already parsed (an object), or the text itself when it was not valid JSON for it. */
const parsed = (raw: unknown): unknown => (typeof raw === 'string' ? JSON.parse(raw) : raw);

export async function exportParts(ids: PartId[], withKeys = true): Promise<Record<string, unknown>> {
	const parts: Record<string, unknown> = {};
	for (const id of ids) {
		if (id === 'matches') parts.matches = parsed(await backend.export_overrides());
		else if (id === 'links') parts.links = parsed(await backend.export_all());
		else if (id === 'prefs') parts.prefs = localPart((k) => !isMemory(k) && !isIcon(k), withKeys);
		else if (id === 'memory') parts.memory = localPart(isMemory, withKeys);
		else if (id === 'icons') parts.icons = localPart(isIcon, withKeys);
	}
	return { app: 'game-page-enhancer', format: 2, exported: new Date().toISOString(), parts };
}

/** Which parts a parsed backup file holds (also understands the two older single-purpose backup files). */
export function partsIn(file: any): PartId[] {
	if (file?.app === 'game-page-enhancer' && file.parts && typeof file.parts === 'object') return PARTS.map((p) => p.id).filter((id) => id in file.parts);
	return [];
}

function putLocal(part: Record<string, string>) {
	for (const [k, v] of Object.entries(part)) if (k.startsWith('gpe-') && typeof v === 'string') localStorage.setItem(k, v);
}

export async function importParts(file: any, ids: PartId[]): Promise<string> {
	const notes: string[] = [];
	for (const id of ids) {
		const body = file.parts?.[id];
		if (body === undefined) continue;
		if (id === 'matches') {
			const r = asJson<{ ok: boolean; error?: string }>(await backend.import_overrides(JSON.stringify(body)));
			if (!r.ok) notes.push(`matches: ${r.error ?? 'failed'}`);
			else {
				holdAutoArt(true);
				await refreshOverrideCache().finally(() => holdAutoArt(false));
			}
		} else if (id === 'links') {
			const r = asJson<{ ok: boolean; error?: string }>(await backend.import_all(JSON.stringify(body)));
			if (!r.ok) notes.push(`links: ${r.error ?? 'failed'}`);
			else await refreshPresetCache();
		} else {
			putLocal(body as Record<string, string>);
		}
	}
	refreshCurrentPage();
	return notes.join('; ');
}
