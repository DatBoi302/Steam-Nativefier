import { useEffect, useState } from 'react';
import { capsuleUrl, getLastFreeScan, onFreeChanged, openStorePage, scanFreeGames } from './freeGames';
import { getFreeDlc, getFreeGames, setFreeDlc, setFreeGames } from './prefs';
import { SettingRow } from './settings';
import { Btn, Muted, Switch } from './ui';

/** Settings > Steam > Free Games: the switches, "Check Now", and the list of what is free right now. */

export function FreeGamesRows() {
	const [on, setOn] = useState(getFreeGames());
	const [dlc, setDlc] = useState(getFreeDlc());
	const [busy, setBusy] = useState(false);
	const [, bump] = useState(0);
	useEffect(() => onFreeChanged(() => bump((n) => n + 1)), []);
	const scan = getLastFreeScan();
	const check = async () => {
		setBusy(true);
		await scanFreeGames(true, false);
		setBusy(false);
	};
	return (
		<>
			<SettingRow
				label="Look for Free Games"
				description="A little after Steam starts and every six hours, reads the store’s list of games that are free to keep right now (100 % off) and tells you once about each new one that is not in your library yet. A click on the toast opens the store page, where “Add to Account” is one click. Nothing is added by itself."
			>
				<Btn disabled={busy} onClick={() => void check()}>
					{busy ? 'Checking…' : 'Check Now'}
				</Btn>
				<Switch
					label="Look for free games"
					checked={on}
					onChange={(v) => {
						setFreeGames(v);
						setOn(v);
					}}
				/>
			</SettingRow>
			<SettingRow label="Include DLC and Software" description="Off: only games. DLC is left out because the library cannot tell whether a DLC is already yours.">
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
			{scan && (
				<div style={{ padding: '2px 4px 10px' }}>
					{!scan.ok && <Muted>{scan.error ?? 'Could not read the store.'}</Muted>}
					{scan.ok && !scan.items.length && <Muted>Nothing is free right now.</Muted>}
					{scan.items.map((i) => (
						<div key={i.appid} className="gpe-row" style={{ margin: '6px 0', gap: 12, justifyContent: 'space-between' }}>
							<div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
								<img src={capsuleUrl(i.appid)} alt="" style={{ width: 92, height: 35, borderRadius: 3, objectFit: 'cover' }} />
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
