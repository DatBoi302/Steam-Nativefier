import { useEffect, useState } from 'react';
import { addStats, applyChanges, getSteamStats, scanGame, type Install } from './emulators';
import { hasSteamKey } from './steamKey';
import { Btn } from './ui';

/**
 * Counter achievements ("fire your weapon 1000 times") are driven by STATS the game defines; gbe_fork rejects stats it does not know, so the
 * counter can never reach its goal. With the user's Steam Web API key (Settings -> API Keys) this writes the game's real stats list to
 * steam_settings/stats.json; without a key it offers the blunt fallback `allow_unknown_stats=1`. Nothing happens without a click; Undo
 * (Emulator widget) removes the file / restores the line.
 */
export function StatsControl({ appid, realId, inst, onMsg, onDone }: { appid: number; realId: number; inst: Install; onMsg: (m: string) => void; onDone: () => void }) {
	const keyed = hasSteamKey();
	const [count, setCount] = useState<number | null>(null);
	const [err, setErr] = useState('');
	const [busy, setBusy] = useState(false);
	const eligible = inst.family === 'gbe' && !!inst.settings && !!inst.has_achievements && !inst.has_stats;
	useEffect(() => {
		if (!eligible || !keyed) return undefined;
		let dead = false;
		void getSteamStats(realId)
			.then((r) => {
				if (dead) return;
				setCount(r.ok ? (r.count ?? 0) : null);
				setErr(r.ok ? '' : (r.error ?? 'Steam did not answer.'));
			})
			.catch(() => undefined);
		return () => {
			dead = true;
		};
	}, [eligible, keyed, realId, inst]);
	if (!eligible) return null;

	if (!keyed) {
		const main = inst.files.find((f) => f.role === 'main');
		if (inst.allow_unknown_stats || !main) return null;
		return (
			<Btn
				disabled={busy}
				title="Counter achievements need stats the emulator does not know yet. This lets it accept any stat the game defines (allow_unknown_stats=1 in configs.main.ini). With a Steam Web API key (Settings, API Keys) the plugin writes the game's real stats list instead."
				onClick={async () => {
					setBusy(true);
					try {
						const res = await applyChanges([{ path: main.path, name: main.name, label: 'allow_unknown_stats', setting: 'unknown_stats', old: '0', new: '1', kind: 'ini', sec: 'main::stats', key: 'allow_unknown_stats' }]);
						onMsg(res.ok ? 'The emulator now accepts any stat the game defines. Undo restores the original.' : `Could not write: ${res.failed[0]?.error ?? 'unknown error'}`);
						await scanGame(appid);
						onDone();
					} catch (e) {
						onMsg('That did not work (is the plugin backend restarting?): ' + String(e));
					}
					setBusy(false);
				}}
			>
				Allow unknown stats
			</Btn>
		);
	}
	if (err) {
		return (
			<Btn disabled title={err}>
				Add stats
			</Btn>
		);
	}
	if (!count) return null;
	return (
		<Btn
			disabled={busy}
			title="Writes steam_settings/stats.json from the stats Steam lists for this game, so counter achievements can reach their goal"
			onClick={async () => {
				if (!inst.settings) return;
				setBusy(true);
				try {
					onMsg('Reading the stats from Steam…');
					const r = await addStats(realId, inst.settings);
					onMsg(r.ok ? `Added ${r.count} stats. Undo removes the file again.` : (r.error ?? 'Could not add the stats.'));
					await scanGame(appid);
					onDone();
				} catch (e) {
					onMsg('That did not work (is the plugin backend restarting?): ' + String(e));
				}
				setBusy(false);
			}}
		>
			Add stats ({count})
		</Btn>
	);
}
