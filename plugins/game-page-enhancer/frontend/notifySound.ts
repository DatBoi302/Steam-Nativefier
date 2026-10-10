import { asJson } from './bridge';
import { getAchNotifySound, getAchSoundFile, getAchSoundVolume } from './prefs';

/**
 * Custom sound for the achievement toast. Steam's own toast only knows Steam's built-in sound, so when the user
 * picks a file (Settings -> General) the backend reads it, it is played from a data URL, and Steam's sound is muted.
 * The file is decoded once and kept; nothing is loaded when no file is set.
 */

type Loaded = { path: string; url?: string; error?: string };
let loaded: Loaded | undefined;
let pending: Promise<Loaded> | undefined;

/** Loads (or reloads, when the path changed) the chosen sound; resolves with the status for the settings page. */
export function loadCustomSound(): Promise<{ ok: boolean; size?: number; error?: string }> {
	const path = getAchSoundFile();
	if (!path) {
		loaded = undefined;
		return Promise.resolve({ ok: false });
	}
	if (loaded?.path === path) return Promise.resolve(loaded.url ? { ok: true } : { ok: false, error: loaded.error });
	pending = backend
		.read_sound_file(path)
		.then((raw: string) => {
			const r = asJson<{ ok: boolean; mime?: string; b64?: string; error?: string }>(raw);
			loaded = r.ok && r.b64 ? { path, url: `data:${r.mime};base64,${r.b64}` } : { path, error: r.error ?? 'Could not read the file.' };
			return loaded;
		})
		.catch((e: unknown) => (loaded = { path, error: String(e) }));
	return pending.then((l) => (l.url ? { ok: true } : { ok: false, error: l.error }));
}

/** Forget the decoded file (the path or the file changed). */
export const resetCustomSound = () => {
	loaded = undefined;
};

/** True when a custom file is configured, so Steam's own sound should be muted for the toast. */
export const usesCustomSound = () => getAchNotifySound() && !!getAchSoundFile();

/** Plays the custom sound (no-op when none is set / the file could not be loaded). */
export async function playCustomSound() {
	if (!usesCustomSound()) return;
	await loadCustomSound();
	if (!loaded?.url) return;
	try {
		const a = new Audio(loaded.url);
		a.volume = getAchSoundVolume() / 100;
		await a.play();
	} catch (e) {
		console.warn('[GamePageEnhancer] could not play the custom notification sound: ' + String(e));
	}
}
