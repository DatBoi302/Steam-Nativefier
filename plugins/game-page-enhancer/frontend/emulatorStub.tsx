import { useEffect, useState } from 'react';
import { restoreFile, steamlessDownload, steamlessReady, steamlessUnpack, type Install } from './emulators';
import { Btn, Muted } from './ui';
import { IssueIcon } from './emulatorBits';

/**
 * The game's exe is wrapped in Steam's copy protection (SteamStub): the game refuses to start without Steam itself, whatever emulator DLL sits
 * beside it. Steamless (atom0s, v3.1.0.5) takes the wrapper off. It is an optional download (pinned by checksum, kept in the plugin folder);
 * the original exe is copied to `<exe>.gpe-bak` first and "Put the original back" restores it. Nothing happens without a click.
 */

const mb = (n?: number) => (n ? (n / 1048576).toFixed(1) + ' MB' : '');

export function StubCard({ inst, onMsg, onDone }: { inst: Install; onMsg: (m: string) => void; onDone: () => Promise<void> | void }) {
	const stub = inst.stub;
	const [ready, setReady] = useState<boolean | null>(null);
	const [busy, setBusy] = useState(false);
	useEffect(() => {
		void steamlessReady().then(setReady);
	}, []);
	if (!stub) return null;
	const name = stub.exe.split('/').pop();
	const run = async (fn: () => Promise<string>) => {
		setBusy(true);
		try {
			onMsg(await fn());
		} catch (e) {
			onMsg('That did not work: ' + String(e));
		}
		await onDone();
		setBusy(false);
	};
	if (stub.state === 'unpacked') {
		return (
			<div className="gpe-emu-issue info">
				<IssueIcon sev="info" />
				<span style={{ flex: 1, minWidth: 0 }}>
					{name} was unpacked by this plugin (Steam’s copy protection removed). The original is kept next to it as {name}.gpe-bak.
				</span>
				<Btn
					className="gpe-emu-fix"
					disabled={busy}
					onClick={() =>
						void run(async () => {
							const r = await restoreFile(stub.exe);
							return r.ok ? `Put the original ${name} back.` : r.error ?? 'Could not put the original back.';
						})
					}
				>
					Put the original back
				</Btn>
			</div>
		);
	}
	return (
		<div className="gpe-emu-issue warn">
			<IssueIcon sev="warn" />
			<span style={{ flex: 1, minWidth: 0 }}>
				<b>Copy protection (SteamStub).</b> Steamless can remove it from {name}. It is a small download from its GitHub page (checked against a known checksum, kept in the plugin folder). The original exe is saved first and can be put back.
				{ready === false && <Muted style={{ marginTop: 4 }}>Windows Security sometimes flags unpackers; if it removes a file, allow it there and download again.</Muted>}
			</span>
			{ready === false ? (
				<Btn
					className="gpe-emu-fix"
					disabled={busy}
					onClick={() =>
						void run(async () => {
							const r = await steamlessDownload();
							if (r.ok) setReady(true);
							return r.ok ? 'Steamless downloaded. Press “Unpack exe” when the game is closed.' : r.error ?? 'Download failed.';
						})
					}
				>
					{busy ? 'Downloading…' : 'Download Steamless'}
				</Btn>
			) : (
				<Btn
					className="gpe-emu-fix"
					disabled={busy || ready === null}
					title="Close the game first. The original is kept as a backup."
					onClick={() =>
						void run(async () => {
							const r = await steamlessUnpack(stub.exe);
							return r.ok ? `Unpacked ${name} (${mb(r.before)} → ${mb(r.after)}). The original is kept; Put the original back undoes it.` : r.error ?? 'Could not unpack.';
						})
					}
				>
					{busy ? 'Unpacking…' : 'Unpack exe'}
				</Btn>
			)}
		</div>
	);
}
