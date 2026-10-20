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
	{ id: 'matches', label: 'Game Matches', hint: 'Which Steam game each non-Steam game is matched to.' },
	{ id: 'links', label: 'Link Buttons', hint: 'Your link presets and the per-game link choices.' },
	{ id: 'prefs', label: 'Settings', hint: 'Every option of this plugin, including your emulator profile and sound choices.' },
	{ id: 'memory', label: 'Per-Game Memory', hint: 'Folded widgets, per-game overrides, game names you changed and news you have already seen.' },
	{ id: 'icons', label: 'Saved Icons & Artwork Records', hint: 'The icons remembered for the game list, icon locks and what artwork was applied. Can be large.' },
];

const MEMORY_KEYS = ['gpe-collapse-state', 'gpe-collapse-page', 'gpe-emu-show', 'gpe-news-seen', 'gpe-feature-game', 'gpe-renames'];
const ICON_PREFIXES = ['gpe-icon-', 'gpe-art-applied'];
const NEVER = ['gpe-missing-cache', 'gpe-gbe-release', 'gpe-artbackup-last']; // caches that rebuild themselves

const isMemory = (k: string) => MEMORY_KEYS.includes(k);
const isIcon = (k: string) => ICON_PREFIXES.some((p) => k.startsWith(p));

function localPart(want: (k: string) => boolean): Record<string, string> {
	const out: Record<string, string> = {};
	for (const k of Object.keys(localStorage)) if (k.startsWith('gpe-') && !NEVER.includes(k) && want(k)) out[k] = localStorage.getItem(k) ?? '';
	return out;
}

export async function exportParts(ids: PartId[]): Promise<Record<string, unknown>> {
	const parts: Record<string, unknown> = {};
	for (const id of ids) {
		if (id === 'matches') parts.matches = JSON.parse(String(await backend.export_overrides()));
		else if (id === 'links') parts.links = JSON.parse(String(await backend.export_all()));
		else if (id === 'prefs') parts.prefs = localPart((k) => !isMemory(k) && !isIcon(k));
		else if (id === 'memory') parts.memory = localPart(isMemory);
		else if (id === 'icons') parts.icons = localPart(isIcon);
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
			else await refreshOverrideCache();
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
