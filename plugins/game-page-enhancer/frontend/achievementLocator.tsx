import { useEffect, useState } from 'react';
import { asJson } from './bridge';
import { clearAchievementCache, getAchievements, type AchievementData } from './matchStore';
import { refreshCurrentPage } from './pageWatcher';
import { resolveSteamId3 } from './steamUser';
import { SaveStatusLine } from './saveStatus';
import { Btn, Muted, TextInput } from './ui';

/**
 * "Where are this game's achievements saved?" -- shows what was found (or every
 * folder that was searched) and lets the user point at a save file or folder
 * by hand. Emulators keep saves in many places (Goldberg / GSE / CODEX / RUNE /
 * OnlineFix / EMPRESS ... or a folder next to the game), so a manual override
 * is the escape hatch for the rest. Stored per real Steam AppID. When several
 * saves exist for the game (two emulators, an old copy), they are listed as
 * blocks to pick from. Probing every location costs a few hundred file checks,
 * so that list is fetched when the panel opens, never on a page view.
 */

type Location = { path: string; source: string; earned: number };

const reload = () => {
	clearAchievementCache();
	refreshCurrentPage();
};

export function AchievementLocator({ resolved, shortcutAppid, data }: { resolved: number; shortcutAppid?: number; data?: AchievementData }) {
	const [info, setInfo] = useState<AchievementData | undefined>(data);
	const [path, setPath] = useState('');
	const [message, setMessage] = useState('');
	const [showRoots, setShowRoots] = useState(false);
	const [locations, setLocations] = useState<Location[]>([]);

	useEffect(() => {
		let cancelled = false;
		if (!data) getAchievements(resolved, shortcutAppid).then((d) => !cancelled && setInfo(d));
		backend
			.get_achievement_config()
			.then(asJson<{ games?: Record<string, string> }>)
			.then((c) => !cancelled && setPath(c.games?.[String(resolved)] ?? ''))
			.catch(() => undefined);
		resolveSteamId3()
			.then((id3) => backend.list_achievement_locations(resolved, shortcutAppid ?? 0, id3 ?? ''))
			.then(asJson<{ ok: boolean; items?: Location[] }>)
			.then((r) => !cancelled && setLocations(r.items ?? []))
			.catch(() => undefined);
		return () => {
			cancelled = true;
		};
	}, [resolved, shortcutAppid, data]);

	const save = (value: string) =>
		backend
			.set_achievement_path(resolved, value.trim())
			.then(() => {
				setPath(value.trim());
				setMessage(value.trim() ? 'Saved.' : 'Custom location cleared.');
				reload();
			})
			.catch((e: unknown) => setMessage(`Couldn’t save: ${String(e)}`));

	const current = path.trim() || info?.path || '';

	return (
		<div className="gpe-card">
			<div style={{ fontSize: 11, letterSpacing: 1, textTransform: 'uppercase', opacity: 0.7, marginBottom: 6 }}>Save Location</div>
			{shortcutAppid ? <SaveStatusLine real={resolved} shortcut={shortcutAppid} /> : null}
			{locations.length > 1 ? (
				<>
					<Muted style={{ marginBottom: 6 }}>{locations.length} saves found for this game. Pick the one to use:</Muted>
					<div className="gpe-loc-list">
						{locations.map((l) => (
							<div key={l.path} role="button" tabIndex={0} className={`gpe-loc ${l.path === current ? 'on' : ''}`} onClick={() => save(l.path)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && save(l.path)}>
								<div className="gpe-loc-top">
									<span className="gpe-loc-src">{l.source}</span>
									<span className="gpe-loc-n">{l.earned} unlocked</span>
								</div>
								<div className="gpe-loc-path">{l.path}</div>
							</div>
						))}
					</div>
				</>
			) : info?.found ? (
				<Muted style={{ marginBottom: 6, wordBreak: 'break-all' }}>
					{info.earned} unlocked · {info.source} · <code>{info.path}</code>
				</Muted>
			) : (
				<Muted style={{ marginBottom: 6 }}>{info === undefined ? 'Looking…' : 'No save found yet. Unlock something in the game, or point to the save below.'}</Muted>
			)}
			<div className="gpe-row" style={{ margin: locations.length > 1 ? '8px 0 0' : 0 }}>
				<TextInput value={path} onChange={(e) => setPath(e.target.value)} onClear={() => setPath('')} onKeyDown={(e) => e.key === 'Enter' && save(path)} placeholder="Folder or File Path" />
				<Btn variant="primary" onClick={() => save(path)}>
					Save
				</Btn>
			</div>
			{message && <Muted style={{ marginTop: 4 }}>{message}</Muted>}
			{!info?.found && (info?.roots?.length ?? 0) > 0 && (
				<>
					<button type="button" className="gpe-btn ghost" style={{ height: 22, padding: 0, marginTop: 4 }} onClick={() => setShowRoots((v) => !v)}>
						{showRoots ? 'Hide' : 'Show'} Searched Folders
					</button>
					{showRoots && (
						<Muted style={{ marginTop: 2, wordBreak: 'break-all' }}>
							{info?.roots?.map((r) => (
								<div key={r}>{r}</div>
							))}
						</Muted>
					)}
				</>
			)}
		</div>
	);
}
