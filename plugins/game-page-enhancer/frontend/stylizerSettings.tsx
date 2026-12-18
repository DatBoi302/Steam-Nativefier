import { useCallback, useEffect, useState } from 'react';
import { cleanDrafts, draftsBytes, forgetAllLooks, getStatus, installStart, installState, looksCount, removeStylizer, type InstallState, type Status } from './stylizer';
import { SettingRow } from './settings';
import { Btn } from './ui';
import { CHOOSE_STYLIZER_ZIP } from './tipText';
import { mb as mbSize, sizeLine } from './moduleNames';

/** Settings → Artwork: the Stylizer add-on (an optional download that makes worn VHS tape box covers; opened from a game's artwork). */

const mb = (b?: number) => (b ? `${Math.round(b / 1048576)} MB` : '');

export function StylizerCard() {
	const [st, setSt] = useState<Status | null>(null);
	const [inst, setInst] = useState<InstallState>({ phase: 'idle' });
	const [drafts, setDrafts] = useState(0);
	const [looks, setLooks] = useState(looksCount());
	const [msg, setMsg] = useState('');
	const refresh = useCallback(async () => {
		setSt(await getStatus());
		setDrafts(await draftsBytes());
		setLooks(looksCount());
	}, []);
	useEffect(() => void refresh(), [refresh]);
	const busy = inst.phase === 'download' || inst.phase === 'verify' || inst.phase === 'unpack' || inst.phase === 'install';
	useEffect(() => {
		if (!busy) return undefined;
		const t = setInterval(async () => {
			const s = await installState();
			setInst(s);
			if (s.phase === 'done' || s.phase === 'error') void refresh();
		}, 800);
		return () => clearInterval(t);
	}, [busy, refresh]);
	const pickZip = async () => {
		let path = '';
		try {
			const r = await (globalThis as any).SteamClient?.System?.OpenFileDialog?.({ strTitle: 'Choose the Stylizer package (a .zip)', rgFilters: [{ strFileTypeName: 'Zip files', rgExtensions: ['zip'] }], bChooseDirectory: false });
			path = typeof r === 'string' ? r.replace(/^"|"$/g, '') : '';
		} catch {
			path = '';
		}
		if (!path) return;
		setInst({ phase: 'verify', msg: 'Starting' });
		const r = await installStart('zip', path);
		if (!r.ok) setInst({ phase: 'error', error: r.error });
	};
	const download = async () => {
		setInst({ phase: 'verify', msg: 'Starting' });
		const r = await installStart('url');
		if (!r.ok) setInst({ phase: 'error', error: r.error });
	};
	const state = busy ? ({ download: 'Downloading…', verify: 'Checking…', unpack: 'Unpacking…', install: 'Installing…' } as Record<string, string>)[inst.phase] : st?.installed ? `Installed · version ${st.version ?? ''}${st.bytes ? ' · ' + mbSize(st.bytes) + ' on disk' : ''}` : 'Not installed';
	const sizes = sizeLine(st?.release?.size, st?.installed ? undefined : st?.release?.unpacked);
	return (
		<>
			<SettingRow label="Stylizer" description={`Makes VHS tape box covers from any picture, opened from a game’s artwork.${sizes ? ` ${sizes}.` : ''}`}>
				<div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
					<span style={{ fontSize: 12, opacity: 0.8 }}>{state}</span>
					{!busy && st && !st.installed && st.can_download && (
						<Btn variant="primary" onClick={() => void download()}>
							Download
						</Btn>
					)}
					{!busy && st?.installed && st.can_download && st.release?.version && st.version !== st.release.version && (
						<Btn variant="primary" onClick={() => void download()} title="Your own studio logos are kept">
							Update to {st.release.version}
						</Btn>
					)}
					{!busy && (
						<Btn onClick={() => void pickZip()} title={CHOOSE_STYLIZER_ZIP}>
							{st?.installed ? 'Update from a zip…' : 'I have the zip…'}
						</Btn>
					)}
					{!busy && st?.installed && (
						<Btn
							tone="red"
							onClick={async () => {
								if (await removeStylizer()) setMsg('Removed. Covers you applied stay.');
								await refresh();
							}}
							title="Remove the Stylizer. Covers already applied stay"
						>
							Remove
						</Btn>
					)}
				</div>
			</SettingRow>
			{inst.phase === 'error' && <div style={{ fontSize: 12, color: '#f09a96', margin: '2px 0 8px' }}>{inst.error}</div>}
			{msg && <div style={{ fontSize: 12, opacity: 0.7, margin: '2px 0 8px' }}>{msg}</div>}
			{st?.installed && (
				<>
					<SettingRow label="Drafts" description="Unapplied covers and the pictures downloaded for them are deleted when the window closes. Anything left here is from a window that did not close normally.">
						<div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
							<span style={{ fontSize: 12, opacity: 0.7 }}>{mb(drafts) || '0 MB'}</span>
							<Btn
								onClick={async () => {
									await cleanDrafts('');
									await refresh();
								}}
							>
								Clear drafts
							</Btn>
						</div>
					</SettingRow>
					<SettingRow label="Remembered looks" description="A game keeps the settings of the cover you applied, so “Edit look” opens exactly that.">
						<div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
							<span style={{ fontSize: 12, opacity: 0.7 }}>{looks} game{looks === 1 ? '' : 's'}</span>
							<Btn
								disabled={!looks}
								onClick={() => {
									forgetAllLooks();
									setLooks(0);
								}}
							>
								Forget all
							</Btn>
						</div>
					</SettingRow>
				</>
			)}
		</>
	);
}
