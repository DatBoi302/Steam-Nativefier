import { useEffect, useState } from 'react';

import { cachedRelease, checkRelease, dateOf, downloadRelease, isOlderBuild, getRows, lastScan, onEmulatorData, replaceDll, scanGame } from './emulators';

import { Btn } from './ui';
import { SectionTitle, SettingRow } from './settings';
import { openInBrowser } from './openLink';

/**
 * Settings -> Emulators: one profile (name, SteamID, language, overlay, offline, achievement popups, save folder) and an overview of
 * every non-Steam game that carries an emulator, with a preview of everything "Fix all" would change before it writes a line.
 */

/** Which gbe_fork release is newest, and how many installed gbe_fork DLLs were built clearly before it. */
/** `embedded`: the settings window's "Emulator updates" card (its own row markup, no heading). */
export function Releases({ embedded, detail }: { embedded?: boolean; detail?: boolean } = {}) {
	const [rel, setRel] = useState(cachedRelease());
	const [busy, setBusy] = useState(false);
	const [err, setErr] = useState('');
	const [note, setNote] = useState('');
	const [, tick] = useState(0);
	useEffect(() => onEmulatorData(() => tick((n) => n + 1)), []);
	const check = async () => {
		setBusy(true);
		setErr('');
		const r = await checkRelease();
		if (r.ok) setRel(cachedRelease());
		else setErr(r.error ?? 'Could not reach GitHub.');
		setBusy(false);
	};
	useEffect(() => {
		// once every 12 hours at most, when the tab opens
		if (!rel || Date.now() / 1000 - (rel.checked ?? 0) > 12 * 3600) void check();
	}, []); // eslint-disable-line react-hooks/exhaustive-deps
	const installs = getRows().flatMap((r) => r.installs.filter((i) => i.family === 'gbe' && i.dll?.built));
	const older = installs.filter((i) => isOlderBuild(i, rel)).length;
	const scanned = lastScan() > 0;
	const summary = !rel
		? err || 'Not checked yet.'
		: `Newest: ${rel.name && rel.name !== rel.tag ? `${rel.name} (${rel.tag})` : rel.tag}${rel.published ? `, published ${dateOf(rel.published)}` : ''}. ${
				installs.length && scanned
					? older
						? `${older} of ${installs.length} steam_settings installs in your library carry a DLL built more than two weeks before it.`
						: `All ${installs.length} steam_settings installs in your library are as new as that release.`
					: 'Scan your library (below) to compare your installs.'
			}${err ? ` (${err})` : ''}`;
	const download = async () => {
		setBusy(true);
		setErr('');
		setNote('');
		const r = await downloadRelease();
		setBusy(false);
		if (r.ok) {
			setRel(cachedRelease());
			setNote(`Saved in the plugin folder (${cachedRelease()?.tag ?? 'latest release'}).`);
		} else setErr(r.error ?? 'Download failed.');
	};
	const outdated = getRows().flatMap((r) => r.installs.filter((i) => !!i.dll && isOlderBuild(i, rel)));
	const updateAll = async () => {
		const tag = rel?.tag;
		if (!tag || !rel?.downloaded) return;
		setBusy(true);
		setErr('');
		setNote('');
		let done = 0;
		let problem = '';
		for (const row of getRows()) {
			let touched = false;
			for (const inst of row.installs) {
				if (!inst.dll || !isOlderBuild(inst, rel)) continue;
				const r = await replaceDll(inst.dll.path, tag);
				if (r.ok) {
					done++;
					touched = true;
				} else problem = `${row.name}: ${r.error ?? 'could not replace the DLL'}`;
			}
			if (touched) await scanGame(row.appid);
		}
		setBusy(false);
		if (done) setNote(`Replaced ${done} DLL${done === 1 ? '' : 's'}. Each original is kept as .gpe-bak; Undo on the game restores it.`);
		if (problem) setErr(problem);
	};
	if (detail) {
		const relLine = !rel ? err || 'Not checked yet' : `Newest release ${rel.name && rel.name !== rel.tag ? rel.name : rel.tag}${rel.published ? `, published ${dateOf(rel.published)}` : ''}${rel.downloaded ? ', downloaded' : ''}.`;
		const instLine = !scanned || !installs.length ? 'Scan your games (Emulators, Games) to compare your installs.' : older ? `${older} of ${installs.length} of your installs are older than it.` : `All ${installs.length} of your installs are as new as it.`;
		return (
			<>
				<p>{note || err || `${relLine} ${instLine}`}</p>
				<div className="gwm-act">
					<button type="button" className="gs-btn gh" disabled={!rel?.url} onClick={(e) => rel?.url && openInBrowser(e, rel.url)}>
						Release page
					</button>
					<button type="button" className="gs-btn" disabled={busy || !rel} data-tip="Into the plugin folder; nothing in your games changes" onClick={() => void download()}>
						{rel?.downloaded ? 'Download again' : 'Download'}
					</button>
					<button type="button" className="gs-btn" disabled={busy || !rel?.downloaded || outdated.length === 0} data-tip={rel?.downloaded ? 'Each original DLL is kept as .gpe-bak' : 'Download the release first'} onClick={() => void updateAll()}>
						{`Update outdated (${outdated.length})`}
					</button>
				</div>
			</>
		);
	}
	if (embedded) {
		const gb = (label: string, run: (e: React.MouseEvent) => void, opts: { off?: boolean; pri?: boolean; gh?: boolean; tip?: string } = {}) => (
			<button type="button" className={`gs-btn sm ${opts.pri ? 'pri' : ''} ${opts.gh ? 'gh' : ''}`} disabled={opts.off} data-tip={opts.tip} onClick={run}>
				{label}
			</button>
		);
		const row = (label: string, sub: string, ctl: React.ReactNode) => (
			<div className="gs-row">
				<div className="gs-lab">
					<div className="gs-lab-l">
						<i className="gs-dot" aria-hidden="true" />
						<span className="t">{label}</span>
					</div>
					<span className="gs-sub">{sub}</span>
				</div>
				<div className="gs-ctl">{ctl}</div>
			</div>
		);
		const relText = !rel ? err || 'Not checked yet' : `${rel.name && rel.name !== rel.tag ? rel.name : rel.tag}${rel.published ? ` · published ${dateOf(rel.published)}` : ''}${rel.downloaded ? ' · downloaded' : ''}`;
		const instText = !scanned || !installs.length ? 'Scan your games (Games with an emulator, above) to compare' : older ? `${older} of ${installs.length} steam_settings installs are older than it` : `All ${installs.length} steam_settings installs are as new as it`;
		return (
			<>
				{row(
					'Newest emulator release',
					relText,
					<>
						{gb('Release page', (e) => rel?.url && openInBrowser(e, rel.url), { off: !rel?.url, gh: true })}
						{gb(busy ? 'Working…' : 'Check now', () => void check(), { off: busy })}
						{gb(rel?.downloaded ? 'Download again' : 'Download', () => void download(), { off: busy || !rel, tip: 'Into the plugin folder; nothing in your games changes' })}
					</>,
				)}
				{row(
					'Your installs',
					note || err || instText,
					gb(`Update outdated (${outdated.length})`, () => void updateAll(), { off: busy || !rel?.downloaded || outdated.length === 0, pri: outdated.length > 0 && !!rel?.downloaded, tip: rel?.downloaded ? 'Each original DLL is kept as .gpe-bak' : 'Download the release first' }),
				)}
			</>
		);
	}
	return (
		<>
			<SectionTitle>Steam emulator updates</SectionTitle>
			<SettingRow label="Steam emulator releases" description={note ? `${summary} ${note}` : summary}>
				<Btn disabled={busy} onClick={() => void check()}>
					{busy ? 'Checking…' : 'Check Now'}
				</Btn>
				<Btn
					disabled={busy || !rel}
					onClick={() => void download()}
					title="Download the newest release"
				>
					{rel?.downloaded ? 'Download Again' : 'Download Latest'}
				</Btn>
				<Btn
					disabled={busy || !rel?.downloaded || outdated.length === 0}
					onClick={() => void updateAll()}
					title="Update every outdated DLL (backups kept)"
				>
					{`Update Outdated (${outdated.length})`}
				</Btn>
				<Btn disabled={!rel} onClick={(e: React.MouseEvent) => rel?.url && openInBrowser(e, rel.url)}>
					Open Release Page
				</Btn>
			</SettingRow>
		</>
	);
}

