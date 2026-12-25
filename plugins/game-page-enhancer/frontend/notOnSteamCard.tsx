import { useEffect, useState } from 'react';
import { realShortcutExe } from './launchFix';
import { openFolder } from './backupFolder';
import { getLibraryDocument, mountInLeftColumn, removeHosts } from './dom';
import { readStart } from './consoleLaunch';
import { readDetails } from './launchOptions';
import { autoGuessOutcome, getDisplayName, getOverride, isExcluded, isShortcutApp, onMatchesChanged } from './matchStore';
import { getCurrentAppid, onAppPage } from './pageWatcher';
import { requestPageSettings } from './pageSettingsStore';
import { openSgdbBrowser } from './sgdbBrowser';
import { makeLinkHandlers } from './openLink';
import { isHelperDir, onStoreOrigin, storeDetails, storeLabel, storeLink, storeOrigin, storeShown, type StoreDetails } from './storeOrigin';
import { getStorePage, hasOwnPage, type StorePage } from './storePage';
import { retroLink } from './retro';
import { Btn, Section } from './ui';

/**
 * "About this game" on a non-Steam game page that has no Steam match (unmatched, or marked "Not on Steam"): Steam leaves the wide left column
 * empty there, so this card shows what Steam does know about the shortcut (play time, last played, folder, exe, launch options; a field
 * Steam does not have is left out, never shown empty) and the two ways to give the page more (a Steam match, artwork by name).
 * Read only: launch options are shown, not edited here (the engine chips on the play bar edit them).
 */

export const NOS_MARKER = 'data-gpe-notonsteam';

