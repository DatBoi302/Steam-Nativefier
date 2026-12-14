import { useEffect, useState } from 'react';
import { addAchievements, addIcons, getRow, injectState, onEmulatorData, scanGame, type Install } from './emulators';
import { Btn, Muted, Section } from './ui';
import { ADD_ACHIEVEMENTS_TIP } from './tipText';

/**
 * "Add achievements" for emulated games: the game's emulator (gbe_fork) can only unlock achievements it has a list of
 * (`steam_settings/achievements.json`). This writes that list from Steam's public achievement list of the game, with the pictures
 * the emulator's own pop-ups use (always: without them every pop-up shows a blank square). Shown under the Achievements widget while the game has no unlocks yet (the button is faded,
 * with the reason on hover, when the game's emulator cannot take a list), and in the Emulator widget. Undo (Emulator widget) removes
 * the file and the pictures again. A game with a sure match also gets its list by itself (achievementLists.ts).
 */

/** True the first time (per game) the "already has its list" note is shown; the widget keeps it until the page is left. */
const SEEN_KEY = 'gpe-ach-list-noted';
function firstSight(appid: number): boolean {
	let seen: number[] = [];
	try {
		seen = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]');
	} catch {
		/* unreadable: start over */
	}
	if (seen.includes(appid)) return false;
	try {
		localStorage.setItem(SEEN_KEY, JSON.stringify([...seen, appid].slice(-2000)));
	} catch {
		/* storage full: the note just shows again next time */
	}
	return true;
}

export function InjectControls({ appid, resolved, onDone, compact, onMsg, install }: { appid: number; resolved: number; onDone?: () => void; compact?: boolean; onMsg?: (m: string) => void; install?: Install }) {
	const [, bump] = useState(0);
	useEffect(() => onEmulatorData(() => bump((n) => n + 1)), []);
	const [busy, setBusy] = useState(false);
	const [msg, setMsgState] = useState('');
	const setMsg = (m: string) => {
		setMsgState(m);
		onMsg?.(m);
	};
	const st = injectState(getRow(appid));
	// the Emulator widget hands over its own install: a game with two gbe installs must get the list where the button was clicked
	const target = install?.settings && !install.has_achievements ? install : st.target;
	const can = install ? !!target && target === install : st.can;
	// decided when the scan has answered, not at first render: before that `st.has` is still false and the note would be neither shown nor recorded
	const noteDue = !compact && !can && st.has;
	const [noted, setNoted] = useState(false);
	useEffect(() => {
		if (noteDue && firstSight(appid)) setNoted(true);
	}, [noteDue, appid]);

	const run = async () => {
		const dir = target?.settings;
		if (!dir) return setMsg(st.reason || 'This install has no steam_settings folder.');
		setBusy(true);
		try {
			setMsg('Writing the achievement list…');
			const r = await addAchievements(resolved, dir);
			if (!r.ok) return setMsg(r.error ?? 'Could not add the achievements.');
			// the pictures are always fetched: the emulator's pop-ups and achievement list show blank squares without them
			let extra = '';
			if (r.icons?.length) {
				setMsg(`Added ${r.count} achievements. Downloading pictures (0/${r.icons.length})…`);
				const d = await addIcons(dir, r.icons, (done, total) => setMsg(`Added ${r.count} achievements. Downloading pictures (${done}/${total})…`));
				extra = d.failed ? ` ${d.done} pictures saved, ${d.failed} could not be downloaded.` : ` ${d.done} pictures saved.`;
			}
			setMsg(`Added ${r.count} achievements.${extra} Unlocks show up here after you play.`);
			await scanGame(appid);
			onDone?.();
		} catch (e) {
			setMsg('Could not add the achievements (is the plugin backend restarting?): ' + String(e));
		} finally {
			setBusy(false);
		}
	};

	if (compact) {
		// one slot in the Emulator widget's button row
		return (
			<Btn variant="primary" tone="accent" disabled={!can || busy} onClick={() => void run()} title={can ? ADD_ACHIEVEMENTS_TIP : st.reason}>
				{busy ? 'Adding…' : 'Add achievements'}
			</Btn>
		);
	}

	// nothing to do (the list is already there, or the emulator keeps its own): no faded button and no standing reminder.
	// "already has its list" is said once per game, the first time the widget shows it; after that the widget stays quiet.
	if (!can) {
		if (msg) return <Muted style={{ marginTop: 6 }}>{msg}</Muted>;
		if (st.has && noted) return <Muted style={{ marginTop: 6 }}>{st.reason}</Muted>;
		return null;
	}

	return (
		<div className="gpe-inject">
			<div className="gpe-inject-row">
				<Btn variant="primary" tone="accent" disabled={busy} onClick={() => void run()} title={ADD_ACHIEVEMENTS_TIP}>
					{busy ? 'Adding…' : 'Add achievements'}
				</Btn>
			</div>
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
