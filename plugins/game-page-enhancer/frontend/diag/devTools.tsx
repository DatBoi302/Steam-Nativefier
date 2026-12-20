import { useEffect, useState } from 'react';
import { asJson } from '../bridge';
import { openFolder } from '../backupFolder';
import { SettingRow } from '../settings';
import { Sw } from '../settingsKit';
import { Btn } from '../ui';
import { breaks } from './breaks';
import { openDiagWindow } from './diagWindow';

declare const backend: any;

/** Closed card at the very end of Modules & backup: the diagnostics run (last row) and switches for testing the plugin itself. */
export function DevToolsCard({ part = 'all' }: { part?: 'diag' | 'odd' | 'all' }) {
	const [fresh, setFresh] = useState<boolean | null>(null);
	const [sel, setSel] = useState(breaks.selectors);
	const [fol, setFol] = useState(breaks.folder);
	const [msg, setMsg] = useState('');
	useEffect(() => {
		void backend.modules_list().then((x: any) => setFresh(!!asJson<any>(x)?.pretend_fresh)).catch(() => setFresh(null));
	}, []);
	const pretend = (): void => {
		void backend.modules_pretend_fresh(!fresh).then((x: any) => {
			const on = !!asJson<any>(x)?.on;
			setFresh(on);
			setMsg(on ? 'Every module now shows as not installed. Nothing was deleted.' : 'Modules show as they really are again.');
		});
	};
	return (
		<>
			{part !== 'diag' && (
				<>
			<SettingRow label="Pretend no modules are installed" description="Nothing is moved or deleted.">
				<Sw on={!!fresh} label="Pretend no modules are installed" onChange={() => (fresh === null ? undefined : pretend())} />
			</SettingRow>
			<SettingRow label="Break Steam’s class names" description="Game pages stay empty until a UI reload.">
				<Sw
					on={sel}
					label="Break Steam’s class names"
					onChange={(v) => {
						breaks.selectors = v;
						(globalThis as any).__gpeSelectors?.reset?.();
						setSel(v);
					}}
				/>
			</SettingRow>
			<SettingRow label="Break the folder window" description="Steam shows nothing until a UI reload.">
				<Sw on={fol} label="Break the folder window" onChange={(v) => ((breaks.folder = v), setFol(v))} />
			</SettingRow>
				</>
			)}
			{part !== 'odd' && (
				<>
			<SettingRow label="Run diagnostics" description="About 30 seconds. Uploads nothing; changes nothing of yours.">
				<Btn variant="primary" onClick={() => void openDiagWindow()}>
					Run diagnostics
				</Btn>
			</SettingRow>
			<SettingRow label="Last report" description="The file to send when something does not work.">
				<Btn
					onClick={() =>
						void backend.diag_last().then((x: any) => {
							const l = asJson<any>(x);
							l?.path ? openFolder(String(l.path).replace(/[^/\\]+$/, '')) : setMsg('No report yet.');
						})
					}
				>
					Open folder
				</Btn>
			</SettingRow>
				</>
			)}
			{msg && <div style={{ fontSize: 12, opacity: 0.7, margin: '2px 0 8px' }}>{msg}</div>}
		</>
	);
}
