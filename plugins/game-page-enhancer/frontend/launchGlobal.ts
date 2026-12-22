import { isShortcutApp } from './matchStore';
import { joinStore, readLaunch, splitStore, tokens, writeLaunch } from './launchOptions';
import { getLaunchGlobal, getLaunchGlobalOff, getLaunchGlobalScope, getLaunchPending, setLaunchGlobalOff, setLaunchPending } from './prefs';

/**
 * Launch options for every game. While a game is being launched its own options are replaced by "its options + the global ones", and put back
 * when the launch is over, so the game's Properties never show the global text and nothing has to be undone by hand. The original text of a
 * game in that state is also kept in a pref, so a Steam that quits in the middle of a launch is put right at the next start.
 *
 * Merging understands `%command%`: words before it wrap the game (`gamemoderun %command%`), words after it are arguments. Words that are
 * already there are not added twice.
 */

const sc = () => (globalThis as any).SteamClient;

type Split = { pre: string[]; post: string[]; has: boolean };

function split(opts: string): Split {
	const toks = tokens(opts);
	const i = toks.findIndex((t) => t.toLowerCase() === '%command%');
	if (i < 0) return { pre: [], post: toks, has: false };
	return { pre: toks.slice(0, i), post: toks.slice(i + 1), has: true };
}

const uniq = (list: string[]) => {
	const seen = new Set<string>();
	return list.filter((t) => (seen.has(t.toLowerCase()) ? false : (seen.add(t.toLowerCase()), true)));
};

/** The game's own options with the global ones added. */
export function mergeOptions(own: string, global: string): string {
	const g = split(global);
	const o = split(own);
	if (!g.pre.length && !g.post.length) return own;
	const has = g.has || o.has;
	const pre = uniq([...g.pre, ...o.pre]);
	const post = uniq([...o.post, ...g.post]);
	// own options without %command% are plain arguments; the global ones may bring %command% around them
	if (!has) return post.join(' ');
	return [...pre, '%command%', ...post].join(' ').trim();
}

export const isGlobalOff = (appid: number) => getLaunchGlobalOff().includes(appid);
export function setGlobalOff(appid: number, off: boolean) {
	const list = getLaunchGlobalOff().filter((a) => a !== appid);
	if (off) list.push(appid);
	setLaunchGlobalOff(list);
}

function appliesTo(appid: number): boolean {
	if (!getLaunchGlobal().trim() || isGlobalOff(appid)) return false;
	const scope = getLaunchGlobalScope();
	const shortcut = isShortcutApp(appid);
	return scope === 'all' || (scope === 'nonsteam' ? shortcut : !shortcut);
}

/** Puts every game's own options back (after a launch, or at start-up after a launch that never finished). */
function restorePending() {
	const pending = getLaunchPending();
	for (const [id, own] of Object.entries(pending)) {
		try {
			writeLaunch(Number(id), own);
		} catch (e) {
			console.warn('[GamePageEnhancer] could not restore launch options of ' + id + ': ' + String(e));
		}
	}
	if (Object.keys(pending).length) setLaunchPending({});
}

async function onLaunch(appid: number) {
	if (!appliesTo(appid)) return;
	const cur = await readLaunch(appid);
	const { head, user } = splitStore(cur.options);
	const all = mergeOptions(user, getLaunchGlobal());
	// a store game starts through our helper, which hands arguments on; words that wrap the game (`x %command%`) have nothing to wrap there
	const merged = head ? joinStore(head, tokens(all).slice(tokens(all).findIndex((t) => t.toLowerCase() === '%command%') + 1).join(' ')) : all;
	if (merged === cur.options) return;
	setLaunchPending({ ...getLaunchPending(), [appid]: cur.options });
	writeLaunch(appid, merged);
}

/** The request names the game by its 64-bit game id (a string): a non-Steam game's app id sits in the upper 32 bits. */
export function appidOf(game: string | number): number {
	try {
		const big = BigInt(String(game));
		return Number(big > 0xffffffffn ? big >> 32n : big);
	} catch {
		return Number(game);
	}
}

let started = false;

export function startLaunchGlobal() {
	if (started) return;
	started = true;
	restorePending();
	try {
		sc()?.Apps?.RegisterForGameActionUserRequest?.((_id: number, game: string | number, action: string) => {
			if (action === 'LaunchApp') void onLaunch(appidOf(game));
		});
		sc()?.Apps?.RegisterForGameActionEnd?.(() => {
			// the launch is over (the game has its process, or it failed): the game's own text goes back
			setTimeout(restorePending, 400);
		});
	} catch (e) {
		console.warn('[GamePageEnhancer] could not watch game launches: ' + String(e));
	}
}

// debugging aid (CDP): `__gpeLaunch.merge('-a', '%command% -b')`
(globalThis as any).__gpeLaunch = { merge: mergeOptions, restore: restorePending };
