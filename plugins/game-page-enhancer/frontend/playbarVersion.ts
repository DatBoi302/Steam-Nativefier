import { findClassModule } from 'millennium';
import { asJson } from './bridge';
import { getOverride, isShortcutApp } from './matchStore';
import { getCurrentAppid, onAppPage } from './pageWatcher';
import { getVersionOnline, getVersionStat } from './prefs';
import { getLibraryDocument } from './dom';

/**
 * The "Version" stat in the play bar, next to Last played / Play time / Size on Disk, on every game page.
 *   Steam game      : the installed build number and, when Steam's newest public build is a different one, "update available" (the date of
 *                     the newest build is in the tooltip). The newest build comes from api.steamcmd.net (only the AppID is sent).
 *   non-Steam game  : the version stored in the exe's file properties (nothing is run; the file header is read), and when the game is matched to
 *                     a Steam game, when that game's newest build was published. The two cannot be compared (an exe version is not a build
 *                     number), so it only informs.
 * Built from the classes of Steam's own stat boxes (resolved at run time) so it takes the skin's look; put back synchronously when another
 * plugin re-draws the row, like the Achievements stat.
 */

const MARK = 'data-gpe-pb-ver';
type Bag = Record<string, string>;
const pair = (bag: Bag | undefined, name: string) => (bag?.[name] ? `${bag[name]} ${name}` : name);

const ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 3 7v10l9 5 9-5V7z"/><path d="M3 7l9 5 9-5M12 12v10"/></svg>';

type Info = { text: string; tip: string; tone?: 'ok' | 'update' };
let current: { appid: number; info: Info } | undefined;
let observer: MutationObserver | undefined;
let timers: Array<ReturnType<typeof setTimeout>> = [];
let token = 0;

const fmtDate = (s: number) => new Date(s * 1000).toISOString().slice(0, 10);

function build(doc: Document, info: Info): HTMLElement {
	const stat = findClassModule((m: Bag) => !!(m?.MiniAchievements && m?.GameStatRight)) as Bag | undefined;
	const el = doc.createElement('div');
	el.setAttribute(MARK, '1');
	el.className = `${pair(stat, 'GameStat')} ${pair(stat, 'LastPlayed')}`;
	el.title = info.tip;
	el.innerHTML =
		`<div class="${pair(stat, 'GameStatIcon')}">${ICON}</div>` +
		`<div class="${pair(stat, 'GameStatRight')}"><div class="${pair(stat, 'PlayBarLabel')}">Version</div>` +
		`<div class="${pair(stat, 'PlayBarDetailLabel')}" style="${info.tone === 'update' ? 'color:#f0b45a' : info.tone === 'ok' ? 'color:#8fd48f' : ''}">${info.text.replace(/</g, '&lt;')}</div></div>`;
	// Non-Steam Playtimes hides every stat that reuses its classes unless it carries data-nsp
	el.setAttribute('data-nsp', '1');
	return el;
}

function ensure(doc: Document) {
	if (!current || getCurrentAppid() !== current.appid) return;
	doc.querySelectorAll('[class*="GameStatsSection"]').forEach((section) => {
		if (section.querySelector(`[${MARK}]`)) return;
		const stats = Array.from(section.querySelectorAll('.tool-tip-source, .GameStat')).filter((c) => c.parentElement === section || c.parentElement?.parentElement === section);
		const last = stats[stats.length - 1];
		const box = build(doc, current!.info);
		if (last) last.after(box);
		else (section.firstElementChild ?? section).appendChild(box);
		const row = box.parentElement;
		if (row && row !== section && doc.defaultView?.getComputedStyle(row).display === 'block') row.style.display = 'flex';
	});
}

function remove(doc: Document) {
	timers.forEach(clearTimeout);
	timers = [];
	observer?.disconnect();
	observer = undefined;
	current = undefined;
	doc.querySelectorAll(`[${MARK}]`).forEach((n) => n.remove());
}

function show(doc: Document, appid: number, info: Info) {
	remove(doc);
	current = { appid, info };
	ensure(doc);
	timers = [400, 1200, 3000, 6000].map((ms) => setTimeout(() => ensure(doc), ms));
	const root = doc.querySelector('.PlayBar')?.parentElement ?? doc.body;
	const View = (doc.defaultView as any).MutationObserver as typeof MutationObserver;
	observer = new View((records) => {
		if (records.some((r) => !!(r.target as Element).closest?.('[class*="GameStatsSection"]'))) ensure(doc);
	});
	observer.observe(root, { childList: true, subtree: true });
}

type Details = { nBuildID?: number; rtLastUpdated?: number; strShortcutExe?: string; bInstalled?: boolean };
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
		const r = asJson<Latest>(await backend.get_latest_build(appid));
		return r.ok ? r : null;
	} catch {
		return null;
	}
}

async function compute(appid: number): Promise<Info | null> {
	const d = await appDetails(appid);
	if (!d) return null;
	if (isShortcutApp(appid)) {
		const exe = (d.strShortcutExe ?? '').replace(/^"|"$/g, '');
		if (!exe) return null;
		let v: string | undefined;
		try {
			const r = asJson<{ ok: boolean; version?: string }>(await backend.get_exe_version(exe));
			v = r.ok ? r.version : undefined;
		} catch {
			v = undefined;
		}
		const real = getOverride(appid);
		const lat = real ? await latestBuild(real) : null;
		const steamNote = lat?.updated ? ` Steam’s newest build of the matched game was published ${fmtDate(lat.updated)}.` : '';
		if (!v) return steamNote ? { text: 'Unknown', tip: `The exe carries no version.${steamNote}` } : null;
		return { text: v, tip: `File version of ${exe.split(/[\\/]/).pop()}.${steamNote}` };
	}
	if (!d.bInstalled && !d.nBuildID) return null;
	const have = d.nBuildID ? String(d.nBuildID) : '';
	const lat = await latestBuild(appid);
	const dated = d.rtLastUpdated ? ` Installed build updated ${fmtDate(d.rtLastUpdated)}.` : '';
	if (!have && !lat) return null;
	if (lat?.buildid && have) {
		const same = lat.buildid === have;
		return {
			text: same ? `Build ${have} · latest` : `Build ${have} · update`,
			tone: same ? 'ok' : 'update',
			tip: same ? `You have Steam’s newest public build.${dated}` : `Steam’s newest public build is ${lat.buildid}${lat.updated ? ` (${fmtDate(lat.updated)})` : ''}.${dated}`,
		};
	}
	return { text: have ? `Build ${have}` : `Build ${lat?.buildid}`, tip: dated.trim() || 'Steam build number' };
}

export function startPlaybarVersion() {
	onAppPage((appid) => {
		const doc = getLibraryDocument();
		const mine = ++token;
		remove(doc);
		if (!getVersionStat()) return;
		void compute(appid).then((info) => {
			if (mine !== token || getCurrentAppid() !== appid || !info) return;
			show(doc, appid, info);
		});
	});
}
