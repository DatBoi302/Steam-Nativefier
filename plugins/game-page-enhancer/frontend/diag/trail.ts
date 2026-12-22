import { getLibraryDocument } from '../dom';
import { gameKind } from '../gameType';
import { isShortcutApp } from '../matchStore';
import { onLocation } from '../pageWatcher';
import { noteStep } from './ring';

/**
 * What was done before something went wrong, for the diagnostics report: which kind of page was opened and which button of ours was pressed.
 * Kept in memory only (ring.ts). Games are numbered in the order they were opened, never named; what is typed into a field is never read.
 */
const g = globalThis as any;
const seen: number[] = (g.__gpeTrailGames ??= []);
/** Our own windows, menus and cards; a press anywhere else in Steam is not recorded. */
const OURS = '.gw, .gm, .gi, .gs-menu, [class^="gpe-"], [class*=" gpe-"], [data-gpe-pb], [data-gpe-links], [data-gpe-emu], [data-gpe-gameinfo]';

/** Game pages opened in this session, the newest last. A run tries the game the user was just looking at, not just any. */
export const seenGames = (): number[] => seen.slice();

function page(path: string): string {
	const id = Number(/^\/library\/app\/(\d+)/.exec(path)?.[1] ?? 0);
	if (!id) return 'page ' + path.replace(/\d{3,}/g, '#').split('?')[0].slice(0, 60);
	if (!seen.includes(id)) seen.push(id);
	const kind = isShortcutApp(id) ? `non-Steam game (${gameKind(id)})` : 'Steam game';
	return `${kind} no. ${seen.indexOf(id) + 1}`;
}

function pressed(e: Event): void {
	try {
		if (g.__gpeDiagRunning) return;
		const at = e.target as Element | null;
		const el = at?.closest?.('button, a, label, input, summary, [role=button], [role=tab], [role=switch], [role=checkbox], [role=menuitem]');
		if (!el || !el.closest(OURS)) return;
		const row = el.closest('[data-r]')?.getAttribute('data-r');
		const label = (el.getAttribute('aria-label') || el.getAttribute('title') || (el.tagName === 'INPUT' ? '' : el.textContent) || '').replace(/\s+/g, ' ').trim().slice(0, 40);
		noteStep(`pressed ${label ? `“${label}”` : el.tagName.toLowerCase()}${row ? ` (setting ${row})` : ''}`);
	} catch {
		/* never in the way of a click */
	}
}

export function startTrail(): void {
	const listen = (): void => {
		const doc = getLibraryDocument() as any;
		if (!doc || doc === document || doc.__gpeTrail) return;
		doc.__gpeTrail = true;
		doc.addEventListener('click', (e: Event) => g.__gpeTrailPressed?.(e), true); // through the global: a plugin restart replaces it
	};
	g.__gpeTrailPressed = pressed;
	onLocation((l) => {
		listen();
		if (l.pathname && !g.__gpeDiagRunning) noteStep(page(l.pathname));
	});
	setTimeout(listen, 5000);
}
