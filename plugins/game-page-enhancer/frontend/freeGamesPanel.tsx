import { useEffect, useState } from 'react';
import { capsuleUrl, getLastFreeScan, onFreeChanged, openStorePage, scanFreeGames, showSampleFreeToast } from './freeGames';
import { BUILTIN_SOUNDS } from './builtinSounds';
import { playChoice, scanSounds, type SoundFile } from './notifySound';
import { getFreeDlc, getFreeGames, getFreeSound, setFreeDlc, setFreeGames, setFreeSound } from './prefs';
import { SettingRow } from './settings';
import { Btn, Muted, Select, Switch } from './ui';

/** Settings > Steam > Free Games: the switches, "Check Now", a sample toast, and the list of what is free right now. */

export function FreeGamesRows() {
	const [on, setOn] = useState(getFreeGames());
	const [dlc, setDlc] = useState(getFreeDlc());
	const [busy, setBusy] = useState(false);
	const [sound, setSound] = useState(getFreeSound());
	const [files, setFiles] = useState<SoundFile[]>([]);
	useEffect(() => {
		void scanSounds().then((r) => setFiles(r.files));
	}, []);
	const [, bump] = useState(0);
	useEffect(() => onFreeChanged(() => bump((n) => n + 1)), []);
	useEffect(() => {
		if (!getLastFreeScan()) void scanFreeGames(false, false); // the list is there when the page opens
	}, []);
	const scan = getLastFreeScan();
	const check = async () => {
		setBusy(true);
		await scanFreeGames(true, false);
		setBusy(false);
	};
	return (
		<>
			<SettingRow label="Tell Me About Free Games" description="Checks the store a little after Steam starts and every six hours, and shows a notification for each new one.">
				<Btn onClick={showSampleFreeToast}>Show a Sample</Btn>
				<Switch
					label="Tell me about free games"
					checked={on}
					onChange={(v) => {
						setFreeGames(v);
						setOn(v);
					}}
				/>
			</SettingRow>
			<SettingRow label="Free Game Sound" description="What plays with the notification. Steam’s own, the achievement sound, none, or one of the built-in and your own sounds.">
				<div style={{ width: 220 }}>
					<Select<string>
						label="Free game sound"
						options={[
							{ data: 'native', label: 'Steam (Default)' },
							{ data: 'same', label: 'Same as Achievements' },
							{ data: 'none', label: 'None' },
							...BUILTIN_SOUNDS.map((b) => ({ data: `builtin:${b.id}`, label: `${b.label} (built-in)` })),
							...files.map((f) => ({ data: f.name, label: f.name.replace(/\.[^.]+$/, '') })),
						]}
						value={sound}
						onChange={(v) => {
							setFreeSound(v);
							setSound(v);
						}}
					/>
				</div>
				<Btn disabled={sound === 'none'} onClick={() => void playChoice(sound)}>
					Play
				</Btn>
			</SettingRow>
			<SettingRow label="Include DLC and Software" description="Off: games only.">
				<Switch
					label="Include DLC and software"
					checked={dlc}
					onChange={(v) => {
						setFreeDlc(v);
						setDlc(v);
						void check();
					}}
				/>
			</SettingRow>
			<SettingRow label="Free Right Now" description="Click “Open Store Page” and press “Add to Account” there. Nothing is added by itself.">
				<Btn disabled={busy} onClick={() => void check()}>
					{busy ? 'Checking…' : 'Check Now'}
				</Btn>
			</SettingRow>
			{scan && (
				<div style={{ padding: '2px 4px 10px' }}>
					{!scan.ok && <Muted>{scan.error ?? 'Could not read the store.'}</Muted>}
					{scan.ok && !scan.items.length && <Muted>Nothing is free right now{dlc ? '' : ' (free DLC is left out: switch “Include DLC and Software” on to see it)'}.</Muted>}
					{scan.items.map((i) => (
						<div key={i.appid} className="gpe-row" style={{ margin: '6px 0', gap: 12, justifyContent: 'space-between' }}>
							<div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
								<img src={capsuleUrl(i.appid, i.img)} alt="" style={{ width: 92, height: 35, borderRadius: 3, objectFit: 'cover' }} />
								<div style={{ minWidth: 0 }}>
									<div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.name}</div>
									<Muted>{`${i.type === 'dlc' ? 'DLC' : i.type === 'software' ? 'Software' : 'Game'} · ${i.owned ? 'already in your library' : 'not in your library yet'}`}</Muted>
								</div>
							</div>
							<Btn variant={i.owned ? undefined : 'primary'} onClick={() => openStorePage(i.appid)}>
								Open Store Page
							</Btn>
						</div>
					))}
				</div>
			)}
		</>
	);
}
