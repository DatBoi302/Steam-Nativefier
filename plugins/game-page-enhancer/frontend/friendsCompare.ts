import { registerSteamPart, steamPart } from './steamParts';

/**
 * Achievement comparison with Steam friends, like the native "Compare to..."
 * drop-down: which friends own the game, and their achievement progress.
 *
 *  - Friends who own / played the game: Steam's own `Player.GetFriendsGameplayInfo`
 *    service call, made through the client's service transport. That call lives in
 *    Steam's bundle, so it is FOUND AT RUNTIME (`steamPart`, by the shape of the
 *    exports) instead of by module id -- ids and minified export names change
 *    with every Steam build.
 *  - A friend's achievements: `SteamClient.Apps.GetFriendAchievementsForApp(appid, steamid64)`
 *    (what Steam's own page uses), keyed by the API achievement name.
 *
 * Everything is feature-detected: if Steam changes shape, `getFriendsWhoOwn`
 * resolves to [] and the comparison UI simply doesn't appear. Read-only.
 */

export type FriendAch = { achieved: boolean; time: number; cur: number; max: number };

type Services = { svc: any; Request: any; Init: any; transport: any };

let services: Services | null | undefined;

const FEATURE = 'friends in the achievements comparison';
const friendSvc = steamPart('friends gameplay service', FEATURE, (v) => v && typeof v.GetFriendsGameplayInfo === 'function');
const friendReq = steamPart('friends gameplay request', FEATURE, (v) => typeof v === 'function' && typeof v.prototype?.getClassName === 'function' && String(v.prototype.getClassName).includes('CPlayer_GetFriendsGameplayInfo_Request') && new v().getClassName() === 'CPlayer_GetFriendsGameplayInfo_Request'); // the cheap source check first: a message class is only built when its name is in its own getClassName()
const friendInit = steamPart('service message builder', FEATURE, (v) => v && typeof v.Init === 'function' && typeof v.InitFromPacket === 'function');

function findServices(): Services | null {
	if (services !== undefined) return services;
	services = null;
	try {
		const transport = (globalThis as any).cm?.GetServiceTransport?.();
		if (!transport) return services;
		const svc = friendSvc();
		const Request = friendReq();
		const Init = friendInit();
		if (svc && Request && Init) services = { svc, Request, Init, transport };
	} catch (e) {
		console.warn('[GamePageEnhancer] friends comparison unavailable: ' + String(e));
	}
	return services;
}


/** Steam's raw `GetFriendsGameplayInfo` answer for a game ({ in_game, played_recently, played_ever, owns, in_wishlist, your_info }), or null. */
export async function getFriendsGameplayRaw(appid: number): Promise<Record<string, any> | null> {
	const s = findServices();
	if (!s) return null;
	try {
		const req = s.Init.Init(s.Request);
		req.Body().set_appid(appid);
		const res = await s.svc.GetFriendsGameplayInfo(s.transport, req);
		return res.BSuccess() ? res.Body().toObject() : null;
	} catch (e) {
		console.warn('[GamePageEnhancer] GetFriendsGameplayInfo failed: ' + String(e));
		return null;
	}
}

/** A friend's achievements for a game, keyed by the API achievement name (lower-cased). */
export async function getFriendAchievements(appid: number, steamId: string): Promise<Map<string, FriendAch>> {
	const out = new Map<string, FriendAch>();
	try {
		const res = await (globalThis as any).SteamClient.Apps.GetFriendAchievementsForApp(String(appid), steamId);
		for (const a of res?.data?.rgAchievements ?? []) {
			out.set(String(a.strID).toLowerCase(), {
				achieved: !!a.bAchieved,
				time: a.rtUnlocked || 0,
				cur: a.flCurrentProgress || 0,
				max: a.flMaxProgress || 0,
			});
		}
	} catch (e) {
		console.warn('[GamePageEnhancer] GetFriendAchievementsForApp failed: ' + String(e));
	}
	return out;
}

registerSteamPart('service transport', 'friends in the achievements comparison', () => (globalThis as any).cm?.GetServiceTransport?.() ?? null);
