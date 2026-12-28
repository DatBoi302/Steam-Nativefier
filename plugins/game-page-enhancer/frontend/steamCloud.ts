/**
 * Steam Cloud's own switch (Steam > Settings > Cloud). Read from Steam's settings store; set the way Steam's settings page does it: one field of
 * its settings message, in protobuf form. Whether Steam took it is read back, never assumed.
 */
const G = globalThis as any;
const FIELD = 10000; // cloud_enabled

export function steamCloud(): boolean | undefined {
	const v = G.settingsStore?.m_ClientSettings?.cloud_enabled;
	return typeof v === 'boolean' ? v : undefined;
}

export function cloudBytes(on: boolean): number[] {
	const out: number[] = [];
	for (let n = FIELD * 8; ; n = Math.floor(n / 128)) {
		if (n < 128) return [...out, n, on ? 1 : 0];
		out.push((n % 128) + 128);
	}
}

export async function setSteamCloud(on: boolean): Promise<boolean> {
	try {
		await G.SteamClient.Settings.SetSetting(btoa(String.fromCharCode(...cloudBytes(on))));
	} catch {
		return false;
	}
	for (let i = 0; i < 30 && steamCloud() !== on; i++) await new Promise((r) => setTimeout(r, 100));
	return steamCloud() === on;
}
