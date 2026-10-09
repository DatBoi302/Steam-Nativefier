import { useEffect, useState } from 'react';
import { asJson } from './bridge';
import { clearAchievementCache, getAchievements, type AchievementData } from './matchStore';
import { refreshCurrentPage } from './pageWatcher';
import { Btn, Muted, TextInput } from './ui';

/**
 * "Where are this game's achievements saved?" -- shows what was found (or every
 * folder that was searched) and lets the user point at a save file or folder
 * by hand. Emulators keep saves in many places (Goldberg / GSE / CODEX / RUNE /
 * OnlineFix / EMPRESS ... or a folder next to the game), so a manual override
 * is the escape hatch for the rest. Stored per real Steam AppID.
 */

const PLACEHOLDER = 'Folder or achievements file — e.g. C:/Users/Public/Documents/Steam/RUNE/2067820';

const reload = () => {
	clearAchievementCache();
	refreshCurrentPage();
};

export function AchievementLocator({ resolved, shortcutAppid, data }: { resolved: number; shortcutAppid?: number; data?: AchievementData }) {
	const [info, setInfo] = useState<AchievementData | undefined>(data);
	const [path, setPath] = useState('');
	const [message, setMessage] = useState('');
	const [showRoots, setShowRoots] = useState(false);

	useEffect(() => {
		let cancelled = false;
		if (!data) getAchievements(resolved, shortcutAppid).then((d) => !cancelled && setInfo(d));
		backend
			.get_achievement_config()
			.then(asJson<{ games?: Record<string, string> }>)
			.then((c) => !cancelled && setPath(c.games?.[String(resolved)] ?? ''))
			.catch(() => undefined);
		return () => {
			cancelled = true;
		};
	}, [resolved, shortcutAppid, data]);

	const save = (value: string) =>
		backend
			.set_achievement_path(resolved, value.trim())
			.then(() => {
				setMessage(value.trim() ? 'Saved — looking there now…' : 'Custom location cleared.');
				reload();
			})
			.catch((e: unknown) => setMessage(`Couldn’t save: ${String(e)}`));

	return (
		<div className="gpe-card">
			<div style={{ fontSize: 11, letterSpacing: 1, textTransform: 'uppercase', opacity: 0.7, marginBottom: 6 }}>Achievement save location</div>
			{info?.found ? (
				<Muted style={{ marginBottom: 6, wordBreak: 'break-all' }}>
					Found {info.earned} unlocked via {info.source}: <code>{info.path}</code>
				</Muted>
			) : (
				<Muted style={{ marginBottom: 6 }}>
					{info === undefined
						? 'Looking…'
						: 'No achievement save found for this game yet. Achievements appear once the game (or its Steam emulator) has written one — unlock something first, or point to the save below.'}
				</Muted>
			)}
			<div className="gpe-row" style={{ margin: 0 }}>
				<TextInput
					value={path}
					onChange={(e) => setPath(e.target.value)}
					onClear={() => setPath('')}
					onKeyDown={(e) => e.key === 'Enter' && save(path)}
					placeholder={PLACEHOLDER}
				/>
				<Btn variant="primary" onClick={() => save(path)}>
					Save
				</Btn>
			</div>
			{message && <Muted style={{ marginTop: 4 }}>{message}</Muted>}
			{!info?.found && (info?.roots?.length ?? 0) > 0 && (
				<>
					<button type="button" className="gpe-btn ghost" style={{ height: 22, padding: 0, marginTop: 4 }} onClick={() => setShowRoots((v) => !v)}>
						{showRoots ? 'Hide' : 'Show'} the folders searched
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
