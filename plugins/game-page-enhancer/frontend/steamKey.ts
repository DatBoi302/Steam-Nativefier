/**
 * The user's own Steam Web API key (free at https://steamcommunity.com/dev/apikey), used for ONE thing: the stats list of a game, which
 * gbe_fork needs as steam_settings/stats.json so counter achievements can unlock. The key is typed into Settings -> API Keys, or left in a
 * file whose path is given there (then the backend reads it for every call and this app never holds it). It stays on this PC and is only ever
 * sent to api.steampowered.com by the backend.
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
	} catch (e) {
		console.warn('[GamePageEnhancer] could not save a setting: ' + String(e));
	}
};

export const getSteamKey = () => read(KEY);
export const setSteamKey = (v: string) => write(KEY, v);
export const getSteamKeyFile = () => read(FILE);
export const setSteamKeyFile = (v: string) => write(FILE, v.replace(/^"|"$/g, ''));
export const hasSteamKey = () => !!(getSteamKey() || getSteamKeyFile());
