import { resolveSteamId3 } from './steamUser';
import { registerSteamPart, steamPart } from './steamParts';

/**
 * Achievement comparison with Steam friends, like the native "Compare to..."
 * drop-down: which friends own the game, and their achievement progress.
 *
 *  - Friends who own / played the game: Steam's own `Player.GetFriendsGameplayInfo`
 *    service call, made through the client's service transport. That call lives in
 *    a webpack module, so it is FOUND AT RUNTIME (scan module sources for the
 *    method name, then pick the exports by shape) instead of by module id -- ids
 *    and minified export names change with every Steam build.
 *  - A friend's achievements: `SteamClient.Apps.GetFriendAchievementsForApp(appid, steamid64)`
 *    (what Steam's own page uses), keyed by the API achievement name.
 *
 * Everything is feature-detected: if Steam changes shape, `getFriendsWhoOwn`
 * resolves to [] and the comparison UI simply doesn't appear. Read-only.
 */

export type Friend = { accountId: number; steamId: string; name: string; avatar?: string };
export type FriendAch = { achieved: boolean; time: number; cur: number; max: number };

type Services = { svc: any; Request: any; Init: any; transport: any };

let services: Services | null | undefined;

const FEATURE = 'friends in the achievements comparison';
const friendSvc = steamPart('friends gameplay service', FEATURE, (v) => v && typeof v.GetFriendsGameplayInfo === 'function');
const friendReq = steamPart('friends gameplay request', FEATURE, (v) => typeof v === 'function' && typeof v.prototype?.getClassName === 'function' && new v().getClassName() === 'CPlayer_GetFriendsGameplayInfo_Request');
const friendInit = steamPart('service message builder', FEATURE, (v) => v && typeof v.Init === 'function' && typeof v.InitFromPacket === 'function');

function findServices(): Services | null {
	if (services !== undefined) return services;
	services = null;
	try {
		const transport = (globalThis as any).cm?.GetServiceTransport?.();
		const chunks = (globalThis as any).webpackChunksteamui;
		if (transport && !chunks) {
			// Steam 2026-12 (no webpack): the same three exports through Millennium
			const svc = friendSvc();
			const Request = friendReq();
			const Init = friendInit();
			if (svc && Request && Init) services = { svc, Request, Init, transport };
			return services;
		}
		if (!chunks || !transport) return services;
		let req: any;
		chunks.push([[Symbol('gpe-friends')], {}, (r: any) => (req = r)]);
		if (!req?.m) return services;
		const ids = Object.keys(req.m);
		const source = (id: string): string => {
			try {
				return req.m[id].toString();
			} catch {
				return '';
			}
		};
		const svcId = ids.find((id) => source(id).includes('Player.GetFriendsGameplayInfo#1'));
		const initId = ids.find((id) => {
			const s = source(id);
			return s.includes('m_bValid') && s.includes('InitHeaderFromPacket');
		});
		if (!svcId || !initId) return services;
		const svcMod = req(svcId);
		const svc = Object.values<any>(svcMod).find((v) => v && typeof v.GetFriendsGameplayInfo === 'function');
		const Request = Object.values<any>(svcMod).find((v) => {
			try {
				return typeof v === 'function' && new v().getClassName() === 'CPlayer_GetFriendsGameplayInfo_Request';
			} catch {
				return false;
			}
		});
		const Init = Object.values<any>(req(initId)).find((v) => v && typeof v.Init === 'function');
		if (svc && Request && Init) services = { svc, Request, Init, transport };
	} catch (e) {
		console.warn('[GamePageEnhancer] friends comparison unavailable: ' + String(e));
	}
	return services;
}

const toAccountId = (steamId64: string) => Number(BigInt(steamId64) & 0xffffffffn);

export function friendAvatar(accountId: number): string | undefined {
	try {
		return (globalThis as any).friendStore?.GetFriendState?.(accountId)?.persona?.avatar_url_medium || undefined;
	} catch {
		return undefined;
	}
}

/** The logged-in user's avatar URL. */
export async function getMyAvatar(): Promise<string | undefined> {
	const id3 = await resolveSteamId3();
	return id3 ? friendAvatar(Number(id3)) : undefined;
}

const friendsCache = new Map<number, { at: number; promise: Promise<Friend[]> }>();

/** Friends who own or have played the game (the people Steam offers in "Compare to..."), sorted by name. */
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

export function getFriendsWhoOwn(appid: number): Promise<Friend[]> {
	const hit = friendsCache.get(appid);
	if (hit && Date.now() - hit.at < 10 * 60_000) return hit.promise;
	const promise = (async () => {
		const s = findServices();
		if (!s) return [];
		try {
			const me = await resolveSteamId3();
			const req = s.Init.Init(s.Request);
			req.Body().set_appid(appid);
			const res = await s.svc.GetFriendsGameplayInfo(s.transport, req);
			if (!res.BSuccess()) return [];
			const b = res.Body().toObject();
			const all: Array<{ steamid: string }> = [...(b.in_game ?? []), ...(b.played_recently ?? []), ...(b.played_ever ?? []), ...(b.owns ?? [])];
			const seen = new Set<string>();
			const friends: Friend[] = [];
			for (const e of all) {
				if (seen.has(e.steamid)) continue;
				seen.add(e.steamid);
				const accountId = toAccountId(e.steamid);
				if (me && String(accountId) === me) continue;
				const state = (globalThis as any).friendStore?.GetFriendState?.(accountId);
				const name = state?.display_name;
				if (!name) continue;
				friends.push({ accountId, steamId: e.steamid, name, avatar: friendAvatar(accountId) });
			}
			return friends.sort((a, b) => a.name.localeCompare(b.name));
		} catch (e) {
			console.warn('[GamePageEnhancer] GetFriendsGameplayInfo failed: ' + String(e));
			return [];
		}
	})();
	friendsCache.set(appid, { at: Date.now(), promise });
	return promise;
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
