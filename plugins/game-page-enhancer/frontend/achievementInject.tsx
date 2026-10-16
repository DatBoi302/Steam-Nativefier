import { useEffect, useState } from 'react';
import { addAchievements, addIcons, getRow, injectState, onEmulatorData, scanGame } from './emulators';
import { Btn, Muted, Section, Switch } from './ui';

/**
 * "Add achievements" for emulated games: the game's emulator (gbe_fork) can only unlock achievements it has a list of
 * (`steam_settings/achievements.json`). This writes that list from Steam's public achievement list of the game, optionally with the
 * pictures the emulator's own pop-ups use. Shown under the Achievements widget while the game has no unlocks yet (the button is faded,
 * with the reason on hover, when the game's emulator cannot take a list), and in the Emulator widget. Undo (Emulator widget) removes
 * the file and the pictures again. Nothing is written without a click.
 */

export function InjectControls({ appid, resolved, onDone, compact, onMsg }: { appid: number; resolved: number; onDone?: () => void; compact?: boolean; onMsg?: (m: string) => void }) {
	const [, bump] = useState(0);
	useEffect(() => onEmulatorData(() => bump((n) => n + 1)), []);
	const [icons, setIcons] = useState(true);
	const [busy, setBusy] = useState(false);
	const [msg, setMsgState] = useState('');
	const setMsg = (m: string) => {
		setMsgState(m);
		onMsg?.(m);
	};
	const st = injectState(getRow(appid));

	const run = async () => {
		if (!st.target?.settings) return;
		setBusy(true);
		setMsg('Writing the achievement list…');
		const r = await addAchievements(resolved, st.target.settings);
		if (!r.ok) {
			setBusy(false);
			return setMsg(r.error ?? 'Could not add the achievements.');
		}
		let extra = '';
		if (icons && r.icons?.length) {
			setMsg(`Downloading pictures (0/${r.icons.length})…`);
			const d = await addIcons(st.target.settings, r.icons, (done, total) => setMsg(`Downloading pictures (${done}/${total})…`));
			extra = d.failed ? ` ${d.done} pictures saved, ${d.failed} could not be downloaded.` : ` ${d.done} pictures saved.`;
		}
		setBusy(false);
		setMsg(`Added ${r.count} achievements.${extra} Unlocks show up here after you play.`);
		await scanGame(appid);
		onDone?.();
	};

	if (compact) {
		// one slot in the Emulator widget's button row: the button, and the pictures choice as a small toggle in the same slot's tooltip text
		return (
			<>
				<Btn variant="primary" tone="accent" disabled={!st.can || busy} onClick={() => void run()} title={st.can ? `Creates steam_settings/achievements.json from the game’s Steam achievement list${icons ? ', with the pictures' : ''}` : st.reason}>
					{busy ? 'Adding…' : 'Add achievements'}
				</Btn>
				<Btn disabled={!st.can || busy} className={icons ? 'gpe-pic-on' : ''} onClick={() => setIcons(!icons)} title="Also download the achievement pictures (for the emulator’s in-game pop-ups)">
					{icons ? '✓ Pictures' : 'Pictures'}
				</Btn>
			</>
		);
	}

	return (
		<div className="gpe-inject">
			<div className="gpe-inject-row" style={{ opacity: st.can ? 1 : 0.45 }} title={st.can ? '' : st.reason}>
				<Btn variant="primary" tone="accent" disabled={!st.can || busy} onClick={() => void run()} title={st.can ? 'Creates steam_settings/achievements.json from the game’s Steam achievement list so the emulator can unlock them' : st.reason}>
					Add achievements
				</Btn>
				<label className="gpe-art-replace" title="Also downloads the achievement pictures into steam_settings/images, so the emulator's in-game pop-ups show them">
					<Switch label="Download achievement pictures" checked={icons} onChange={setIcons} disabled={!st.can || busy} />
					<span>Download pictures</span>
				</label>
			</div>
			{!st.can && !msg && <Muted style={{ marginTop: 6 }}>{st.reason}</Muted>}
			{msg && <Muted style={{ marginTop: 6 }}>{msg}</Muted>}
		</div>
	);
}

/** The Achievements widget of a matched game that has no unlock data yet but does have achievements on Steam. */
export function AchievementsStub({ appid, resolved, count, rightColumn, onDone }: { appid: number; resolved: number; count: number; rightColumn: boolean; onDone?: () => void }) {
	const [, bump] = useState(0);
	useEffect(() => onEmulatorData(() => bump((n) => n + 1)), []);
	useEffect(() => void scanGame(appid), [appid]);
	const st = injectState(getRow(appid));
	return (
		<Section title="Achievements" rightColumn={rightColumn}>
			<Muted>
				{st.has
					? `The emulator has this game’s list of ${count} achievements. Your unlocks show up here after you play.`
					: `Steam lists ${count} achievements for this game, but none were found on this PC yet.`}
			</Muted>
			<div style={{ marginTop: 10 }}>
				<InjectControls appid={appid} resolved={resolved} onDone={onDone} />
			</div>
		</Section>
	);
}
