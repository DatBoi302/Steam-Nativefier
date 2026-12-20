import { withNames } from './shortcutNames';
import { useEffect, useMemo, useState } from 'react';
import { asJson } from './bridge';
import { getRows, isOlderBuild, isScanning, lastScan, onEmulatorData, scanLibrary } from './emulators';
import { getMissingShortcuts, onInstallStatus } from './libraryList';
import { resolveSteamId3 } from './steamUser';
import { Btn, Muted } from './ui';

/**
 * Library health: one glance at what in the non-Steam library needs attention, each count opening its list (click a game to open its page).
 * Read-only; it only gathers what the plugin already knows (matches, missing executables, emulator checks, DLL build dates).
 */

type Entry = { appid?: number; AppName?: string; override?: { appid?: number; source?: string } | null };
type Item = { appid: number; name: string; note?: string };

function open(appid: number) {
	try {
		(globalThis as any).SteamUIStore?.Navigate?.(`/library/app/${appid}`);
	} catch {
		/* ignore */
	}
}

export type HealthGroup = { id: string; title: string; hint: string; items: Item[] };

/** The counts behind the health tiles (also read by the settings window's Overview). `entries === null` while the shortcut list loads. */
export function useHealth(): { groups: HealthGroup[]; loading: boolean; scanned: boolean } {
	const [entries, setEntries] = useState<Entry[] | null>(null);
	const [, tick] = useState(0);
	useEffect(() => onEmulatorData(() => tick((n) => n + 1)), []);
	useEffect(() => onInstallStatus(() => tick((n) => n + 1)), []);
	useEffect(() => {
		let dead = false;
		void (async () => {
			try {
				const id3 = await resolveSteamId3();
				if (!id3) return setEntries([]);
				const r = asJson<{ ok: boolean; entries?: Entry[] }>(await backend.list_nonsteam_shortcuts(id3));
				if (!dead) setEntries(r.ok ? withNames(r.entries ?? []) : []);
			} catch {
				if (!dead) setEntries([]);
			}
		})();
		return () => {
			dead = true;
		};
	}, []);

	const groups = useMemo(() => {
		const list = entries ?? [];
		const named = (e: Entry): Item | null => (e.appid === undefined ? null : { appid: e.appid, name: e.AppName ?? `Shortcut ${e.appid}` });
		const pick = (f: (e: Entry) => boolean, note?: string) => list.filter(f).map(named).filter((x): x is Item => !!x).map((x) => ({ ...x, note }));
		const missing = getMissingShortcuts();
		const rows = getRows();
		const issues: Item[] = [];
		const older: Item[] = [];
		for (const r of rows) {
			const bad = r.installs.flatMap((i) => i.issues.filter((x) => x.sev !== 'info'));
			if (bad.length) issues.push({ appid: r.appid, name: r.name, note: bad[0].text });
			if (r.installs.some((i) => isOlderBuild(i))) older.push({ appid: r.appid, name: r.name, note: 'emulator DLL older than the newest release' });
		}
		return [
			{ id: 'missing', title: 'Not installed', hint: 'The game’s exe is gone.', items: pick((e) => e.appid !== undefined && missing.has(e.appid)) },
			{ id: 'nomatch', title: 'No Steam match', hint: 'No Store / Community links, News or achievements for these.', items: pick((e) => !e.override?.appid && e.override?.source !== 'excluded') },
			{ id: 'excluded', title: 'Excluded', hint: 'Skipped by automatic matching.', items: pick((e) => e.override?.source === 'excluded') },
			{ id: 'issues', title: 'Emulator issues', hint: 'Something in the emulator files looks wrong.', items: issues },
			{ id: 'older', title: 'Older emulator build', hint: 'Built before the newest emulator release.', items: older },
		];
	}, [entries, tickKey()]); // eslint-disable-line react-hooks/exhaustive-deps

	const scanned = lastScan() > 0;
	return { groups, loading: entries === null, scanned };
}

export function LibraryHealth() {
	const { groups, loading, scanned } = useHealth();
	const [shown, setShown] = useState<string | null>(null);
	const cur = groups.find((g) => g.id === shown);
	return (
		<div style={{ padding: '4px 4px 10px' }}>
			<div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10 }}>
				{groups.map((g) => {
					const needsScan = (g.id === 'issues' || g.id === 'older') && !scanned;
					return (
						<button key={g.id} type="button" className={`gpe-health ${shown === g.id ? 'on' : ''} ${g.items.length && !needsScan ? 'warn' : ''}`} title={g.hint} onClick={() => setShown(shown === g.id ? null : g.id)}>
							<span className="n">{needsScan ? '—' : loading ? '…' : g.items.length}</span>
							<span className="t">{g.title}</span>
						</button>
					);
				})}
			</div>
			{!scanned && (
				<div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
					<Btn disabled={isScanning()} onClick={() => void scanLibrary()}>
						{isScanning() ? 'Scanning…' : 'Scan Emulators'}
					</Btn>
					<Muted>The two emulator counts need a scan of your game folders (read-only).</Muted>
				</div>
			)}
			{cur && (
				<div className="gpe-health-list">
					{cur.items.length === 0 && <Muted>Nothing here.</Muted>}
					{cur.items.slice(0, 200).map((i) => (
						<button key={i.appid} type="button" className="gpe-health-row" onClick={() => open(i.appid)} title="Open this game’s page">
							<span>{i.name}</span>
							<span className="note">{i.note}</span>
						</button>
					))}
					{cur.items.length > 200 && <Muted>…and {cur.items.length - 200} more.</Muted>}
				</div>
			)}
		</div>
	);
}

/** A cheap change marker so the memo above refreshes after a scan or install check. */
function tickKey() {
	return `${lastScan()}:${getMissingShortcuts().size}:${getRows().length}`;
}
