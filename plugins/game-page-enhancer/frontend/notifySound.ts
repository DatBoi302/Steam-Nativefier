import { asJson } from './bridge';
import { builtinSoundUrl, isBuiltinSound } from './builtinSounds';
import { getAchSoundChoice, getAchSoundFile, getAchSoundMode, getAchSoundVolume, getNativeAchSound, getNotifScope, getTierSound, scopeApplies, type SoundTier } from './prefs';

/**
 * Notification sounds. Steam's toast plays its own sound id (`sound`, 0 = silent). When the user picks something
 * else (a built-in sound, a file from the plugin's `custom_sounds` folder, or a typed path) the toast is made silent and it is
 * played from a data URL instead: exactly one of the two plays. The file is decoded once and kept; nothing is loaded
 * while Steam's sound is selected.
 */

export type SoundPlan = { steam: boolean; path?: string };
export type SoundFile = { name: string; size: number };

/** What should play right now: Steam's sound, nothing, or a file (name inside custom_sounds, or a full path). */
export function getSoundPlan(): SoundPlan {
	if (getAchSoundMode() === 'path') {
		const p = getAchSoundFile();
		return p ? { steam: false, path: p } : { steam: true };
	}
	const c = getAchSoundChoice();
	if (c === 'native') return { steam: true };
	if (c === 'none') return { steam: false };
	return { steam: false, path: c };
}

/** What plays for a rare / ultra rare unlock: the tier's own choice, or the normal plan when it is left on "same". */
export function getTierPlan(tier: SoundTier | 'normal'): SoundPlan {
	if (tier === 'normal' || !scopeApplies('tiersound', true)) return getSoundPlan(); // the rarity sounds can be limited to Steam games (settings: "Rarity Sounds Apply To")
	const c = getTierSound(tier);
	if (c === 'same') return getSoundPlan();
	if (c === 'native') return { steam: true };
	if (c === 'none') return { steam: false };
	return { steam: false, path: c };
}

let folder: { dir: string; files: SoundFile[] } | undefined;

/** Scans the custom_sounds folder (the backend creates it when missing). */
export async function scanSounds(): Promise<{ dir: string; files: SoundFile[] }> {
	try {
		const r = asJson<{ ok: boolean; dir?: string; files?: SoundFile[] }>(await backend.list_custom_sounds());
		if (r.ok) folder = { dir: r.dir ?? '', files: r.files ?? [] };
	} catch (e) {
		console.warn('[GamePageEnhancer] could not scan custom_sounds: ' + String(e));
	}
	return folder ?? { dir: '', files: [] };
}

