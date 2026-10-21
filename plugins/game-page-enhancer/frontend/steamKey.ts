import { notifyPrefChanged } from './prefBus';
/**
 * The user's own Steam Web API key (free at https://steamcommunity.com/dev/apikey), used for ONE thing: the stats list of a game, which
 * gbe_fork needs as steam_settings/stats.json so counter achievements can unlock. The key is pasted into Settings -> API Keys. It stays on this PC and is only ever sent to
 * api.steampowered.com by the backend. (The backend can still read a key from a file; the setting for it was removed, so an old path is cleared.)
 */

const KEY = 'gpe-key-steam';
const FILE = 'gpe-key-steam-file';

const read = (k: string): string => {
	try {
		return (localStorage.getItem(k) ?? '').trim();
	} catch {
		return '';
	}
};
const write = (k: string, v: string) => {
	try {
		if (v.trim()) localStorage.setItem(k, v.trim());
		else localStorage.removeItem(k);
		notifyPrefChanged();
	} catch (e) {
		console.warn('[GamePageEnhancer] could not save a setting: ' + String(e));
	}
};

export const getSteamKey = () => read(KEY);
export const setSteamKey = (v: string) => write(KEY, v);
// the key-file setting was removed: forget a path saved by an earlier build
write(FILE, '');
export const getSteamKeyFile = () => '';
export const hasSteamKey = () => !!getSteamKey();
