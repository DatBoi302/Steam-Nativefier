import { getValveInternal } from './prefs';

/**
 * Small switches for Steam's own client that need no UI of their own.
 *
 *   Valve Internal : Steam hides a "Valve Internal" menu (and developer entries) behind two flags of its own settings: `m_Settings.bIsValveEmail`
 *   and `DEV_MODE`. Setting them makes Steam treat the account as a developer's; Steam re-reads them when its windows are created, so
 *   turning it off takes effect after "Reload UI".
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

export function startSteamTweaks() {
	applyValveInternal();
	// Steam creates its windows later too; the flags are read then
	try {
		(window as any).Millennium?.AddWindowCreateHook?.(() => applyValveInternal());
	} catch (e) {
		console.warn('[GamePageEnhancer] could not watch for new windows: ' + String(e));
	}
}
