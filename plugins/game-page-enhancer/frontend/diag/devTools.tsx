import { useEffect, useState } from 'react';
import { asJson } from '../bridge';
import { openFolder } from '../backupFolder';
import { ListLine } from '../settingsGroup';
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
			<ListLine lead={null} name="Pretend no modules are installed" note="Nothing is deleted">
				<Sw on={!!fresh} label="Pretend no modules are installed" onChange={() => (fresh === null ? undefined : pretend())} />
			</ListLine>
			<ListLine lead={null} name="Break Steam’s class names" note="Until a UI reload">
				<Sw
					on={sel}
					label="Break Steam’s class names"
					onChange={(v) => {
						breaks.selectors = v;
						(globalThis as any).__gpeSelectors?.reset?.();
						setSel(v);
					}}
				/>
			</ListLine>
			<ListLine lead={null} name="Break the folder window" note="Until a UI reload">
				<Sw on={fol} label="Break the folder window" onChange={(v) => ((breaks.folder = v), setFol(v))} />
			</ListLine>
				</>
			)}
			{part !== 'odd' && (
				<>
			<ListLine lead={null} name="Run Diagnostics" note="A minute or two">
				<Btn variant="primary" onClick={() => void openDiagWindow()}>
					Run
				</Btn>
			</ListLine>
			<ListLine lead={null} name="Last report" note="The file to send">
				<Btn
					onClick={() =>
						void backend.diag_last().then((x: any) => {
							const l = asJson<any>(x);
							l?.path ? openFolder(String(l.path).replace(/[^/\\]+$/, '')) : setMsg('No report yet.');
						})
					}
				>
					Open Folder
				</Btn>
			</ListLine>
				</>
			)}
			{msg && <p className="gwo-said" role="status">{msg}</p>}
		</>
	);
}
