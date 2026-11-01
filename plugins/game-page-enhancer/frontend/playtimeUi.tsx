import { useState } from 'react';
import { recomputeStat } from './playbarHost';
import { getManualVersion, setManualVersion } from './prefs';
import { formatDuration, getPlaytimeTracking, importOtherPlaytimes, lastImport, minutesOf, parseDuration, setPlaytimeMinutes, setPlaytimeTracking, type ImportResult } from './playtime';
import { Btn, Muted, Switch, TextInput } from './ui';

/** Page Settings -> "Play Time" (non-Steam games): the game's total, editable ("2h 30m", "90m", "1.5h", "2:30"). */
/** `heading`: draws its own heading line with the total on the right (the Game Info card); without it the total sits in front of the input. */
export function PlaytimeRow({ appid, heading }: { appid: number; heading?: string }) {
	const [minutes, setMinutes] = useState(minutesOf(appid));
	const [text, setText] = useState('');
	const [msg, setMsg] = useState('');
	const parsed = parseDuration(text);
	const save = async () => {
		if (parsed === null) return setMsg('Try “2h 30m”, “90m”, “1.5h” or “2:30”.');
		const ok = await setPlaytimeMinutes(appid, parsed);
		setMsg(ok ? 'Saved.' : 'Could not save (is the plugin backend restarting?).');
		if (ok) {
			setMinutes(parsed);
			setText('');
		}
	};
	return (
		<div>
			{heading && (
				<div className="gpe-info-head">
					<span>{heading}</span>
					<span className="gpe-info-total">Total: {minutes ? formatDuration(minutes) : 'none yet'}</span>
				</div>
			)}
			<div className="gpe-row" style={{ margin: 0 }}>
				{!heading && <span style={{ minWidth: 90, opacity: 0.8 }}>Total: {minutes ? formatDuration(minutes) : 'none yet'}</span>}
				<TextInput value={text} onChange={(e) => (setText(e.target.value), setMsg(''))} onClear={() => setText('')} onKeyDown={(e) => e.key === 'Enter' && void save()} placeholder="Set it to… e.g. 2h 30m" />
				<Btn disabled={!text.trim()} onClick={() => void save()}>
					Save
				</Btn>
			</div>
			{msg && <Muted style={{ marginTop: 4 }}>{msg}</Muted>}
		</div>
	);
}

const muted = { fontSize: 12, opacity: 0.6, lineHeight: 1.4 } as const;
const row = { display: 'flex', alignItems: 'center', gap: 12, padding: '10px 4px', borderBottom: '1px solid rgba(255,255,255,0.07)' } as const;

/** Settings -> Game Page -> "Play Time": tracking switch and the import of the Non-Steam Playtimes plugin's hours. */
export function PlaytimeSettings() {
	const [on, setOn] = useState(getPlaytimeTracking());
	const [res, setRes] = useState<ImportResult | null>(lastImport());
	const [busy, setBusy] = useState(false);
	return (
		<div>
			<div style={row}>
				<div style={{ flex: 1, minWidth: 0 }}>
					<div style={{ fontWeight: 600 }}>Track Play Time of Non-Steam Games</div>
					<div style={muted}>Counts the time from the moment Steam starts a game until it quits and shows it in Steam’s own Play time and Last played boxes.</div>
				</div>
				<Switch
					label="Track play time of non-Steam games"
					checked={on}
					onChange={(v) => {
						setPlaytimeTracking(v);
						setOn(v);
					}}
				/>
			</div>
			<div style={row}>
				<div style={{ flex: 1, minWidth: 0 }}>
					<div style={{ fontWeight: 600 }}>Import From Non-Steam Playtimes</div>
					<div style={muted}>
						{res
							? res.error ?? `Last import: ${res.imported} game${res.imported === 1 ? '' : 's'}${res.unmatched.length ? `, ${res.unmatched.length} name${res.unmatched.length === 1 ? '' : 's'} matched no game` : ''}.`
							: 'Reads play time recorded by the other tool. Its file is never changed, so it’s safe to run again.'}
					</div>
				</div>
				<Btn
					disabled={busy}
					onClick={async () => {
						setBusy(true);
						setRes(await importOtherPlaytimes());
						setBusy(false);
					}}
				>
					{busy ? 'Importing…' : 'Import'}
				</Btn>
			</div>
			{res && res.unmatched.length > 0 && (
				<details style={{ padding: '6px 4px', ...muted }}>
					<summary style={{ cursor: 'pointer' }}>Names with no matching game</summary>
					<div style={{ marginTop: 4 }}>{res.unmatched.join(' · ')}</div>
				</details>
			)}
		</div>
	);
}

/** Page Settings -> "Game Version" (non-Steam games): a version typed here beats every detection; empty = detect again. */
export function VersionRow({ appid }: { appid: number }) {
	const [text, setText] = useState(getManualVersion(appid));
	const [msg, setMsg] = useState('');
	const save = (v: string) => {
		setManualVersion(appid, v);
		recomputeStat('version');
		setMsg(v.trim() ? 'Saved.' : 'Back to automatic detection.');
	};
	return (
		<div>
			<div className="gpe-row" style={{ margin: 0 }}>
				<TextInput value={text} onChange={(e) => (setText(e.target.value), setMsg(''))} onClear={() => (setText(''), save(''))} onKeyDown={(e) => e.key === 'Enter' && save(text)} placeholder="Set it yourself, e.g. 1.4.2 (empty: detect)" />
				<Btn onClick={() => save(text)}>Save</Btn>
			</div>
			{msg && <Muted style={{ marginTop: 4 }}>{msg}</Muted>}
		</div>
	);
}