/** Opens the custom_sounds folder in the system file explorer. */
export async function openSoundsFolder() {
	const { dir } = folder ?? (await scanSounds());
	if (!dir) return;
	const sc = (globalThis as any).SteamClient;
	try {
		sc?.System?.OpenLocalDirectoryInSystemExplorer?.(dir.replace(/\//g, '\\'));
	} catch (e) {
		console.warn('[GamePageEnhancer] could not open the folder: ' + String(e));
	}
}

type Loaded = { path: string; url?: string; error?: string };
const cache = new Map<string, Loaded>();

/** Loads (and keeps) a sound file; resolves with its status for the settings page. */
export async function loadSound(path: string): Promise<{ ok: boolean; error?: string; url?: string }> {
	const hit = cache.get(path);
	if (hit) return hit.url ? { ok: true, url: hit.url } : { ok: false, error: hit.error };
	let l: Loaded;
	if (isBuiltinSound(path)) {
		const url = await builtinSoundUrl(path);
		l = url ? { path, url } : { path, error: 'Could not create this sound.' };
		cache.set(path, l);
		return l.url ? { ok: true, url: l.url } : { ok: false, error: l.error };
	}
	try {
		const r = asJson<{ ok: boolean; mime?: string; b64?: string; error?: string }>(await backend.read_sound_file(path));
		l = r.ok && r.b64 ? { path, url: `data:${r.mime};base64,${r.b64}` } : { path, error: r.error ?? 'Could not read the file.' };
	} catch (e) {
		return { ok: false, error: String(e) }; // backend restarting: don't cache the failure
	}
	cache.set(path, l);
	return l.url ? { ok: true, url: l.url } : { ok: false, error: l.error };
}

/** Forget decoded files (a file on disk changed). */
export const resetSounds = () => cache.clear();

type SoundEvent = { at: string; what: string; detail?: string };
/** The last sound decisions (CDP: `__gpeSoundLog`): which Steam toast asked for a sound, what was played for it. Handy when a sound seems to come from nowhere. */
const soundLog: SoundEvent[] = [];
(globalThis as any).__gpeSoundLog = soundLog;
export function logSound(what: string, detail?: string) {
	soundLog.push({ at: new Date().toLocaleTimeString(), what, detail });
	if (soundLog.length > 60) soundLog.shift();
}

/** Plays a sound file at the chosen volume. */
export async function playFile(path: string) {
	logSound('play file', path.replace(/^.*[\\/]/, ''));
	const r = await loadSound(path);
	if (!r.url) return;
	try {
		const a = new Audio(r.url);
		a.volume = getAchSoundVolume() / 100;
		await a.play();
	} catch (e) {
		console.warn('[GamePageEnhancer] could not play the notification sound: ' + String(e));
	}
}

/**
 * Steam's own notification sound, played directly (no toast): on the desktop client an achievement toast (nav sound
 * `ToastAchievement`) resolves to the same file as the generic toast, `desktop_toast_default.wav` in steamui/sounds.
 * Steam has no volume setting for it, so it plays at full level.
 */
export async function playSteamDefault() {
	logSound('play Steam default sound');
	try {
		const a = new Audio('https://steamloopback.host/sounds/desktop_toast_default.wav');
		await a.play();
	} catch (e) {
		console.warn('[GamePageEnhancer] could not play the Steam notification sound: ' + String(e));
	}
}

/** Steam asks for a toast's sound twice (when it queues it and when the toast window shows it): the same file within 1.5 s is played once. */
let lastOnce = { path: '', at: 0 };
function playOnce(path: string) {
	const now = Date.now();
	if (lastOnce.path === path && now - lastOnce.at < 1500) return;
	lastOnce = { path, at: now };
	void playFile(path);
}

/** Plays the sound set for Steam games' own achievement toasts (the Play button of that setting). */
export async function playNativePlan() {
	const c = getNativeAchSound();
	if (c === 'native') return playSteamDefault();
	if (c === 'none') return;
	if (c === 'same') return playPlan();
	await playFile(c);
}

/** Plays whatever the plan is, the chosen file or Steam's own sound -- never a toast. */
export async function playPlan() {
	const plan = getSoundPlan();
	if (plan.path) await playFile(plan.path);
	else if (plan.steam) await playSteamDefault();
}

/**
 * Steam's other notification toasts (friend messages, downloads...): `NotificationStore.ChooseSound` returns the
 * sound id for a toast. Wrapping it lets the user keep Steam's sound, silence it, or replace it with the chosen
 * sound. Our own achievement toasts already set `sound: 0` when they use a file, so they pass through untouched.
 * Returns an unpatch function.
 */
export function patchSteamNotificationSounds(): () => void {
	const store = (globalThis as any).NotificationStore;
	if (!store || typeof store.ChooseSound !== 'function') return () => undefined;
	const original = store.ChooseSound;
	store.ChooseSound = function (this: unknown, e: any, t: any) {
		const id = original.call(this, e, t);
		logSound('steam toast asked for a sound', `id ${String(id)} · ${t?.millennium ? 'plugin toast' : 'Steam notification'} · ${String(t?.data?.title ?? t?.title ?? t?.eNotificationType ?? t?.type ?? '').slice(0, 60)}`);
		if (!id) return id;
		// Millennium toasts: Steam asks twice, once with the toast's own data (silenced by `sound: 0`) and once from
		// the toast window's PlayNotificationSound with the notification TYPE's config (always sound 6). Honour the
		// toast's `sound: 0` in both, or Steam's chime plays on top of our file.
		if (t?.millennium) return t.data?.sound === 0 ? null : id;
		// Steam's own achievement toasts (nav sound ToastAchievement = 5): their own sound setting, separate from the other notifications
			if (id === 5) {
				// a Steam game's unlock carries the share of players who have it: the rare / ultra rare sounds apply to it too (when the setting allows)
				const pct = Number(t?.data?.global_achieved_pct?.());
				const tier = Number.isFinite(pct) && pct > 0 ? (pct < 2 ? 'ultra' : pct < 10 ? 'rare' : 'normal') : 'normal';
				const own = tier !== 'normal' && scopeApplies('tiersound', false) ? getTierSound(tier) : 'same';
				if (own !== 'same') {
					logSound('rarity sound for a Steam game', `${tier} (${pct.toFixed(1)}%)`);
					if (own === 'native') return id;
					if (own === 'none') return null;
					playOnce(own);
					return null;
				}
				const c = getNativeAchSound();
			if (c === 'native') return id;
			if (c === 'none') return null;
			const plan = c === 'same' ? getSoundPlan() : { steam: false, path: c };
			if (plan.steam) return id;
			if (plan.path) playOnce(plan.path);
			return null;
		}
		const scope = getNotifScope();
		if (scope === 'steam') return id;
		if (scope === 'same') {
			const plan = getSoundPlan();
			if (plan.steam) return id;
			if (plan.path) playOnce(plan.path);
		}
		return null;
	};
	return () => {
		if (store.ChooseSound !== original) store.ChooseSound = original;
	};
}

// debugging aid (CDP): `await __gpeSound.loadSound('builtin:chime')`, `__gpeSound.playFile('builtin:coin')`
(globalThis as any).__gpeSound = { loadSound, playFile, getSoundPlan, playSteamDefault };
