import { asJson } from './bridge';

/**
 * legendary, the optional program that installs Epic games without the Epic launcher (backend/epic.lua). It is a separate free program
 * (GPL-3.0), downloaded only on request from its official release; size, version and checksum are pinned in the backend.
 */

export type EpicModule = { present: boolean; version: string; size: number; license: string; signedIn?: boolean };
/** A part of a game that is a choice, such as Fortnite's finer textures. */
export type EpicPack = { id: string; name: string; about: string; size: number };
export type EpicInfo = { ok: boolean; reason?: string; title?: string; download?: number; disk?: number; dlc?: { app: string; title: string }[]; packs?: EpicPack[] };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function epicModule(): Promise<EpicModule> {
	try {
		return asJson<EpicModule>(await backend.epic_module());
	} catch {
		return { present: false, version: '', size: 0, license: 'GPL-3.0' };
	}
}

/** Downloads legendary; `progress` gets 0..100. Resolves when it is usable, or with the reason it is not. */
async function fetchProgram(start: () => Promise<string>, state: () => Promise<string>, progress?: (pct: number) => void): Promise<{ ok: boolean; error?: string }> {
	const r = asJson<{ ok: boolean; present?: boolean; error?: string }>(await start());
	if (!r.ok) return { ok: false, error: r.error };
	if (r.present) return { ok: true };
	for (let idle = 0; ; ) {
		await sleep(700);
		const s = asJson<{ state: string; done: number; total: number; error?: string }>(await state());
		if (s.state === 'done') return { ok: true };
		if (s.state === 'error' || s.state === 'cancelled') return { ok: false, error: s.error ?? 'The download was cancelled.' };
		if (s.state === 'idle' && ++idle > 20) return { ok: false, error: 'The download did not start.' };
		if (s.total > 0) progress?.(Math.min(100, Math.floor((s.done / s.total) * 100)));
	}
}
export const downloadLegendary = (progress?: (pct: number) => void) => fetchProgram(() => backend.epic_module_get(), () => backend.epic_module_state(), progress);
export const downloadComet = (progress?: (pct: number) => void) => fetchProgram(() => backend.comet_module('module_start'), () => backend.comet_module('module_state'), progress);

/** Where GOG Galaxy is not installed, games find Comet only through a small Windows service: one permission. '' = done, else what to tell. */
export async function cometService(on: boolean): Promise<string> {
	const r = asJson<{ ok: boolean; error?: string }>(await backend.comet_module(on ? 'service_on' : 'service_off'));
	if (!r.ok) return r.error ?? 'Windows was not asked.';
	for (let n = 0; n < 400; n++) {
		await sleep(500);
		const s = asJson<{ state: string; code?: number }>(await backend.comet_module('service_state'));
		if (s.state === 'done') return '';
		if (s.state === 'declined') return 'Windows permission was not given.';
		if (s.state === 'error') return `Windows refused (${s.code}).`;
	}
	return 'Windows did not answer.';
}
export const cometReady = () => backend.comet_module('ready');

export const epicInfo = async (app: string): Promise<EpicInfo> => {
	try {
		return asJson<EpicInfo>(await backend.epic_info(app));
	} catch {
		return { ok: false, reason: 'offline' };
	}
};
