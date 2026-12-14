import { findClassModule } from 'millennium';
import { latestBuildWeb } from './webFetch';
import { realShortcutExe } from './launchFix';
import { asJson } from './bridge';
import { getOverride, isShortcutApp } from './matchStore';
import { getManualVersion, getVersionLong, getVersionNote, getVersionOnline, getVersionPrefix } from './prefs';
import { registerStat } from './playbarHost';

/**
 * The "Version" stat in the play bar, next to Last played / Play time / Size on Disk, on every game page.
 *   Steam game      : the installed build number and, when Steam's newest public build is a different one, "update available" (the date of
 *                     the newest build is in the tooltip). The newest build comes from api.steamcmd.net (only the AppID is sent).
 *   non-Steam game  : the version stored in the exe's file properties (nothing is run; the file header is read), and when the game is matched to
 *                     a Steam game, when that game's newest build was published. The two cannot be compared (an exe version is not a build
 *                     number), so it only informs.
 * Built from the classes of Steam's own stat boxes (resolved at run time) so it takes the skin's look. Placed, ordered and put back after a
 * re-render by `playbarHost.ts`.
 */

type Bag = Record<string, string>;
const pair = (bag: Bag | undefined, name: string) => (bag?.[name] ? `${bag[name]} ${name}` : name);

const ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 3 7v10l9 5 9-5V7z"/><path d="M3 7l9 5 9-5M12 12v10"/></svg>';

/** `text` = the version itself; `prefix` ("Build") and `note` ("latest" / "update") are optional extras the settings can switch off. */
type Info = { text: string; prefix?: string; note?: string; tip: string; tone?: 'ok' | 'update' };
/** MM/DD/YY, the way the tooltips show every date. */
const fmtDate = (s: number) => {
	const d = new Date(s * 1000);
	return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}/${String(d.getFullYear()).slice(2)}`;
};

function build(doc: Document, info: Info): HTMLElement {
	const stat = findClassModule((m: Bag) => !!(m?.MiniAchievements && m?.GameStatRight)) as Bag | undefined;
	const el = doc.createElement('div');
	el.className = `${pair(stat, 'GameStat')} ${pair(stat, 'ClickablePlayBarItem')}`; // not `LastPlayed`: Non-Steam Playtimes hides unmarked boxes that carry it
	el.title = info.tip;
	const shown = `${info.prefix && getVersionPrefix() ? info.prefix + ' ' : ''}${info.text}${info.note && getVersionNote() ? ' · ' + info.note : ''}`;
	// a long value used to push the boxes after it to the right: it wraps (or is cut) inside a box of its own width
	const long = getVersionLong() === 'cut' ? 'max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;' : 'max-width:170px;white-space:normal;line-height:1.2;overflow-wrap:anywhere;';
	el.innerHTML =
		`<div class="${pair(stat, 'GameStatIcon')}">${ICON}</div>` +
		`<div class="${pair(stat, 'GameStatRight')}"><div class="${pair(stat, 'PlayBarLabel')}">Version</div>` +
		`<div class="${pair(stat, 'PlayBarDetailLabel')}" style="${long}${info.tone === 'update' ? 'color:#f0b45a' : info.tone === 'ok' ? 'color:#8fd48f' : ''}">${shown.replace(/</g, '&lt;')}</div></div>`;
	return el;
}

type Details = { nBuildID?: number; rtLastUpdated?: number; strShortcutExe?: string; strShortcutStartDir?: string; bInstalled?: boolean };
function appDetails(appid: number): Promise<Details | null> {
	return new Promise((resolve) => {
		const sc = (globalThis as any).SteamClient;
		let done = false;
		const t = setTimeout(() => !done && ((done = true), resolve(null)), 4000);
		const h = sc?.Apps?.RegisterForAppDetails?.(appid, (d: Details) => {
			if (done) return;
			done = true;
			clearTimeout(t);
			h?.unregister?.();
			resolve(d);
		});
	});
}

type Latest = { ok: boolean; buildid?: string; updated?: number };
async function latestBuild(appid: number): Promise<Latest | null> {
	if (!getVersionOnline()) return null;
	try {
		const r = (await latestBuildWeb(appid)) ?? asJson<Latest>(await backend.get_latest_build(appid)); // the page asks the service itself; the backend when it can't
		return r.ok ? r : null;
	} catch {
		return null;
	}
}

async function compute(appid: number): Promise<Info | null> {
	const d = await appDetails(appid);
	if (!d) return null;
	if (isShortcutApp(appid)) {
		const manual = getManualVersion(appid);
		if (manual) return { text: manual, tip: 'Set by you in Page Settings.' };
		const exe = realShortcutExe(appid, d.strShortcutExe); // the game's exe, also when the shortcut starts it through the launch fix
		if (!exe) return null;
		let found: { version?: string; source?: string; detail?: string; date?: number } = {};
		try {
			const r = asJson<{ ok: boolean; version?: string; source?: string; detail?: string; date?: number }>(await backend.get_game_version(exe, (d.strShortcutStartDir ?? '').replace(/^"|"$/g, '')));
			if (r.ok) found = r;
		} catch {
			found = {};
		}
		const real = getOverride(appid);
		const lat = real ? await latestBuild(real) : null;
		const steam = lat?.updated ? `Latest on Steam · published ${fmtDate(lat.updated)}` : '';
		if (!found.version) return steam ? { text: 'Unknown', tip: `No version found in the exe, the game folder or its name.\n${steam}` } : null;
		const label: Record<string, string> = { exe: 'File version', unity: 'Unity app version', file: found.detail ? `Version file (${found.detail})` : 'Version file', folder: 'Folder name', engine: 'Engine version (not the game’s)' };
		const mine = `${label[found.source ?? 'exe'] ?? 'Version'}${found.date ? ` · ${fmtDate(found.date)}` : ''}`;
		return { text: found.version, note: found.source === 'engine' ? 'engine' : undefined, tip: steam ? `${mine}\n${steam}` : mine };
	}
	if (!d.bInstalled && !d.nBuildID) return null;
	const have = d.nBuildID ? String(d.nBuildID) : '';
	const lat = await latestBuild(appid);
	const mine = d.rtLastUpdated ? `Installed build · ${fmtDate(d.rtLastUpdated)}` : '';
	const newest = (lat?.updated ? `Latest on Steam · published ${fmtDate(lat.updated)}` : '');
	if (!have && !lat) return null;
	if (lat?.buildid && have) {
		const same = lat.buildid === have;
		return {
			text: have,
			prefix: 'Build',
			note: same ? 'latest' : 'update',
			tone: same ? 'ok' : 'update',
			tip: [mine, same ? 'Latest on Steam · this build' : `${newest || 'Latest on Steam'} (${lat.buildid})`].filter(Boolean).join('\n'),
		};
	}
	return { text: have || String(lat?.buildid), prefix: 'Build', tip: mine || 'Steam build number' };
}

registerStat<Info>({ id: 'version', label: 'Version', scopes: ['steam', 'nonsteam'], build, compute });
