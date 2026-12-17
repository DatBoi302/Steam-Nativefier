import { useEffect, useState } from 'react';
import { asJson } from '../bridge';
import { openFolder } from '../backupFolder';
import { SettingRow } from '../settings';
import { Sw } from '../settingsKit';
import { Btn } from '../ui';
import { breaks } from './breaks';
import { openDiagWindow } from './diagWindow';

declare const backend: any;

/** Settings → Modules & backup → Diagnostics: the one button. */
export function DiagnosticsCard() {
	return (
		<SettingRow label="Run diagnostics" description="Tries every feature once, in the background, and saves one file you can send when something does not work. It changes nothing of yours and uploads nothing.">
			<Btn variant="primary" onClick={() => void openDiagWindow()}>
				Run diagnostics
			</Btn>
		</SettingRow>
	);
}

/** Closed at the end of the page: switches for testing the plugin itself. */
export function DevToolsCard() {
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
			<SettingRow label="Not for everyday use" description="These switches make the plugin act strangely on purpose, to see whether Run diagnostics notices. Turn them off again afterwards.">
				<span />
			</SettingRow>
			<SettingRow label="Pretend no modules are installed" description="The plugin acts as if it was just installed. Nothing is moved or deleted. Reopen a game page to see it.">
				<Btn disabled={fresh === null} onClick={pretend}>
					{fresh ? 'Turn off' : 'Turn on'}
				</Btn>
			</SettingRow>
			<SettingRow label="Break it on purpose: Steam’s class names" description="Steam’s page structure stops resolving, as it did in December 2026. Game pages opened from now on stay empty. A UI reload clears it.">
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
			<SettingRow label="Break it on purpose: folder window" description="The folder window is opened with no start folder the way the old bug did it, so Steam shows nothing. A UI reload clears it.">
				<Sw on={fol} label="Break the folder window" onChange={(v) => ((breaks.folder = v), setFol(v))} />
			</SettingRow>
			<SettingRow label="Open the last report folder" description="Where the newest diagnostics file was saved.">
				<Btn
					onClick={() =>
						void backend.diag_last().then((x: any) => {
							const l = asJson<any>(x);
							l?.path ? openFolder(String(l.path).replace(/[^/\\]+$/, '')) : setMsg('No report yet.');
						})
					}
				>
					Open
				</Btn>
			</SettingRow>
			{msg && <div style={{ fontSize: 12, opacity: 0.7, margin: '2px 0 8px' }}>{msg}</div>}
		</>
	);
}
