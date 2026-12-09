import { useEffect, useState } from 'react';
import { realShortcutExe } from './launchFix';
import { openFolder } from './backupFolder';
import { getLibraryDocument, mountInLeftColumn, removeHosts } from './dom';
import { readDetails } from './launchOptions';
import { getDisplayName, getOverride, isExcluded, isShortcutApp, onMatchesChanged } from './matchStore';
import { getCurrentAppid, onAppPage } from './pageWatcher';
import { requestPageSettings } from './pageSettingsStore';
import { openSgdbBrowser } from './sgdbBrowser';
import { Btn, Section } from './ui';

/**
 * "About this game" on a non-Steam game page that has no Steam match (unmatched, or marked "Not on Steam"): Steam leaves the wide left column
 * empty there, so this card shows what Steam does know about the shortcut (play time, last played, folder, exe, launch options; a field
 * Steam does not have is left out, never shown empty) and the two ways to give the page more (a Steam match, artwork by name).
 * Read only: launch options are shown, not edited here (the engine chips on the play bar edit them).
 */

export const NOS_MARKER = 'data-gpe-notonsteam';

const unq = (s?: string) => (s ?? '').replace(/^"|"$/g, '');
const hours = (m: number) => (m < 60 ? `${m} minute${m === 1 ? '' : 's'}` : `${(m / 60).toFixed(1).replace(/\.0$/, '')} hours`);
const day = (t: number) => {
	const d = new Date(t * 1000);
	const now = new Date();
	if (d.toDateString() === now.toDateString()) return 'Today';
	return d.toLocaleDateString([], { month: 'short', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
};

type Facts = { exe: string; folder: string; options: string };

function NotOnSteamCard({ appid }: { appid: number }) {
	const [facts, setFacts] = useState<Facts | null>(null);
	const [, bump] = useState(0);
	useEffect(() => onMatchesChanged(() => bump((n) => n + 1)), []);
	useEffect(() => {
		let live = true;
		void readDetails(appid).then((d) => {
			if (!live || !d) return;
			const exe = realShortcutExe(appid, d.strShortcutExe);
			setFacts({ exe, folder: unq(d.strShortcutStartDir) || exe.replace(/[\\/][^\\/]*$/, ''), options: d.strShortcutLaunchOptions ?? '' });
		});
		return () => {
			live = false;
		};
	}, [appid]);
	if (getOverride(appid)) return null; // matched meanwhile: the page fills itself
	const ov = (globalThis as any).appStore?.GetAppOverviewByAppID?.(appid);
	const mins: number = ov?.minutes_playtime_forever ?? 0;
	const last: number = ov?.rt_last_time_played ?? 0;
	const excluded = isExcluded(appid);
	const rows: Array<[string, React.ReactNode]> = [];
	if (mins > 0) rows.push(['Play time', hours(mins)]);
	if (last > 0) rows.push(['Last played', day(last)]);
	if (facts?.folder)
		rows.push([
			'Folder',
			<span className="gpe-nos-path">
				<span title={facts.folder}>{facts.folder}</span>
				<Btn onClick={() => openFolder(facts.folder)}>Open</Btn>
			</span>,
		]);
	if (facts?.exe) rows.push(['Program', <span title={facts.exe}>{facts.exe.split(/[\\/]/).pop()}</span>]);
	if (facts?.options.trim()) rows.push(['Launch options', <code>{facts.options}</code>]);
	return (
		<Section title="About this game">
			<div className="gpe-nos">
				{rows.length > 0 && (
					<dl className="gpe-nos-facts">
						{rows.map(([k, v]) => (
							<div key={k}>
								<dt>{k}</dt>
								<dd>{v}</dd>
							</div>
						))}
					</dl>
				)}
				<div className="gpe-nos-strip">
					<div>
						<b>{excluded ? 'Not on Steam' : 'No Steam match'}</b>
						<span>{excluded ? 'Marked as not on Steam, so the plugin does not guess a store page. Artwork from SteamGridDB still works by name.' : 'Linked to a Steam store page, this game gets its links, news and achievements.'}</span>
					</div>
					<Btn onClick={() => requestPageSettings()}>{excluded ? 'Match anyway…' : 'Match on Steam…'}</Btn>
					<Btn variant="primary" onClick={() => openSgdbBrowser({ appid, name: getDisplayName(appid) ?? '', native: false })}>
						Artwork from SteamGridDB…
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
