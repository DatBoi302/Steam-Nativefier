/**
 * The logged-in user's SteamID3 -- the folder name under `userdata/` that holds
 * `config/shortcuts.vdf` (the non-Steam games list), which is why the plugin
 * needs it at all.
 *
 * Tries `SteamClient.User.GetSteamID()` (a SteamID64; id3 = id64 & 0xFFFFFFFF)
 * first, but that isn't available from the plugin-settings window (the
 * "Could not detect your Steam account folder" message), so it falls back to
 * the backend reading `config/loginusers.vdf`.
 */

function fromSteamClient(): string | null {
	try {
		const raw = (globalThis as any).SteamClient?.User?.GetSteamID?.();
		if (!raw) return null;
		return (BigInt(raw as string) & 0xffffffffn).toString();
	} catch (e) {
		console.warn('[GamePageEnhancer] SteamClient SteamID lookup failed: ' + String(e));
		return null;
	}
}

let cached: Promise<string | null> | null = null;

export function resolveSteamId3(): Promise<string | null> {
	const direct = fromSteamClient();
	if (direct) return Promise.resolve(direct);
	if (!cached) {
		cached = backend
			.detect_steamid3()
			// the RPC bridge JSON-parses results: the backend returns `{ id }` (a bare digit string would arrive as a number)
			.then((r) => {
				const id = (r as unknown as { id?: string | number })?.id;
				return id !== undefined && id !== '' ? String(id) : null;
			})
			.catch((e: unknown) => {
				console.warn('[GamePageEnhancer] detect_steamid3 failed: ' + String(e));
				return null;
			});
		cached.then((id) => {
			if (!id) cached = null; // allow a later retry
		});
	}
	return cached;
}
