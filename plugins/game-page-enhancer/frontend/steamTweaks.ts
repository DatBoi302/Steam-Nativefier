import { steamSel } from './steamSelectors';
import { getAutoAcceptArgs, getValveInternal } from './prefs';
import { registerSteamPart } from './steamParts';

/**
 * Small switches for Steam's own client that need no UI of their own.
 *
 *   Valve Internal : Steam hides a "Valve Internal" menu (and developer entries) behind two flags of its own settings: `m_Settings.bIsValveEmail`
 *   and `DEV_MODE`. Setting them makes Steam treat the account as a developer's; Steam re-reads them when its windows are created, so
 *   turning it off takes effect after "Reload UI".
 *
 *   Auto accept : when a game is started with arguments from outside (a steam://run/<id>//<args> link, a shortcut) Steam asks "Launch Game with
 *   custom arguments"; with this on, the "Continue" button is pressed at once. The dialog is a window of its own, so every new window is watched
 *   for a short while.
 */

function valveFlags(on: boolean) {
	try {
		const api = (window as any).MILLENNIUM_API;
		const settings = api?.findModuleExport?.((e: any) => e?.m_Settings);
		if (settings?.m_Settings) settings.m_Settings.bIsValveEmail = on;
		const dev = api?.findModuleExport?.((e: any) => e?.DEV_MODE !== undefined);
		if (dev) dev.DEV_MODE = on;
	} catch (e) {
		console.warn('[GamePageEnhancer] Valve Internal flags: ' + String(e));
	}
}

export function applyValveInternal() {
	if (getValveInternal()) valveFlags(true);
}

export function setValveFlags(on: boolean) {
	valveFlags(on);
}

const argsDialog = () => `${steamSel('modal', 'ModalPosition')} ${steamSel('dialogContent', 'DialogContent')} form`;

function acceptArgsDialog(doc: Document): boolean {
	const form = doc.querySelector(argsDialog());
	if (!form) return false;
	const title = (globalThis as any).LocalizationManager?.LocalizeString?.('#LaunchApp_ShowGameArgs_Title');
	const header = form.querySelector(steamSel('dialogHeader', 'DialogHeader'))?.textContent ?? '';
	if (!title || !header.includes(title)) return false;
	const button = form.querySelector("button[type='submit']") as HTMLButtonElement | null;
	if (!button || form.hasAttribute('data-gpe-accepted')) return false;
	form.setAttribute('data-gpe-accepted', '1'); // once per dialog: a second press on a closing dialog is how two helpers ended up looping
	button.click();
	return true;
}

/** Watches a new window for the custom-arguments question for a little while. */
function watchForArgsDialog(win: any) {
	try {
		const doc: Document | undefined = win?.m_popup?.document ?? win?.document;
		if (!doc?.body || !getAutoAcceptArgs()) return;
		if (acceptArgsDialog(doc)) return;
		const View = ((doc as any).defaultView?.MutationObserver ?? MutationObserver) as typeof MutationObserver;
		const obs = new View(() => {
			if (!getAutoAcceptArgs() || acceptArgsDialog(doc)) obs.disconnect();
		});
		obs.observe(doc.body, { childList: true, subtree: true });
		setTimeout(() => obs.disconnect(), 20000);
	} catch (e) {
		console.warn('[GamePageEnhancer] auto accept: ' + String(e));
	}
}

export function startSteamTweaks() {
	applyValveInternal();
	// Steam creates its windows later too; the flags are read then
	try {
		(window as any).Millennium?.AddWindowCreateHook?.((win: any) => {
			applyValveInternal();
			watchForArgsDialog(win);
		});
	} catch (e) {
		console.warn('[GamePageEnhancer] could not watch for new windows: ' + String(e));
	}
}

registerSteamPart('client settings', 'Valve Internal option (Settings > Steam tweaks)', () => (globalThis as any).MILLENNIUM_API?.findModuleExport?.((e: any) => { try { return !!e?.m_Settings; } catch { return false; } }) ?? null, 'not found since Steam 2026-12: the Valve Internal option has no effect');