const dated = (s: string) => (/^\d{4}-\d\d-\d\d$/.test(s) ? new Date(s + 'T12:00:00').toLocaleDateString([], { year: 'numeric', month: 'long', day: 'numeric' }) : s);
const unq = (s?: string) => (s ?? '').replace(/^"|"$/g, '');
const hours = (m: number) => (m < 60 ? `${m} minute${m === 1 ? '' : 's'}` : `${(m / 60).toFixed(1).replace(/\.0$/, '')} hours`);
const day = (t: number) => {
	const d = new Date(t * 1000);
	const now = new Date();
	if (d.toDateString() === now.toDateString()) return 'Today';
	return d.toLocaleDateString([], { month: 'short', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
};

type Raw = { exe?: string; dir?: string; options?: string };

/** A start folder inside Windows (System32 for a shortcut started through conhost) is never the game's folder. */
const systemDir = (p: string) => /^[a-z]:\\?$/i.test(p) || /^[a-z]:\\windows(\\|$)/i.test(p);

/** The game as its store shows it: text, pictures, tags (a game with no Steam match has none of Steam's). */
function StoreText({ page, facts }: { page: StorePage; facts?: React.ReactNode }) {
	const [big, setBig] = useState(0);
	const [all, setAll] = useState(false);
	const shots = page.screenshots ?? [];
	const text = page.about ?? page.short_description ?? '';
	const long = text.length > 520;
	const chips = [page.status, ...(page.genres ?? []), ...(page.tags ?? [])].filter((x, i, a): x is string => !!x && a.indexOf(x) === i);
	if (!shots.length && !page.about) return null;
	return (
		<div className={`gpe-nos-store ${shots.length ? '' : 'one'}`}>
			{shots.length > 0 && (
				<div className="gpe-nos-shots">
					<img src={shots[big] ?? shots[0]} alt="" />
					{shots.length > 1 && (
						<div>
							{shots.map((s, i) => (
								<button key={s} type="button" aria-label={`Picture ${i + 1}`} aria-pressed={i === big} onClick={() => setBig(i)}>
									<img src={s} alt="" loading="lazy" />
								</button>
							))}
						</div>
					)}
				</div>
			)}
			<div className="gpe-nos-text">
				{chips.length > 0 && (
					<div className="gpe-nos-chips">
						{chips.map((t) => (
							<span key={t}>{t}</span>
						))}
					</div>
				)}
				{!text && facts}
				<p>{long && !all ? text.slice(0, 480).replace(/\s+\S*$/, '') + '…' : text}</p>
				{long && (
					<Btn variant="ghost" onClick={() => setAll(!all)}>
						{all ? 'Show less' : 'Read more'}
					</Btn>
				)}
			</div>
		</div>
	);
}

function NotOnSteamCard({ appid }: { appid: number }) {
	const [raw, setRaw] = useState<Raw | null>(null);
	const [det, setDet] = useState<StoreDetails | null>(null);
	const [, bump] = useState(0);
	useEffect(() => onMatchesChanged(() => bump((n) => n + 1)), []);
	useEffect(() => onStoreOrigin(() => bump((n) => n + 1)), []);
	useEffect(() => {
		let live = true;
		void readDetails(appid).then((d) => {
			if (live && d) setRaw({ exe: d.strShortcutExe, dir: d.strShortcutStartDir, options: d.strShortcutLaunchOptions });
		});
		return () => {
			live = false;
		};
	}, [appid]);
	const origin = storeOrigin(appid);
	const shop = hasOwnPage(appid); // added from a store that describes it
	const [page, setPage] = useState<StorePage | null>(null);
	useEffect(() => {
		let live = true;
		// once matching has ended (a game matched a moment later shows Steam's page instead)
		if (shop || isExcluded(appid) || autoGuessOutcome.get(appid)?.done) void getStorePage(appid, getDisplayName(appid) ?? '').then((p) => live && setPage(p));
		return () => {
			live = false;
		};
	}, [appid]);
	useEffect(() => {
		let live = true;
		void storeDetails(origin).then((d) => live && setDet(d));
		return () => {
			live = false;
		};
	}, [origin?.store, origin?.id]);
	const facts = (() => {
		if (!raw) return null;
		const exe = realShortcutExe(appid, raw.exe); // the game's exe; '' when a launcher starts it and no record names it
		const dir = unq(raw.dir).replace(/[\\/]+$/, '');
		if (isHelperDir(dir)) return { exe: '', folder: '', options: '' }; // not downloaded yet: the shortcut holds only our helper
		const folder = (dir && !systemDir(dir) ? dir : '') || origin?.folder || exe.replace(/[\\/][^\\/]*$/, '');
		return { exe, folder, options: raw.options ?? '' };
	})();
	const link = storeLink(appid, origin, det ?? undefined);
	const play = raw ? readStart(raw.exe, raw.options) : null;
	if (getOverride(appid)) return null; // matched meanwhile: the page fills itself
	const ov = (globalThis as any).appStore?.GetAppOverviewByAppID?.(appid);
	const mins: number = ov?.minutes_playtime_forever ?? 0;
	const last: number = ov?.rt_last_time_played ?? 0;
	const excluded = isExcluded(appid);
	const rows: Array<[string, React.ReactNode]> = [];
	if (storeShown(origin))
		rows.push([
			'Store',
			<span className="gpe-nos-path">
				<span title={origin?.reason ? `Recognised from: ${origin.reason}` : undefined}>
					{storeLabel(origin)}
					{origin?.stub && origin.launcher && !shop ? ` (started through ${origin.launcher.replace(/\.exe$/i, '')})` : ''}
				</span>
				{link && <Btn {...makeLinkHandlers(link, 'native')}>Store page</Btn>}
			</span>,
		]);
	const retro = retroLink(appid);
	const own = page?.store === 'itch' || page?.store === 'retro' || page?.store === 'xbox';
	if (retro?.sysName) rows.push(['Console', retro.sysName]);
	if (page?.developers?.length && own) rows.push(['Made by', page.developers.join(', ')]);
	if (page?.publishers?.length && own) rows.push(['Published by', page.publishers.join(', ')]);
	if (page?.rating) rows.push(['Rating', `${page.rating.stars} of 5 (${page.rating.count.toLocaleString()})`]);
	if (page?.release_date && own) rows.push(['Published', page.store !== 'itch' ? dated(page.release_date) : page.release_date]);
	if (mins > 0) rows.push(['Play time', hours(mins)]);
	if (last > 0) rows.push(['Last played', day(last)]);
	if (play)
		rows.push([
			'Game file',
			<span className="gpe-nos-path">
				<span title={play.file}>{play.file}</span>
				<Btn onClick={() => openFolder(play.file.replace(/\\[^\\]*$/, ''))}>Open</Btn>
			</span>,
		]);
	else if (facts?.folder)
		rows.push([
			'Folder',
			<span className="gpe-nos-path">
				<span title={facts.folder}>{facts.folder}</span>
				<Btn onClick={() => openFolder(facts.folder)}>Open</Btn>
			</span>,
		]);
	if (facts?.exe) rows.push([play ? 'Played with' : 'Program', <span title={facts.exe}>{facts.exe.split(/[\\/]/).pop()}</span>]);
	if (facts?.options.trim() && !play) rows.push(['Launch options', <code>{facts.options}</code>]);
	const facts_ = rows.length > 0 && (
		<dl className="gpe-nos-facts">
			{rows.map(([k, v]) => (
				<div key={k}>
					<dt>{k}</dt>
					<dd>{v}</dd>
				</div>
			))}
		</dl>
	);
	// pictures without a text: the facts stand beside them
	const beside = !!page?.screenshots?.length && !page.about && !page.short_description;
	return (
		<Section title="About This Game">
			<div className="gpe-nos">
				{page && <StoreText key={page.key} page={page} facts={facts_} />}
				{!beside && facts_}
				<div className="gpe-nos-strip">
					<div>
						<b>{play ? 'Console game' : excluded ? 'Not on Steam' : 'No Steam match'}</b>
						<span>{play ? 'Its achievements come from RetroAchievements, artwork from SteamGridDB. If the same game is on Steam too, you can match it.' : excluded ? 'Marked as not on Steam, so the plugin does not guess a store page. Artwork from SteamGridDB still works by name.' : shop ? `From ${page?.store === 'xbox' ? 'the Xbox store' : 'itch.io'}. If it is on Steam too, match it to get its links${page?.store === 'xbox' ? ' and news' : ', news and achievements'}.` : 'Linked to a Steam store page, this game gets its links, news and achievements.'}</span>
					</div>
					<Btn onClick={() => requestPageSettings()}>{excluded ? 'Match Anyway…' : 'Match on Steam…'}</Btn>
					<Btn variant="primary" onClick={() => openSgdbBrowser({ appid, name: getDisplayName(appid) ?? '', native: false, slot: 'capsule' })}>
						Artwork From SteamGridDB…
					</Btn>
				</div>
			</div>
		</Section>
	);
}

export function startNotOnSteamCard() {
	onAppPage((appid) => {
		const doc = getLibraryDocument();
		removeHosts(doc, NOS_MARKER);
		if (!isShortcutApp(appid) || getOverride(appid)) return;
		if (getCurrentAppid() !== appid) return;
		mountInLeftColumn({ doc, marker: NOS_MARKER, appid, order: 20, render: () => <NotOnSteamCard appid={appid} /> });
	});
}
